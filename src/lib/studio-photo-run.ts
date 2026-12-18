// Browser-only: cuts a product out of a seller's photo and places it on a clean white square.
// Runs entirely on the seller's device (no AI credits, the photo is not sent anywhere for this).
// Load it with a dynamic import from an event handler; never import it from server-rendered code.
import type { InferenceSession } from "onnxruntime-web/wasm";
import { MASK_SIZE, STUDIO_SIZE, brightnessGain, edgeAlpha, fitInStudio, judgeMask, maskBox, type MaskVerdict } from "./studio-photo";

const MODEL_URL = "/studio/u2netp.onnx";
const MAX_SIDE = 1400;
const TIME_LIMIT_MS = 25_000;

export type StudioResult =
  | { cleaned: true; blob: Blob }
  | { cleaned: false; reason: Exclude<MaskVerdict, { ok: true }>["reason"] | "unavailable" };

let sessionPromise: Promise<InferenceSession> | null = null;

async function getSession() {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const ort = await import("onnxruntime-web/wasm");
      const wasm = await import("onnxruntime-web/ort-wasm-simd-threaded.wasm?url");
      ort.env.wasm.wasmPaths = { wasm: wasm.default };
      ort.env.wasm.numThreads = 1;
      return ort.InferenceSession.create(MODEL_URL, { executionProviders: ["wasm"] });
    })();
    sessionPromise.catch(() => { sessionPromise = null; });
  }
  return sessionPromise;
}

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas unavailable");
  return { c, ctx };
}

async function runMask(src: HTMLCanvasElement): Promise<Float32Array> {
  const { ctx } = canvas(MASK_SIZE, MASK_SIZE);
  // Shrink in halves first: one big jump makes the picture grainy and the cut-out unreliable.
  let step = src;
  while (step.width > MASK_SIZE * 2 && step.height > MASK_SIZE * 2) {
    const half = canvas(Math.round(step.width / 2), Math.round(step.height / 2));
    half.ctx.imageSmoothingQuality = "high";
    half.ctx.drawImage(step, 0, 0, half.c.width, half.c.height);
    step = half.c;
  }
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(step, 0, 0, MASK_SIZE, MASK_SIZE);
  const px = ctx.getImageData(0, 0, MASK_SIZE, MASK_SIZE).data;
  const n = MASK_SIZE * MASK_SIZE;
  const input = new Float32Array(3 * n);
  const mean = [0.485, 0.456, 0.406] as const;
  const std = [0.229, 0.224, 0.225] as const;
  for (let i = 0; i < n; i++) {
    input[i] = ((px[i * 4] ?? 0) / 255 - mean[0]) / std[0];
    input[n + i] = ((px[i * 4 + 1] ?? 0) / 255 - mean[1]) / std[1];
    input[2 * n + i] = ((px[i * 4 + 2] ?? 0) / 255 - mean[2]) / std[2];
  }
  const ort = await import("onnxruntime-web/wasm");
  const session = await getSession();
  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];
  if (!inputName || !outputName) throw new Error("Unexpected model");
  const out = await session.run({ [inputName]: new ort.Tensor("float32", input, [1, 3, MASK_SIZE, MASK_SIZE]) });
  const raw = out[outputName]?.data as Float32Array | undefined;
  if (!raw || raw.length < n) throw new Error("Unexpected model output");
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { const v = raw[i] ?? 0; if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = hi - lo || 1;
  const mask = new Float32Array(n);
  for (let i = 0; i < n; i++) mask[i] = ((raw[i] ?? 0) - lo) / span;
  return mask;
}

