import { useEffect, useState } from 'react';
import { Share, Switch, Text, TextInput, View } from 'react-native';
import type { Ctx } from '../ctx';
import { THEME } from '../theme';
import { Btn, H, Row, Sheet, s, Confirm } from '../ui';
import type { Note } from '../../../src/domain/types';
import { shareListSafe } from './shareList';
import { classList, createShare, inviteLink, joinSpace, linkOf, originOf, roleForNote, shareNotebook, shareOf, stopShare, updateShare, type ShareLocal } from '../sharing';
import { commentsOf, MAX_COMMENT, mentionsIn, withComment, withCommentPatch, type Comment } from '../../../src/domain/comments';
import { spaceCreate, spaceInvite, spaceInviteMany, spaceLeave, spaceDelete, spaceMembers, spacePresence, spaceRemove, spaceSetRole, spacesList, type MemberRow, type SpaceRow } from '../../../src/sync/engine';
import { touch } from '../library';
import { displayTitle } from '../../../src/domain/notes';

const err = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
const NEED = 'Sign in to sync first (Tools > Account).';

/** A read-only link to one note (optionally with a password), updated or turned off at any time. The text is encrypted before it leaves the phone. */
export function ShareSheet({ c, note, onClose }: { c: Ctx; note: Note; onClose: () => void }) {
  const [rec, setRec] = useState<ShareLocal | null | undefined>(undefined); const [origin, setOrigin] = useState(''); const [pw, setPw] = useState(''); const [usePw, setUsePw] = useState(false); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false); const [stop, setStop] = useState(false); const [rows, setRows] = useState<{ id: string; views: number; password: boolean }[]>([]);
  useEffect(() => { void shareOf(c.repo, note.id).then(setRec); if (c.deps) { void originOf(c.deps).then(setOrigin); void shareListSafe(c.deps).then((r) => setRows(r)); } }, [c.repo, c.deps, note.id]);
  const run = async (f: () => Promise<void>) => { setBusy(true); setMsg(''); try { await f(); } catch (e) { setMsg(err(e)); } finally { setBusy(false); } };
  if (!c.deps) return <Sheet title="Share" onClose={onClose}><Text style={s.muted}>{NEED}</Text></Sheet>;
  const stats = rec ? rows.find((r) => r.id === rec.id) : null; const link = rec ? linkOf(origin, rec) : '';
  return <Sheet title="Share a link" onClose={onClose}>
    {rec === undefined ? <Text style={s.muted}>Loading…</Text> : rec ? <View>
      <Text style={{ color: THEME.ink }}>Anyone with this link can read this note. It is read-only.{rec.pw ? ' It asks for the password.' : ''}</Text>
      <Text selectable style={{ color: THEME.accent, marginTop: 8 }}>{link}</Text><Text style={[s.muted, { marginTop: 4 }]}>{stats ? `${stats.views} view${stats.views === 1 ? '' : 's'}.` : ''} Updated {new Date(rec.updated).toLocaleString()}.</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}><Btn small label="Send the link" onPress={() => void Share.share({ message: link })} />
        <Btn small kind="quiet" label="Update with latest text" disabled={busy} onPress={() => run(async () => { setRec(await updateShare(c.deps!, note, rec.pw ? pw : undefined)); setMsg('Link updated.'); })} /><Btn small kind="danger" label="Turn off link" onPress={() => setStop(true)} /></View>
      {rec.pw && <TextInput value={pw} onChangeText={setPw} secureTextEntry placeholder="Password (needed to update)" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Link password" />}</View>
      : <View><Text style={s.muted}>Creates a link to a copy of this note's text. It is encrypted on the phone; the key is in the link, so the server cannot read it.</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 }}><Switch value={usePw} onValueChange={setUsePw} accessibilityLabel="Ask for a password" /><Text style={{ color: THEME.ink }}>Ask for a password</Text></View>
        {usePw && <TextInput value={pw} onChangeText={setPw} secureTextEntry placeholder="At least 8 characters" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Password for the link" />}
        <View style={{ marginTop: 12, alignItems: 'flex-start' }}><Btn label="Create link" disabled={busy || (usePw && pw.length < 8)} onPress={() => run(async () => setRec(await createShare(c.deps!, note, usePw ? pw : undefined)))} /></View>
        {usePw && busy && <Text style={[s.muted, { marginTop: 8 }]}>Working out the password key. This takes a few seconds.</Text>}</View>}
    {msg ? <Text accessibilityRole="alert" style={{ color: THEME.danger, marginTop: 10 }}>{msg}</Text> : null}
    {stop && <Confirm title="Turn off this link?" body="Anyone who has it will see an error instead of the note." action="Turn off" onCancel={() => setStop(false)} onDone={() => run(async () => { await stopShare(c.deps!, note.id); setRec(null); setStop(false); })} />}
  </Sheet>;
}

