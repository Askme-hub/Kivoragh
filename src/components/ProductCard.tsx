import { useAuth } from "@/hooks/use-auth";
import { memo, useState } from "react";
import { type Product, formatGHC, useShop } from "@/lib/store";
import { Heart, Star, Minus, Plus } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { useProductRating } from "@/lib/reviews";

function ProductPhoto({src,name,eager}:{src:string;name:string;eager:boolean}){
  const [failed,setFailed]=useState(false);
  return src&&!failed?<img src={src} alt={name} width={320} height={320} loading={eager?"eager":"lazy"} decoding="async" onError={()=>setFailed(true)} className="h-full w-full object-contain"/>:<span className="grid h-full place-items-center px-2 text-center text-xs text-muted-foreground">Photo unavailable</span>;
}

/** Shared image-first storefront card with cached ratings and real stock-aware cart actions. */
export const ProductCard=memo(function ProductCard({product,eager=false}:{product:Product;eager?:boolean}){
  const {user}=useAuth();
  const own=!!user&&product.sellerId===user.id;
  const qty=useShop(s=>s.cart.find(c=>c.product.id===product.id)?.qty??0);
  const wished=useShop(s=>s.wishlist.some(p=>p.id===product.id));
  const toggleWishlist=useShop(s=>s.toggleWishlist);
  const addToCart=useShop(s=>s.addToCart);
  const updateQty=useShop(s=>s.updateQty);
  const stock=product.stock??0;
  const {data:rating}=useProductRating(stock>0?product.id:undefined);
  const old=product.oldPrice!=null&&Number.isFinite(product.oldPrice)&&product.oldPrice>product.price?product.oldPrice:undefined;
  const discount=old?Math.round((old-product.price)*100/old):0;
  const add=()=>{
    if(own){toast.info("You cannot purchase products from your own shop.");return;}
    const current=useShop.getState().cart.find(c=>c.product.id===product.id)?.qty??0;
    if(current>=stock)return;
    if(addToCart(product)){if(current===0)toast.success("Added to cart");}else toast.error("Not enough stock");
  };
  // Defensive fallback for any legacy caller supplying an unavailable item.
  if(!Number.isFinite(stock)||stock<=0)return null;
  return <article className="flex h-full min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground">
    <div className="relative">
      <Link to="/products/$id" params={{id:product.id}} className="block aspect-square overflow-hidden bg-product-backdrop" aria-label={"View "+product.name}>
        <ProductPhoto key={product.image} src={product.image} name={product.name} eager={eager}/>
      </Link>
      <button type="button" aria-pressed={wished} aria-label={(wished?"Remove ":"Save ")+product.name+(wished?" from wishlist":" to wishlist")} onClick={()=>{toggleWishlist(product);toast.success(wished?"Removed from wishlist":"Saved to wishlist");}} className={"absolute left-1.5 top-1.5 grid h-11 w-11 place-items-center rounded-full border border-border bg-card "+(wished?"text-flash":"text-foreground")}><Heart size={19} fill={wished?"currentColor":"none"}/></button>
      {stock>0&&qty===0&&!own&&<button type="button" data-add-cart aria-label={"Add "+product.name+" to cart"} onClick={add} className="absolute right-1.5 top-1.5 grid h-11 w-11 place-items-center rounded-full bg-[#303030] text-white focus-visible:ring-2 focus-visible:ring-primary"><Plus size={23}/></button>}
    </div>
    <div className="flex flex-1 flex-col gap-1 px-2.5 pb-2.5 pt-2">
      <Link to="/products/$id" params={{id:product.id}} className="line-clamp-2 min-h-10 break-words text-sm leading-5">{product.name}</Link>
      <p className="break-words text-base font-bold leading-snug tabular-nums sm:text-lg">{formatGHC(product.price)}</p>
      {old!==undefined&&<div className="flex flex-wrap items-center gap-x-1.5 gap-y-1"><span className="text-xs text-muted-foreground line-through">{formatGHC(old)}</span>{discount>0&&<span className="rounded bg-success-soft px-1.5 py-0.5 text-xs font-bold text-success-ink">-{discount}%</span>}</div>}
      {rating&&rating.count>0&&<div className="flex items-center gap-1 text-xs text-muted-foreground"><Star size={13} className="shrink-0 text-warning" fill="currentColor"/><span className="font-semibold text-foreground">{rating.avg.toFixed(1)}</span><span>({rating.count})</span></div>}
      <div className="mt-auto">
        {stock<=5?<p className="text-xs text-warning-ink">Only {stock} left</p>:null}
        {own&&<p className="text-xs font-semibold text-muted-foreground">Your shop</p>}
        {qty>0&&<div className="flex items-center justify-between gap-1 pt-1">
          <button type="button" aria-label={"Decrease "+product.name+" quantity"} onClick={()=>updateQty(product.id,(useShop.getState().cart.find(c=>c.product.id===product.id)?.qty??1)-1)} className="grid h-11 w-11 shrink-0 place-items-center rounded border border-border bg-card"><Minus size={17}/></button>
          <span className="text-sm font-bold" aria-live="polite">{qty}</span>
          <button type="button" aria-label={"Increase "+product.name+" quantity"} onClick={add} disabled={own||qty>=stock} className="grid h-11 w-11 shrink-0 place-items-center rounded bg-primary text-primary-foreground disabled:opacity-40"><Plus size={17}/></button>
        </div>}
      </div>
    </div>
  </article>;
});
