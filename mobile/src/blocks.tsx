import { Text, View, TextInput, StyleSheet } from 'react-native';
import type { PMNode } from '../../src/domain/types';
import { THEME } from './theme';

/** A block we can edit as plain text: a paragraph or heading whose children are bare text (no bold, links, maths...). */
export const plainBlock = (n: PMNode) => (n.type === 'paragraph' || n.type === 'heading') && (n.content ?? []).every((c) => c.type === 'text' && !(c.marks && c.marks.length));
export const blockText = (n: PMNode) => (n.content ?? []).map((c) => c.text ?? '').join('');
export const withText = (n: PMNode, text: string): PMNode => ({ ...n, content: text ? [{ type: 'text', text }] : [] });

function inline(n: PMNode, key: string | number) {
  const marks = (n.marks ?? []).map((m) => m.type);
  return <Text key={key} style={[marks.includes('bold') && { fontWeight: '700' }, marks.includes('italic') && { fontStyle: 'italic' }, marks.includes('code') && { fontFamily: 'monospace' }, marks.includes('strike') && { textDecorationLine: 'line-through' }, marks.includes('link') && { color: THEME.accent, textDecorationLine: 'underline' }]}>{n.type === 'hardBreak' ? '\n' : (n.text ?? '')}</Text>;
}
const runs = (n: PMNode) => (n.content ?? []).map((c, i) => inline(c, i));

/** Reads a note body. Blocks the phone cannot draw yet are shown as a labelled placeholder and are never changed or dropped. */
export function Block({ n, depth = 0, edit }: { n: PMNode; depth?: number; edit?: { value: string; onChange: (t: string) => void } }) {
  const pad = { marginLeft: depth * 16 };
  switch (n.type) {
    case 'paragraph': case 'heading': {
      const lvl = n.type === 'heading' ? Number(n.attrs?.level ?? 2) : 0;
      const style = [s.p, lvl === 1 && s.h1, lvl === 2 && s.h2, lvl >= 3 && s.h3, pad];
      if (edit) return <TextInput multiline value={edit.value} onChangeText={edit.onChange} style={style} placeholderTextColor={THEME.muted} accessibilityLabel={lvl ? `Heading ${lvl}` : 'Paragraph'} />;
      return <Text style={style} selectable>{runs(n)}</Text>;
    }
    case 'bulletList': case 'orderedList': case 'taskList':
      return <View style={pad}>{(n.content ?? []).map((li, i) => (
        <View key={i} style={s.li}><Text style={s.bullet}>{n.type === 'orderedList' ? `${i + 1}.` : n.type === 'taskList' ? (li.attrs?.checked ? '☑' : '☐') : '•'}</Text>
          <View style={{ flex: 1 }}>{(li.content ?? []).map((c, j) => <Block key={j} n={c} depth={0} />)}</View></View>))}</View>;
    case 'blockquote': return <View style={[s.quote, pad]}>{(n.content ?? []).map((c, i) => <Block key={i} n={c} />)}</View>;
    case 'codeBlock': return <Text style={[s.code, pad]} selectable>{(n.content ?? []).map((c) => c.text ?? '').join('')}</Text>;
    case 'horizontalRule': return <View style={s.hr} />;
    default: return <View style={[s.todo, pad]}><Text style={s.todoText}>{`(${n.type} block: shown on the web app; kept unchanged)`}</Text></View>;
  }
}
const s = StyleSheet.create({
  p: { fontSize: 16, lineHeight: 24, color: THEME.ink, paddingVertical: 4 }, h1: { fontSize: 26, fontWeight: '700', lineHeight: 34 }, h2: { fontSize: 21, fontWeight: '700', lineHeight: 30 }, h3: { fontSize: 18, fontWeight: '600' },
  li: { flexDirection: 'row', gap: 8, paddingVertical: 2 }, bullet: { width: 22, fontSize: 16, color: THEME.ink }, quote: { borderLeftWidth: 3, borderLeftColor: THEME.accent, paddingLeft: 12, marginVertical: 4 },
  code: { fontFamily: 'monospace', backgroundColor: THEME.soft, padding: 10, borderRadius: 8, color: THEME.ink }, hr: { height: 1, backgroundColor: THEME.line, marginVertical: 12 },
  todo: { backgroundColor: THEME.soft, borderRadius: 8, padding: 10, marginVertical: 4 }, todoText: { color: THEME.muted, fontSize: 13 },
});
