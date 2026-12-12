/** The Android Today widget (J04): the same numbers as the iPhone one, drawn with react-native-android-widget. It reads the numbers the app saved; it never holds note text. */
import { createElement } from 'react';
import Storage from 'expo-sqlite/kv-store';
import { FlexWidget, TextWidget, type WidgetTaskHandlerProps } from 'react-native-android-widget';
import type { WidgetProps } from '../widgetData';

export const WIDGET_KEY = 'notecary.widgetData';
const EMPTY: WidgetProps = { dueToday: 0, overdue: 0, nextReminder: '', notes: 0 };
export const readWidgetData = async (): Promise<WidgetProps> => { try { const raw = await Storage.getItem(WIDGET_KEY); return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<WidgetProps>) } : EMPTY; } catch { return EMPTY; } };

const text = (t: string, size: number, color: string, bold = false) => createElement(TextWidget as never, { text: t, style: { fontSize: size, color, fontWeight: bold ? 'bold' : 'normal' } } as never);
export function TodayView(p: WidgetProps) {
  return createElement(FlexWidget as never, { style: { height: 'match_parent', width: 'match_parent', backgroundColor: '#FFF9F1', borderRadius: 16, padding: 12, flexDirection: 'column', justifyContent: 'space-between' }, clickAction: 'OPEN_URI', clickActionData: { uri: 'notecary://tasks' } } as never,
    text('Notecary', 15, '#2A1F14', true), text(`Due today: ${p.dueToday}`, 14, '#2A1F14'),
    p.overdue > 0 ? text(`Overdue: ${p.overdue}`, 14, '#B3261E') : text(p.nextReminder ? `Next reminder: ${p.nextReminder}` : `${p.notes} notes`, 12, '#6B5A48'),
    createElement(FlexWidget as never, { style: { backgroundColor: '#B8420C', borderRadius: 10, paddingVertical: 6, paddingHorizontal: 12 }, clickAction: 'OPEN_URI', clickActionData: { uri: 'notecary://new' } } as never, text('New note', 14, '#FFFFFF', true)));
}
/** Registered in index.ts. Android calls this when the widget is added, resized or refreshed. */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  if (props.widgetInfo.widgetName !== 'NotecaryToday') return;
  if (props.widgetAction === 'WIDGET_DELETED') return;
  props.renderWidget(TodayView(await readWidgetData()));
}
