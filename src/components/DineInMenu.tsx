import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { MapPin,Search,Utensils } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { areaLabel,validTableToken,type DiningContext } from "@/lib/dine-in";
import { useStoreProducts,type PublicStore } from "@/lib/stores";
import { DiningGuestCheckin } from "@/components/DineInCheckin";
import { DiningDirectGuest,useDiningDirectAvailability } from "@/components/DiningDirectGuest";
import { shopCategories } from "@/lib/shop-filters";

/** Public menu with staff-confirmed check-in; no ordering. */
export function DineInMenu({store,token,slug}:{store:PublicStore;token:string;slug:string}){
 const valid=validTableToken(token);
 const context=useQuery({
  queryKey:["dine-in-table-menu",slug,token],
  enabled:valid,
  staleTime:0,
  refetchInterval:60_000,
  queryFn:async()=>{
   const {data,error}=await (supabase as any).rpc("dine_in_resolve_table",{_token:token,_slug:slug});
   if(error)throw Error("Unable to verify table");
   const row=data?.[0] as DiningContext|undefined;
   return row&&typeof row.table_label==="string"&&(row.area==="indoor"||row.area==="outdoor")&&typeof row.section==="string"?row:null;
  }
 });
 const verified=valid&&!context.isError&&!!context.data;
 const products=useStoreProducts(verified?store.user_id:undefined);
 const [search,setSearch]=useState("");
 const [category,setCategory]=useState("");
 const [selected,setSelected]=useState("");
 const direct=useDiningDirectAvailability(slug,token,verified);
 const directEnabled=direct.isSuccess&&direct.data===true;
 const baseItems=(products.data??[]).filter(p=>p.productType==="food"&&(p.stock??0)>0);
 const ids=baseItems.map(p=>p.id).sort();
 const tablePrices=useQuery({queryKey:["dine-in-category-prices",slug,token,ids],enabled:verified&&products.isSuccess,staleTime:0,refetchInterval:15000,retry:false,queryFn:async()=>{
  const prices:Record<string,number>={};let label:string|undefined;
  for(let offset=0;offset<Math.max(ids.length,1);offset+=100){
   const {data,error}=await (supabase as any).rpc("dine_in_table_prices",{_token:token,_slug:slug,_ids:ids.slice(offset,offset+100)});
   if(error||!data||typeof data.category!=="string"||!data.prices||typeof data.prices!=="object")throw Error("Dining prices unavailable");
   if(label!==undefined&&label!==data.category)throw Error("Dining category changed");
   label=data.category;
   for(const [id,value] of Object.entries(data.prices)){const n=Number(value);if(value!==null&&Number.isFinite(n)&&n>0)prices[id]=n;}
  }
  return {category:label!,prices};
 }});
 const items=tablePrices.isSuccess?baseItems.filter(p=>tablePrices.data.prices[p.id]>0).map(p=>({...p,price:tablePrices.data.prices[p.id]})):[];
 const categories=shopCategories(items);
 const term=search.trim().toLowerCase();
 const filtered=items.filter(p=>(!category||p.category===category)&&(!term||p.name.toLowerCase().includes(term)||(p.description??"").toLowerCase().includes(term)));
 return <main className="mx-auto w-full max-w-4xl min-w-0 space-y-4 px-3 pb-10 pt-4 sm:px-5">
  <header className="overflow-hidden rounded-2xl border border-border bg-card">
   {store.banner_url?<img src={store.banner_url} alt="" className="h-36 w-full object-cover sm:h-48"/>:<div className="grid h-24 place-items-center bg-primary-soft text-primary"><Utensils size={40}/></div>}
   <div className="space-y-3 p-4">
    <div className="flex items-center gap-3">{store.logo_url?<img src={store.logo_url} alt="" className="h-14 w-14 rounded-xl border border-border object-cover"/>:null}<div className="min-w-0"><h1 className="break-words text-2xl font-bold">{store.shop_name}</h1><p className="text-sm text-muted-foreground">Food & drinks menu</p></div></div>
    {verified&&context.data?<div className="flex items-center gap-3 rounded-xl bg-primary-soft p-3"><MapPin size={23} className="shrink-0 text-primary"/><div><p className="font-bold">{context.data.table_label}</p><p className="text-xs">{[tablePrices.isSuccess?tablePrices.data.category:null,areaLabel(context.data.area),context.data.section].filter(Boolean).join(" · ")}</p></div></div>:null}
   </div>
  </header>
  {valid&&context.isPending?<div className="rounded-xl bg-card p-4 text-sm">Checking your table…</div>:
   !verified?<section className="space-y-3 rounded-xl border border-border bg-card p-4">
    <h2 className="font-bold">{context.isError?"Unable to verify this table":"This table code is unavailable"}</h2>
    <p className="text-sm text-muted-foreground">Ask restaurant staff for the current menu card. You can still browse its regular online shop.</p>
    {context.isError?<button type="button" onClick={()=>void context.refetch()} className="min-h-11 font-semibold text-primary">Retry</button>:null}
    <Link to="/shop/$slug" params={{slug}} search={{menu:true}} className="block min-h-11 rounded-lg bg-primary px-4 py-3 text-center text-sm font-semibold text-primary-foreground">Browse regular menu</Link>
   </section>:<>
    <DiningDirectGuest key={slug+":"+token} slug={slug} token={token} products={items} enabled={directEnabled&&tablePrices.isSuccess} selected={selected} onSelect={setSelected}/>
    <details className="rounded-lg border border-border bg-card p-3"><summary className="cursor-pointer text-sm text-muted-foreground">Existing check-in session</summary><div className="mt-2"><DiningGuestCheckin slug={slug} token={token} products={items} recoveryOnly/> </div></details>
    <div className="relative"><Search size={18} className="absolute left-3 top-4 text-muted-foreground"/><input type="search" aria-label="Search food and drinks" placeholder="Search the menu" value={search} onChange={e=>setSearch(e.target.value)} className="min-h-12 w-full rounded-xl border border-border bg-card pl-10 pr-3 text-sm"/></div>
    {categories.length>0?<div className="flex gap-2 overflow-x-auto pb-1" aria-label="Menu categories">{["",...categories].map(c=><button type="button" key={c} aria-pressed={category===c} onClick={()=>setCategory(c)} className={"shrink-0 rounded-full border px-4 min-h-11 text-sm font-semibold "+(category===c?"border-primary bg-primary text-primary-foreground":"border-border bg-card")}>{c||"All"}</button>)}</div>:null}
    {products.isLoading||tablePrices.isLoading?<div className="grid gap-2 sm:grid-cols-2">{Array.from({length:4},(_,i)=><div key={i} className="h-32 animate-pulse rounded-xl bg-muted"/>)}</div>:products.isError||tablePrices.isError?<div className="rounded-xl bg-card p-4 text-sm">Dining menu prices could not be verified. <button className="min-h-11 text-primary font-semibold" type="button" onClick={()=>{void products.refetch();void tablePrices.refetch();}}>Retry</button></div>:filtered.length===0?<div className="rounded-xl bg-card p-4 text-sm text-muted-foreground">No available menu items match your selection.</div>:<div className="grid gap-3 sm:grid-cols-2">
     {filtered.map(p=><article key={p.id} className="flex min-w-0 gap-3 rounded-xl border border-border bg-card p-3">
      <div className="h-24 w-24 shrink-0 overflow-hidden rounded-lg bg-muted">{p.image?<img src={p.image} alt="" loading="lazy" className="h-full w-full object-cover"/>:<div className="grid h-full place-items-center text-muted-foreground"><Utensils size={23}/></div>}</div>
      <div className="min-w-0 flex-1"><h3 className="break-words font-bold">{p.name}</h3>{p.description?<p className="mt-1 line-clamp-3 text-xs text-muted-foreground">{p.description}</p>:null}<p className="mt-2 font-bold text-primary">GH₵ {p.price.toLocaleString("en-GH",{minimumFractionDigits:2,maximumFractionDigits:2})}</p>{directEnabled?<button type="button" className="mt-2 min-h-10 rounded-lg bg-primary px-3 text-sm font-bold text-primary-foreground" onClick={()=>{setSelected(p.id);document.getElementById("dining-order")?.scrollIntoView({behavior:"smooth",block:"start"});}}>Choose</button>:null}</div>
     </article>)}
    </div>}
   </>}
  <section className="space-y-2 rounded-xl border border-border bg-card p-4 text-center">
   <p className="font-bold text-primary">Powered by Kivora</p><p className="text-sm text-muted-foreground">Discover local shops, products and food across Ghana.</p>
   <Link to="/categories" search={{view:"products"}} className="block min-h-11 rounded-lg bg-primary px-4 py-3 text-sm font-bold text-primary-foreground">Explore Kivora marketplace</Link>
   <Link to="/shop/$slug" params={{slug}} search={{menu:true}} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary">Visit the restaurant's regular shop</Link>
  </section>
 </main>;
}
