import type { PMNode } from './types';
import { addDays, addMonths, isDateKey } from './dates';

export interface Task { index: number; text: string; checked: boolean; due: string | null; repeat: string | null }

const DUE_RE = /(?<![\w:])due:(\d{4}-\d{2}-\d{2})(?!\w)/;
const REPEAT_RE = /(?<![\w:])repeat:(daily|weekly|monthly|yearly|\d{1,3}[dw])(?!\w)/;
const strip = (s: string) => s.replace(new RegExp(DUE_RE.source, 'g'), '').replace(new RegExp(REPEAT_RE.source, 'g'), '').replace(/\s{2,}/g, ' ').trim();

function ownText(item: PMNode): string {
  const first = (item.content ?? []).find((c) => c.type === 'paragraph');
  const out: string[] = [];
  const walk = (n: PMNode) => { if (n.type === 'text') out.push(n.text ?? ''); else if (n.type === 'wikiLink') out.push(String(n.attrs?.title ?? '')); else (n.content ?? []).forEach(walk); };
  if (first) walk(first);
  return out.join('');
}

/** Every checklist item in the document, in reading order. `index` identifies it for later changes. */
export function extractTasks(doc: PMNode): Task[] {
  const tasks: Task[] = [];
  const walk = (n: PMNode) => {
    if (n.type === 'taskItem') {
      const raw = ownText(n);
      const due = DUE_RE.exec(raw)?.[1] ?? null;
      tasks.push({ index: tasks.length, text: strip(raw), checked: n.attrs?.checked === true, due: due && isDateKey(due) ? due : null, repeat: REPEAT_RE.exec(raw)?.[1] ?? null });
    }
    (n.content ?? []).forEach(walk);
  };
  walk(doc);
  return tasks;
}

/** Applies `fn` to the task item with this index and returns a new document (the original is untouched). */
function mapTask(doc: PMNode, index: number, fn: (item: PMNode) => PMNode): PMNode | null {
  let seen = -1;
  let done = false;
  const walk = (n: PMNode): PMNode => {
    if (n.type === 'taskItem') { seen++; if (seen === index) { done = true; return fn(n); } }
    return n.content ? { ...n, content: n.content.map(walk) } : n;
  };
  const out = walk(doc);
  return done ? out : null;
}

/** Rewrites (or adds, or removes with null) a `key:value` token in the item's first paragraph. */
function setToken(item: PMNode, re: RegExp, key: string, value: string | null): PMNode {
  const content = item.content ?? [];
  const pIdx = content.findIndex((c) => c.type === 'paragraph');
  if (pIdx === -1) return item;
  const p = content[pIdx];
  const kids = [...(p.content ?? [])];
  const at = kids.findIndex((k) => k.type === 'text' && re.test(k.text ?? ''));
  if (at !== -1) {
    const t = kids[at];
    const text = value === null ? (t.text ?? '').replace(re, '').replace(/ {2,}/g, ' ').replace(/\s+$/, '') : (t.text ?? '').replace(re, `${key}:${value}`);
    if (text) kids[at] = { ...t, text }; else kids.splice(at, 1);
  } else if (value !== null) {
    const last = kids[kids.length - 1];
    const sep = last?.type === 'text' && !/\s$/.test(last.text ?? '') ? ' ' : '';
    kids.push({ type: 'text', text: `${sep}${key}:${value}` });
  }
  const para = { ...p, ...(kids.length ? { content: kids } : { content: undefined }) };
  const nc = [...content]; nc[pIdx] = para;
  return { ...item, content: nc };
}

export const setTaskDue = (doc: PMNode, index: number, due: string | null) => mapTask(doc, index, (i) => setToken(i, DUE_RE, 'due', due));
export const setTaskChecked = (doc: PMNode, index: number, checked: boolean) => mapTask(doc, index, (i) => ({ ...i, attrs: { ...i.attrs, checked } }));

/** The next date for a repeating task: one interval after `due`, skipping dates already in the past. */
export function nextDue(due: string, repeat: string, today: string): string {
  const step = (k: string): string => {
    const m = /^(\d+)([dw])$/.exec(repeat);
    if (m) return addDays(k, Number(m[1]) * (m[2] === 'w' ? 7 : 1));
    if (repeat === 'daily') return addDays(k, 1);
    if (repeat === 'weekly') return addDays(k, 7);
    if (repeat === 'monthly') return addMonths(k, 1);
    return addMonths(k, 12);
  };
  let next = step(due);
  for (let i = 0; i < 1000 && next < today; i++) next = step(next);
  return next;
}

/** Completing a repeating task moves it to its next date and leaves it open; anything else is ticked. */
export function completeTask(doc: PMNode, task: Task, today: string): { doc: PMNode; next: string | null } | null {
  if (task.repeat && task.due) {
    const next = nextDue(task.due, task.repeat, today);
    const out = setTaskDue(doc, task.index, next);
    return out ? { doc: out, next } : null;
  }
  const out = setTaskChecked(doc, task.index, true);
  return out ? { doc: out, next: null } : null;
}

export type TaskGroup = 'overdue' | 'today' | 'upcoming' | 'nodate' | 'done';
export function groupOf(t: Task, today: string): TaskGroup {
  if (t.checked) return 'done';
  if (!t.due) return 'nodate';
  return t.due < today ? 'overdue' : t.due === today ? 'today' : 'upcoming';
}
