// Browser-only: draws a shop business card or social flyer onto a canvas and returns a PNG blob.
import QRCode from "qrcode";

export type CardTheme = "orange" | "slate" | "white";
export type CardFormat = "card" | "flyer";

export type CardShop = {
  shop_name: string;
  slug: string;
  logo_url?: string | null;
  location?: string | null;
  whatsapp_number?: string | null;
  phone?: string | null;
  business_category?: string | null;
  verified?: boolean;
  bio?: string | null;
};

export const SHOP_BASE_URL = "https://kivoragh.shop";

// Canvas drawing needs literal colours (no CSS variables); these mirror the brand palette.
export const CARD_THEMES: Record<CardTheme, { label: string; bg: string; bg2: string; fg: string; sub: string; accent: string; qrDark: string; qrLight: string }> = {
  orange: { label: "Kivora Orange", bg: "#F97316", bg2: "#EA580C", fg: "#FFFFFF", sub: "#FFEDD5", accent: "#18181B", qrDark: "#18181B", qrLight: "#FFFFFF" },
  slate: { label: "Dark Slate", bg: "#18181B", bg2: "#27272A", fg: "#FFFFFF", sub: "#A1A1AA", accent: "#F97316", qrDark: "#18181B", qrLight: "#FFFFFF" },
  white: { label: "Clean White", bg: "#FFFFFF", bg2: "#FFF7ED", fg: "#18181B", sub: "#52525B", accent: "#F97316", qrDark: "#18181B", qrLight: "#FFFFFF" },
};

export const shopUrl = (slug: string) => `${SHOP_BASE_URL}/shop/${slug}`;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number, size: number, weight = 800) {
  let s = size;
  do {
    ctx.font = `${weight} ${s}px Outfit, Figtree, sans-serif`;
    if (ctx.measureText(text).width <= maxW) break;
    s -= 2;
  } while (s > 14);
  return s;
}

