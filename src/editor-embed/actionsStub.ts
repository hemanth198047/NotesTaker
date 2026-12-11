/** In the phone's editor view the extensions call these app actions; here they just tell the phone app, which owns notes and files. */
import { post } from './bridge';
export function openNote(id: string) { post({ t: 'open-note', id }); }
export function gotoBlock(noteId: string, blockId: string) { post({ t: 'open-note', id: noteId, block: blockId }); }
const urls = new Map<string, string>();
export const setFileUrl = (id: string, url: string) => urls.set(id, url);
export const fileUrlNow = (id: string): string | null => urls.get(id) ?? null;
export function fileUrl(id: string): Promise<string | null> {
  if (urls.has(id)) return Promise.resolve(urls.get(id)!);
  post({ t: 'need-file', id });
  return new Promise((res) => { const t = setInterval(() => { const u = urls.get(id); if (u) { clearInterval(t); res(u); } }, 150); setTimeout(() => { clearInterval(t); res(null); }, 8000); });
}