/** Comments on the whole note, with @mentions, resolve and delete. Stored in the note, so they sync with it. */
export function CommentsSheet({ c, note, onSaved, onClose }: { c: Ctx; note: Note; onSaved: (n: Note) => void; onClose: () => void }) {
  const [text, setText] = useState(''); const [cur, setCur] = useState(note); const list = commentsOf(cur); const [author, setAuthor] = useState('Me');
  useEffect(() => { void c.repo.getSetting<string>('authorName', '').then((a) => setAuthor(a || 'Me')); }, [c.repo]);
  const put = async (props: Note['properties'] | null) => { if (!props) return; const n = touch(cur, { properties: props }, c.device); await c.save(n); setCur(n); onSaved(n); };
  const add = async () => { const r = withComment(cur.properties, { by: author, text }); if (r) { await put(r.properties); setText(''); } };
  return <Sheet title="Comments" onClose={onClose}>
    {!list.length && <Text style={s.muted}>No comments yet. Mention someone with @name.</Text>}
    {list.map((k: Comment) => <View key={k.id} style={{ backgroundColor: THEME.card, borderRadius: 12, borderWidth: 1, borderColor: THEME.line, padding: 12, marginBottom: 8, opacity: k.resolved ? 0.6 : 1 }}>
      <Text style={s.muted}>{k.by} · {new Date(k.at).toLocaleString()}{k.resolved ? ' · resolved' : ''}</Text><Text style={{ color: THEME.ink, marginTop: 4 }}>{k.text}</Text>{mentionsIn(k.text).length > 0 && <Text style={{ color: THEME.accent, fontSize: 12 }}>Mentions: {mentionsIn(k.text).map((m) => `@${m}`).join(' ')}</Text>}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}><Btn small kind="quiet" label={k.resolved ? 'Reopen' : 'Resolve'} onPress={() => put(withCommentPatch(cur.properties, k.id, { resolved: !k.resolved }))} /><Btn small kind="danger" label="Delete" onPress={() => put(withCommentPatch(cur.properties, k.id, { deleted: true }))} /></View></View>)}
    <TextInput value={text} onChangeText={setText} multiline maxLength={MAX_COMMENT} placeholder="Write a comment" placeholderTextColor={THEME.muted} style={[s.input, { minHeight: 70 }]} accessibilityLabel="New comment" />
    <View style={{ marginTop: 8, alignItems: 'flex-start' }}><Btn label="Add comment" onPress={add} disabled={!text.trim()} /></View></Sheet>;
}

