import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2 } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export function ProductGallery({ images, alt, overlay }: { images: string[]; alt: string; overlay?: React.ReactNode }) {
  const [index, setIndex] = useState(0);
  const [open,setOpen]=useState(false);
  const [failed,setFailed]=useState<Record<string,boolean>>({});
  const markFailed=(url:string)=>setFailed(v=>({...v,[url]:true}));
  const start = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const n = images.length;
  const i = Math.min(index, Math.max(0, n - 1));
  const go = (delta: number) => { if (n > 1) setIndex((i + delta + n) % n); };
  const swipe = {
    onTouchStart: (e: React.TouchEvent) => { swiped.current = false; start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; },
    onTouchEnd: (e: React.TouchEvent) => {
      if (!start.current) return;
      const dx = e.changedTouches[0].clientX - start.current.x;
      const dy = e.changedTouches[0].clientY - start.current.y;
      start.current = null;
      if (n > 1 && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { swiped.current = true; go(dx < 0 ? 1 : -1); }
    },
    onTouchCancel: () => { start.current = null; swiped.current = false; },
  };

  const arrows = n > 1 && <>
    <button type="button" aria-label="Previous photo" onClick={() => go(-1)} className="absolute left-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full border border-border bg-card text-foreground"><ChevronLeft size={21}/></button>
    <button type="button" aria-label="Next photo" onClick={() => go(1)} className="absolute right-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full border border-border bg-card text-foreground"><ChevronRight size={21}/></button>
  </>;
  const thumbnails = n > 1 && <div className="flex gap-2 overflow-x-auto px-3 py-3 scrollbar-none">
    {images.map((img, k) => <button key={k} type="button" aria-label={`View photo ${k + 1}`} aria-pressed={i === k} onClick={() => setIndex(k)} className={`h-16 w-16 shrink-0 overflow-hidden rounded border-2 bg-product-backdrop ${i === k ? "border-primary" : "border-border"}`}>
      {failed[img]?<span className="grid h-full place-items-center text-[10px] text-muted-foreground">No photo</span>:<img src={img} alt="" width={64} height={64} loading="lazy" decoding="async" onError={()=>markFailed(img)} className="h-full w-full object-contain"/>}
    </button>)}
  </div>;

  if (!n) return <div className="relative grid aspect-square place-items-center bg-product-backdrop text-muted-foreground"><span className="text-sm">Photo unavailable</span>{overlay}</div>;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <div className="reference-gallery-rail flex snap-x snap-mandatory gap-2 overflow-x-auto p-2 scrollbar-none md:hidden" aria-label="Product photos">{images.map((img,k)=><button key={img} type="button" aria-label={"Enlarge photo "+(k+1)} onClick={()=>{setIndex(k);setOpen(true);}} className={"reference-gallery-slide aspect-square shrink-0 snap-start overflow-hidden rounded-md bg-card "+(n===1?"w-full":"w-[87%]")}>{failed[img]?<span className="grid h-full place-items-center text-sm text-muted-foreground">Photo unavailable</span>:<img src={img} alt={alt+" – "+(k+1)} width={800} height={800} loading={k===0?"eager":"lazy"} decoding="async" onError={()=>markFailed(img)} className="h-full w-full object-contain"/>}</button>)}</div>
      <div className="relative hidden aspect-square bg-product-backdrop md:block lg:aspect-[4/3]" {...swipe}>
        <DialogTrigger asChild>
          <button type="button" aria-label="Enlarge product photo" onClick={e => { if (swiped.current) { e.preventDefault(); swiped.current = false; } }} className="h-full w-full">
            {failed[images[i]]?<span className="grid h-full place-items-center text-sm text-muted-foreground">Photo unavailable</span>:<img src={images[i]} alt={alt} width={800} height={800} fetchPriority={i===0?"high":"auto"} decoding="async" onError={()=>markFailed(images[i])} className="h-full w-full object-contain"/>}
            <span className="absolute bottom-3 left-3 grid h-9 w-9 place-items-center rounded-full border border-border bg-card text-foreground"><Maximize2 size={17}/></span>
          </button>
        </DialogTrigger>
        {arrows}
        <span aria-live="polite" className="absolute bottom-3 right-3 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold">{i + 1} / {n}</span>
        {overlay}
      </div>
      <div className="hidden md:block">{thumbnails}</div>

      <DialogContent aria-describedby={undefined} className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-4xl overflow-y-auto rounded-2xl p-3 sm:p-5">
        <DialogTitle className="mr-10 text-sm">{alt} · {i + 1} / {n}</DialogTitle>
        <div className="relative flex h-[min(60dvh,600px)] items-center justify-center rounded-xl bg-product-backdrop" {...swipe}>
          {failed[images[i]]?<span className="text-sm text-muted-foreground">Photo unavailable</span>:<img src={images[i]} alt={alt} onError={()=>markFailed(images[i])} className="max-h-full max-w-full object-contain"/>}
          {arrows}
        </div>
        {thumbnails}
      </DialogContent>
    </Dialog>
  );
}
