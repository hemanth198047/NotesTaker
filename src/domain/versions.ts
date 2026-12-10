export interface Version { id: string; noteId: string; savedAt: number; title: string; text: string; doc: unknown }
export interface DiffLine { kind: 'same' | 'add' | 'del'; text: string }

export const SNAPSHOT_INTERVAL_MS = 5 * 60_000;
export const MAX_VERSIONS_PER_NOTE = 100;
const DAY = 86_400_000;

export const versionId = (noteId: string, savedAt: number) => `${noteId}:${savedAt}`;

/** At most one snapshot per interval of editing. */
export const shouldSnapshot = (lastAt: number | null, now: number) => lastAt === null || now - lastAt >= SNAPSHOT_INTERVAL_MS;

/** Ids to delete: older than the retention window (0 = keep forever), or beyond the newest MAX for a note. */
export function versionsToPrune(all: Pick<Version, 'id' | 'noteId' | 'savedAt'>[], now: number, retentionDays: number): string[] {
  const out: string[] = [];
  const byNote = new Map<string, typeof all>();
  for (const v of all) (byNote.get(v.noteId) ?? byNote.set(v.noteId, []).get(v.noteId)!).push(v);
  for (const list of byNote.values()) {
    list.sort((a, b) => b.savedAt - a.savedAt);
    list.forEach((v, i) => { if (i >= MAX_VERSIONS_PER_NOTE || (retentionDays > 0 && now - v.savedAt > retentionDays * DAY)) out.push(v.id); });
  }
  return out;
}

/** Line diff by longest common subsequence. Very long texts fall back to "all removed, all added". */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split('\n'); const b = after.split('\n');
  if (a.length * b.length > 4_000_000) return [...a.map((text) => ({ kind: 'del' as const, text })), ...b.map((text) => ({ kind: 'add' as const, text }))];
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0; let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { out.push({ kind: 'same', text: a[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ kind: 'del', text: a[i++] });
    else out.push({ kind: 'add', text: b[j++] });
  }
  while (i < a.length) out.push({ kind: 'del', text: a[i++] });
  while (j < b.length) out.push({ kind: 'add', text: b[j++] });
  return out;
}
