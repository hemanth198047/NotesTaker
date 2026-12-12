import { useEffect, useState } from 'react';
import { Linking, Share, Text, TextInput, View } from 'react-native';
import type { Ctx } from '../ctx';
import { THEME } from '../theme';
import { Btn, H, Row, Sheet, s } from '../ui';
import type { Note } from '../../../src/domain/types';
import { aliasCall, feedCall, hookCreate, hookDelete, hookList, tokenCreate, tokenDelete, tokenList, type AliasState, type FeedState, type HookRow, type TokenRow } from '../../../src/sync/engine';
import { buildIcs } from '../../../src/domain/ics';
import { presetTimes, reminderOf, upcomingReminders, withReminder } from '../../../src/domain/reminders';
import { displayTitle } from '../../../src/domain/notes';
import * as reminders from '../reminders';
import { shareFile } from './Transfer';
import * as Location from 'expo-location';
import { placeOf, withPlace, RADII } from '../geo';
import { syncGeofences } from '../geofence';

const err = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
const fmt = (t: number) => new Date(t).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Connections that need a signed-in server: email-to-note (J02), calendar feed (J09), access tokens and webhooks (J06). */
export function ConnectionsSheet({ c, onClose }: { c: Ctx; onClose: () => void }) {
  const [alias, setAlias] = useState<AliasState | null>(null); const [feed, setFeed] = useState<FeedState | null>(null); const [tokens, setTokens] = useState<TokenRow[]>([]); const [hooks, setHooks] = useState<HookRow[]>([]);
  const [msg, setMsg] = useState(''); const [allow, setAllow] = useState(''); const [name, setName] = useState(''); const [url, setUrl] = useState(''); const [secret, setSecret] = useState('');
  const d = c.deps;
  const load = async () => { if (!d) return; try { const [a, f, t, h] = await Promise.all([aliasCall(d, 'get'), feedCall(d, 'get'), tokenList(d), hookList(d)]); setAlias(a); setFeed(f); setTokens(t); setHooks(h); } catch (e) { setMsg(err(e)); } };
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return <Sheet title="Connections" onClose={onClose}><Text style={s.muted}>Sign in to sync first. Email-to-note, the calendar feed, access tokens and webhooks all live on your sync server.</Text></Sheet>;
  const run = (fn: () => Promise<unknown>, ok = '') => async () => { try { await fn(); await load(); setMsg(ok); } catch (e) { setMsg(err(e)); } };
  const pushFeed = async () => { const { text, events } = buildIcs(c.notes, c.notebooks); await feedCall(d, 'put', { text }); return events; };
  const feedUrl = feed?.on && feed.token ? `${c.server}/api/calendar/feed/${feed.token}.ics` : '';
  return <Sheet title="Connections" onClose={onClose}>
    <H>Email to note</H>
    {alias?.on ? <>
      <Text style={s.text} selectable>{alias.address ?? alias.alias}</Text><Text style={s.muted}>Mail from allowed senders becomes a note in your Inbox.{alias.encrypted ? ' Your account is end-to-end encrypted, so the server can\'t store a readable note and mail is refused.' : ''}</Text>
      <TextInput value={allow} onChangeText={setAllow} placeholder="Allowed sender, e.g. me@school.edu" placeholderTextColor={THEME.muted} autoCapitalize="none" keyboardType="email-address" style={s.input} accessibilityLabel="Allowed sender" />
      <Text style={s.muted}>{alias.allow.length ? `Allowed: ${alias.allow.join(', ')}` : 'No senders allowed yet, so nothing gets through.'}</Text>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 8 }}><Btn label="Allow sender" disabled={!allow.includes('@')} onPress={run(async () => { await aliasCall(d, 'allow', { list: [...new Set([...alias.allow, allow.trim().toLowerCase()])] }); setAllow(''); }, 'Saved.')} /><Btn kind="quiet" label="New address" onPress={run(() => aliasCall(d, 'new'), 'New address made. The old one stops working.')} /><Btn kind="quiet" label="Turn off" onPress={run(() => aliasCall(d, 'off'), 'Turned off.')} /></View></>
      : <><Text style={s.muted}>{alias && !alias.domain ? 'This server has no mail domain set up, so email-to-note is not available.' : 'Get a private address. Mail you send to it becomes a note.'}</Text>{alias?.domain && <View style={{ marginTop: 8, alignItems: 'flex-start' }}><Btn label="Make my address" onPress={run(() => aliasCall(d, 'new'))} /></View>}</>}
    <H>Calendar feed</H>
    <Text style={s.muted}>A private web address that Google Calendar, Apple Calendar or Outlook can subscribe to. It lists note dates, due tasks, exams and reminders. It is updated when you press the button below.</Text>
    {feedUrl ? <><Text style={s.text} selectable>{feedUrl}</Text><View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
      <Btn label="Share address" onPress={() => void Share.share({ message: feedUrl })} /><Btn kind="quiet" label="Update now" onPress={run(async () => { const n = await pushFeed(); setMsg(`Calendar updated with ${n} event${n === 1 ? '' : 's'}.`); })} /><Btn kind="quiet" label="Turn off" onPress={run(() => feedCall(d, 'off'), 'Turned off. The address no longer works.')} /></View></>
      : <View style={{ marginTop: 8, alignItems: 'flex-start' }}><Btn label="Turn on" onPress={run(async () => { await feedCall(d, 'new'); await pushFeed(); }, 'Feed is on.')} /></View>}
    <View style={{ marginTop: 8, alignItems: 'flex-start' }}><Btn kind="quiet" label="Save a calendar file (.ics) instead" onPress={async () => { try { setMsg(await shareFile('notecary.ics', buildIcs(c.notes, c.notebooks).text, 'text/calendar') || ''); } catch (e) { setMsg(err(e)); } }} /></View>
    <H>Access tokens</H>
    <Text style={s.muted}>For scripts and other apps. A token is shown once, so copy it when it appears.</Text>
    {tokens.map((t) => <Row key={t.id} label={`Token ${t.name}, ${t.scope}. Press to delete.`} onPress={run(() => tokenDelete(d, t.id), 'Token deleted.')}><View style={{ flex: 1 }}><Text style={s.rowText}>{t.name}</Text><Text style={s.muted}>{t.scope} · {t.lastUsed ? `used ${fmt(t.lastUsed)}` : 'never used'} · tap to delete</Text></View></Row>)}
    <TextInput value={name} onChangeText={setName} placeholder="Token name" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Token name" />
    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>{(['inbox', 'read', 'write'] as const).map((sc) => <Btn key={sc} kind="quiet" small label={`Make ${sc}`} disabled={!name.trim()} onPress={run(async () => { const r = await tokenCreate(d, name.trim(), sc); setSecret(r.token); setName(''); })} />)}</View>
    {secret ? <><Text style={[s.text, { marginTop: 8 }]} selectable>{secret}</Text><View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}><Btn small label="Copy or share" onPress={() => void Share.share({ message: secret })} /><Btn small kind="quiet" label="Hide" onPress={() => setSecret('')} /></View></> : null}
    <H>Webhooks</H>
    <Text style={s.muted}>Your server tells this web address when a note changes.</Text>
    {hooks.map((h) => <Row key={h.id} label={`Webhook ${h.url}. Press to delete.`} onPress={run(() => hookDelete(d, h.id), 'Webhook deleted.')}><View style={{ flex: 1 }}><Text style={s.rowText} numberOfLines={1}>{h.url}</Text><Text style={s.muted}>{h.lastStatus ? `last reply ${h.lastStatus}` : 'not called yet'}{h.failures ? ` · ${h.failures} failures` : ''} · tap to delete</Text></View></Row>)}
    <TextInput value={url} onChangeText={setUrl} placeholder="https://example.com/hook" placeholderTextColor={THEME.muted} autoCapitalize="none" keyboardType="url" style={s.input} accessibilityLabel="Webhook address" />
    <View style={{ marginTop: 8, alignItems: 'flex-start' }}><Btn label="Add webhook" disabled={!/^https:\/\//.test(url.trim())} onPress={run(async () => { const r = await hookCreate(d, url.trim()); setSecret(r.secret); setUrl(''); }, 'Added. Copy the signing secret now; it is shown once.')} /></View>
    {msg ? <Text accessibilityLiveRegion="polite" style={[s.muted, { marginTop: 10 }]}>{msg}</Text> : null}
    <Text style={[s.muted, { marginTop: 10 }]} onPress={() => void Linking.openURL(`${c.server}/api`)}>API address: {c.server}/api</Text>
  </Sheet>;
}