async function drawLogo(ctx: CanvasRenderingContext2D, shop: CardShop, x: number, y: number, size: number, t: (typeof CARD_THEMES)[CardTheme]) {
  ctx.save();
  roundRect(ctx, x, y, size, size, size * 0.22);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.clip();
  const img = shop.logo_url ? await loadImage(shop.logo_url) : null;
  if (img) {
    const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight);
    const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
    ctx.drawImage(img, x + (size - w) / 2, y + (size - h) / 2, w, h);
  } else {
    ctx.fillStyle = t.accent === "#18181B" ? "#F97316" : t.accent;
    ctx.font = `800 ${size * 0.5}px Outfit, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(shop.shop_name.charAt(0).toUpperCase(), x + size / 2, y + size / 2);
  }
  ctx.restore();
}

async function drawQr(ctx: CanvasRenderingContext2D, url: string, x: number, y: number, size: number, t: (typeof CARD_THEMES)[CardTheme]) {
  const qr = await QRCode.toDataURL(url, { margin: 4, width: size * 2, errorCorrectionLevel: "H", color: { dark: t.qrDark, light: t.qrLight } });
  const img = await loadImage(qr);
  ctx.save();
  roundRect(ctx, x - 12, y - 12, size + 24, size + 24, 24);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  if (img) ctx.drawImage(img, x, y, size, size);
  ctx.restore();
}

function verified(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number) {
  ctx.save();
  ctx.font = `700 ${22 * scale}px Figtree, sans-serif`;
  const label = "✓ Kivora Verified";
  const w = ctx.measureText(label).width + 28 * scale;
  roundRect(ctx, x, y, w, 38 * scale, 19 * scale);
  ctx.fillStyle = "#16A34A";
  ctx.fill();
  ctx.fillStyle = "#FFFFFF";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(label, x + 14 * scale, y + 19 * scale);
  ctx.restore();
}

export async function renderShopCard(shop: CardShop, format: CardFormat, theme: CardTheme): Promise<HTMLCanvasElement> {
  if (document.fonts?.ready) await document.fonts.ready;
  const t = CARD_THEMES[theme];
  const url = shopUrl(shop.slug);
  const contact = shop.whatsapp_number || shop.phone || "";
  const canvas = document.createElement("canvas");
  const W = format === "card" ? 1050 : 1080;
  const H = format === "card" ? 600 : 1920;
  const scale = format === "card" ? 2 : 1;
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);

  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, t.bg);
  g.addColorStop(1, t.bg2);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // decorative circle
  ctx.globalAlpha = 0.08;
  ctx.fillStyle = t.fg;
  ctx.beginPath();
  ctx.arc(W * 0.95, H * 0.05, W * 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  if (format === "card") {
    // 3.5 x 2 inch finished size. 2100 x 1200 px export, with 36px design safe margins.
    // Phone strip stays white with near-black text in every theme for print legibility.
    const accent = theme === "orange" ? "#C2410C" : theme === "slate" ? "#27272A" : "#18181B";
    const ink = "#18181B";
    const pale = theme === "orange" ? "#FFF7ED" : theme === "slate" ? "#E4E4E7" : "#FAFAFA";
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, W, 14);
    ctx.fillStyle = pale;
    ctx.fillRect(716, 14, 334, 372);
    ctx.strokeStyle = "#E4E4E7";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(716, 36); ctx.lineTo(716, 368); ctx.stroke();

    const text = (value: string, x: number, y: number, maxW: number, size: number, weight = 700, color = ink) => {
      fitText(ctx, value, maxW, size, weight);
      ctx.fillStyle = color;
      ctx.fillText(value, x, y, maxW);
    };

    await drawLogo(ctx, shop, 44, 42, 110, t);
    text("SHOP ON KIVORA", 174, 78, 506, 28, 800, accent);
    text("Ghana's marketplace", 174, 112, 506, 23, 600, "#52525B");

    // Two lines keep long business names prominent without colliding with contact details.
    const name = shop.shop_name.trim() || "Kivora shop";
    const words = name.split(/\s+/);
    let line1 = name, line2 = "";
    ctx.font = "800 55px Outfit, Figtree, sans-serif";
    if (ctx.measureText(name).width > 628 && words.length > 1) {
      let best = 1, score = Infinity;
      for (let i = 1; i < words.length; i++) {
        const left = words.slice(0, i).join(" ");
        const right = words.slice(i).join(" ");
        const width = Math.max(ctx.measureText(left).width, ctx.measureText(right).width);
        if (width < score) { best = i; score = width; }
      }
      line1 = words.slice(0, best).join(" ");
      line2 = words.slice(best).join(" ");
    }
    const nameWidth = 628;
    const fontSize = Math.min(fitText(ctx, line1, nameWidth, 55), line2 ? fitText(ctx, line2, nameWidth, 55) : 55);
    ctx.font = `800 ${fontSize}px Outfit, Figtree, sans-serif`;
    ctx.fillStyle = ink;
    ctx.fillText(line1, 44, 214, nameWidth);
    if (line2) ctx.fillText(line2, 44, 271, nameWidth);
    const detailY = line2 ? 307 : 269;
    if (shop.business_category) text(shop.business_category, 44, detailY, 628, 28, 700, "#3F3F46");
    if (shop.location) text(shop.location, 44, detailY + 34, 628, 25, 600, "#52525B");
    if (shop.verified) text("✓ Kivora Verified", 44, 370, 628, 22, 700, "#166534");

    // Draw QR modules directly at integer dimensions; preserve four-module white quiet zone.
    const qr = QRCode.create(url, { errorCorrectionLevel: "H" });
    const modules = qr.modules.size;
    const cell = Math.floor(260 / (modules + 8));
    const side = (modules + 8) * cell;
    const qx = Math.floor(883 - side / 2), qy = 38;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(qx, qy, side, side);
    ctx.fillStyle = "#18181B";
    for (let row = 0; row < modules; row++) {
      for (let col = 0; col < modules; col++) {
        if (qr.modules.get(row, col)) ctx.fillRect(qx + (col + 4) * cell, qy + (row + 4) * cell, cell, cell);
      }
    }
    ctx.textAlign = "center";
    text("SCAN TO SHOP", 883, 327, 294, 27, 800, ink);
    text(url.replace("https://", ""), 883, 357, 294, 23, 600, "#52525B");
    ctx.textAlign = "left";

    ctx.fillStyle = ink;
    ctx.fillRect(0, 386, W, 6);
    ctx.fillStyle = accent;
    ctx.fillRect(44, 421, 8, 127);
    const digits = (v: string) => v.replace(/\D/g, "").replace(/^233/, "0");
    const primary = (shop.phone?.trim() || shop.whatsapp_number?.trim() || "");
    const secondary = (shop.phone?.trim() && shop.whatsapp_number?.trim() && digits(shop.phone) !== digits(shop.whatsapp_number) ? shop.whatsapp_number : "").trim();
    if (primary) {
      text(secondary || (shop.phone && !shop.whatsapp_number) ? "CALL US" : shop.phone ? "CALL / WHATSAPP" : "WHATSAPP / CONTACT", 70, 446, 936, 26, 800, "#3F3F46");
      text(primary, 70, secondary ? 509 : 539, 936, secondary ? 65 : 82, 800, ink);
      if (secondary) text("WhatsApp: " + secondary, 70, 558, 936, 40, 800, ink);
    } else {
      text("VISIT OUR ONLINE SHOP", 70, 451, 936, 26, 800, "#3F3F46");
      text(url.replace("https://", ""), 70, 538, 936, 56, 800, ink);
    }
  } else {
    ctx.textAlign = "center";
    ctx.font = "800 40px Outfit, sans-serif";
    ctx.fillStyle = t.fg;
    ctx.fillText("KIVORA GH", W / 2, 130);
    await drawLogo(ctx, shop, W / 2 - 130, 220, 260, t);
    ctx.textAlign = "center";
    const nameSize = fitText(ctx, shop.shop_name, W - 140, 92);
    ctx.fillStyle = t.fg;
    ctx.fillText(shop.shop_name, W / 2, 600 + (92 - nameSize) / 3);
    let y = 660;
    if (shop.business_category) {
      ctx.font = "700 34px Figtree, sans-serif";
      ctx.fillStyle = t.sub;
      ctx.fillText(shop.business_category.toUpperCase(), W / 2, y);
      y += 30;
    }
    if (shop.verified) {
      ctx.font = "700 33px Figtree, sans-serif";
      const w = ctx.measureText("✓ Kivora Verified").width + 42;
      verified(ctx, W / 2 - w / 2, y, 1.5);
      ctx.textAlign = "center";
      y += 70;
    }
    ctx.font = "600 38px Figtree, sans-serif";
    ctx.fillStyle = t.fg;
    y += 60;
    if (shop.location) { ctx.fillText(shop.location, W / 2, y); y += 60; }
    if (contact) { ctx.fillText(`Call / WhatsApp ${contact}`, W / 2, y); y += 60; }
    await drawQr(ctx, url, W / 2 - 250, 1130, 500, t);
    ctx.textAlign = "center";
    ctx.font = "800 46px Outfit, sans-serif";
    ctx.fillStyle = t.fg;
    ctx.fillText("Scan to visit our shop", W / 2, 1745);
    ctx.font = "600 32px Figtree, sans-serif";
    ctx.fillStyle = t.sub;
    ctx.fillText(url.replace("https://", ""), W / 2, 1810);
  }
  return canvas;
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not create image"))), "image/png"));
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Auto-designed cover banner (1600x500) from shop details, for sellers without one. */
export async function renderShopCover(shop: CardShop): Promise<HTMLCanvasElement> {
  if (document.fonts?.ready) await document.fonts.ready;
  const W = 1600, H = 500;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "#F97316"); g.addColorStop(1, "#C2410C");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#FFFFFF";
  for (const [x, y, r, a] of [[1450, 60, 260, 0.1], [1200, 520, 200, 0.08], [80, -40, 140, 0.07]] as const) {
    ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = "right";
  ctx.font = "800 120px Outfit, sans-serif";
  ctx.fillStyle = "rgba(255,255,255,0.95)";
  const s = fitText(ctx, shop.shop_name, 900, 110);
  ctx.fillText(shop.shop_name, W - 90, 260 + (110 - s) / 3);
  ctx.font = "700 36px Figtree, sans-serif";
  ctx.fillStyle = "#FFEDD5";
  const line = [shop.business_category, shop.location].filter(Boolean).join("  •  ");
  if (line) ctx.fillText(line, W - 90, 320);
  ctx.font = "700 28px Figtree, sans-serif";
  ctx.fillStyle = "#FFFFFF";
  ctx.fillText("Shop now on Kivora", W - 90, 390);
  return c;
}

/** Monogram logo (512x512) from the shop name. */
export async function renderShopLogo(shop: CardShop): Promise<HTMLCanvasElement> {
  if (document.fonts?.ready) await document.fonts.ready;
  const c = document.createElement("canvas"); c.width = 512; c.height = 512;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 512, 512);
  g.addColorStop(0, "#F97316"); g.addColorStop(1, "#9A3412");
  ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 10;
  ctx.beginPath(); ctx.arc(256, 256, 200, 0, Math.PI * 2); ctx.stroke();
  const initials = shop.shop_name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "K";
  ctx.fillStyle = "#FFFFFF"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = `800 ${initials.length > 1 ? 170 : 220}px Outfit, sans-serif`;
  ctx.fillText(initials, 256, 266);
  return c;
}