/** Shared notebooks: share one, invite people (view or edit), manage members, join with a link, and make class links for students. */
export function SpacesSheet({ c, onClose }: { c: Ctx; onClose: () => void }) {
  const [spaces, setSpaces] = useState<SpaceRow[] | null>(null); const [msg, setMsg] = useState(''); const [join, setJoin] = useState(''); const [open, setOpen] = useState<SpaceRow | null>(null);
  const load = async () => { if (!c.deps) return; try { setSpaces(await spacesList(c.deps)); } catch (e) { setMsg(err(e)); } };
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!c.deps) return <Sheet title="Shared notebooks" onClose={onClose}><Text style={s.muted}>{NEED}</Text></Sheet>;
  if (open) return <SpaceSheet c={c} space={open} onClose={() => { setOpen(null); void load(); }} />;
  const mine = c.notebooks.filter((b) => b.state === 'active' && !b.spaceId && !b.parentId);
  return <Sheet title="Shared notebooks" onClose={onClose}>
    {msg ? <Text accessibilityRole="alert" style={{ color: THEME.danger }}>{msg}</Text> : null}
    <H>Shared with you or by you</H>{spaces && !spaces.length && <Text style={s.muted}>None yet.</Text>}
    {spaces?.map((x) => <Row key={x.id} label={`${x.name}, ${x.role}, ${x.members} people`} onPress={() => setOpen(x)}><View style={{ flex: 1 }}><Text style={{ color: THEME.ink, fontSize: 17, fontWeight: '700' }}>{x.name}</Text><Text style={s.muted}>{x.role === 'owner' ? 'You own it' : x.role === 'edit' ? 'You can edit' : 'You can read'} · {x.members} people</Text></View></Row>)}
    <H>Share one of your notebooks</H>{!mine.length && <Text style={s.muted}>Top-level notebooks that are not shared appear here.</Text>}
    {mine.map((b) => <Row key={b.id} label={`Share ${b.name}`} onPress={async () => { try { setMsg('Sharing…'); await shareNotebook(c.deps!, b, c.notebooks, c.notes); await c.sync(); await c.reload(); await load(); setMsg(''); } catch (e) { setMsg(err(e)); } }}><Text style={{ color: THEME.ink, fontSize: 16 }}>{b.name}</Text></Row>)}
    <H>Join with an invitation</H><TextInput value={join} onChangeText={setJoin} autoCapitalize="none" placeholder="Paste the invitation link" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Invitation link" />
    <View style={{ marginTop: 8, alignItems: 'flex-start' }}><Btn label="Join" disabled={!join.trim()} onPress={async () => { try { const r = await joinSpace(c.deps!, join); setMsg(`Joined ${r.name} as ${r.role === 'edit' ? 'an editor' : 'a reader'}.`); setJoin(''); await c.sync(); await c.reload(); await load(); } catch (e) { setMsg(err(e)); } }} /></View>
  </Sheet>;
}

