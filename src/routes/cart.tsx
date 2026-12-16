import { useWishlist } from "@/lib/wishlist/provider";
import { ClientOnly, createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { ArrowLeft, ChevronRight, Heart, Minus, Plus, Trash2, Phone } from "lucide-react";
import { useSiteContent, telHref } from "@/lib/site-content";
import { PageHeader } from "@/components/PageHeader";
import { ShoppingItemPhoto } from "@/components/ShoppingItemPhoto";
import { useShop, formatGHC, cartModeOf, type CartMode, type Product } from "@/lib/store";
import { useProductPreview } from "@/lib/products";
import { useShoppingQuotes } from "@/lib/shopping-quotes";
import { useSellerBadge } from "@/lib/stores";
import { ProductCard } from "@/components/ProductCard";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useState, useRef } from "react";

export const Route=createFileRoute("/cart")({
  validateSearch:(s:Record<string,unknown>):{mode?:CartMode}=>({mode:s.mode==="food"?"food":s.mode==="marketplace"?"marketplace":undefined}),
  component:()=> <ClientOnly fallback={<PageHeader title="Cart"/>}><Cart/></ClientOnly>,
  head:()=>({meta:[{title:"Your Cart – Kivora Ghana"},{name:"robots",content:"noindex"},{name:"description",content:"Review your Kivora cart and check out."}]}),
});
type CartItem={product:Product;qty:number};
function SellerHeading({sellerId}:{sellerId?:string}){
  const {data:seller}=useSellerBadge(sellerId);
  return <div className="flex min-h-11 items-center gap-2 border-b border-border px-3 py-2 text-sm">
    {seller?.logo_url&&<img src={seller.logo_url} alt="" width={28} height={28} loading="lazy" className="h-7 w-7 shrink-0 rounded object-cover"/>}
    {seller?.slug?<Link to="/shop/$slug" params={{slug:seller.slug}} className="flex min-w-0 flex-1 items-center justify-between gap-1 font-semibold"><span className="break-words">{seller.shop_name}</span><ChevronRight size={16} className="shrink-0"/></Link>:<span className="font-semibold">{seller?.shop_name||(sellerId?"Marketplace seller":"Other items")}</span>}
  </div>;
}
const fingerprint=(items:CartItem[])=>JSON.stringify(items.map(({product,qty})=>[product.id,qty]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
function Cart(){
  const router=useRouter();
  const site=useSiteContent();
  const allCart=useShop(s=>s.cart);
  const {mode:requestedMode}=Route.useSearch();
  const savedItems=useWishlist();
  const wishlist=savedItems.items;
  const remove=useShop(s=>s.removeFromCart);
  const [going,setGoing]=useState(false);
  const lock=useRef(false);
  const quote=useShoppingQuotes(allCart.map(c=>c.product.id));
  const {data:recent=[]}=useProductPreview(undefined,12);
  const inCart=new Set(allCart.map(c=>c.product.id));
  const suggestions=recent.filter(p=>!inCart.has(p.id)&&(p.stock??0)>0).slice(0,6);
  const confirmed=!!quote.data&&!quote.isError;
  const current=quote.data?.products??{};
  const conflicts=new Set(quote.data?.conflicts??[]);
  const modeFor=(c:CartItem)=>cartModeOf(current[c.product.id]??c.product);
  const mode:CartMode=requestedMode??(allCart.some(c=>modeFor(c)==="food")&&!allCart.some(c=>modeFor(c)==="marketplace")?"food":"marketplace");
  const cart=allCart.filter(c=>modeFor(c)===mode);
  const items=cart.map(c=>({...c,product:current[c.product.id]??c.product}));
  const count=cart.reduce((n,c)=>n+c.qty,0);
  const groups=new Map<string|undefined,CartItem[]>();
  for(const item of items){const id=item.product.sellerId;groups.set(id,[...(groups.get(id)??[]),item]);}
  const problem=(item:CartItem)=>{
    const p=current[item.product.id];
    if(!confirmed)return "Checking availability";
    if(conflicts.has(item.product.id))return "Price needs confirmation";
    if(!p)return "No longer available";
    if((p.stock??0)<=0)return "Out of stock";
    if(item.qty>(p.stock??0))return "Only "+p.stock+" available";
    return null;
  };
  const multipleSellers=groups.size>1;
  const unavailable=multipleSellers||cart.some(c=>!!problem(c));
  const subtotal=items.reduce((sum,c)=>sum+c.product.price*c.qty,0);
  const savings=items.reduce((sum,c)=>sum+Math.max(0,(c.product.oldPrice??c.product.price)-c.product.price)*c.qty,0);
  const adjust=(id:string,delta:number)=>{
    if(lock.current)return;
    const existing=useShop.getState().cart.find(c=>c.product.id===id);
    if(!existing)return;
    const p=current[id],qty=existing.qty+delta;
    if(qty<=0){remove(id);return;}
    if(delta>0&&(!confirmed||!p||conflicts.has(id)||qty>(p.stock??0)))return;
    useShop.setState(s=>({cart:s.cart.map(c=>c.product.id===id?{product:p??c.product,qty}:c)}));
  };
  const save=async(p:Product)=>{
    if(lock.current||!savedItems.ready||savedItems.busy)return;
    const line=useShop.getState().cart.find(c=>c.product.id===p.id);
    if(!line)return;
    if(!wishlist.some(w=>w.id===p.id)&&!await savedItems.setSaved(p,true)){toast.error("Could not save item. It is still in your cart.");return;}
    // Do not lose edits or remove a line replaced while the request was in flight.
    if(useShop.getState().cart.find(c=>c.product.id===p.id)===line&&!lock.current){remove(p.id);toast.success("Saved for later");}
    else toast.success("Saved to wishlist; cart unchanged");
  };
  const checkout=async()=>{
    if(lock.current||!cart.length||unavailable||!confirmed)return;
    lock.current=true;setGoing(true);
    const before=fingerprint(allCart);
    try{
      const result=await quote.refetch({throwOnError:true,cancelRefetch:true});
      const fresh=result.data;
      if(!fresh)throw Error("Could not check current prices");
      const live=useShop.getState().cart;
      if(fingerprint(live)!==before){toast.info("Your cart changed. Please review it again.");return;}
      const bad=new Set(fresh.conflicts);
      if(cart.some(c=>!fresh.products[c.product.id]||bad.has(c.product.id)||c.qty>(fresh.products[c.product.id].stock??0))){toast.error("Some items are no longer available. Review your cart.");return;}
      if(cart.some(c=>fresh.products[c.product.id].price!==current[c.product.id]?.price||fresh.products[c.product.id].sellerId!==current[c.product.id]?.sellerId||cartModeOf(fresh.products[c.product.id])!==mode)){toast.info("Prices or seller details changed. Review the updated cart before continuing.");return;}
      const {data,error}=await supabase.auth.getUser();
      if(error&&!data.user&&error.name!=="AuthSessionMissingError")throw error;
      if(fingerprint(useShop.getState().cart)!==before){toast.info("Your cart changed. Please review it again.");return;}
      useShop.setState(s=>({cart:s.cart.map(c=>({product:fresh.products[c.product.id]??c.product,qty:c.qty}))}));
      if(!data.user){toast.info("Log in to complete your order");await router.navigate({to:"/login"});return;}
      await router.navigate({to:"/checkout",search:{mode}});
    }catch{toast.error("Unable to verify your cart. Check your connection and try again.");}
    finally{lock.current=false;setGoing(false);}
  };
  const checkoutButton=<button type="button" onClick={()=>void checkout()} disabled={going||!cart.length||!confirmed||unavailable} className="min-h-12 w-full rounded-lg bg-primary px-3 text-sm font-bold text-primary-foreground disabled:opacity-50">{going?"Checking your cart…":"Checkout ("+count+")"}</button>;
  const availableSubtotal=confirmed?items.filter(c=>!problem(c)).reduce((sum,c)=>sum+c.product.price*c.qty,0):subtotal;
  const availableCount=confirmed?items.filter(c=>!problem(c)).reduce((sum,c)=>sum+c.qty,0):count;
  const bothModes=allCart.some(c=>modeFor(c)==="food")&&allCart.some(c=>modeFor(c)==="marketplace");
  const showBasketSwitcher=bothModes||(!cart.length&&allCart.length>0);
  return <>
    <div className="reference-cart md:hidden">
      <header className="reference-cart-header sticky top-0 z-30 flex items-center gap-3 bg-card px-3 pt-[env(safe-area-inset-top)]">
        <button type="button" aria-label="Go back" onClick={()=>router.history.canGoBack()?router.history.back():void router.navigate({to:"/"})} className="grid h-11 w-7 shrink-0 place-items-center"><ArrowLeft size={23}/></button><h1 className="text-[23px] font-bold">Cart</h1>
      </header>
      {showBasketSwitcher&&<div role="group" aria-label="Shopping basket" className="grid grid-cols-2 gap-1 bg-card p-2">{(["marketplace","food"] as const).map(m=><Link key={m} to="/cart" search={{mode:m}} aria-current={mode===m?"page":undefined} className={"rounded px-2 py-2 text-center text-sm "+(mode===m?"bg-primary text-primary-foreground":"text-muted-foreground")}>{m==="food"?"Food & Groceries":"Marketplace"} ({allCart.filter(c=>modeFor(c)===m).reduce((n,c)=>n+c.qty,0)})</Link>)}</div>}
      <section className="reference-cart-summary bg-card" aria-label="Cart summary">
        <h2 className="border-b border-border px-4 py-2 text-sm font-medium text-muted-foreground">CART SUMMARY</h2>
        <div className="flex items-center justify-between gap-2 px-4 py-2"><span className="text-base font-medium">{confirmed||!cart.length?"Subtotal":"Estimated subtotal"}</span><strong className="text-lg font-medium">{formatGHC(availableSubtotal)}</strong></div>
      </section>
      <h2 className="px-4 py-2 text-sm font-medium text-muted-foreground">Cart ({availableCount})</h2>
      {!cart.length?<div className="bg-card px-4 py-8 text-center"><h3 className="text-lg font-bold">Your cart is empty</h3>{mode==="food"?<Link to="/food" className="mt-3 inline-flex min-h-11 items-center rounded bg-primary px-4 font-bold text-primary-foreground">Browse food</Link>:<Link to="/categories" search={{view:"products"}} className="mt-3 inline-flex min-h-11 items-center rounded bg-primary px-4 font-bold text-primary-foreground">Continue shopping</Link>}</div>:<>
        {quote.isError&&<div className="flex items-center justify-between bg-card px-4 py-2 text-xs"><span>Unable to check current prices.</span><button type="button" onClick={()=>void quote.refetch()} className="min-h-11 text-primary">Retry</button></div>}
        {[...groups].map(([sellerId,rows])=><section key={sellerId??"unknown"} className="bg-card">
          {(multipleSellers||mode==="food")&&<SellerHeading sellerId={sellerId}/>}
          <div className="divide-y divide-border">{rows.map(({product:p,qty})=>{
            const issue=problem({product:p,qty});
            const original=cart.find(c=>c.product.id===p.id)?.product;
            return <article key={p.id} className="reference-cart-item px-4 py-3">
              <div className={"flex min-w-0 gap-3 "+(issue&&confirmed?"opacity-65":"")}>
                <Link to="/products/$id" params={{id:p.id}} className="reference-cart-photo h-24 w-24 shrink-0 overflow-hidden"><ShoppingItemPhoto key={p.image} src={p.image} alt={p.name}/></Link>
                <div className="min-w-0 flex-1">
                  <Link to="/products/$id" params={{id:p.id}} className="line-clamp-2 break-words text-sm leading-tight">{p.name}</Link>
                  <p className="mt-1 text-lg font-medium">{formatGHC(p.price)}</p>
                  {p.oldPrice!=null&&p.oldPrice>p.price&&<div className="flex flex-wrap items-center gap-1.5"><span className="text-sm text-muted-foreground line-through">{formatGHC(p.oldPrice)}</span><span className="reference-shopping-discount">-{Math.round((p.oldPrice-p.price)/p.oldPrice*100)}%</span></div>}
                  {confirmed&&original&&original.price!==p.price&&!issue&&<p className="text-xs text-primary">Price updated</p>}
                  {!issue&&(p.stock??0)<=5&&<p className="text-xs text-muted-foreground">Only {p.stock} left</p>}
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <button type="button" disabled={going} onClick={()=>{remove(p.id);toast.success("Item removed");}} className="min-h-11 px-2 font-bold text-primary">Remove</button>
                {issue?<span role="status" className="reference-shopping-action rounded bg-[#a2a2a2] px-3 py-2 text-center font-medium text-white">{issue==="Out of stock"||issue==="No longer available"?"Out Of Stock":issue}</span>:<div className="flex items-center gap-2">
                  <button type="button" disabled={going} onClick={()=>adjust(p.id,-1)} aria-label={"Decrease "+p.name+" quantity"} className="grid h-9 w-9 place-items-center rounded bg-primary text-primary-foreground disabled:opacity-50"><Minus size={17}/></button><span className="text-sm font-medium" aria-live="polite">{qty}</span><button type="button" disabled={going||qty>=(p.stock??0)} onClick={()=>adjust(p.id,1)} aria-label={"Increase "+p.name+" quantity"} className="grid h-9 w-9 place-items-center rounded bg-primary text-primary-foreground disabled:opacity-40"><Plus size={17}/></button>
                </div>}
              </div>
              <button type="button" disabled={going||!savedItems.ready||savedItems.busy} onClick={()=>void save(p)} className="min-h-9 px-2 text-xs text-primary">Save for later</button>
            </article>;
          })}</div>
        </section>)}
      </>}
      <section className="reference-cart-checkout my-2 bg-card px-4 py-2">
        {multipleSellers&&<p role="status" className="mb-2 text-xs font-semibold text-destructive">Check out with one seller at a time. Save or remove items from other shops.</p>}
        {cart.length>0&&unavailable&&!multipleSellers&&<p role="status" className="mb-2 text-xs text-muted-foreground">{confirmed?"Resolve unavailable items or quantities to continue.":"Verify current prices before checkout."}</p>}
        <div className="flex items-center gap-4">{site.phone_primary?<a href={telHref(site.phone_primary)} aria-label="Call to order" className="grid h-12 w-12 shrink-0 place-items-center rounded border border-border text-primary"><Phone size={23}/></a>:<Link to="/help" aria-label="Shopping help" className="grid h-12 w-12 shrink-0 place-items-center rounded border border-border text-primary"><Phone size={23}/></Link>}<button type="button" onClick={()=>void checkout()} disabled={going||!cart.length||!confirmed||unavailable} className="reference-shopping-action min-h-12 flex-1 rounded bg-primary px-3 text-base font-bold text-primary-foreground">{going?"Checking your cart…":"Checkout"}</button></div>
        {cart.length>0&&<p className="mt-2 text-xs text-muted-foreground">Delivery and final prices confirmed at checkout.</p>}
      </section>
      {wishlist.length>0&&<section className="reference-cart-wishlist bg-card p-4"><div className="mb-2 flex items-center justify-between"><h2 className="text-base font-medium">Wishlist ({wishlist.length})</h2><Link to="/wishlist" className="text-base font-bold text-primary">See All</Link></div><div className="grid grid-cols-2 gap-3">{wishlist.slice(0,4).map(p=><Link key={p.id} to="/products/$id" params={{id:p.id}} className="min-w-0"><div className="relative aspect-square overflow-hidden"><ShoppingItemPhoto key={p.image} src={p.image} alt={p.name}/></div><p className="line-clamp-1 text-sm">{p.name}</p>{Number.isFinite(p.price)?<><p className="text-lg font-medium">{formatGHC(p.price)}</p><span className="block text-[10px] text-muted-foreground">Saved price · verify on product page</span></>:<span className="text-xs text-muted-foreground">Details unavailable</span>}<span className="mt-2 flex min-h-10 items-center justify-center rounded bg-primary text-sm font-bold text-primary-foreground">View product</span></Link>)}</div></section>}
      {!wishlist.length&&mode==="marketplace"&&suggestions.length>0&&<section className="bg-card p-4"><h2 className="mb-2 text-base font-medium">More to explore</h2><div className="grid grid-cols-2 gap-2">{suggestions.slice(0,4).map(p=><ProductCard key={p.id} product={p}/>)}</div></section>}
    </div>
    <div className="hidden md:block">
  <div className={"mx-auto w-full max-w-6xl px-3 pt-3 sm:px-5 "+(cart.length?"pb-[calc(205px+env(safe-area-inset-bottom))] md:pb-6":"pb-[calc(80px+env(safe-area-inset-bottom))] md:pb-6")}>
    <div className="mb-3 flex items-center gap-2">
      <button type="button" aria-label="Go back" onClick={()=>router.history.canGoBack()?router.history.back():void router.navigate({to:"/"})} className="grid h-11 w-10 shrink-0 place-items-center"><ArrowLeft size={23}/></button>
      <h1 className="min-w-0 flex-1 text-xl font-bold">Cart ({count})</h1>
      <Link to="/wishlist" className="flex min-h-11 items-center gap-1 text-sm font-semibold text-primary"><Heart size={18}/> Saved ({wishlist.length})</Link>
    </div>
    <div role="group" aria-label="Shopping basket" className="mb-3 grid grid-cols-2 gap-2 rounded-xl border border-border bg-card p-1">{(["marketplace","food"] as const).map(m=><Link key={m} to="/cart" search={{mode:m}} aria-current={mode===m?"page":undefined} className={"rounded-lg px-2 py-3 text-center text-sm font-bold "+(mode===m?"bg-primary text-primary-foreground":"text-muted-foreground")}>{m==="food"?"Food & Groceries":"Marketplace"} ({allCart.filter(c=>modeFor(c)===m).reduce((n,c)=>n+c.qty,0)})</Link>)}</div>
    {!cart.length?<div className="rounded-lg bg-card px-4 py-10 text-center"><h2 className="text-lg font-bold">Your cart is empty</h2><p className="mt-2 text-sm text-muted-foreground">Add products you like to start shopping.</p>{mode==="food"?<Link to="/food" className="mt-4 inline-flex min-h-12 items-center rounded-lg bg-primary px-5 text-sm font-bold text-primary-foreground">Browse food</Link>:<Link to="/categories" search={{view:"products"}} className="mt-4 inline-flex min-h-12 items-center rounded-lg bg-primary px-5 text-sm font-bold text-primary-foreground">Continue shopping</Link>}</div>:<div className="grid min-w-0 gap-3 md:grid-cols-[minmax(0,1fr)_320px] md:items-start">
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-card px-3 py-2 text-xs">
          <span>{quote.isError?"Unable to check current prices.":!confirmed?"Checking prices and availability…":"Delivery fees confirmed at checkout."}</span>
          {quote.isError?<button type="button" onClick={()=>void quote.refetch()} className="min-h-11 font-bold text-primary">Retry</button>:<Link to="/shipping" className="inline-flex min-h-9 items-center font-semibold text-primary">Delivery info</Link>}
        </div>
        {[...groups].map(([sellerId,rows])=><section key={sellerId??"unknown"} className="overflow-hidden rounded-lg border border-border bg-card">
          <SellerHeading sellerId={sellerId}/>
          <div className="divide-y divide-border">{rows.map(({product:p,qty})=>{
            const issue=problem({product:p,qty});
            const original=cart.find(c=>c.product.id===p.id)?.product;
            return <article key={p.id} className="p-3">
              <div className="flex min-w-0 gap-3">
                <Link to="/products/$id" params={{id:p.id}} className="h-[92px] w-[92px] shrink-0 overflow-hidden rounded bg-product-backdrop"><ShoppingItemPhoto key={p.image} src={p.image} alt={p.name}/></Link>
                <div className="min-w-0 flex-1">
                  <Link to="/products/$id" params={{id:p.id}} className="line-clamp-2 break-words text-sm leading-snug">{p.name}</Link>
                  <p className="mt-1 break-words text-base font-bold">{formatGHC(p.price)}</p>
                  {p.oldPrice!=null&&p.oldPrice>p.price&&<p className="text-xs text-muted-foreground line-through">{formatGHC(p.oldPrice)}</p>}
                  {confirmed&&original&&original.price!==p.price&&!issue&&<p className="mt-1 text-xs text-primary">Price updated</p>}
                  {issue?<p className="mt-1 text-xs font-semibold text-destructive">{issue}</p>:<p className="mt-1 text-xs text-success-ink">{(p.stock??0)<=5?"Only "+p.stock+" left":"In stock"}</p>}
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center rounded border border-border">
                  <button type="button" disabled={going} onClick={()=>adjust(p.id,-1)} aria-label={"Decrease "+p.name+" quantity"} className="grid h-11 w-11 place-items-center disabled:opacity-50"><Minus size={17}/></button>
                  <span className="min-w-8 text-center text-sm font-bold" aria-live="polite">{qty}</span>
                  <button type="button" disabled={going||!!issue||qty>=(p.stock??0)} onClick={()=>adjust(p.id,1)} aria-label={"Increase "+p.name+" quantity"} className="grid h-11 w-11 place-items-center disabled:opacity-40"><Plus size={17}/></button>
                </div>
                <span className="text-sm font-bold">{formatGHC(p.price*qty)}</span>
              </div>
              <div className="mt-1 flex flex-wrap justify-between gap-1">
                <button type="button" disabled={going||!savedItems.ready||savedItems.busy} onClick={()=>void save(p)} className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-primary disabled:opacity-50"><Heart size={15}/> Save for later</button>
                <button type="button" disabled={going} onClick={()=>{remove(p.id);toast.success("Item removed");}} className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-muted-foreground disabled:opacity-50"><Trash2 size={15}/> Remove</button>
              </div>
            </article>;
          })}</div>
        </section>)}
      </div>
      <aside className="space-y-3 rounded-lg border border-border bg-card p-3">
        <h2 className="text-lg font-bold">Order summary</h2>
        <div className="flex justify-between gap-2 text-sm"><span>Items ({count})</span><span className="font-semibold">{formatGHC(subtotal)}</span></div>
        {savings>0&&confirmed&&!unavailable&&<div className="flex justify-between gap-2 text-sm text-success-ink"><span>Product savings included</span><span>{formatGHC(savings)}</span></div>}
        <div className="flex justify-between gap-2 text-sm"><span>Delivery</span><span className="text-muted-foreground">At checkout</span></div>
        <div className="flex items-center justify-between gap-2 border-t border-border pt-3"><span className="font-semibold">{confirmed&&!unavailable?"Subtotal":"Estimated subtotal"}</span><span className="text-lg font-bold">{formatGHC(subtotal)}</span></div>
        <p className="text-xs text-muted-foreground">Delivery, applicable discounts and final prices are confirmed at checkout.</p>
        {multipleSellers&&<p role="status" className="text-xs font-semibold text-destructive">Check out with one seller at a time. Save or remove items from other shops.</p>}
        {unavailable&&!multipleSellers&&<p role="status" className="text-xs font-semibold text-destructive">{confirmed?"Resolve unavailable items or quantities to continue.":"Verify current prices before checkout."}</p>}
        <div className="hidden md:block">{checkoutButton}</div>
      </aside>
    </div>}
    {wishlist.length>0&&<Link to="/wishlist" className="mt-3 flex min-h-12 items-center justify-between rounded-lg bg-card px-3 text-sm font-semibold"><span>Saved items ({wishlist.length})</span><ChevronRight size={18} className="text-primary"/></Link>}
    {mode==="marketplace"&&suggestions.length>0&&<section className="mt-4 min-w-0"><h2 className="mb-2 text-lg font-bold">More to explore</h2><div className="flex gap-2 overflow-x-auto pb-2 scrollbar-none">{suggestions.map(p=><div key={p.id} className="w-[150px] shrink-0 sm:w-[190px]"><ProductCard product={p}/></div>)}</div></section>}
    {cart.length>0&&<div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-40 border-t border-border bg-card px-3 py-2 md:hidden"><div className="mx-auto max-w-xl space-y-2"><div className="flex items-baseline justify-between gap-2"><span className="text-xs text-muted-foreground">{confirmed&&!unavailable?"Subtotal":"Estimated subtotal"} · {count} items</span><span className="text-lg font-bold">{formatGHC(subtotal)}</span></div>{checkoutButton}</div></div>}
  </div>
    </div>
  </>;
}

