import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import Storage from 'expo-sqlite/kv-store';
import { ACCENTS } from '../../../src/domain/accent';
import { BUILTIN, parseTheme } from '../../../src/domain/themeFile';
import { readChoice, type ThemeChoice } from '../themeMap';
import { THEME, THEME_KEY } from '../theme';
import { Btn, Row, Sheet, s } from '../ui';

const TEMPLATE = JSON.stringify({ marginaliaTheme: 1, name: 'My theme', light: { paper: '#FFFFFF', ink: '#1B1740', accent: '#5B35E8' }, dark: { paper: '#15102E', ink: '#F5F2FF', accent: '#B49CFF' } }, null, 2);

/** More > Colours and themes (J07): accent presets and a theme file, the same file as the web app's. Applies after the app is reopened. */
export function ThemeSheet({ onClose }: { onClose: () => void }) {
  const [choice, setChoice] = useState<ThemeChoice>(() => { try { return readChoice(Storage.getItemSync(THEME_KEY)) ?? {}; } catch { return {}; } });
  const [text, setText] = useState(''); const [msg, setMsg] = useState('');
  const save = (c: ThemeChoice) => { setChoice(c); try { Storage.setItemSync(THEME_KEY, JSON.stringify(c)); setMsg('Saved. Close and reopen the app to see it everywhere.'); } catch { setMsg('Could not save the colours on this phone.'); } };
  const importText = (src: string) => { const r = parseTheme(src, BUILTIN); if ('error' in r) { setMsg(r.error); return; } save({ ...choice, file: r.theme }); setMsg(`Theme “${r.theme.name}” saved. Close and reopen the app to see it everywhere.`); };
  const pickFile = async () => { try { const r = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', '*/*'], copyToCacheDirectory: true }); if (r.canceled) return; importText(await new File(r.assets[0].uri).text()); } catch { setMsg('Could not read that file.'); } };
  return <Sheet title="Colours and themes" onClose={onClose}>
    <Text style={[s.rowText, { marginTop: 4 }]}>Accent colour</Text>
    <Row label="Sunrise (default)" selected={choice.hue == null} onPress={() => save({ ...choice, hue: null })}><Text style={s.rowText}>Sunrise (default)</Text></Row>
    {ACCENTS.filter((a) => a.hue != null).map((a) => <Row key={a.id} label={a.label} selected={choice.hue === a.hue} onPress={() => save({ ...choice, hue: a.hue })}><Text style={s.rowText}>{a.label}</Text></Row>)}
    <Text style={[s.rowText, { marginTop: 14 }]}>Theme file</Text>
    <Text style={s.muted}>The same small JSON file as the web app. Any text and background pair that would be hard to read is refused. {choice.file ? `In use: ${choice.file.name}.` : ''}</Text>
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' }}><Btn label="Choose a theme file" onPress={() => void pickFile()} />{choice.file ? <Btn kind="quiet" label="Remove theme file" onPress={() => save({ ...choice, file: null })} /> : null}</View>
    <TextInput accessibilityLabel="Paste a theme file" value={text} onChangeText={setText} multiline placeholder={TEMPLATE} placeholderTextColor={THEME.muted} autoCapitalize="none" autoCorrect={false} style={{ minHeight: 120, borderWidth: 1, borderColor: THEME.line, borderRadius: 10, padding: 10, marginTop: 10, color: THEME.ink, fontFamily: 'monospace' }} />
    <View style={{ marginTop: 8, alignItems: 'flex-start' }}><Btn label="Use pasted theme" onPress={() => importText(text)} disabled={!text.trim()} /></View>
    {msg ? <Text accessibilityLiveRegion="polite" style={[s.muted, { marginTop: 10 }]}>{msg}</Text> : null}
    <Text style={[s.muted, { marginTop: 10 }]}>The writing page inside notes keeps its own colours for now.</Text>
  </Sheet>;
}
