import { forwardRef, type ComponentType, type Ref, useCallback, useImperativeHandle, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
// the package's class typing does not line up with React 19's JSX typing; this gives it back its real prop types
const Web = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebView> }>;
import { EDITOR_HTML } from './editorHtml';
import { THEME, IS_DARK } from './theme';
import type { PMNode } from '../../src/domain/types';

export interface EditorHandle { setMeta(propDefs: unknown[], notebooks: unknown[]): void; files(f: Record<string, unknown>): void; reading(r: { font: string; size: number; width: number }): void; cmd(name: string, arg?: unknown): void; setNotes(notes: Record<string, unknown>): void; file(id: string, url: string): void }
interface Props {
  doc: PMNode; editable: boolean; notes: Record<string, unknown>; propDefs?: unknown[]; notebooks?: unknown[]; fileMeta?: Record<string, unknown>;
  onDoc(doc: PMNode, text: string, words: number): void; onOpenNote(id: string): void; onNeedFile?(id: string): void;
  onFind?(count: number, index: number): void; onFootnotes?(list: { pos: number; text: string }[]): void; onSelection?(text: string): void; onCursor?(start: boolean): void; reading?: { font: string; size: number; width: number }; hideBar?: boolean;
}
const TOOLS: { name: string; label: string; glyph: string; mark?: string }[] = [
  { name: 'undo', label: 'Undo', glyph: '↶' }, { name: 'redo', label: 'Redo', glyph: '↷' },
  { name: 'bold', label: 'Bold', glyph: 'B', mark: 'bold' }, { name: 'italic', label: 'Italic', glyph: 'I', mark: 'italic' }, { name: 'strike', label: 'Strikethrough', glyph: 'S', mark: 'strike' },
  { name: 'highlight', label: 'Highlight', glyph: 'H', mark: 'highlight' }, { name: 'code', label: 'Inline code', glyph: '</>', mark: 'code' },
  { name: 'heading1', label: 'Heading 1', glyph: 'H1', mark: 'heading1' }, { name: 'heading2', label: 'Heading 2', glyph: 'H2', mark: 'heading2' }, { name: 'heading3', label: 'Heading 3', glyph: 'H3', mark: 'heading3' },
  { name: 'bulletList', label: 'Bulleted list', glyph: '•', mark: 'bulletList' }, { name: 'orderedList', label: 'Numbered list', glyph: '1.', mark: 'orderedList' }, { name: 'taskList', label: 'Checklist', glyph: '☑', mark: 'taskList' },
  { name: 'outdent', label: 'Outdent', glyph: '⇤' }, { name: 'indent', label: 'Indent', glyph: '⇥' },
  { name: 'blockquote', label: 'Quote', glyph: '❝', mark: 'blockquote' }, { name: 'codeBlock', label: 'Code block', glyph: '{ }', mark: 'codeBlock' },
  { name: 'table', label: 'Insert table', glyph: '▦' }, { name: 'rule', label: 'Divider', glyph: '—' },
];

/** The rich editor: the web app's own editor inside a native view, with a native formatting bar. The note format is identical to the web. */
export const EditorView = forwardRef<EditorHandle, Props>(function EditorView({ doc, editable, notes, propDefs, notebooks, fileMeta, onDoc, onOpenNote, onNeedFile, onFind, onFootnotes, onSelection, onCursor, reading, hideBar }, ref) {
  const web = useRef<WebView>(null); const [ready, setReady] = useState(false);
  const [active, setActive] = useState<Record<string, boolean>>({}); const [can, setCan] = useState({ undo: false, redo: false });
  const send = useCallback((m: object) => { web.current?.injectJavaScript(`window.NC && window.NC.receive(${JSON.stringify(JSON.stringify(m))}); true;`); }, []);
  useImperativeHandle(ref, () => ({ files: (f) => send({ t: 'files', files: f }), reading: (r) => send({ t: 'reading', reading: r }), cmd: (name, arg) => send({ t: 'cmd', cmd: { name, arg } }), setNotes: (n) => send({ t: 'notes', notes: n }), setMeta: (propDefs, notebooks) => send({ t: 'meta', propDefs, notebooks }), file: (id, url) => send({ t: 'file', id, url }) }), [send]);
  const onMessage = (e: WebViewMessageEvent) => {
    let m: { t: string; [k: string]: unknown }; try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (m.t === 'ready') { setReady(true); send({ t: 'init', doc, theme: IS_DARK ? 'dark' : 'light', editable, notes, files: fileMeta ?? {}, propDefs: propDefs ?? [], notebooks: notebooks ?? [] }); if (reading) send({ t: 'reading', reading }); }
    else if (m.t === 'find') onFind?.(Number(m.count), Number(m.index)); else if (m.t === 'footnotes') onFootnotes?.(m.list as { pos: number; text: string }[]); else if (m.t === 'cursor') onCursor?.(!!m.start); else if (m.t === 'selection') onSelection?.(String(m.text ?? ''));
    else if (m.t === 'doc') onDoc(m.doc as PMNode, String(m.text ?? ''), Number(m.words ?? 0));
    else if (m.t === 'state') { setActive((m.active as Record<string, boolean>) ?? {}); setCan({ undo: !!(m as { canUndo?: boolean }).canUndo, redo: !!(m as { canRedo?: boolean }).canRedo }); }
    else if (m.t === 'open-note') onOpenNote(String(m.id)); else if (m.t === 'need-file') onNeedFile?.(String(m.id));
  };
  return <View style={{ flex: 1 }}>
    <Web ref={web} originWhitelist={['*']} source={{ html: EDITOR_HTML, baseUrl: 'about:blank' }} onMessage={onMessage} javaScriptEnabled domStorageEnabled={false}
      hideKeyboardAccessoryView keyboardDisplayRequiresUserAction={false} setSupportMultipleWindows={false} allowsLinkPreview={false} automaticallyAdjustContentInsets={false}
      onShouldStartLoadWithRequest={(r) => r.url === 'about:blank' || r.url.startsWith('data:')} style={{ flex: 1, backgroundColor: 'transparent' }} accessibilityLabel="Note body editor" />
    {editable && ready && !hideBar && <View style={s.bar} accessibilityRole="toolbar"><ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 8, gap: 6, alignItems: 'center' }}>
      {TOOLS.map((t) => { const on = !!(t.mark && active[t.mark]); const off = (t.name === 'undo' && !can.undo) || (t.name === 'redo' && !can.redo);
        return <Pressable key={t.name} accessibilityRole="button" accessibilityLabel={t.label} accessibilityState={{ selected: on, disabled: off }} disabled={off} onPress={() => send({ t: 'cmd', cmd: { name: t.name } })} style={[s.tool, on && s.toolOn, off && { opacity: 0.35 }]}>
          <Text style={[s.glyph, on && { color: THEME.onAccent }, t.name === 'bold' && { fontWeight: '900' }, t.name === 'italic' && { fontStyle: 'italic' }, t.name === 'strike' && { textDecorationLine: 'line-through' }]}>{t.glyph}</Text></Pressable>; })}
    </ScrollView></View>}
  </View>;
});
const s = StyleSheet.create({
  bar: { borderTopWidth: 1, borderTopColor: THEME.line, backgroundColor: THEME.card, paddingVertical: 6 },
  tool: { minWidth: 44, minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, borderWidth: 1, borderColor: THEME.line }, toolOn: { backgroundColor: THEME.accent, borderColor: THEME.accent },
  glyph: { color: THEME.ink, fontSize: 16, fontWeight: '600' },
});
