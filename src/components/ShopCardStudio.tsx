import { useEffect, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { CARD_THEMES, canvasToBlob, downloadBlob, renderShopCard, type CardFormat, type CardShop, type CardTheme } from "@/lib/shop-card";

/** Pick a format + theme, preview it live, and download a PNG. */
export function ShopCardStudio({ shop }: { shop: CardShop }) {
  const [format, setFormat] = useState<CardFormat>("card");
  const [theme, setTheme] = useState<CardTheme>("orange");
  const [blob, setBlob] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  const [failed, setFailed] = useState(false);
  const { shop_name, slug, logo_url, location, whatsapp_number, phone, business_category, verified, bio } = shop;

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    setBlob(null);
    setPreview(null);
    setFailed(false);
    renderShopCard({ shop_name, slug, logo_url, location, whatsapp_number, phone, business_category, verified, bio }, format, theme)
      .then(canvasToBlob)
      .then((b) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(b);
        setBlob(b);
        setPreview(objectUrl);
      })
      .catch(() => { if (!cancelled) { setFailed(true); toast.error("Couldn't build the card"); } });
    return () => {
      cancelled = true;
      if (objectUrl) setTimeout(() => URL.revokeObjectURL(objectUrl!), 1000);
    };
  }, [shop_name, slug, logo_url, location, whatsapp_number, phone, business_category, verified, bio, format, theme]);

  const pill = (active: boolean) =>
    `min-h-11 rounded-xl border px-3 py-2 text-xs font-semibold transition ${active ? "border-primary bg-primary-soft text-foreground" : "border-border bg-card text-muted-foreground"}`;

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={format === "card"} className={pill(format === "card")} onClick={() => setFormat("card")}>Business card</button>
        <button type="button" aria-pressed={format === "flyer"} className={pill(format === "flyer")} onClick={() => setFormat("flyer")}>Social flyer</button>
      </div>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(CARD_THEMES) as CardTheme[]).map((k) => (
          <button type="button" key={k} aria-pressed={theme === k} className={pill(theme === k)} onClick={() => setTheme(k)}>
            {CARD_THEMES[k].label}
          </button>
        ))}
      </div>
      <div className="grid min-w-0 place-items-center rounded-2xl border border-border bg-muted/40 p-2 sm:p-3">
        {preview ? (
          <img
            src={preview}
            alt={`${shop.shop_name} ${format === "card" ? "business card" : "flyer"} preview`}
            className={`max-w-full shadow-soft ${format === "card" ? "h-auto w-full" : "max-h-[60dvh] w-auto object-contain"}`}
          />
        ) : failed ? (
          <div className="p-4 text-center text-sm text-muted-foreground">Card preview unavailable. Try changing the theme or reopening the shop card.</div>
        ) : (
          <div className="grid h-48 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div>
        )}
      </div>
      {format === "card" && <div className="rounded-xl border border-border bg-card p-3 text-xs leading-relaxed text-muted-foreground"><p className="font-semibold text-foreground">Print size: 3.5 × 2 inches (88.9 × 50.8 mm)</p><p className="mt-1">High-resolution PNG · 2100 × 1200 pixels. Set the finished size in your print software; the image contains no added bleed. Scan-test the QR code before printing in bulk.</p>{!(phone?.trim() || whatsapp_number?.trim()) && <p className="mt-2 font-medium text-foreground">No contact number is set for this shop. Add a public contact number in seller settings to display it here.</p>}</div>}
      <button
        type="button"
        disabled={!blob}
        onClick={() => blob && downloadBlob(blob, `${shop.slug}-kivora-${format}.png`)}
        className="inline-flex w-full items-center justify-center gap-2 min-h-12 rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground disabled:opacity-60"
      >
        <Download size={16} /> Download {format === "card" ? "business card" : "flyer"}
      </button>
    </div>
  );
}
