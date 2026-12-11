/** I06: reading and writing a folder the person chose (File System Access API: Chrome, Edge and other Chromium browsers; not Safari or Firefox). */
import type { FolderFile } from '../domain/folderSync';

type Dir = FileSystemDirectoryHandle;
export const folderSupported = () => typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
export const pickFolder = (): Promise<Dir> => (window as unknown as { showDirectoryPicker: (o: object) => Promise<Dir> }).showDirectoryPicker({ id: 'marginalia', mode: 'readwrite' });

/** Asks for permission to change the folder, which the browser only allows from a click. */
export async function allowed(dir: Dir): Promise<boolean> {
  const h = dir as unknown as { queryPermission?: (o: object) => Promise<string>; requestPermission?: (o: object) => Promise<string> };
  if (!h.queryPermission) return true; // handles from the private file system need no prompt
  if ((await h.queryPermission({ mode: 'readwrite' })) === 'granted') return true;
  return (await h.requestPermission?.({ mode: 'readwrite' })) === 'granted';
}
const MAX_FILES = 5000; const MAX_BYTES = 2_000_000;
/** Every Markdown or text file under the folder (hidden folders skipped), with its text and modified time. */
export async function readFolder(dir: Dir): Promise<{ files: FolderFile[]; tooBig: number }> {
  const files: FolderFile[] = []; let tooBig = 0;
  const walk = async (d: Dir, prefix: string, depth: number) => {
    for await (const [name, h] of (d as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
      if (files.length >= MAX_FILES) return;
      if (h.kind === 'directory') { if (!name.startsWith('.') && depth < 6) await walk(h as Dir, `${prefix}${name}/`, depth + 1); continue; }
      if (!/\.(md|markdown|txt)$/i.test(name)) continue;
      const f = await (h as FileSystemFileHandle).getFile();
      if (f.size > MAX_BYTES) { tooBig++; continue; }
      files.push({ path: `${prefix}${name}`, text: await f.text(), lastModified: f.lastModified });
    }
  };
  await walk(dir, '', 0); return { files, tooBig };
}
async function dirFor(dir: Dir, parts: string[], create: boolean): Promise<Dir | null> {
  let d = dir; for (const p of parts) { try { d = await d.getDirectoryHandle(p, { create }); } catch { return null; } } return d;
}
export async function writeText(dir: Dir, path: string, text: string): Promise<number> {
  const parts = path.split('/'); const name = parts.pop()!; const d = (await dirFor(dir, parts, true))!;
  const fh = await d.getFileHandle(name, { create: true }); const w = await (fh as unknown as { createWritable(): Promise<{ write(t: string): Promise<void>; close(): Promise<void> }> }).createWritable();
  await w.write(text); await w.close(); return (await fh.getFile()).lastModified;
}
export async function removeFile(dir: Dir, path: string): Promise<void> {
  const parts = path.split('/'); const name = parts.pop()!; const d = await dirFor(dir, parts, false); if (!d) return;
  try { await d.removeEntry(name); } catch { /* already gone */ }
}
export async function statText(dir: Dir, path: string): Promise<{ text: string; lastModified: number } | null> {
  const parts = path.split('/'); const name = parts.pop()!; const d = await dirFor(dir, parts, false); if (!d) return null;
  try { const f = await (await d.getFileHandle(name)).getFile(); return { text: await f.text(), lastModified: f.lastModified }; } catch { return null; }
}
