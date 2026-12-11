/** Words for the sync status line (F04): says plainly when the phone is offline and that nothing is lost (F08: unsent changes stay marked in the database and go on the next sync). */
export function syncMessage(e: unknown): string {
  const m = e instanceof Error ? e.message : '';
  if (/network|fetch|timed? ?out|failed to connect|offline|unreachable/i.test(m) || (e instanceof TypeError)) return 'Offline. Your changes are saved on this phone and will sync when you are back online.';
  return m || 'Sync failed. Your changes are safe on this phone; it will try again.';
}
export const RETRY_MS = 60_000;
export const isOffline = (status: string) => status.startsWith('Offline.');
