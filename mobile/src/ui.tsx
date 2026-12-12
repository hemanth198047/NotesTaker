import { useState, type ReactNode } from 'react';
import { Modal, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { t } from './locale';
import { THEME } from './theme';

export function Btn({ label, onPress, kind = 'primary', disabled, small }: { label: string; onPress: () => void; kind?: 'primary' | 'quiet' | 'danger'; disabled?: boolean; small?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={t(label)} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.btn, small && { minHeight: 36, paddingHorizontal: 10 }, kind === 'primary' && s.btnPrimary, kind === 'danger' && { borderColor: THEME.danger }, pressed && { opacity: 0.7 }, disabled && { opacity: 0.4 }]}>
    <Text style={[s.btnText, kind === 'primary' && { color: THEME.onAccent }, kind === 'danger' && { color: THEME.danger }]}>{t(label)}</Text></Pressable>;
}
/** A full-screen sheet with a title and a Done button. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return <Modal animationType="slide" onRequestClose={onClose}><SafeAreaView style={[s.root]}>
    <View style={s.head}><Text style={s.title} accessibilityRole="header">{t(title)}</Text><Btn kind="quiet" label="Done" onPress={onClose} /></View>
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">{children}</ScrollView></SafeAreaView></Modal>;
}
export const H = ({ children }: { children: ReactNode }) => <Text style={s.h} accessibilityRole="header">{children}</Text>;
export const Row = ({ children, onPress, label, selected }: { children: ReactNode; onPress?: () => void; label: string; selected?: boolean }) =>
  <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: !!selected }} onPress={onPress} style={[s.row, selected && { backgroundColor: THEME.soft }]}>{children}</Pressable>;

/** Asks for one line of text (the phone has no cross-platform prompt box). */
export function Ask({ title, initial = '', placeholder, action, onDone, onCancel }: { title: string; initial?: string; placeholder?: string; action: string; onDone: (v: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(initial);
  return <Modal transparent animationType="fade" onRequestClose={onCancel}><View style={s.scrim}><View style={s.dialog} accessibilityViewIsModal>
    <Text style={s.title} accessibilityRole="header">{title}</Text>
    <TextInput autoFocus value={v} onChangeText={setV} placeholder={placeholder} placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel={title} onSubmitEditing={() => v.trim() && onDone(v.trim())} returnKeyType="done" />
    <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'flex-end', marginTop: 14 }}><Btn kind="quiet" label="Cancel" onPress={onCancel} /><Btn label={action} disabled={!v.trim()} onPress={() => onDone(v.trim())} /></View>
  </View></View></Modal>;
}
export function Confirm({ title, body, action, onDone, onCancel }: { title: string; body: string; action: string; onDone: () => void; onCancel: () => void }) {
  return <Modal transparent animationType="fade" onRequestClose={onCancel}><View style={s.scrim}><View style={s.dialog} accessibilityViewIsModal>
    <Text style={s.title} accessibilityRole="header">{title}</Text><Text style={[s.muted, { marginTop: 8 }]}>{body}</Text>
    <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'flex-end', marginTop: 14 }}><Btn kind="quiet" label="Cancel" onPress={onCancel} /><Btn kind="danger" label={action} onPress={onDone} /></View>
  </View></View></Modal>;
}
export const s = StyleSheet.create({
  rowText: { color: THEME.ink, fontSize: 17, fontWeight: '600' }, text: { color: THEME.ink, fontSize: 16, lineHeight: 22 },
  root: { flex: 1, backgroundColor: THEME.bg }, head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12, borderBottomWidth: 1, borderBottomColor: THEME.line },
  title: { fontSize: 20, fontWeight: '800', color: THEME.ink }, h: { fontSize: 13, fontWeight: '800', color: THEME.muted, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 20, marginBottom: 6 }, muted: { color: THEME.muted, fontSize: 14, lineHeight: 20 },
  btn: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', alignItems: 'center', borderRadius: 10, borderWidth: 1, borderColor: THEME.line }, btnPrimary: { backgroundColor: THEME.accent, borderColor: THEME.accent }, btnText: { color: THEME.ink, fontWeight: '600', fontSize: 15 },
  row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, borderRadius: 10 },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 24 }, dialog: { backgroundColor: THEME.card, borderRadius: 16, padding: 18 },
  input: { borderWidth: 1, borderColor: THEME.line, backgroundColor: THEME.card, color: THEME.ink, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, minHeight: 44, marginTop: 12 },
});
