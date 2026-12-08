import { KIVORA_VERIFIED_COLOR, KIVORA_VERIFIED_CHECK } from "@/lib/verification-brand";
// Browser-only: draws a shop business card or social flyer onto a canvas and returns a PNG blob.
import QRCode from "qrcode";
import kivoraIcon from "@/assets/kivora-icon.png";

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

function drawVerificationIcon(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 64, size / 64);
  ctx.beginPath();
  ctx.arc(32, 32, 30, 0, Math.PI * 2);
  ctx.fillStyle = KIVORA_VERIFIED_COLOR;
  ctx.fill();
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = 7;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke(new Path2D(KIVORA_VERIFIED_CHECK));
  ctx.restore();
}

function verified(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number) {
  ctx.save();
  ctx.font = `700 ${22 * scale}px Figtree, sans-serif`;
  const label = "Kivora Verified";
  const w = ctx.measureText(label).width + 60 * scale;
  roundRect(ctx, x, y, w, 38 * scale, 19 * scale);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  drawVerificationIcon(ctx, x + 8 * scale, y + 4 * scale, 30 * scale);
  ctx.fillStyle = "#27272A";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(label, x + 44 * scale, y + 19 * scale);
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
    // 3.5 x 2 in at 600 pixels/inch. Flat artwork, not a photographic mockup.
    const accent = theme === "slate" ? "#475569" : "#F97316";
    const accentDark = theme === "slate" ? "#334155" : "#C2410C";
    const ink = "#18181B";
    const pale = theme === "slate" ? "#F1F5F9" : "#FFF1E5";
    const band = theme === "white" ? "#F4F4F5" : "#232326";
    const bandFg = theme === "white" ? ink : "#FFFFFF";
    const bandSub = theme === "white" ? "#52525B" : "#E4E4E7";
    const text = (value: string, x: number, y: number, maxW: number, size: number, weight = 700, color = ink) => {
      fitText(ctx, value, maxW, size, weight);
      ctx.fillStyle = color;
      ctx.fillText(value, x, y, maxW);
    };
    const pill = (x: number, y: number, w: number, h: number, color: string, r = 14) => {
      roundRect(ctx, x, y, w, h, r);
      ctx.fillStyle = color;
      ctx.fill();
    };
    const icon = (kind: "phone" | "pin" | "bag" | "link" | "chat" | "check", x: number, y: number, size: number, color: string) => {
      ctx.save(); ctx.translate(x, y); ctx.scale(size / 24, size / 24);
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.beginPath();
      if (kind === "phone") {
        ctx.moveTo(6, 3); ctx.lineTo(10, 7); ctx.lineTo(8, 10);
        ctx.quadraticCurveTo(10, 15, 15, 17); ctx.lineTo(18, 14);
        ctx.lineTo(22, 18); ctx.lineTo(20, 21);
        ctx.quadraticCurveTo(17, 24, 9, 17); ctx.quadraticCurveTo(1, 10, 3, 5); ctx.closePath();
      } else if (kind === "pin") {
        ctx.moveTo(12, 22); ctx.bezierCurveTo(8, 17, 4, 13, 4, 9); ctx.arc(12, 9, 8, Math.PI, 0); ctx.bezierCurveTo(20, 13, 16, 17, 12, 22);
        ctx.moveTo(15, 9); ctx.arc(12, 9, 3, 0, Math.PI * 2);
      } else if (kind === "bag") {
        ctx.rect(4, 8, 16, 13); ctx.moveTo(8, 8); ctx.lineTo(8, 6); ctx.arc(12, 6, 4, Math.PI, 0); ctx.lineTo(16, 8);
      } else if (kind === "link") {
        ctx.moveTo(10, 14); ctx.lineTo(14, 10); ctx.moveTo(12, 6); ctx.lineTo(16, 2); ctx.quadraticCurveTo(20, 0, 22, 5); ctx.quadraticCurveTo(24, 7, 18, 13);
        ctx.moveTo(12, 18); ctx.lineTo(8, 22); ctx.quadraticCurveTo(4, 24, 2, 19); ctx.quadraticCurveTo(0, 17, 6, 11);
      } else if (kind === "chat") {
        ctx.moveTo(4, 16); ctx.lineTo(2, 22); ctx.lineTo(8, 20); ctx.arc(12, 11, 10, 2, 2 + Math.PI * 1.8);
      } else {
        ctx.moveTo(5, 12); ctx.lineTo(10, 17); ctx.lineTo(20, 7);
      }
      ctx.stroke(); ctx.restore();
    };
    ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, W, H);
    // Curved corner accents remain outside content and QR safety areas.
    const corner = ctx.createLinearGradient(830, 0, W, 160);
    corner.addColorStop(0, accent); corner.addColorStop(1, accentDark);
    ctx.fillStyle = corner; ctx.beginPath(); ctx.moveTo(810, 0); ctx.lineTo(W, 0); ctx.lineTo(W, 144); ctx.quadraticCurveTo(978, 52, 810, 0); ctx.fill();
    ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(875, H); ctx.lineTo(W, H); ctx.lineTo(W, 526); ctx.quadraticCurveTo(980, 577, 875, H); ctx.fill();
    // Platform header uses the existing brand asset rather than an invented mark.
    const brand = await loadImage(kivoraIcon);
    if (brand) ctx.drawImage(brand, 40, 36, 52, 52);
    text("Kivora", brand ? 102 : 40, 77, 196, 47, 800, ink);
    ctx.fillStyle = "#D4D4D8"; ctx.fillRect(286, 38, 2, 47);
    text("Shop on Kivora", 310, 69, 350, 27, 700, "#3F3F46");

    // Seller identity; retain uploaded logo aspect ratio and dynamic shop fields.
    pill(40, 152, 168, 168, pale, 48);
    await drawLogo(ctx, shop, 51, 163, 146, t);
    const name = shop.shop_name.trim() || "Kivora shop";
    const words = name.split(/\s+/);
    let line1 = name, line2 = "";
    const nameWidth = 472;
    ctx.font = "800 52px Outfit, Figtree, sans-serif";
    if (ctx.measureText(name).width > nameWidth && words.length > 1) {
      let best = 1, score = Infinity;
      for (let i = 1; i < words.length; i++) {
        const w = Math.max(ctx.measureText(words.slice(0,i).join(" ")).width, ctx.measureText(words.slice(i).join(" ")).width);
        if (w < score) { score = w; best = i; }
      }
      line1 = words.slice(0,best).join(" "); line2 = words.slice(best).join(" ");
    }
    const nameSize = Math.min(fitText(ctx,line1,nameWidth,52),line2 ? fitText(ctx,line2,nameWidth,52) : 52);
    ctx.font = `800 ${nameSize}px Outfit, Figtree, sans-serif`; ctx.fillStyle = ink;
    ctx.fillText(line1, 230, line2 ? 165 : 188, nameWidth);
    if (line2) ctx.fillText(line2, 230, 219, nameWidth);
    pill(230, line2 ? 231 : 201, 104, 5, accent, 2);
    let detailY = line2 ? 270 : 244;
    if (shop.business_category) {
      icon("bag", 230, detailY - 24, 26, accentDark);
      text(shop.business_category, 266, detailY, 434, 28, 700, "#3F3F46"); detailY += 38;
    }
    if (shop.location) {
      icon("pin", 230, detailY - 24, 26, accentDark);
      text(shop.location, 266, detailY, 434, 27, 600, "#3F3F46"); detailY += 38;
    }
    if (shop.verified) {
      const y = Math.min(detailY - 23, 329);
      pill(230, y, 270, 39, pale, 19);
      drawVerificationIcon(ctx, 239, y + 5, 29);
      text("Kivora Verified", 280, y + 27, 180, 22, 800, ink);
    }
    ctx.fillStyle = "#E4E4E7"; ctx.fillRect(718, 106, 2, 261);
    // Real QR: integer modules with a four-module white quiet zone.
    const qr = QRCode.create(url, { errorCorrectionLevel: "H" });
    const modules = qr.modules.size;
    const cell = Math.floor(258 / (modules + 8));
    const side = (modules + 8) * cell;
    const qx = Math.floor(875 - side / 2), qy = 88;
    ctx.fillStyle = "#FFFFFF"; ctx.fillRect(qx, qy, side, side);
    ctx.fillStyle = ink;
    for (let row = 0; row < modules; row++) {
      for (let col = 0; col < modules; col++) {
        if (qr.modules.get(row,col)) ctx.fillRect(qx + (col + 4) * cell, qy + (row + 4) * cell, cell, cell);
      }
    }
    pill(750, 351, 250, 39, accentDark, 13);
    ctx.textAlign = "center"; text("Scan to shop", 875, 378, 218, 25, 800, "#FFFFFF"); ctx.textAlign = "left";

    // Large contact band; clean white theme offers an ink-saving alternative.
    pill(0, 402, W, 133, band, 0);
    const digits = (v: string) => v.replace(/\D/g, "").replace(/^233/, "0");
    const displayPhone = (v: string) => {
      const local = digits(v);
      return /^0\d{9}$/.test(local) ? `${local.slice(0,3)} ${local.slice(3,6)} ${local.slice(6)}` : v;
    };
    const primary = shop.phone?.trim() || shop.whatsapp_number?.trim() || "";
    const secondary = shop.phone?.trim() && shop.whatsapp_number?.trim() && digits(shop.phone) !== digits(shop.whatsapp_number) ? shop.whatsapp_number.trim() : "";
    pill(40, 429, 75, 75, accentDark, 20);
    icon(primary ? "phone" : "link", 58, 447, 39, "#FFFFFF");
    ctx.fillStyle = theme === "white" ? "#D4D4D8" : "#52525B"; ctx.fillRect(132, 429, 2, 75);
    if (primary) {
      const label = secondary || (shop.phone && !shop.whatsapp_number) ? "CALL US" : shop.phone ? "CALL / WHATSAPP" : "WHATSAPP / CONTACT";
      text(label, 151, 444, secondary ? 500 : 850, 20, 800, bandSub);
      text(displayPhone(primary), 151, 507, secondary ? 500 : 850, secondary ? 64 : 78, 800, bandFg);
      if (secondary) {
        ctx.fillStyle = theme === "white" ? "#D4D4D8" : "#52525B"; ctx.fillRect(668, 429, 2, 75);
        pill(687, 443, 44, 44, "#166534", 22); icon("chat", 696, 452, 26, "#FFFFFF");
        text("WhatsApp", 745, 451, 265, 23, 800, bandSub);
        text(displayPhone(secondary), 745, 491, 265, 32, 800, bandFg);
      }
    } else {
      text("VISIT OUR ONLINE SHOP", 151, 450, 850, 24, 800, bandSub);
      text(url.replace("https://", ""), 151, 503, 850, 48, 800, bandFg);
    }
    icon("link", 43, 553, 28, accentDark);
    text(url.replace("https://", ""), 85, 577, 804, 30, 700, ink);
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
      const w = ctx.measureText("Kivora Verified").width + 90;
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
