import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { X, ImagePlus, Loader2, ChevronDown, Camera, Globe, Star, Sparkles } from "lucide-react";
import { MealOptionsEditor } from "@/components/MealOptionsEditor";
import { ImageFinder } from "@/components/ImageFinder";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useCategories, useSubcategories, groupSubcategories } from "@/lib/categories";
import { formatGHC } from "@/lib/store";

type ProductRow = {
  id?: string;
  name?: string;
  description?: string | null;
  price?: number | string;
  old_price?: number | string | null;
  image_url?: string | null;
  image_urls?: string[] | null;
  stock?: number;
  discount?: number | null;
  category?: string | null;
  product_type?: string | null;
  subcategory_id?: string | null;
  approval_status?: string;
};

const MAX_MB = 5;
const MAX_PHOTOS = 8;

export function ProductForm({
  initial,
  onSaved,
  asAdmin = false,
}: {
  initial?: ProductRow;
  onSaved?: () => void;
  asAdmin?: boolean;
}) {
  const { user } = useAuth();
  const { data: categories = [] } = useCategories();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [finder, setFinder] = useState(false);

  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [price, setPrice] = useState(initial?.price != null ? String(initial.price) : "");
  const [oldPrice, setOldPrice] = useState(initial?.old_price != null ? String(initial.old_price) : "");
  const [stock, setStock] = useState(initial?.stock != null ? String(initial.stock) : "1");
  const [productType,setProductType]=useState<"marketplace"|"food">(initial?.product_type==="food"?"food":"marketplace");
  const [category, setCategory] = useState(initial?.category ?? "");
  const [subcategoryId,setSubcategoryId]=useState(initial?.subcategory_id??"");
  const parent=categories.find(c=>c.name===category);
  const subcategories=useSubcategories(parent?.id);
  const subcategoryGroups=groupSubcategories(subcategories.data??[]);
  const [images, setImages] = useState<string[]>(() => {
    const list = initial?.image_urls?.length ? [...initial.image_urls] : [];
    if (initial?.image_url && !list.includes(initial.image_url)) list.unshift(initial.image_url);
    return list;
  });
  const [linkUrl, setLinkUrl] = useState("");
  const addImage = (u: string) => setImages((l) => (l.includes(u) || l.length >= MAX_PHOTOS ? l : [...l, u]));
  const [uploading, setUploading] = useState(false);
  // Automatic clean-up: each cleaned photo remembers the seller's own photo so they can switch back.
  const [autoClean, setAutoClean] = useState(true);
  const originals = useRef(new Map<string, File>());
  const [pairs, setPairs] = useState<Record<string, { cleaned: string; original?: string }>>({});
  const [swapping, setSwapping] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showMore, setShowMore] = useState(true);
  const [previewOpen,setPreviewOpen]=useState(false);
  const uploadLock=useRef(false),saveLock=useRef(false);
  const [progress,setProgress]=useState<{done:number;total:number}|null>(null);
  const [showUrl, setShowUrl] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Auto-derive the discount badge from price vs. old price — no manual math.
  const discount = useMemo(() => {
    const p = Number(price);
    const o = Number(oldPrice);
    if (!p || !o || o <= p) return null;
    return Math.round(((o - p) / o) * 100);
  }, [price, oldPrice]);

  useEffect(() => {
    if (initial?.old_price || initial?.description || (initial?.stock ?? 1) !== 1) setShowMore(true);
  }, [initial]);

  const storePhoto=async(body:Blob,extension:string|undefined)=>{
    if(!user)throw Error("Please log in first");
    const ext=(extension||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"").slice(0,8)||"jpg";
    const path=user.id+"/products/"+crypto.randomUUID()+"."+ext;
    const {error}=await supabase.storage.from("product-images").upload(path,body,{upsert:false,contentType:body.type||"image/jpeg"});
    if(error)throw error;
    return supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl;
  };

  // Switch one photo between the cleaned version and the seller's own photo.
  const swapPhoto=async(shown:string)=>{
    const pair=Object.values(pairs).find(p=>p.cleaned===shown||p.original===shown);
    if(!pair||swapping||uploadLock.current||saveLock.current)return;
    setSwapping(shown);
    try{
      let next:string;
      if(shown===pair.cleaned){
        const file=originals.current.get(pair.cleaned);
        if(!pair.original&&!file)return;
        next=pair.original??await storePhoto(file as File,(file as File).name.split(".").pop());
        setPairs(p=>({...p,[pair.cleaned]:{cleaned:pair.cleaned,original:next}}));
      }else next=pair.cleaned;
      setImages(l=>l.map(u=>u===shown?next:u));
    }catch(err){toast.error(err instanceof Error?err.message:"Could not switch photo");}
    finally{setSwapping(null);}
  };

  const uploadFiles=async(files:File[])=>{
    if(uploadLock.current||saveLock.current||!user)return;
    const room=MAX_PHOTOS-images.length;
    if(room<=0)return toast.error("Maximum "+MAX_PHOTOS+" photos");
    const batch=files.slice(0,room);
    if(!batch.length)return;
    if(files.length>room)toast.info("Only "+room+" photo slots remain.");
    uploadLock.current=true;setUploading(true);setProgress({done:0,total:batch.length});
    let done=0,success=0,cleanedCount=0,keptAsTaken=0,cleanFailed=0;
    try{
      for(const file of batch){
        try{
          if(!file.type.startsWith("image/"))throw Error("Choose an image file");
          if(file.size>MAX_MB*1024*1024)throw Error("Image exceeds "+MAX_MB+" MB");
          let body:Blob=file,cleaned=false;
          if(autoClean){
            const {cleanProductPhoto}=await import("@/lib/studio-photo-run");
            const result=await cleanProductPhoto(file);
            if(result.cleaned){body=result.blob;cleaned=true;}else if(result.reason==="unavailable")cleanFailed++;else keptAsTaken++;
          }
          const url=await storePhoto(body,cleaned?(body.type==="image/webp"?"webp":"jpg"):file.name.split(".").pop());
          if(cleaned){originals.current.set(url,file);setPairs(p=>({...p,[url]:{cleaned:url}}));cleanedCount++;}
          addImage(url);success++;
        }catch(err){toast.error(file.name+": "+(err instanceof Error?err.message:"Upload failed"));}
        finally{done++;setProgress({done,total:batch.length});}
      }
      if(success)toast.success(success+" photo(s) added"+(cleanedCount?" · "+cleanedCount+" cleaned up":""));
      if(keptAsTaken)toast.info(keptAsTaken+" photo(s) kept as taken: the product was hard to separate from the background.");
      if(cleanFailed)toast.info("Photo clean-up was not available, so "+cleanFailed+" photo(s) were added as taken.");
    }finally{uploadLock.current=false;setUploading(false);setProgress(null);}
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = "Give your product a name";
    else if (name.trim().length > 120) e.name = "Keep the name under 120 characters";
    const p = Number(price);
    if (!price.trim()) e.price = "Enter a price";
    else if (!Number.isFinite(p) || p <= 0) e.price = "Price must be greater than 0";
    if (oldPrice.trim()) {
      const o = Number(oldPrice);
      if (!Number.isFinite(o) || o <= 0) e.oldPrice = "Enter a valid amount";
      else if (o <= p) e.oldPrice = "Old price should be higher than the price";
    }
    const s = Number(stock || 0);
    if (!Number.isInteger(s) || s < 0) e.stock = "Stock must be a whole number";
    if ((description ?? "").length > 2000) e.description = "Description is too long";
    if(subcategoryId&&(subcategoryId!==initial?.subcategory_id||category!==(initial?.category??""))&&(!subcategories.isSuccess||!subcategories.data?.some(s=>s.id===subcategoryId&&s.category_name===category)))e.subcategory="Choose a valid subcategory or leave it unassigned";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const save = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!user) return toast.error("Please log in first");
    if (uploadLock.current || uploading) return toast.error("Wait for the photos to finish uploading");
    if(saveLock.current)return;
    if (!validate()) {setShowMore(true);toast.error("Please fix the highlighted fields");requestAnimationFrame(()=>document.querySelector("[data-product-error]")?.scrollIntoView({block:"center"}));return;}

    saveLock.current=true;setBusy(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const payload: any = {
      name: name.trim(),
      description: description?.trim() || null,
      price: Number(price),
      old_price: oldPrice.trim() ? Number(oldPrice) : null,
      image_url: images[0] ?? null,
      image_urls: images,
      stock: Number(stock || 0),
      discount,
      category: category || null,
      product_type: productType,
      subcategory_id: subcategoryId || null,
    };
    if (!initial?.id) {
      payload.seller_id = asAdmin ? null : user.id;
      payload.approval_status = asAdmin ? "approved" : "pending";
    }
    try{
      let result;
      if(initial?.id){
        let query=supabase.from("products").update(payload).eq("id",initial.id);
        if(!asAdmin)query=query.eq("seller_id",user.id);
        result=await query.select("id");
      }else result=await supabase.from("products").insert(payload).select("id");
      if(result.error)throw result.error;
      if(result.data?.length!==1)throw Error("Could not confirm product save");
      toast.success(asAdmin?(initial?.id?"Product updated":"Product published"):(initial?.id?"Product changes saved":"Submitted for admin review"));
      onSaved?.();
    }catch(err){toast.error(err instanceof Error?err.message:"Could not confirm save. Check your inventory before retrying.");}
    finally{saveLock.current=false;setBusy(false);}

  };

  return (
    <form onSubmit={save} className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(260px,320px)] lg:items-start lg:gap-6">
      <fieldset disabled={busy} className="min-w-0 space-y-4 disabled:opacity-75">
      {/* Step 1 — photos */}
      <section className="rounded-2xl border border-border bg-card p-4 shadow-soft">
        <StepLabel n={1} title="Add photos" hint={`Up to ${MAX_PHOTOS} — front, back, side, packaging. First photo is the cover.`} />
        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); void uploadFiles(Array.from(e.dataTransfer.files ?? [])); }}
          className={`mt-3 rounded-xl border-2 border-dashed p-3 transition ${dragging ? "border-primary bg-primary/5" : "border-border"}`}
        >
          {images.length > 0 && (
            <div className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
              {images.map((u, k) => (
                <div key={u} className={`relative aspect-square overflow-hidden rounded-xl border-2 bg-muted ${k === 0 ? "border-primary" : "border-border"}`}>
                  <img src={u} alt={`Photo ${k + 1}`} className="h-full w-full object-contain" />
                  {k === 0 ? (
                    <span className="absolute left-1 top-1 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground">Cover</span>
                  ) : (
                    <button type="button" disabled={uploading} aria-label={`Set photo ${k+1} as cover`} onClick={() => setImages((l) => [u, ...l.filter((x) => x !== u)])} className="absolute left-1 top-1 flex items-center gap-0.5 rounded-full bg-card/90 px-1.5 py-0.5 text-[10px] font-semibold"><Star size={10} /> Cover</button>
                  )}
                  {(()=>{const pair=Object.values(pairs).find(p=>p.cleaned===u||p.original===u);if(!pair)return null;const isCleaned=pair.cleaned===u;return(
                    <button type="button" disabled={uploading||swapping!==null} aria-label={isCleaned?`Use my original photo ${k+1}`:`Use cleaned photo ${k+1}`} onClick={()=>void swapPhoto(u)} className="absolute inset-x-1 bottom-1 flex min-h-8 items-center justify-center gap-1 rounded-lg bg-card/95 px-1.5 text-[11px] font-semibold shadow-soft disabled:opacity-60">
                      {swapping===u?<Loader2 size={12} className="animate-spin"/>:<Sparkles size={12} className={isCleaned?"text-primary":"text-muted-foreground"}/>}{isCleaned?"Use my original":"Use cleaned"}
                    </button>);})()}
                  <button type="button" disabled={uploading} aria-label={`Remove photo ${k+1}`} onClick={() => setImages((l) => l.filter((x) => x !== u))} className="absolute right-1 top-1 rounded-full bg-destructive p-2 text-destructive-foreground"><X size={12} /></button>
                </div>
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button type="button" disabled={busy || uploading || images.length >= MAX_PHOTOS} onClick={() => cameraRef.current?.click()} className="flex items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-60">
              <Camera size={16} /> Take photo
            </button>
            <button type="button" disabled={busy || uploading || images.length >= MAX_PHOTOS} onClick={() => fileInputRef.current?.click()} className="flex items-center justify-center gap-2 rounded-lg border border-border px-3 py-2.5 text-sm font-semibold disabled:opacity-60">
              {uploading ? <Loader2 size={16} className="animate-spin" /> : <ImagePlus size={16} />} {uploading ? "Uploading…" : "From gallery"}
            </button>
            <button type="button" disabled={busy || uploading || images.length >= MAX_PHOTOS} onClick={() => { if (!name.trim()) return toast.error("Type the product name first (step 2)"); setFinder(true); }} className="flex items-center justify-center gap-2 rounded-lg border border-border px-3 py-2.5 text-sm font-semibold disabled:opacity-60">
              <Globe size={16} /> Find online
            </button>
          </div>
          {progress&&<div role="status" className="mt-3 space-y-1"><p className="text-xs">{autoClean?"Cleaning up and uploading photos":"Uploading photos"}: {progress.done} of {progress.total} completed</p><progress className="h-2 w-full accent-primary" value={progress.done} max={progress.total}/></div>}
          <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-2 rounded-lg bg-muted/60 p-2.5 text-left">
            <input type="checkbox" checked={autoClean} disabled={uploading} onChange={e=>setAutoClean(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-primary" />
            <span className="min-w-0 text-xs"><span className="flex items-center gap-1 font-semibold text-foreground"><Sparkles size={13} className="text-primary" /> Clean up my photos automatically</span><span className="block text-muted-foreground">Removes the background and centres your product on white. Your real item is never redrawn, and you can switch any photo back.</span></span>
          </label>
          <p className="mt-2 text-center text-xs text-muted-foreground">{images.length}/{MAX_PHOTOS} photos · Image files up to {MAX_MB}MB each</p>
          <input ref={fileInputRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { void uploadFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { void uploadFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        </div>
        <div className="mt-2">
          <button type="button" onClick={() => setShowUrl((v) => !v)} className="text-xs font-semibold text-primary">
            {showUrl ? "Hide link option" : "Paste an image link"}
          </button>
          {showUrl && (
            <div className="mt-2 flex gap-2">
              <input disabled={uploading} aria-label="Image URL" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://…" className="min-h-11 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 py-2 text-sm" />
              <button type="button" disabled={uploading || images.length>=MAX_PHOTOS} onClick={() => { if (/^https?:\/\//.test(linkUrl.trim())) { addImage(linkUrl.trim()); setLinkUrl(""); } else toast.error("Enter a valid link"); }} className="rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground">Add</button>
            </div>
          )}
        </div>
        {finder && (
          <ImageFinder initialQuery={name} onClose={() => setFinder(false)} onPick={(u) => { addImage(u); toast.success("Photo added"); }} />
        )}
      </section>

      {/* Step 2 — the essentials */}
      <section className="rounded-2xl border border-border bg-card p-4 shadow-soft">
        <StepLabel n={2} title="Product information" hint="Name and selling price are required. Category helps shoppers find your product." />
        <div className="mt-3 space-y-3">
          <Field label="Product name" error={errors.name}>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              placeholder="e.g. Nike Air Max 270 — Men's Sneakers"
              aria-label="Product name" className="min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
            />
          </Field>

          <Field label="Price (GH₵)" error={errors.price}>
            <input
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              inputMode="decimal"
              type="number"
              min="0"
              step="0.01"
              placeholder="0.00"
              aria-label="Price in Ghana cedis" className="min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-base font-semibold"
            />
          </Field>

          <Field label="Category">
            <select
              value={category ?? ""}
              onChange={(e) => { setCategory(e.target.value); setSubcategoryId(""); }}
              aria-label="Category" className="min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm text-foreground"
            >
              <option value="">No category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
              {category && !categories.some((c) => c.name === category) && (
                <option value={category}>{category}</option>
              )}
            </select>
          </Field>
          {category&&<Field label="Subcategory (optional)" error={errors.subcategory}>
            <select aria-label="Subcategory" value={subcategoryId} onChange={e=>setSubcategoryId(e.target.value)} disabled={!parent||subcategories.isPending||subcategories.isError} className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm disabled:opacity-60">
              <option value="">No subcategory</option>
              {subcategoryId&&!subcategories.data?.some(s=>s.id===subcategoryId)&&<option value={subcategoryId}>Current assignment</option>}
              {subcategoryGroups.map(g=><optgroup key={g.name} label={g.name}>{g.items.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>)}
            </select>
            {parent&&subcategories.isPending?<p className="mt-1 text-xs text-muted-foreground">Loading subcategories…</p>:subcategories.isError?<button type="button" onClick={()=>void subcategories.refetch()} className="min-h-11 text-xs font-semibold text-primary">Retry subcategories</button>:!subcategoryGroups.length?<p className="mt-1 text-xs text-muted-foreground">No subcategories available. You can still save under the main category.</p>:<p className="mt-1 text-xs text-muted-foreground">Help customers find this product in the right section.</p>}
          </Field>}
        </div>
      </section>

      {/* Step 3 — optional extras */}
      <section className="rounded-2xl border border-border bg-card shadow-soft">
        <button
          type="button"
          aria-expanded={showMore} onClick={() => setShowMore((v) => !v)}
          className="flex w-full items-center justify-between p-4"
        >
          <span className="text-left"><span className="block text-sm font-bold">3. Stock, pricing &amp; description</span><span className="text-xs text-muted-foreground">Review stock quantity before saving.</span></span>
          <ChevronDown size={18} className={`transition ${showMore ? "rotate-180" : ""}`} />
        </button>
        {showMore && (
          <div className="space-y-3 border-t border-border p-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Old price (GH₵)" error={errors.oldPrice}>
                <input
                  value={oldPrice}
                  onChange={(e) => setOldPrice(e.target.value)}
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Was…"
                  aria-label="Old price in Ghana cedis" className="min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                />
              </Field>
              <Field label="Stock quantity" error={errors.stock}>
                <input
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                  type="number"
                  min="0"
                  step="1"
                  aria-label="Stock quantity" className="min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                />
              </Field>
            </div>
            <p className="text-xs text-muted-foreground">Set stock to 0 when unavailable. Leave old price blank if there is no discount.</p>
            {discount != null && (
              <p className="rounded-lg bg-primary/10 px-3 py-2 text-xs font-semibold text-primary">
                Shoppers will see a −{discount}% discount badge.
              </p>
            )}
            <Field label="Description" error={errors.description}>
              <textarea
                value={description ?? ""}
                onChange={(e) => setDescription(e.target.value)}
                rows={4}
                maxLength={2000}
                placeholder="Colour, size, condition, what's included…"
                aria-label="Description" className="min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
              />
            </Field>
          </div>
        )}
      </section>

      {!asAdmin&&user&&initial?.id&&initial.product_type==="food"&&productType==="food"&&<MealOptionsEditor key={user.id+":"+initial.id} productId={initial.id} userId={user.id}/>}
      {!asAdmin&&productType==="food"&&initial?.product_type!=="food"&&<p className="rounded-xl border border-border bg-card p-3 text-sm text-muted-foreground">Save this food product first, then reopen it to configure meal options.</p>}
      </fieldset>
      <aside className="min-w-0 space-y-3 lg:sticky lg:top-20">
        <button type="button" aria-expanded={previewOpen} onClick={()=>setPreviewOpen(v=>!v)} className="min-h-11 w-full rounded-xl border border-border bg-card text-sm font-semibold lg:hidden">{previewOpen?"Hide buyer preview":"Show buyer preview"}</button>
        <div className={`${previewOpen?"block":"hidden"} overflow-hidden rounded-2xl border border-border bg-card lg:block`}>
          <p className="border-b border-border px-4 py-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">Buyer preview</p>
          <div className="aspect-square bg-muted">
            {images[0] ? <img src={images[0]} alt="Cover preview" className="h-full w-full object-contain" /> : <div className="grid h-full place-items-center text-xs text-muted-foreground">Your cover photo shows here</div>}
          </div>
          <div className="space-y-1 p-4">
            <p className="line-clamp-2 text-sm font-semibold">{name.trim() || "Product name"}</p>
            <div className="flex items-baseline gap-2">
              <span className="font-display text-lg font-bold">{formatGHC(Number(price) || 0)}</span>
              {discount && <span className="text-xs text-muted-foreground line-through">{formatGHC(Number(oldPrice))}</span>}
              {discount && <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-bold text-primary">-{discount}%</span>}
            </div>
            <p className="text-xs text-muted-foreground">{category || "No category"} · {Number(stock) > 0 ? `${stock} in stock` : "Out of stock"}</p>
          </div>
        </div>
        <button
          disabled={busy || uploading}
          className="min-h-12 w-full rounded-xl bg-primary px-4 py-3 font-bold text-primary-foreground disabled:opacity-60"
        >
          {busy
            ? "Saving…"
            : initial?.id
              ? "Save changes"
              : asAdmin ? "Publish product" : "Submit for review"}
        </button>
        {!initial?.id && !asAdmin && (
          <p className="mt-2 text-center text-[11px] text-muted-foreground">
            Your product goes live once an admin approves it.
          </p>
        )}
      </aside>
    </form>
  );
}

function StepLabel({ n, title, hint }: { n: number; title: string; hint?: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
        {n}
      </span>
      <div>
        <p className="text-sm font-bold leading-tight">{title}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div data-product-error={error?true:undefined}>
      <p className="text-sm font-semibold text-foreground">{label}</p>
      <div className="mt-1">{children}</div>
      {error && <p className="mt-1 text-xs font-medium text-destructive">{error}</p>}
    </div>
  );
}
