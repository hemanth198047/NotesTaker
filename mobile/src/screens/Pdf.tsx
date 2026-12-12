import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import type { ComponentType, Ref } from 'react';
import type { Ctx } from '../ctx';
import { THEME, IS_DARK } from '../theme';
import { Btn, s } from '../ui';
import { Modal, SafeAreaView } from 'react-native';
import type { FileMeta, PdfHighlight } from '../../../src/domain/files';
import { PDF_HTML } from '../pdfHtml';
import { bytesOfBlob, toBase64 } from '../blobs';
import { chunksOf } from '../pdfBridge';

const Web = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebView> }>;

/** Reads a PDF in the app and highlights passages (E12). The PDF is never changed; highlights are stored beside it and searched with the note. */
export function PdfSheet({ c, meta, onClose }: { c: Ctx; meta: FileMeta; onClose: () => void }) {
  const web = useRef<WebView>(null); const [msg, setMsg] = useState(''); const [count, setCount] = useState(meta.highlights?.length ?? 0); const latest = useRef(meta);
  const send = (m: unknown) => web.current?.injectJavaScript(`window.NC&&window.NC.receive(${JSON.stringify(JSON.stringify(m))});true;`);
  const onMessage = async (e: WebViewMessageEvent) => {
    let m: { t: string; [k: string]: unknown }; try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (m.t === 'ready') {
      try { const f = await c.repo.getFile(meta.id); if (!f) { setMsg('This PDF is no longer stored on this phone.'); return; }
        send({ t: 'init', theme: IS_DARK ? 'dark' : 'light', highlights: meta.highlights ?? [] }); const parts = chunksOf(toBase64(await bytesOfBlob(f.blob))); parts.forEach((data, i) => send({ t: 'chunk', i, n: parts.length, data }));
      } catch (err) { setMsg(err instanceof Error ? err.message : 'Could not open the PDF.'); }
    } else if (m.t === 'highlights') {
      const list = (m.list as PdfHighlight[]).slice(-500); latest.current = { ...latest.current, highlights: list }; setCount(list.length);
      { const f = await c.repo.getFile(meta.id); if (f) await c.repo.putFile({ ...f, highlights: list, version: (f.version ?? 0) + 1 }); } // searchable, see searchableText
    } else if (m.t === 'error') setMsg(String(m.message ?? 'This PDF could not be opened.'));
  };
  return <Modal animationType="slide" onRequestClose={onClose}><SafeAreaView style={s.root}>
    <View style={s.head}><Text style={s.title} accessibilityRole="header" numberOfLines={1}>{meta.name}</Text><Btn kind="quiet" label="Done" onPress={onClose} /></View>
    {msg ? <Text style={[s.muted, { padding: 16 }]} accessibilityLiveRegion="polite">{msg}</Text> : null}
    <Text style={[s.muted, { paddingHorizontal: 16 }]}>{count} highlight{count === 1 ? '' : 's'}. Press and hold a word to select, then tap Highlight selection.</Text>
    <Web ref={web} originWhitelist={['*']} source={{ html: PDF_HTML, baseUrl: 'about:blank' }} onMessage={onMessage} javaScriptEnabled domStorageEnabled={false} setSupportMultipleWindows={false} allowsLinkPreview={false}
      onShouldStartLoadWithRequest={(r) => r.url === 'about:blank' || r.url.startsWith('data:') || r.url.startsWith('blob:')} style={{ flex: 1, backgroundColor: THEME.bg }} accessibilityLabel="PDF reader" />
  </SafeAreaView></Modal>;
}
