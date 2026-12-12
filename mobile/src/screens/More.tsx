import { useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import type { Ctx } from '../ctx';
import { THEME } from '../theme';
import { H, Row, Sheet, s } from '../ui';
import { HELP } from '../sample';
import { DashboardSheet, ReviewSheet, StatsSheet, TimerSheet } from './Study';
import { CanvasSheet, GraphSheet, SwitcherSheet } from './Organise';
import { AiSheet } from './Ai';
import { SpacesSheet } from './Share';
import { ConnectionsSheet, RemindSheet } from './Connections';
import { TransferSheet } from './Transfer';
import { ServerSheet } from './Server';
import { LanguageSheet } from './Language';
import { ThemeSheet } from './Themes';
import { PluginsSheet } from './Plugins';
import { QuickCaptureSheet } from './QuickCapture';
import { EncryptionSheet, AccountSheet, TwoStepSheet } from './Security';
import { CalendarSheet, TasksSheet, TemplatesSheet } from './Plan';

/** The tool list. Later batches add their screens here, so every feature has one obvious door. */
export interface Tool { id: string; name: string; hint: string; render: (c: Ctx, close: () => void, signOut: () => void) => ReactNode }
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
  { id: 'ai', name: 'AI assistant', hint: 'Summaries, flashcards, tags, and questions across your notes', render: (c, close) => <AiSheet c={c} note={null} onClose={close} /> },
  { id: 'remind', name: 'Reminders', hint: 'What is coming up; set one from a note\'s menu', render: (c, close) => <RemindSheet c={c} note={null} onClose={close} /> },
  { id: 'spaces', name: 'Shared notebooks', hint: 'Spaces, members, roles and who is here now', render: (c, close) => <SpacesSheet c={c} onClose={close} /> },
  { id: 'transfer', name: 'Import and export', hint: 'Markdown, Obsidian, Notion, Evernote, backups, Anki', render: (c, close) => <TransferSheet c={c} onClose={close} /> },
  { id: 'connect', name: 'Connections', hint: 'Email to note, calendar feed, access tokens, webhooks', render: (c, close) => <ConnectionsSheet c={c} onClose={close} /> },
  { id: 'twostep', name: 'Two-step sign-in', hint: 'Authenticator app and recovery codes', render: (c, close) => <TwoStepSheet c={c} onClose={close} /> },
  { id: 'encrypt', name: 'End-to-end encryption', hint: 'Passphrase, recovery key, unlock this phone', render: (c, close) => <EncryptionSheet c={c} onClose={close} /> },
  { id: 'server', name: 'Sync server', hint: 'Which server notes sync to; check it or switch', render: (c, close, out) => <ServerSheet c={c} signOut={out} onClose={close} /> },
  { id: 'account', name: 'Account and privacy', hint: 'What is sent where, download or delete your data, sign out', render: (c, close, out) => <AccountSheet c={c} signOut={out} onClose={close} /> },
  { id: 'quick', name: 'Quick capture', hint: 'Open straight onto a new note, like the web new-tab box', render: (c, close) => <QuickCaptureSheet onClose={close} /> },
  { id: 'plugins', name: 'Plugins', hint: 'Small add-on files that run in a locked-down page', render: (c, close) => <PluginsSheet c={c} onClose={close} /> },
  { id: 'themes', name: 'Colours and themes', hint: 'Accent colour or a theme file', render: (c, close) => <ThemeSheet onClose={close} /> },
  { id: 'language', name: 'Language', hint: 'English, Spanish, Hindi, Arabic (machine translations)', render: (c, close) => <LanguageSheet c={c} onClose={close} /> },
  { id: 'help', name: 'Help and gestures', hint: 'What the controls do', render: (_c, close) => <Sheet title="Help and gestures" onClose={close}>{HELP.map((g) => <View key={g.h}><H>{g.h}</H>{g.items.map((i) => <Text key={i} style={s.text}>• {i}</Text>)}</View>)}</Sheet> },
];

export function MoreSheet({ c, signOut, onClose, initial }: { c: Ctx; signOut: () => void; onClose: () => void; initial?: string }) {
  const [tool, setTool] = useState<Tool | null>(() => TOOLS.find((x) => x.id === initial) ?? null);
  if (tool) return <>{tool.render(c, () => setTool(null), signOut)}</>;
  return <Sheet title="Tools" onClose={onClose}>{TOOLS.map((t) => <Row key={t.id} label={`${t.name}. ${t.hint}`} onPress={() => setTool(t)}><View style={{ flex: 1 }}><Text style={{ color: THEME.ink, fontSize: 17, fontWeight: '700' }}>{t.name}</Text><Text style={s.muted}>{t.hint}</Text></View></Row>)}</Sheet>;
}
