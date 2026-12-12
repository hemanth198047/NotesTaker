import { useState } from 'react';
import { Text } from 'react-native';
import type { Ctx } from '../ctx';
import { Row, Sheet, s } from '../ui';
import { LANGUAGES, chooseLocale } from '../locale';
import { getLocale, type LocaleId } from '../../../src/i18n';

export function LanguageSheet({ c, onClose }: { c: Ctx; onClose: () => void }) {
  const [cur, setCur] = useState<LocaleId>(getLocale()); const [note, setNote] = useState('');
  return <Sheet title="Language" onClose={onClose}>
    {LANGUAGES.map((l) => <Row key={l.id} label={l.label} selected={cur === l.id} onPress={async () => { const r = await chooseLocale(c.repo, l.id); setCur(l.id); setNote(r.restart ? 'Close and reopen the app to switch the reading direction.' : 'Done. Some screens update when you reopen them.'); void c.reload(); }}><Text style={s.rowText}>{l.label}</Text></Row>)}
    <Text style={[s.muted, { marginTop: 12 }]}>Translations are machine-made and cover the main buttons and menus; everything else stays in English. They need review by a native speaker.</Text>
    {note ? <Text accessibilityLiveRegion="polite" style={[s.muted, { marginTop: 8 }]}>{note}</Text> : null}
  </Sheet>;
}
