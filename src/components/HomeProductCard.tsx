import { memo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Plus, Minus } from "lucide-react";
import { useShop, formatGHC, type Product } from "@/lib/store";
import { toast } from "sonner";

function ProductPhoto({product,eager}:{product:Product;eager:boolean}){
  const [failed,setFailed]=useState(false);
  return product.image&&!failed?<img src={product.image} alt={product.name} width={320} height={320} loading={eager?"eager":"lazy"} decoding="async" onError={()=>setFailed(true)} className="h-full w-full object-contain"/>:<span className="grid h-full place-items-center p-3 text-center text-xs text-muted-foreground">Photo unavailable</span>;
}

/** Small storefront tile. Uses actual catalogue images and prices, without per-card network requests. */
export const HomeProductCard=memo(function HomeProductCard({product,eager=false}:{product:Product;eager?:boolean}){
  const qty=useShop(s=>s.cart.find(c=>c.product.id===product.id)?.qty??0);
  const addToCart=useShop(s=>s.addToCart);
  const updateQty=useShop(s=>s.updateQty);
  const stock=product.stock??0;
  const old=product.oldPrice&&product.oldPrice>product.price?product.oldPrice:undefined;
  const discount=old?Math.round(100*(old-product.price)/old):0;
  const add=()=>{
    if(stock<=qty)return;
    if(addToCart(product))toast.success("Added to cart");
  };
  return <article className="flex h-full min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground">
    <div className="relative">
      <Link to="/products/$id" params={{id:product.id}} className="block aspect-square overflow-hidden bg-product-backdrop" aria-label={"View "+product.name}>
        <ProductPhoto key={product.image} product={product} eager={eager}/>
      </Link>
      {stock>0&&qty===0&&<button type="button" aria-label={"Add "+product.name+" to cart"} onClick={add} className="absolute right-2 top-2 grid h-11 w-11 place-items-center rounded-full bg-[#303030] text-white focus-visible:ring-2 focus-visible:ring-primary"><Plus size={23}/></button>}
    </div>
    <div className="flex flex-1 flex-col gap-1 border-t border-border px-2.5 pb-2.5 pt-2">
      <Link to="/products/$id" params={{id:product.id}} className="line-clamp-2 min-h-10 text-sm leading-5">{product.name}</Link>
      <p className="text-base font-bold leading-snug tabular-nums sm:text-lg">{formatGHC(product.price)}</p>
      {old&&<div className="flex flex-wrap items-center gap-1.5"><span className="text-xs text-muted-foreground line-through">{formatGHC(old)}</span>{discount>0&&<span className="rounded bg-success-soft px-1.5 py-0.5 text-xs font-bold text-success-ink">-{discount}%</span>}</div>}
      {stock<=0?<span className="mt-auto text-xs font-semibold text-muted-foreground">Out of stock</span>:qty>0&&<div className="mt-auto flex items-center justify-between gap-1 pt-1">
        <button type="button" aria-label={"Decrease "+product.name+" quantity"} onClick={()=>updateQty(product.id,qty-1)} className="grid h-11 w-11 place-items-center rounded bg-primary text-primary-foreground"><Minus size={17}/></button>
        <span className="text-sm font-bold" aria-live="polite">{qty}</span>
        <button type="button" aria-label={"Increase "+product.name+" quantity"} onClick={add} disabled={qty>=stock} className="grid h-11 w-11 place-items-center rounded bg-primary text-primary-foreground disabled:opacity-40"><Plus size={17}/></button>
      </div>}
    </div>
  </article>;
});
