import { describe, expect, it } from "vitest";
import { brightnessGain, edgeAlpha, fitInStudio, judgeMask, maskBox } from "./studio-photo";

const mask = (n: number, fill: (i: number) => number) => Float32Array.from({ length: n }, (_, i) => fill(i));

describe("automatic product photo clean-up rules", () => {
  it("accepts a clear product on a simple background", () => {
    expect(judgeMask(mask(1000, (i) => (i < 400 ? 0.98 : 0.01)))).toEqual({ ok: true });
  });

  it("leaves the photo as taken when no product stands out", () => {
    expect(judgeMask(mask(1000, (i) => (i < 20 ? 0.98 : 0.01)))).toEqual({ ok: false, reason: "no-product" });
  });

  it("leaves the photo as taken when the product fills the whole frame", () => {
    expect(judgeMask(mask(1000, (i) => (i < 950 ? 0.98 : 0.01)))).toEqual({ ok: false, reason: "fills-frame" });
  });

  it("leaves busy photos as taken instead of cutting them badly", () => {
    expect(judgeMask(mask(1000, (i) => (i < 400 ? 0.98 : i < 600 ? 0.5 : 0.01)))).toEqual({ ok: false, reason: "busy-background" });
  });

  it("keeps the product's shape and an even margin in the square", () => {
    const tall = fitInStudio(400, 800, 1200, 0.84);
    expect(tall.h).toBeCloseTo(1008);
    expect(tall.w).toBeCloseTo(504);
    expect(tall.x).toBeCloseTo(348);
    expect(tall.y).toBeCloseTo(96);
    const wide = fitInStudio(800, 400, 1200, 0.84);
    expect(wide.w / wide.h).toBeCloseTo(2);
  });

  it("only brightens dim photos, and never by more than a quarter", () => {
    expect(brightnessGain(250)).toBe(1);
    expect(brightnessGain(200)).toBeCloseTo(1.175);
    expect(brightnessGain(90)).toBe(1.25);
    expect(brightnessGain(0)).toBe(1);
  });

  it("finds the box around the product and sharpens its edge", () => {
    const m = mask(16, (i) => ([5, 6, 9, 10].includes(i) ? 1 : 0));
    expect(maskBox(m, 4)).toEqual({ x: 1, y: 1, w: 2, h: 2 });
    expect(maskBox(mask(16, () => 0), 4)).toBeNull();
    expect(edgeAlpha(0.1)).toBe(0);
    expect(edgeAlpha(0.5)).toBeCloseTo(0.5);
    expect(edgeAlpha(0.9)).toBe(1);
  });
});
