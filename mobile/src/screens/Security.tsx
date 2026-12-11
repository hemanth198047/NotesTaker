import { useEffect, useState } from 'react';
import { Share, Text, TextInput, View } from 'react-native';
import * as LocalAuth from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { Ctx } from '../ctx';
import { THEME } from '../theme';
import { Btn, H, Row, Sheet, s, Confirm } from '../ui';
import type { Note } from '../../../src/domain/types';
import * as locks from '../locks';
import { MIN_PASSCODE } from '../../../src/domain/lock';
import { acceptEncryptionOff, changePassphrase, deleteAccount, disableEncryption, enableEncryption, exportServerCopy, mfaStatus, newRecoveryCodes, newRecoveryKey, totpBegin, totpConfirm, totpDisable, unlockEncryption, type MfaStatus } from '../../../src/sync/engine';

const err = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
const NEED = 'Sign in first.';
const bioKey = (id: string) => `nc-lock-${id.slice(0, 20)}`;
/** Whether this phone can check a fingerprint or face. */
export const bioAvailable = async () => (await LocalAuth.hasHardwareAsync()) && (await LocalAuth.isEnrolledAsync());

/** Shown instead of a locked note's text until the passcode (or fingerprint/face, once chosen) opens it. */
export function UnlockPane({ note, onOpened }: { note: Note; onOpened: () => void }) {
  const [pass, setPass] = useState(''); const [msg, setMsg] = useState(''); const [bio, setBio] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => { void (async () => { if (await bioAvailable() && (await SecureStore.getItemAsync(bioKey(note.id)))) setBio(true); })(); }, [note.id]);
  const go = async (p: string, remember = false) => { setBusy(true); setMsg('Opening…'); const e = await locks.unlock(note, p); setBusy(false); if (e) { setMsg(e); return; } if (remember && (await bioAvailable())) await SecureStore.setItemAsync(bioKey(note.id), p, { requireAuthentication: true }); onOpened(); };
  const withBio = async () => { try { const p = await SecureStore.getItemAsync(bioKey(note.id), { requireAuthentication: true }); if (p) await go(p); } catch { setMsg('Fingerprint or face check did not pass.'); } };
  return <View style={{ padding: 16 }}><Text style={{ color: THEME.ink, fontSize: 22, fontWeight: '800' }}>This note is locked</Text><Text style={s.muted}>Enter its passcode. The text stays encrypted on the phone and on the server until you do.</Text>
    <TextInput value={pass} onChangeText={setPass} secureTextEntry autoCapitalize="none" placeholder="Passcode" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Passcode" onSubmitEditing={() => go(pass)} />
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}><Btn label="Unlock" disabled={busy || !pass} onPress={() => go(pass)} /><Btn kind="quiet" label="Unlock and remember with fingerprint or face" disabled={busy || !pass} onPress={() => go(pass, true)} />{bio && <Btn kind="quiet" label="Use fingerprint or face" onPress={withBio} />}</View>
    {msg ? <Text accessibilityLiveRegion="polite" style={[s.muted, { marginTop: 10 }]}>{msg}</Text> : null}</View>;
}

export function LockSheet({ c, note, onLocked, onClose }: { c: Ctx; note: Note; onLocked: (n: Note) => void; onClose: () => void }) {
  const [pass, setPass] = useState(''); const [conf, setConf] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false); const first = !c.notes.some((n) => n.lock);
  const go = async () => { setBusy(true); setMsg('Locking… this takes a few seconds.'); const r = await locks.lock(note, c.notes, pass, conf, c.device); if ('error' in r) { setMsg(r.error); setBusy(false); return; } await c.save(r.note); await c.repo.deleteVersionsForNotes([note.id]); onLocked(r.note); };
  return <Sheet title="Lock this note" onClose={onClose}>
    <Text style={s.muted}>{first ? 'Choose a passcode. If you forget it, the note cannot be recovered, by you or by anyone else.' : 'Use the same passcode as your other locked notes.'} A locked note cannot be shared and keeps no history.</Text>
    <TextInput value={pass} onChangeText={setPass} secureTextEntry autoCapitalize="none" placeholder={`Passcode (at least ${MIN_PASSCODE} characters)`} placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Passcode" />
    {first && <TextInput value={conf} onChangeText={setConf} secureTextEntry autoCapitalize="none" placeholder="Same passcode again" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Passcode again" />}
    <View style={{ marginTop: 12, alignItems: 'flex-start' }}><Btn label="Lock note" disabled={busy || pass.length < MIN_PASSCODE} onPress={go} /></View>{msg ? <Text accessibilityLiveRegion="polite" style={[s.muted, { marginTop: 8 }]}>{msg}</Text> : null}</Sheet>;
}

