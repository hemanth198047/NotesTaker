import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import type { Ctx } from '../ctx';
import { THEME } from '../theme';
import { Btn, Row, Sheet, s } from '../ui';
import type { Note, PMNode } from '../../../src/domain/types';
import { blocksOf, candidates, embedFor, embedNode } from '../blocks';

/** Pick another note, then one of its blocks, and show it here. */
export function BlockSheet({ c, hostId, insert, onClose }: { c: Ctx; hostId: string; insert: (n: PMNode) => void; onClose: () => void }) {
  const [q, setQ] = useState(''); const [src, setSrc] = useState<ReturnType<typeof blocksOf> | null>(null); const [msg, setMsg] = useState('');
  if (src) return <Sheet title={src.note.title || 'Untitled'} onClose={() => setSrc(null)}>
    {src.blocks.length === 0 ? <Text style={s.muted}>This note has no text blocks to show.</Text> : src.blocks.map((b) => <Row key={b.id} label={`${b.type}: ${b.text}`} onPress={async () => {
      const a = embedFor(src.note, b); if (!a) { setMsg('That block cannot be shown.'); return; }
      if (src.added) await c.save(src.note); insert(embedNode(a)); onClose();
    }}><View style={{ flex: 1 }}><Text style={s.muted}>{b.type === 'heading' ? 'Heading' : b.type === 'listItem' ? 'List item' : b.type === 'taskItem' ? 'Task' : 'Paragraph'}</Text><Text style={s.rowText} numberOfLines={2}>{b.text}</Text></View></Row>)}
    {msg ? <Text style={{ color: THEME.danger, marginTop: 8 }}>{msg}</Text> : null}
    <View style={{ marginTop: 10, alignItems: 'flex-start' }}><Btn kind="quiet" label="Back" onPress={() => setSrc(null)} /></View>
  </Sheet>;
  return <Sheet title="Show a block from another note" onClose={onClose}>
    <Text style={s.muted}>The block stays up to date when the other note changes.</Text>
    <TextInput value={q} onChangeText={setQ} placeholder="Find a note" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Find a note" />
    {candidates(c.notes, hostId, q).map((n: Note) => <Row key={n.id} label={n.title || 'Untitled'} onPress={() => setSrc(blocksOf(n))}><Text style={s.rowText} numberOfLines={1}>{n.title || 'Untitled'}</Text></Row>)}
  </Sheet>;
}

/** A list of other notes to put beside the one being edited. */
export function BesidePicker({ notes, hostId, onPick }: { notes: Note[]; hostId: string; onPick: (id: string) => void }) {
  const [q, setQ] = useState('');
  return <View><TextInput value={q} onChangeText={setQ} placeholder="Find a note" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Find a note" />
    {candidates(notes, hostId, q).map((n) => <Row key={n.id} label={n.title || 'Untitled'} onPress={() => onPick(n.id)}><Text style={s.rowText} numberOfLines={1}>{n.title || 'Untitled'}</Text></Row>)}</View>;
}
