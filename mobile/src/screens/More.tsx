import { useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import type { Ctx } from '../ctx';
import { THEME } from '../theme';
import { Row, Sheet, s } from '../ui';
import { DashboardSheet, ReviewSheet, StatsSheet, TimerSheet } from './Study';
import { CanvasSheet, GraphSheet, SwitcherSheet } from './Organise';
import { CalendarSheet, TasksSheet, TemplatesSheet } from './Plan';

/** The tool list. Later batches add their screens here, so every feature has one obvious door. */
export interface Tool { id: string; name: string; hint: string; render: (c: Ctx, close: () => void) => ReactNode }
export const TOOLS: Tool[] = [
  { id: 'review', name: 'Review flashcards', hint: 'Cards from your notes, scheduled by FSRS or SM-2', render: (c, close) => <ReviewSheet c={c} onClose={close} /> },
  { id: 'stats', name: 'Study statistics', hint: 'Streak, retention, forecast and scheduler settings', render: (c, close) => <StatsSheet c={c} onClose={close} /> },
  { id: 'courses', name: 'Courses and exams', hint: 'Per-course cards, due counts and exam plan', render: (c, close) => <DashboardSheet c={c} onClose={close} /> },
  { id: 'tasks', name: 'Tasks', hint: 'Every checklist item, as a list or board', render: (c, close) => <TasksSheet c={c} onClose={close} /> },
  { id: 'calendar', name: 'Calendar', hint: 'Notes, tasks due, exams and daily notes by day', render: (c, close) => <CalendarSheet c={c} onClose={close} /> },
  { id: 'timer', name: 'Focus timer', hint: 'Work and break blocks with a daily total', render: (c, close) => <TimerSheet c={c} onClose={close} /> },
  { id: 'templates', name: 'New from template', hint: 'Lecture, meeting, Cornell and more; daily note', render: (c, close) => <TemplatesSheet c={c} notebookId={null} onClose={close} /> },
  { id: 'switch', name: 'Go to note', hint: 'Jump to any note by title', render: (c, close) => <SwitcherSheet c={c} onClose={close} /> },
  { id: 'graph', name: 'Note graph', hint: 'Links between notes, list first, with an optional map', render: (c, close) => <GraphSheet c={c} start={c.notes.find((n) => n.state === 'active')?.id ?? null} onClose={close} /> },
  { id: 'canvas', name: 'Canvases', hint: 'Boards of notes made on the web', render: (c, close) => <CanvasSheet c={c} onClose={close} /> },
];

export function MoreSheet({ c, onClose }: { c: Ctx; onClose: () => void }) {
  const [tool, setTool] = useState<Tool | null>(null);
  if (tool) return <>{tool.render(c, () => setTool(null))}</>;
  return <Sheet title="Tools" onClose={onClose}>{TOOLS.map((t) => <Row key={t.id} label={`${t.name}. ${t.hint}`} onPress={() => setTool(t)}><View style={{ flex: 1 }}><Text style={{ color: THEME.ink, fontSize: 17, fontWeight: '700' }}>{t.name}</Text><Text style={s.muted}>{t.hint}</Text></View></Row>)}</Sheet>;
}