async function clean(file: File): Promise<StudioResult> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const k = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * k));
  const h = Math.max(1, Math.round(bitmap.height * k));
  const photo = canvas(w, h);
  photo.ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  const mask = await runMask(photo.c);
  const verdict = judgeMask(mask);
  if (!verdict.ok) return { cleaned: false, reason: verdict.reason };
  const box = maskBox(mask, MASK_SIZE);
  if (!box) return { cleaned: false, reason: "no-product" };

  // Soft-edged cut-out mask at 320px, stretched smoothly over the full photo.
  const n = MASK_SIZE * MASK_SIZE;
  const small = canvas(MASK_SIZE, MASK_SIZE);
  const alpha = small.ctx.createImageData(MASK_SIZE, MASK_SIZE);
  small.ctx.drawImage(photo.c, 0, 0, MASK_SIZE, MASK_SIZE);
  const tone = small.ctx.getImageData(0, 0, MASK_SIZE, MASK_SIZE).data;
  const lum: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = edgeAlpha(mask[i] ?? 0);
    alpha.data[i * 4 + 3] = Math.round(a * 255);
    if (a > 0.9) lum.push(Math.max(tone[i * 4] ?? 0, tone[i * 4 + 1] ?? 0, tone[i * 4 + 2] ?? 0));
  }
  small.ctx.putImageData(alpha, 0, 0);
  photo.ctx.globalCompositeOperation = "destination-in";
  photo.ctx.imageSmoothingEnabled = true;
  photo.ctx.imageSmoothingQuality = "high";
  photo.ctx.drawImage(small.c, 0, 0, w, h);
  photo.ctx.globalCompositeOperation = "source-over";

  // Product box in photo pixels, with a little room for the soft edge.
  const sx = w / MASK_SIZE, sy = h / MASK_SIZE;
  const bx = Math.max(0, Math.floor((box.x - 2) * sx));
  const by = Math.max(0, Math.floor((box.y - 2) * sy));
  const bw = Math.min(w - bx, Math.ceil((box.w + 4) * sx));
  const bh = Math.min(h - by, Math.ceil((box.h + 4) * sy));

  // Gentle, colour-safe brightening for dim photos.
  lum.sort((a, b) => a - b);
  const gain = brightnessGain(lum[Math.floor(lum.length * 0.98)] ?? 255);
  if (gain > 1.01) {
    const img = photo.ctx.getImageData(bx, by, bw, bh);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = Math.min(255, (d[i] ?? 0) * gain);
      d[i + 1] = Math.min(255, (d[i + 1] ?? 0) * gain);
      d[i + 2] = Math.min(255, (d[i + 2] ?? 0) * gain);
    }
    photo.ctx.putImageData(img, bx, by);
  }

  const out = canvas(STUDIO_SIZE, STUDIO_SIZE);
  out.ctx.fillStyle = "#ffffff";
  out.ctx.fillRect(0, 0, STUDIO_SIZE, STUDIO_SIZE);
  const fit = fitInStudio(bw, bh);
  out.ctx.imageSmoothingQuality = "high";
  out.ctx.shadowColor = "rgba(15, 23, 42, 0.18)";
  out.ctx.shadowBlur = 36;
  out.ctx.shadowOffsetY = 14;
  out.ctx.drawImage(photo.c, bx, by, bw, bh, fit.x, fit.y, fit.w, fit.h);

  const toBlob = (type: string) => new Promise<Blob | null>((res) => out.c.toBlob(res, type, 0.9));
  let blob = await toBlob("image/webp");
  if (!blob || blob.type !== "image/webp") blob = await toBlob("image/jpeg");
  if (!blob) throw new Error("Could not save the cleaned photo");
  return { cleaned: true, blob };
}

/**
 * Returns a cleaned studio version of the photo, or says why the photo should stay as taken.
 * Never throws: any failure (slow phone, old browser, no connection for the first download)
 * means "unavailable" and the caller uploads the seller's own photo.
 */
export async function cleanProductPhoto(file: File): Promise<StudioResult> {
  try {
    return await Promise.race([
      clean(file),
      new Promise<StudioResult>((res) => setTimeout(() => res({ cleaned: false, reason: "unavailable" }), TIME_LIMIT_MS)),
    ]);
  } catch (err) {
    console.warn("photo clean-up skipped", err);
    return { cleaned: false, reason: "unavailable" };
  }
}
