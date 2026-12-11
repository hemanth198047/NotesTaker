import { shareList, type SyncDeps, type ShareRow } from '../../../src/sync/engine';
/** Link analytics (views) without letting a failed lookup block the dialog. */
export const shareListSafe = async (d: SyncDeps): Promise<ShareRow[]> => { try { return await shareList(d); } catch { return []; } };
