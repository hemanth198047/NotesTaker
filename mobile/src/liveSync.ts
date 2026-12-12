/** Near-live editing of shared notes (H02), same approach as the web app: no shared cursors; every few seconds changes from others are fetched and shown if nothing here is unsaved. Edits to different paragraphs are merged by the shared sync code. */
import type { Note } from '../../src/domain/types';
export const SHARED_POLL_MS = 6000;
/** True when the stored note differs from what is on screen in a way that means someone else changed it. */
export const laterChange = (shown: Pick<Note, 'updatedAt' | 'text' | 'title' | 'rev'>, stored: Pick<Note, 'updatedAt' | 'text' | 'title' | 'rev'>): boolean =>
  stored.updatedAt > shown.updatedAt && (stored.text !== shown.text || stored.title !== shown.title || stored.rev !== shown.rev);
