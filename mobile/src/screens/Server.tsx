import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import type { Ctx } from '../ctx';
import { Btn, H, Sheet, s } from '../ui';

/** Where notes sync to (F07). Like the web app, sync storage is a Notecary server you run yourself; this shows which one, checks it, and lets you switch or go local-only. */
export function ServerSheet({ c, signOut, onClose }: { c: Ctx; signOut: () => void; onClose: () => void }) {
  const [info, setInfo] = useState<string>('Checking…'); const [ok, setOk] = useState<boolean | null>(null);
  const check = async () => {
    setInfo('Checking…'); setOk(null);
    if (!c.server) { setInfo('Not connected. Your notes are only on this phone.'); return; }
    try { const r = await c.deps!.fetch(`${c.server}/api/health`); const j = (await r.json().catch(() => ({}))) as { ok?: boolean; version?: string }; setOk(r.ok); setInfo(r.ok ? `Reachable${j.version ? `, version ${j.version}` : ''}.` : `The server answered with an error (${r.status}).`); }
    catch { setOk(false); setInfo('Cannot reach it. Check the address, that the server is running, and that this phone is on the same network or the server is on the internet.'); }
  };
  useEffect(() => { void check(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <Sheet title="Sync server" onClose={onClose}>
    <H>Address</H><Text style={s.text} selectable>{c.server || 'None (this phone only)'}</Text>
    <Text accessibilityLiveRegion="polite" style={[s.muted, { marginTop: 8 }]}>{info}</Text>
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>{c.server ? <Btn kind="quiet" label="Check again" onPress={() => void check()} /> : null}<Btn kind={c.server ? 'danger' : 'primary'} label={c.server ? 'Sign out and use another server' : 'Connect to a server'} onPress={() => { onClose(); signOut(); }} /></View>
    <Text style={[s.muted, { marginTop: 14 }]}>Notes are stored in a small server you run (the one that comes with Notecary, on your own computer or a host you choose). Other sync targets such as Postgres, WebDAV or a cloud drive are not offered, same as the web app. Signing out keeps your notes on this phone.</Text>
    {ok === false && <Text style={[s.muted, { marginTop: 8 }]}>Until it is reachable, you can keep working; changes sync later.</Text>}
  </Sheet>;
}