/** Set, change or clear a reminder on a note, and see the upcoming ones (G04). */
export function RemindSheet({ c, note, onClose }: { c: Ctx; note: Note | null; onClose: () => void }) {
  const [msg, setMsg] = useState(''); const now = Date.now(); const cur = note ? reminderOf(note) : null; const up = upcomingReminders(c.notes);
  const set = async (n: Note, at: number | null) => {
    await c.save({ ...n, properties: withReminder(n, at), updatedAt: Date.now() }); const fresh = c.notes.map((x) => x.id === n.id ? { ...x, properties: withReminder(x, at) } : x);
    const count = await reminders.syncReminders(fresh); setMsg(at === null ? 'Reminder removed.' : count ? `Reminder set for ${fmt(at)}.` : 'Saved, but this phone is not allowing notifications. Turn them on in Settings.');
  };
  const [radius, setRadius] = useState<number>(200); const [pname, setPname] = useState('');
  const place = note ? placeOf(note) : null;
  const setPlace = async (n: Note, p: { lat: number; lng: number; r: number; name: string } | null) => {
    await c.save({ ...n, properties: withPlace(n, p), updatedAt: Date.now() });
    const fresh = c.notes.map((x) => (x.id === n.id ? { ...x, state: 'active' as const, properties: withPlace(x, p) } : x));
    const r = await syncGeofences(fresh, true).catch(() => 'unavailable' as const);
    setMsg(p === null ? 'Place reminder removed.' : r === 'ok' ? `You'll get a reminder when you arrive${p.name ? ` at ${p.name}` : ''}.` : r === 'denied-background' ? 'Saved, but it only works with location allowed "all the time". Change that in Settings.' : r === 'denied-foreground' ? 'Saved, but location is not allowed for Notecary.' : 'Saved, but this phone or build cannot watch places in the background.');
  };
  const here = async (n: Note) => {
    try { const fg = await Location.requestForegroundPermissionsAsync(); if (!fg.granted) { setMsg('Location is not allowed for Notecary.'); return; }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }); await setPlace(n, { lat: pos.coords.latitude, lng: pos.coords.longitude, r: radius, name: pname.trim() });
    } catch (e) { setMsg(err(e)); }
  };
  return <Sheet title={note ? 'Remind me' : 'Reminders'} onClose={onClose}>
    {note && <>
      <Text style={s.muted}>{cur && !cur.done ? `Set for ${fmt(cur.at)}.` : 'No reminder on this note.'} The phone rings even when the app is closed.</Text>
      {presetTimes(now).map((p) => <Row key={p.label} label={`${p.label}, ${fmt(p.at)}`} onPress={() => void set(note, p.at)}><View style={{ flex: 1 }}><Text style={s.rowText}>{p.label}</Text><Text style={s.muted}>{fmt(p.at)}</Text></View></Row>)}
      {cur && <View style={{ marginTop: 8, alignItems: 'flex-start' }}><Btn kind="danger" label="Remove reminder" onPress={() => void set(note, null)} /></View>}</>}
    {note && <><H>When I arrive somewhere</H>
      <Text style={s.muted}>{place ? `Set for ${place.name || 'a place'} (${place.r} m around ${place.lat.toFixed(4)}, ${place.lng.toFixed(4)}).` : 'Stand where you want the reminder, then tap the button. Needs location allowed all the time; it stays on this phone.'}</Text>
      <TextInput value={pname} onChangeText={setPname} placeholder="Name of the place (optional)" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Name of the place" />
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>{RADII.map((r) => <Btn key={r} small kind={radius === r ? 'primary' : 'quiet'} label={r >= 1000 ? `${r / 1000} km` : `${r} m`} onPress={() => setRadius(r)} />)}</View>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' }}><Btn label="Use where I am now" onPress={() => void here(note)} />{place && <Btn kind="danger" label="Remove place" onPress={() => void setPlace(note, null)} />}</View></>}
    <H>Coming up</H>
    {up.length === 0 ? <Text style={s.muted}>Nothing scheduled.</Text> : up.slice(0, 20).map((n) => <Row key={n.id} label={`${displayTitle(n)}, ${fmt(reminderOf(n)!.at)}`} onPress={() => c.open(n.id)}><View style={{ flex: 1 }}><Text style={s.rowText} numberOfLines={1}>{n.lock ? 'A locked note' : displayTitle(n) || 'Untitled'}</Text><Text style={s.muted}>{fmt(reminderOf(n)!.at)}</Text></View></Row>)}
    {msg ? <Text accessibilityLiveRegion="polite" style={[s.muted, { marginTop: 10 }]}>{msg}</Text> : null}
  </Sheet>;
}
