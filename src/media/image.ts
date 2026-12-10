import { fitSize, MAX_IMAGE_DIM } from '../domain/files';

export interface ProcessedImage { blob: Blob; w: number; h: number; mime: string }

/**
 * Prepares a picture for storage. JPEG and WebP are always re-drawn, which removes EXIF (including GPS location),
 * applies the camera's rotation, and shrinks anything over 2048 pixels. PNG is only re-drawn when it needs shrinking,
 * and GIF is kept as it is so animation survives.
 */
export async function processImage(file: Blob, mime: string): Promise<ProcessedImage> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const { w, h } = fitSize(bmp.width, bmp.height, MAX_IMAGE_DIM);
    if (mime === 'image/gif' || (mime === 'image/png' && w === bmp.width && h === bmp.height)) return { blob: file, w: bmp.width, h: bmp.height, mime };
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available');
    ctx.drawImage(bmp, 0, 0, w, h);
    const out = mime === 'image/png' ? 'image/png' : mime === 'image/webp' ? 'image/webp' : 'image/jpeg';
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, out, 0.88));
    if (!blob) throw new Error('Could not re-encode the picture');
    return { blob, w, h, mime: out };
  } finally { bmp.close(); }
}
