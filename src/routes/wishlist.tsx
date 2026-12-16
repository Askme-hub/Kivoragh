import { useWishlist } from "@/lib/wishlist/provider";
import { ClientOnly, createFileRoute, Link } from "@tanstack/react-router";
import { Heart, ShoppingCart, ChevronRight } from "lucide-react";
import { formatGHC, useShop } from "@/lib/store";
import { useShoppingQuotes } from "@/lib/shopping-quotes";
import { ShoppingItemPhoto } from "@/components/ShoppingItemPhoto";
import { toast } from "sonner";
import { useState } from "react";

export const Route=createFileRoute("/wishlist")({
  component:()=> <ClientOnly fallback={<h1 className="p-3 text-xl font-bold">Wishlist</h1>}><Wishlist/></ClientOnly>,
  head:()=>({meta:[{title:"Wishlist – Kivora Ghana"},{name:"robots",content:"noindex"}]}),
});
function Wishlist(){
  const savedItems=useWishlist();
  const wishlist=savedItems.items;
  const cart=useShop(s=>s.cart);
  const add=useShop(s=>s.addToCart);
  const [limit,setLimit]=useState(24);
  const visible=wishlist.slice(0,limit);
  const query=useShoppingQuotes(visible.map(p=>p.id));
  const confirmed=!!query.data&&!query.isError;
  const conflicts=new Set(query.data?.conflicts??[]);
  const move=async(id:string)=>{
    const p=query.data?.products[id];
    const saved=wishlist.find(w=>w.id===id);
    if(!saved||!savedItems.ready||savedItems.busy||!confirmed||!p||conflicts.has(id)||(p.stock??0)<=0)return;
    if(useShop.getState().cart.some(c=>c.product.id===id)){toast.info("This item is already in your cart");return;}
    if(add(p)){
      if(await savedItems.setSaved(saved,false))toast.success("Moved to cart");
      else toast.info("Added to cart; wishlist removal could not be confirmed.");
    }else toast.error("Not enough stock available");
  };
  return <div className="reference-wishlist mx-auto max-w-4xl px-3 pb-5 pt-3 sm:px-5">
    <div className="reference-wishlist-heading mb-3 flex items-center justify-between gap-2">
      <h1 className="text-xl font-bold">Wishlist</h1><Link to="/cart" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary"><ShoppingCart size={18}/> Cart <ChevronRight size={15}/></Link>
    </div>
    <div className="mb-3 rounded-lg bg-card p-3 text-sm">
      <p>{savedItems.signedIn?"Saved to your Kivora account. Changes sync across devices.":"Saved on this device. Sign in to sync your favourites."}</p>
      {savedItems.signedIn&&<button disabled={savedItems.busy} onClick={()=>void savedItems.refresh()} className="mt-1 min-h-10 text-primary font-semibold">Refresh wishlist</button>}
      {savedItems.error&&<p role="alert" className="text-destructive">{savedItems.message}</p>}
      {savedItems.signedIn&&savedItems.localCount>0&&<div className="mt-2 border-t border-border pt-2"><p>{savedItems.localCount} existing device favourites. Import only if these are yours.</p><button disabled={!savedItems.ready||savedItems.busy} onClick={async()=>{const n=await savedItems.importLocal();if(n)toast.success(n+" saved items imported");else toast.error("No items imported. Please retry.");}} className="min-h-11 font-semibold text-primary">Import my device favourites</button></div>}
    </div>
    {savedItems.loading?<div role="status" className="rounded-lg bg-card p-6 text-center">Loading wishlist…</div>:savedItems.error&&!wishlist.length?<div className="rounded-lg bg-card p-6 text-center">Wishlist unavailable. Refresh to try again.</div>:!wishlist.length?<div className="rounded-lg bg-card px-4 py-12 text-center">
      <Heart size={38} strokeWidth={1.5} className="mx-auto text-muted-foreground"/>
      <h2 className="mt-3 text-lg font-bold">Your wishlist is empty</h2><p className="mt-2 text-sm text-muted-foreground">Tap the heart on a product to save it for later.</p>
      <Link to="/categories" search={{view:"products"}} className="mt-4 inline-flex min-h-12 items-center rounded-lg bg-primary px-5 text-sm font-bold text-primary-foreground">Explore products</Link>
    </div>:<>
      {query.isError&&<div className="mb-3 flex items-center justify-between gap-2 rounded-lg bg-card p-3 text-xs"><span>Could not check current prices and availability.</span><button type="button" onClick={()=>void query.refetch()} className="min-h-11 font-semibold text-primary">Retry</button></div>}
      <div className="reference-wishlist-list divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">{visible.map(saved=>{
        const current=query.data?.products[saved.id];
        const p=current??saved;
        const inCart=cart.some(c=>c.product.id===p.id);
        const conflict=conflicts.has(p.id);
        const available=confirmed&&!!current&&!conflict&&(current.stock??0)>0;
        const status=query.isError?"Availability unconfirmed":!confirmed?"Checking availability…":conflict?"Price needs confirmation":!current?"No longer available":!available?"Out of stock":(p.stock??0)<=5?"Only "+p.stock+" left":"In stock";
        return <article key={p.id} className="reference-wishlist-item p-3">
          <div className="reference-wishlist-product flex gap-3">
            <Link to="/products/$id" params={{id:p.id}} className="reference-wishlist-photo h-24 w-24 shrink-0 overflow-hidden rounded bg-product-backdrop">{current||!confirmed?<ShoppingItemPhoto key={p.image} src={p.image} alt={p.name}/>:<ShoppingCart size={40} className="text-muted-foreground/50"/>}</Link>
            <div className="min-w-0 flex-1">
              <Link to="/products/$id" params={{id:p.id}} className="line-clamp-2 break-words text-sm leading-snug">{p.name}</Link>
              {current&&confirmed&&<><div className="reference-wishlist-price mt-1 flex flex-wrap items-center gap-2"><p className="break-words font-bold">{formatGHC(p.price)}</p>{p.oldPrice!=null&&p.oldPrice>p.price&&<span className="reference-shopping-discount">-{Math.round((p.oldPrice-p.price)/p.oldPrice*100)}%</span>}</div>{p.oldPrice!=null&&p.oldPrice>p.price&&<span className="text-xs text-muted-foreground line-through">{formatGHC(p.oldPrice)}</span>}</>}
              <p className={"mt-1 text-xs "+(available?"text-success-ink":"text-muted-foreground")}>{status}</p>
            </div>
            
          </div>
          <div className="reference-wishlist-actions mt-2 flex items-center justify-between gap-2">
            <button type="button" aria-label={"Remove "+p.name+" from wishlist"} disabled={!savedItems.ready||savedItems.busy} onClick={async()=>{if(await savedItems.setSaved(saved,false))toast.success("Removed from wishlist");else toast.error("Removal could not be confirmed.");}} className="min-h-11 px-3 text-sm font-bold text-primary">Remove</button>
            {inCart?<Link to="/cart" className="inline-flex min-h-11 items-center justify-center gap-2 rounded border border-primary px-4 text-sm font-semibold text-primary">View in cart <ChevronRight size={15}/></Link>:<button type="button" disabled={!available||!savedItems.ready||savedItems.busy} onClick={()=>void move(p.id)} className="reference-shopping-action inline-flex min-h-11 items-center justify-center gap-2 rounded bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50">{available?"Add To Cart":status==="Out of stock"||status==="No longer available"?"Out Of Stock":status}</button>}
          </div>
        </article>;
      })}</div>
      {limit<wishlist.length&&<button type="button" onClick={()=>setLimit(n=>n+24)} className="mt-3 min-h-11 w-full rounded-lg border border-border bg-card text-sm font-bold text-primary">Show more saved items</button>}
    </>}
  </div>;
}

