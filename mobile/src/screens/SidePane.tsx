import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import type { Note, PMNode } from '../../../src/domain/types';
import type { Repo } from '../../../src/data/repo';
import { EditorView } from '../EditorView';
import { touch, withDoc } from '../library';
import { THEME } from '../theme';
import { Btn as Button } from '../ui';

/** The second note in the side-by-side view (A12). It is editable and saves itself, a second after you stop typing, like the main note. */
export function SidePane({ repo, device, note, known, defs, notebooks, onSwap, onClose, onOpen, onSaved }: {
  repo: Repo; device: string; note: Note; known: any; defs: any; notebooks: any; onSwap: () => void; onClose: () => void; onOpen: (id: string) => void; onSaved: (n: Note) => void;
}) {
  const doc = useRef<PMNode | null>(null); const cur = useRef(note); const [state, setState] = useState(''); const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = useCallback(async () => {
    if (!doc.current) return; try { const next = touch(withDoc(cur.current, doc.current, device, cur.current.title), {}, device); await repo.putNote(next); cur.current = next; doc.current = null; setState('Saved'); onSaved(next); } catch (e) { setState(e instanceof Error ? e.message : 'Could not save'); }
  }, [repo, device, onSaved]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); void flush(); }, [flush]);
  const editable = note.state !== 'trashed';
  return <View style={{ flex: 1, borderLeftWidth: 1, borderColor: THEME.line, paddingHorizontal: 12 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 }}>
      <Text style={{ color: THEME.ink, fontWeight: '700', flex: 1 }} numberOfLines={1}>{note.title || 'Untitled'}</Text>
      <Button kind="quiet" label="Swap" onPress={() => { void flush().then(onSwap); }} /><Button kind="quiet" label="Close" onPress={() => { void flush().then(onClose); }} />
    </View>
    <EditorView key={note.id} doc={note.doc} editable={editable} notes={known} propDefs={defs} notebooks={notebooks} hideBar
      onDoc={(d) => { doc.current = d; setState('Saving…'); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => { void flush(); }, 900); }} onOpenNote={onOpen} />
    <Text accessibilityLiveRegion="polite" style={{ color: THEME.muted, fontSize: 12, paddingVertical: 2 }}>{state}</Text>
  </View>;
}
