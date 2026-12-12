import { useState } from 'react';
import { Text } from 'react-native';
import Storage from 'expo-sqlite/kv-store';
import { Row, Sheet, s } from '../ui';

export const QUICK_CAPTURE_KEY = 'notecary.quickCapture';
/** More > Quick capture (J08): the phone's version of the web "new tab" note box. When on, opening Notecary lands on a blank new note ready to type. */
export function QuickCaptureSheet({ onClose }: { onClose: () => void }) {
  const [on, setOn] = useState(() => { try { return Storage.getItemSync(QUICK_CAPTURE_KEY) === '1'; } catch { return false; } });
  const toggle = () => { const v = !on; setOn(v); try { Storage.setItemSync(QUICK_CAPTURE_KEY, v ? '1' : '0'); } catch { setOn(!v); } };
  return <Sheet title="Quick capture" onClose={onClose}>
    <Row label={on ? 'Open on a new note: on' : 'Open on a new note: off'} selected={on} onPress={toggle}><Text style={s.rowText}>Open on a new note when the app starts</Text></Row>
    <Text style={[s.muted, { marginTop: 10 }]}>Saves a tap when you open Notecary just to jot something down. You can also use the app-icon quick action "New note", the Today widget, or Siri: "New note in Notecary".</Text>
  </Sheet>;
}
