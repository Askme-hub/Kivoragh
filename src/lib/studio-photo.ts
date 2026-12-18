// Rules for the automatic photo clean-up sellers get when they add product photos.
// Pure functions only: the browser work lives in studio-photo-run.ts.

export const STUDIO_SIZE = 1200;
/** Share of the square the product may fill, leaving an even white margin. */
export const STUDIO_FILL = 0.84;
export const MASK_SIZE = 320;

export type MaskVerdict = { ok: true } | { ok: false; reason: "no-product" | "fills-frame" | "busy-background" };

/**
 * Decides whether a cut-out is trustworthy enough to replace the seller's photo.
 * `mask` holds one 0..1 value per pixel: how sure the model is that the pixel is the product.
 * A photo is left exactly as taken when the product is tiny, fills the frame,
 * or the model is unsure about too much of the picture (busy flyers, cluttered shelves).
 */
export function judgeMask(mask: ArrayLike<number>): MaskVerdict {
  const n = mask.length;
  if (!n) return { ok: false, reason: "no-product" };
  let inside = 0;
  let unsure = 0;
  for (let i = 0; i < n; i++) {
    const v = mask[i] ?? 0;
    if (v > 0.5) inside++;
    if (v > 0.2 && v < 0.8) unsure++;
  }
  if (inside / n < 0.05) return { ok: false, reason: "no-product" };
  if (inside / n > 0.9) return { ok: false, reason: "fills-frame" };
  if (unsure / n > 0.12) return { ok: false, reason: "busy-background" };
  return { ok: true };
}

/** Turns the model's soft confidence into a clean edge without a grey halo. */
export function edgeAlpha(v: number): number {
  const t = Math.min(1, Math.max(0, (v - 0.25) / 0.5));
  return t * t * (3 - 2 * t);
}

export type Box = { x: number; y: number; w: number; h: number };

/** Smallest box around the product in mask pixels, or null when nothing is there. */
export function maskBox(mask: ArrayLike<number>, size: number): Box | null {
  let x0 = size, y0 = size, x1 = -1, y1 = -1;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if ((mask[y * size + x] ?? 0) > 0.3) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < x0 || y1 < y0) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Centres a product of the given size in the square, never stretching it out of shape. */
export function fitInStudio(w: number, h: number, size = STUDIO_SIZE, fill = STUDIO_FILL): Box {
  const k = Math.min((size * fill) / w, (size * fill) / h);
  const dw = w * k;
  const dh = h * k;
  return { x: (size - dw) / 2, y: (size - dh) / 2, w: dw, h: dh };
}

/**
 * How much to brighten a dim photo. The same gain is applied to red, green and blue
 * so the product's real colour is kept; it never darkens and never goes past +25%.
 */
export function brightnessGain(brightest: number): number {
  if (!(brightest > 0)) return 1;
  return Math.min(1.25, Math.max(1, 235 / brightest));
}