function SpaceSheet({ c, space, onClose }: { c: Ctx; space: SpaceRow; onClose: () => void }) {
  const [members, setMembers] = useState<MemberRow[]>([]); const [msg, setMsg] = useState(''); const [role, setRole] = useState<'view' | 'edit'>('view'); const [link, setLink] = useState(''); const [class_, setClass] = useState(''); const [links, setLinks] = useState<string[]>([]); const [confirm, setConfirm] = useState<null | 'leave' | 'stop'>(null);
  const owner = space.role === 'owner'; const load = async () => { try { setMembers(await spaceMembers(c.deps!, space.id)); } catch (e) { setMsg(err(e)); } };
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (f: () => Promise<void>) => { try { setMsg(''); await f(); } catch (e) { setMsg(err(e)); } };
  return <Sheet title={space.name} onClose={onClose}>
    <Text style={s.muted}>{owner ? 'You own this notebook.' : space.role === 'edit' ? 'You can edit it.' : 'You can read it.'} Changes sync to everyone in it.</Text>
    {msg ? <Text accessibilityRole="alert" style={{ color: THEME.danger, marginTop: 8 }}>{msg}</Text> : null}
    {owner && <View><H>Invite someone</H><View style={{ flexDirection: 'row', gap: 8 }}><Btn small kind={role === 'view' ? 'primary' : 'quiet'} label="Can read" onPress={() => setRole('view')} /><Btn small kind={role === 'edit' ? 'primary' : 'quiet'} label="Can edit" onPress={() => setRole('edit')} /></View>
      <View style={{ marginTop: 8, alignItems: 'flex-start' }}><Btn label="Make an invitation link" onPress={() => act(async () => { const t = await spaceInvite(c.deps!, space.id, role, 7, 1); const l = inviteLink(c.server || c.deps!.base || '', t); setLink(l); })} /></View>
      {link ? <View><Text selectable style={{ color: THEME.accent, marginTop: 8 }}>{link}</Text><Text style={s.muted}>One person, valid for 7 days.</Text><View style={{ marginTop: 6, alignItems: 'flex-start' }}><Btn small kind="quiet" label="Send the link" onPress={() => void Share.share({ message: link })} /></View></View> : null}
      <H>Class links (one per student, read-only)</H><TextInput value={class_} onChangeText={setClass} multiline placeholder={'One name per line'} placeholderTextColor={THEME.muted} style={[s.input, { minHeight: 80 }]} accessibilityLabel="Class list" />
      <View style={{ marginTop: 8, alignItems: 'flex-start' }}><Btn kind="quiet" label="Make a link for each" disabled={!classList(class_).length} onPress={() => act(async () => { const names = classList(class_); const toks = await spaceInviteMany(c.deps!, space.id, 'view', 14, names.length); setLinks(toks.map((t, i) => `${names[i]}: ${inviteLink(c.server || c.deps!.base || '', t)}`)); })} /></View>
      {links.length > 0 && <View><Text selectable style={{ color: THEME.ink, marginTop: 8 }}>{links.join('\n')}</Text><View style={{ marginTop: 6, alignItems: 'flex-start' }}><Btn small kind="quiet" label="Send all" onPress={() => void Share.share({ message: links.join('\n') })} /></View></View>}</View>}
    <H>People ({members.length})</H>{members.map((m) => <View key={m.user} style={{ marginBottom: 8 }}><Text style={{ color: THEME.ink }}>{m.email ?? 'A member'} · {m.role}</Text>
      {owner && m.role !== 'owner' && <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}><Btn small kind="quiet" label={m.role === 'edit' ? 'Make reader' : 'Make editor'} onPress={() => act(async () => { await spaceSetRole(c.deps!, space.id, m.user, m.role === 'edit' ? 'view' : 'edit'); await load(); })} /><Btn small kind="danger" label="Remove" onPress={() => act(async () => { await spaceRemove(c.deps!, space.id, m.user); await load(); })} /></View>}</View>)}
    <View style={{ marginTop: 14 }}>{owner ? <Btn kind="danger" label="Stop sharing" onPress={() => setConfirm('stop')} /> : <Btn kind="danger" label="Leave this notebook" onPress={() => setConfirm('leave')} />}</View>
    {confirm && <Confirm title={confirm === 'stop' ? 'Stop sharing for everyone?' : 'Leave this notebook?'} body={confirm === 'stop' ? 'Everyone loses access. You keep your notes.' : 'You keep your own copy of the notes.'} action={confirm === 'stop' ? 'Stop sharing' : 'Leave'} onCancel={() => setConfirm(null)} onDone={() => act(async () => { if (confirm === 'stop') await spaceDelete(c.deps!, space.id); else await spaceLeave(c.deps!, space.id); setConfirm(null); await c.sync(); await c.reload(); onClose(); })} />}
  </Sheet>;
}

/** Live co-editing helper: how many other people have this note open, and a prompt to refresh. Sync runs every few seconds while a shared note is open. */
export async function presenceFor(c: Ctx, note: Note): Promise<{ others: number; role: ReturnType<typeof roleForNote> }> {
  const nb = c.notebooks.find((b) => b.id === note.notebookId); const role = roleForNote(note, c.notebooks, []); if (!c.deps || !nb?.spaceId) return { others: 0, role };
  try { return { others: await spacePresence(c.deps, nb.spaceId, note.id), role }; } catch { return { others: 0, role }; }
}
