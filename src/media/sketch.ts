import type { Stroke } from '../domain/files';
import { paintStrokes } from './ink';

export const SKETCH_W = 1600;
export const SKETCH_H = 1000;

/** A handwritten page as a PNG: white sheet, strokes on top. The strokes themselves stay editable beside it. */
export function renderSketch(strokes: Stroke[], w = SKETCH_W, h = SKETCH_H): Promise<Blob> {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
  paintStrokes(ctx, strokes, w, h);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not draw the page'))), 'image/png'));
}
