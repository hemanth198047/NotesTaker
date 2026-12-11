/** Native side of media: cameras, pickers, the file store and handing a file to another app. Rules live in media.ts. */
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { File, Paths } from 'expo-file-system';
import type { Repo } from '../../src/data/repo';
import type { FileMeta } from '../../src/domain/files';
import { kindOf, MAX_IMAGE_DIM } from '../../src/domain/files';
import { newFileMeta, targetWidth } from './media';
import { PhoneBlob, bytesOfBlob, toBase64 } from './blobs';

export type Added = { ok: true; meta: FileMeta } | { ok: false; reason: string };
const mimeFromName = (n: string) => ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf', m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', mp4: 'video/mp4', mov: 'video/quicktime' } as Record<string, string>)[n.split('.').pop()?.toLowerCase() ?? ''] ?? '';

/** Stores one file from a device address. Pictures are shrunk to at most 2048 px first, as on the web. */
export async function addFromUri(repo: Repo, noteId: string, src: { uri: string; name?: string; mime?: string; w?: number; h?: number; duration?: number }): Promise<Added> {
  try {
    let { uri } = src; let mime = src.mime || mimeFromName(src.name ?? uri); let w = src.w; let h = src.h; let name = src.name || uri.split('/').pop() || 'file';
    if (kindOf(mime, name) === 'image') {
      const big = (w ?? 0) > MAX_IMAGE_DIM || (h ?? 0) > MAX_IMAGE_DIM || mime === 'image/heic' || mime === 'image/heif' || !w;
      if (big || mime === 'image/jpeg') {
        const r = await manipulateAsync(uri, w && h && big ? [{ resize: { width: targetWidth(w, h) } }] : [], { compress: 0.85, format: mime === 'image/png' ? SaveFormat.PNG : SaveFormat.JPEG });
        uri = r.uri; w = r.width; h = r.height; if (mime !== 'image/png') { mime = 'image/jpeg'; name = name.replace(/\.[^.]+$/, '') + '.jpg'; }
      }
    }
    const bytes = await new File(uri).bytes();
    const made = newFileMeta(noteId, { name, mime, size: bytes.byteLength, w, h, duration: src.duration }); if (!made.ok) return made;
    await repo.putFile({ ...made.meta, blob: new PhoneBlob(bytes, made.meta.mime) });
    return made;
  } catch (e) { return { ok: false, reason: `Could not add that file${e instanceof Error && e.message ? `: ${e.message}` : ''}.` }; }
}

export async function takePhoto(repo: Repo, noteId: string): Promise<Added | null> {
  const p = await ImagePicker.requestCameraPermissionsAsync(); if (!p.granted) return { ok: false, reason: 'Camera permission is off. Turn it on in Settings to take a picture.' };
  const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 }); if (r.canceled || !r.assets[0]) return null; const a = r.assets[0];
  return addFromUri(repo, noteId, { uri: a.uri, name: a.fileName ?? 'photo.jpg', mime: a.mimeType ?? 'image/jpeg', w: a.width, h: a.height });
}
export async function pickPhotos(repo: Repo, noteId: string): Promise<Added[]> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, quality: 0.9 }); if (r.canceled) return [];
  const out: Added[] = []; for (const a of r.assets) out.push(await addFromUri(repo, noteId, { uri: a.uri, name: a.fileName ?? 'picture.jpg', mime: a.mimeType ?? 'image/jpeg', w: a.width, h: a.height })); return out;
}
export async function pickFiles(repo: Repo, noteId: string): Promise<Added[]> {
  const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true }); if (r.canceled) return [];
  const out: Added[] = []; for (const a of r.assets) out.push(await addFromUri(repo, noteId, { uri: a.uri, name: a.name, mime: a.mimeType ?? '' })); return out;
}
/** Records a short video with the camera app (kept to a few minutes so the file stays small). */
export async function recordVideo(repo: Repo, noteId: string): Promise<Added | null> {
  const p = await ImagePicker.requestCameraPermissionsAsync(); if (!p.granted) return { ok: false, reason: 'Camera permission is off. Turn it on in Settings to record a video.' };
  const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['videos'], videoMaxDuration: 180, videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium }); if (r.canceled || !r.assets[0]) return null; const a = r.assets[0];
  return addFromUri(repo, noteId, { uri: a.uri, name: a.fileName ?? 'video.mp4', mime: a.mimeType ?? 'video/mp4', duration: a.duration ? a.duration / 1000 : undefined });
}

/** A data address the editor page can show (pictures only; they are at most 2048 px). */
export async function dataUrlOf(repo: Repo, id: string): Promise<string | null> {
  const f = await repo.getFile(id); if (!f) return null; return `data:${f.mime || 'application/octet-stream'};base64,${toBase64(await bytesOfBlob(f.blob))}`;
}
/** A file the phone's player or another app can open. */
export async function cacheUri(repo: Repo, id: string): Promise<{ uri: string; meta: FileMeta } | null> {
  const f = await repo.getFile(id); if (!f) return null; const { blob, ...meta } = f; const file = new File(Paths.cache, `${id}-${meta.name}`);
  file.create({ overwrite: true, intermediates: true }); await file.write(await bytesOfBlob(blob)); return { uri: file.uri, meta };
}
export async function openElsewhere(repo: Repo, id: string): Promise<string | null> {
  const c = await cacheUri(repo, id); if (!c) return 'That file is not on this phone yet. Sync, then try again.';
  if (!(await Sharing.isAvailableAsync())) return 'This phone has no app to hand files to.'; await Sharing.shareAsync(c.uri, { mimeType: c.meta.mime, dialogTitle: c.meta.name }); return null;
}
export async function saveBytes(repo: Repo, meta: FileMeta, bytes: Uint8Array) { await repo.putFile({ ...meta, size: bytes.byteLength, blob: new PhoneBlob(bytes, meta.mime) }); }
export async function writeBase64Png(base64: string): Promise<Uint8Array> { const { fromBase64 } = await import('./blobs'); return fromBase64(base64); }