/** Two-step sign-in (an authenticator-app code and recovery codes). Passkeys need the phone's own passkey support and are not on this screen. */
export function TwoStepSheet({ c, onClose }: { c: Ctx; onClose: () => void }) {
  const [st, setSt] = useState<MfaStatus | null>(null); const [begin, setBegin] = useState<{ secret: string; uri: string } | null>(null); const [code, setCode] = useState(''); const [pw, setPw] = useState(''); const [msg, setMsg] = useState(''); const [codes, setCodes] = useState<string[]>([]);
  const load = async () => { try { setSt(await mfaStatus(c.deps!)); } catch (e) { setMsg(err(e)); } }; useEffect(() => { if (c.deps) void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (f: () => Promise<void>) => { try { setMsg(''); await f(); } catch (e) { setMsg(err(e)); } };
  if (!c.deps) return <Sheet title="Two-step sign-in" onClose={onClose}><Text style={s.muted}>{NEED}</Text></Sheet>;
  return <Sheet title="Two-step sign-in" onClose={onClose}>
    {msg ? <Text accessibilityRole="alert" style={{ color: THEME.danger }}>{msg}</Text> : null}
    {st && <Text style={{ color: THEME.ink }}>{st.totp ? 'On: you need a code from your authenticator app when you sign in.' : 'Off.'} Recovery codes left: {st.recoveryLeft}. Passkeys: {st.passkeys.length}.</Text>}
    {st && !st.totp && !begin && <View style={{ marginTop: 10, alignItems: 'flex-start' }}><Btn label="Set up an authenticator app" onPress={() => act(async () => setBegin(await totpBegin(c.deps!)))} /></View>}
    {begin && <View><Text style={[s.muted, { marginTop: 10 }]}>In your authenticator app choose "enter a setup key" and type this key, then enter the 6-digit code it shows.</Text><Text selectable style={{ color: THEME.accent, fontSize: 18, marginTop: 6 }}>{begin.secret}</Text>
      <TextInput value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} placeholder="6-digit code" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Code from the app" /><View style={{ marginTop: 8, alignItems: 'flex-start' }}><Btn label="Turn on" disabled={code.length !== 6} onPress={() => act(async () => { const r = await totpConfirm(c.deps!, code); setSt(r); setBegin(null); setCode(''); if (r.recoveryCodes) setCodes(r.recoveryCodes); })} /></View></View>}
    {codes.length > 0 && <View><H>Recovery codes: keep them somewhere safe</H><Text selectable style={{ color: THEME.ink, lineHeight: 24 }}>{codes.join('\n')}</Text><View style={{ marginTop: 6, alignItems: 'flex-start' }}><Btn small kind="quiet" label="Send these somewhere" onPress={() => void Share.share({ message: codes.join('\n') })} /></View></View>}
    {st?.totp && <View><H>Change settings (needs your password)</H><TextInput value={pw} onChangeText={setPw} secureTextEntry placeholder="Account password" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Account password" />
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' }}><Btn small kind="quiet" label="New recovery codes" disabled={!pw} onPress={() => act(async () => { setCodes(await newRecoveryCodes(c.deps!, pw)); await load(); })} /><Btn small kind="danger" label="Turn off" disabled={!pw} onPress={() => act(async () => { setSt(await totpDisable(c.deps!, pw)); setPw(''); })} /></View></View>}
  </Sheet>;
}

/** End-to-end encryption: your notes are sealed with a key only your passphrase opens. */
export function EncryptionSheet({ c, onClose }: { c: Ctx; onClose: () => void }) {
  const [state, setState] = useState<'off' | 'on' | 'locked' | null>(null); const [pass, setPass] = useState(''); const [pass2, setPass2] = useState(''); const [pw, setPw] = useState(''); const [next, setNext] = useState(''); const [msg, setMsg] = useState(''); const [recovery, setRecovery] = useState(''); const [busy, setBusy] = useState(false);
  const load = async () => { const key = await c.repo.sync.get('key'); const on = await c.repo.sync.get<boolean>('encOn'); setState(key ? 'on' : on ? 'locked' : 'off'); }; useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (label: string, f: () => Promise<void>) => { setBusy(true); setMsg(`${label} (a few seconds)…`); try { await f(); setMsg(''); } catch (e) { setMsg(err(e)); } finally { setBusy(false); await load(); } };
  if (!c.deps) return <Sheet title="Encryption" onClose={onClose}><Text style={s.muted}>{NEED}</Text></Sheet>;
  return <Sheet title="End-to-end encryption" onClose={onClose}>
    {state === 'off' && <View><Text style={s.muted}>Your notes are encrypted on this phone before they are sent. The server only stores sealed data and cannot read it or run AI or search on it. If you lose both your passphrase and the recovery key, your notes cannot be recovered. Sharing links and public pages still work, by design, from a copy you choose to share.</Text>
      <TextInput value={pass} onChangeText={setPass} secureTextEntry autoCapitalize="none" placeholder="Passphrase (at least 8 characters)" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Passphrase" /><TextInput value={pass2} onChangeText={setPass2} secureTextEntry autoCapitalize="none" placeholder="Same passphrase again" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Passphrase again" />
      <View style={{ marginTop: 10, alignItems: 'flex-start' }}><Btn label="Turn on encryption" disabled={busy || pass.length < 8 || pass !== pass2} onPress={() => act('Encrypting', async () => { const r = await enableEncryption(c.deps!, pass); setRecovery(r.recovery); setPass(''); setPass2(''); })} /></View></View>}
    {recovery ? <View><H>Your recovery key: write it down now</H><Text selectable style={{ color: THEME.accent, fontSize: 17, lineHeight: 26 }}>{recovery}</Text><Text style={s.muted}>It will not be shown again.</Text><View style={{ marginTop: 6, alignItems: 'flex-start' }}><Btn small kind="quiet" label="Send it somewhere safe" onPress={() => void Share.share({ message: recovery })} /></View></View> : null}
    {state === 'locked' && <View><Text style={s.muted}>Encryption is on for this account, but this phone does not have the key yet.</Text><TextInput value={pass} onChangeText={setPass} secureTextEntry autoCapitalize="none" placeholder="Passphrase or recovery key" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Passphrase or recovery key" />
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}><Btn label="Unlock with passphrase" disabled={busy || !pass} onPress={() => act('Unlocking', async () => { if (!(await unlockEncryption(c.deps!, pass, 'passphrase'))) throw new Error('That passphrase is not right.'); setPass(''); await c.sync(); })} /><Btn kind="quiet" label="Use recovery key" disabled={busy || !pass} onPress={() => act('Unlocking', async () => { if (!(await unlockEncryption(c.deps!, pass, 'recovery'))) throw new Error('That recovery key is not right.'); setPass(''); await c.sync(); })} /><Btn kind="quiet" label="Another device turned it off" onPress={() => act('Checking', async () => { if (!(await acceptEncryptionOff(c.deps!))) throw new Error('Encryption is still on.'); })} /></View></View>}
    {state === 'on' && <View><Text style={{ color: THEME.ink }}>Encryption is on and this phone holds the key.</Text><H>Change passphrase or turn off</H>
      <TextInput value={pass} onChangeText={setPass} secureTextEntry autoCapitalize="none" placeholder="Current passphrase" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Current passphrase" /><TextInput value={next} onChangeText={setNext} secureTextEntry autoCapitalize="none" placeholder="New passphrase (to change it)" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="New passphrase" /><TextInput value={pw} onChangeText={setPw} secureTextEntry placeholder="Account password" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Account password" />
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}><Btn small kind="quiet" label="Change passphrase" disabled={busy || !pass || next.length < 8 || !pw} onPress={() => act('Changing', async () => { if (!(await changePassphrase(c.deps!, pass, next, pw))) throw new Error('The current passphrase is not right.'); setMsg('Passphrase changed.'); })} /><Btn small kind="quiet" label="New recovery key" disabled={busy || !pass || !pw} onPress={() => act('Making', async () => { const r = await newRecoveryKey(c.deps!, pass, pw); if (!r) throw new Error('The passphrase is not right.'); setRecovery(r); })} /><Btn small kind="danger" label="Turn encryption off" disabled={busy || !pass || !pw} onPress={() => act('Turning off', async () => { if (!(await disableEncryption(c.deps!, pass, pw))) throw new Error('The passphrase is not right.'); })} /></View></View>}
    {msg ? <Text accessibilityLiveRegion="polite" style={[s.muted, { marginTop: 10 }]}>{msg}</Text> : null}</Sheet>;
}

/** Account: what leaves the phone, a full copy of your server data, and deleting the account. */
export function AccountSheet({ c, signOut, onClose }: { c: Ctx; signOut: () => void; onClose: () => void }) {
  const [pw, setPw] = useState(''); const [msg, setMsg] = useState(''); const [del, setDel] = useState(false); const [busy, setBusy] = useState(false); const [email, setEmail] = useState<string | null>(null);
  useEffect(() => { void c.repo.sync.get<{ email: string }>('account').then((a) => setEmail(a?.email ?? null)); }, [c.repo]);
  const exportCopy = async () => { setBusy(true); setMsg('Preparing your copy…'); try { const r = await exportServerCopy(c.deps!, pw); const f = new File(Paths.cache, `notecary-server-copy-${new Date().toISOString().slice(0, 10)}.zip`); f.create({ overwrite: true, intermediates: true }); await f.write(r.zip); await Sharing.shareAsync(f.uri, { mimeType: 'application/zip' }); setMsg(r.skipped ? `Done. ${r.skipped} attachments could not be included.` : 'Done.'); } catch (e) { setMsg(err(e)); } finally { setBusy(false); } };
  return <Sheet title="Account and privacy" onClose={onClose}>
    <Text style={{ color: THEME.ink, fontSize: 17 }}>{email ? `Signed in as ${email}` : 'Not signed in: this phone is working on its own.'}</Text>
    <H>What leaves this phone</H><Text style={s.muted}>Notecary has no trackers, no ads and no analytics. Notes go only to the server address you typed, and only when you sync (encrypted first if you turned on end-to-end encryption). Pictures and handwriting go to the AI assistant only when you tap a button for it. Place tags stay on the note. Dictation and transcript use your phone's own speech service, which is run by Apple or Google under their terms.</Text>
    {email && c.deps && <View><H>Your data</H><TextInput value={pw} onChangeText={setPw} secureTextEntry placeholder="Account password" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Account password" />
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}><Btn kind="quiet" label="Download a copy of my server data" disabled={busy || !pw} onPress={exportCopy} /><Btn kind="danger" label="Delete my account" disabled={busy || !pw} onPress={() => setDel(true)} /></View></View>}
    {msg ? <Text accessibilityLiveRegion="polite" style={[s.muted, { marginTop: 10 }]}>{msg}</Text> : null}
    <View style={{ marginTop: 18, alignItems: 'flex-start' }}><Btn kind="quiet" label={email ? 'Sign out of this phone' : 'Go to sign-in'} onPress={() => { onClose(); signOut(); }} /></View>
    {del && <Confirm title="Delete your account?" body="Everything stored on the server is deleted for good. The notes on this phone stay." action="Delete account" onCancel={() => setDel(false)} onDone={async () => { try { await deleteAccount(c.deps!, pw); setDel(false); onClose(); signOut(); } catch (e) { setDel(false); setMsg(err(e)); } }} />}
  </Sheet>;
}
