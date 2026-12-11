import { PortalLanding, usePortal } from "@/components/PortalLanding";
import { useSiteContent, telHref } from "@/lib/site-content";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, ArrowRight, Phone, UtensilsCrossed } from "lucide-react";
import { HomeProductCard } from "@/components/HomeProductCard";
import { BannerSlider } from "@/components/BannerSlider";
import { useProductPreview, useProductsByIds } from "@/lib/products";
import { useCategories, DEFAULT_CATEGORY_IMAGES, type Category } from "@/lib/categories";
import { useBanners } from "@/lib/banners";
import { useActiveFlashSale, flashPriceMap } from "@/lib/flash-sales";
import type { Product } from "@/lib/store";

export const Route = createFileRoute("/")({
  component: Home,
  head: () => ({
    meta: [
      { title: "Kivora Ghana – Everything You Need" },
      { name: "description", content: "Shop electronics, fashion, groceries, beauty products and more on Kivora Ghana." },
      { property: "og:title", content: "Kivora Ghana – Everything You Need" },
      { property: "og:description", content: "Discover products and local food sellers on Kivora Ghana." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function Photo({src,alt="",className=""}:{src?:string|null;alt?:string;className?:string}){
  const [failed,setFailed]=useState(false);
  if(!src||failed)return null;
  return <img src={src} alt={alt} width={200} height={200} loading="lazy" decoding="async" onError={()=>setFailed(true)} className={className}/>;
}

function Heading({title,category,subtitle}:{title:string;category?:string;subtitle?:string}){
  return <div className="flex min-h-12 items-center justify-between gap-2 px-3 py-2">
    <div className="min-w-0"><h2 className="text-lg font-bold leading-tight sm:text-xl">{title}</h2>{subtitle&&<p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>}</div>
    <Link to="/categories" search={category?{c:category}:title==="New arrivals"?{view:"products"}:{}} className="flex min-h-11 shrink-0 items-center gap-1 text-sm font-semibold text-primary">See all <ChevronRight size={17}/></Link>
  </div>;
}

function ProductRail({items}:{items:Product[]}){
  return <div className="flex snap-x snap-proximity gap-2 overflow-x-auto px-3 pb-3 scrollbar-none">
    {items.map(p=><div key={p.id} className="w-[calc(50%_-_4px)] min-w-[136px] max-w-[220px] shrink-0 snap-start"><HomeProductCard product={p}/></div>)}
  </div>;
}

function SkeletonRail(){
  return <div aria-hidden="true" className="flex gap-2 overflow-hidden px-3 pb-3">{[0,1,2].map(i=><div key={i} className="h-52 w-[calc(50%_-_4px)] min-w-[136px] max-w-[220px] shrink-0 rounded-lg bg-muted"/>)}</div>;
}

function FlashSection(){
  const {data:sale,refetch}=useActiveFlashSale();
  const [limit,setLimit]=useState(12);
  const [now,setNow]=useState<number|null>(null);
  useEffect(()=>{setLimit(12);},[sale?.id]);
  useEffect(()=>{
    if(!sale)return;
    const tick=()=>setNow(Date.now());
    tick();
    const t=window.setInterval(tick,1000);
    return()=>window.clearInterval(t);
  },[sale?.id,sale?.ends_at]);
  const remaining=now===null?null:Math.max(0,Math.floor((new Date(sale?.ends_at??0).getTime()-now)/1000));
  useEffect(()=>{if(sale&&remaining===0)void refetch();},[sale?.id,remaining,refetch]);
  const prices=useMemo(()=>flashPriceMap(sale),[sale]);
  const ids=Array.from(prices.keys()).slice(0,limit);
  const {data:products=[],isPending,isError,refetch:retry}=useProductsByIds(remaining===0?[]:ids,true,true);
  if(!sale||remaining===0||!ids.length)return null;
  const items=products.filter(p=>p.priceStatus==="promotion"&&prices.get(p.id)===p.price);
  if(!isPending&&!isError&&!items.length&&limit>=prices.size)return null;
  const countdown=remaining===null?"--:--:--":[Math.floor(remaining/3600),Math.floor(remaining/60)%60,remaining%60].map(n=>String(n).padStart(2,"0")).join(":");
  return <section className="overflow-hidden rounded-xl bg-flash text-flash-foreground">
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-3"><h2 className="text-xl font-bold">{sale.title||"Flash sales"}</h2><span className="rounded bg-white px-2 py-1 text-sm font-bold tabular-nums text-[#a81939]">Ends in {countdown}</span></div>
    {isPending?<SkeletonRail/>:isError?<button type="button" onClick={()=>void retry()} className="m-3 min-h-11 rounded bg-card px-3 text-sm font-semibold text-foreground">Retry flash sales</button>:items.length?<ProductRail items={items}/>:<p className="px-3 pb-3 text-sm">No available offers in this group.</p>}
    {limit<prices.size&&<button type="button" disabled={isPending} onClick={()=>setLimit(n=>n+12)} className="mx-3 mb-3 min-h-11 rounded bg-white px-4 text-sm font-bold text-[#a81939]">Show more offers</button>}
  </section>;
}

function Home(){
  const portal=usePortal();
  return portal?<PortalLanding portal={portal}/>:<MarketplaceHome/>;
}

function MarketplaceHome(){
  const site=useSiteContent();
  const {data:products=[],isLoading,isError:productsError,refetch:retryProducts}=useProductPreview(undefined,12);
  const {data:categories=[],isLoading:categoriesLoading,isError:categoriesError,refetch:retryCategories}=useCategories();
  const {data:banners=[],isLoading:bannersLoading}=useBanners(true);
  const [categoryLimit,setCategoryLimit]=useState(4);
  const visibleCategories=categories.slice(0,12);
  const categoryPhoto=(c:Category)=>c.image_url||products.find(p=>p.category===c.name&&p.image)?.image;
  const groceries=categories.find(c=>c.slug==="groceries")?.image_url||DEFAULT_CATEGORY_IMAGES.groceries;

  return <div className="marketplace-products mx-auto w-full max-w-[1440px] space-y-3 px-3 pb-5 pt-3 sm:space-y-5 sm:px-6">
    {site.phone_primary&&<a href={telHref(site.phone_primary)} className="flex min-h-10 items-center gap-2 px-1 text-sm font-bold"><Phone size={16} className="text-primary"/>Call to order: {site.phone_primary}</a>}
    {bannersLoading?<div className="aspect-[2/1] rounded-xl bg-muted" aria-label="Loading promotions"/>:banners.length>0&&<BannerSlider banners={banners}/>}
    <Link to="/food" className="group relative isolate flex min-h-40 items-center overflow-hidden rounded-2xl bg-[#fff0dc] text-[#392416] sm:min-h-48">
      <div className="z-10 w-[64%] space-y-2 p-4 sm:p-7"><div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#b94b00]"><UtensilsCrossed size={16}/> Kivora Food</div><h2 className="text-2xl font-extrabold leading-tight sm:text-4xl">Hungry? Order local food.</h2><p className="text-xs leading-relaxed sm:text-sm">Restaurants and food vendors · Local delivery or shop pickup</p><span className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#c64f00] px-4 text-sm font-bold text-white">Explore food <ArrowRight size={17}/></span></div>
      <div className="absolute inset-y-0 right-0 w-[38%] overflow-hidden rounded-l-[40%] bg-[#ffc277]"><Photo src={groceries} alt="" className="h-full w-full object-cover"/></div>
    </Link>
    <section aria-label="Shop by category" className="rounded-xl bg-card">
      <Heading title="Shop by category"/>
      {categoriesLoading?<div className="grid grid-cols-4 gap-2 px-3 pb-3">{[0,1,2,3].map(i=><div key={i} className="aspect-square rounded-lg bg-muted"/>)}</div>:categoriesError&&categories.length===0?<button type="button" className="min-h-11 px-3 text-sm font-semibold text-primary" onClick={()=>void retryCategories()}>Retry categories</button>:<div className="grid grid-cols-4 gap-x-2 gap-y-3 px-3 pb-3 sm:grid-cols-6 lg:grid-cols-8">
        {visibleCategories.map(c=>{
          const photo=categoryPhoto(c);
          return <Link key={c.id} to="/categories" search={{browse:c.name}} className="flex min-w-0 flex-col items-center gap-1.5 text-center">
            {photo&&<div className="aspect-square w-full max-w-[108px] overflow-hidden rounded-lg bg-product-backdrop"><Photo key={photo} src={photo} className="h-full w-full object-contain"/></div>}
            <span className="flex min-h-8 items-center text-xs font-medium leading-tight sm:text-sm">{c.name}</span>
          </Link>;
        })}
        <Link to="/categories" className="flex min-h-11 flex-col items-center justify-center gap-1 text-center text-xs font-bold text-primary"><ArrowRight size={22}/>All categories</Link>
      </div>}
    </section>

    <section className="rounded-xl bg-primary-soft p-3">
      <h2 className="mb-2 text-lg font-bold text-foreground">Your essentials in one place</h2>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Link to="/food" className="overflow-hidden rounded-lg bg-card">
          <div className="aspect-[2/1] bg-product-backdrop"><Photo key={groceries} src={groceries} className="h-full w-full object-cover"/></div>
          <div className="flex min-h-12 items-center justify-between gap-1 p-2 text-sm font-bold">Explore food & groceries <ChevronRight size={16} className="shrink-0 text-primary"/></div>
        </Link>
        <Link to="/shipping" className="flex flex-col justify-center rounded-lg bg-card p-3">
          <p className="text-base font-bold">Delivery options</p><p className="mt-1 text-xs text-muted-foreground">Find out how to receive your orders.</p><span className="mt-2 text-xs font-bold text-primary">Learn more →</span>
        </Link>
        <Link to="/help" className="col-span-2 flex min-h-11 items-center justify-between rounded-lg bg-card px-3 py-2 text-sm font-semibold sm:col-span-1">Shopping help <ChevronRight size={17} className="text-primary"/></Link>
      </div>
    </section>

    <FlashSection/>

    <section className="overflow-hidden rounded-xl bg-card">
      <Heading title="New arrivals"/>
      {isLoading?<div className="grid grid-cols-2 gap-2 px-3 pb-3 sm:grid-cols-4">{[0,1,2,3].map(i=><div key={i} className="aspect-[3/4] rounded-lg bg-muted"/>)}</div>:productsError&&!products.length?<p className="px-3 pb-3 text-sm">Unable to load products. <button type="button" onClick={()=>void retryProducts()} className="min-h-11 font-bold text-primary">Try again</button></p>:!products.length?<p className="px-3 pb-4 text-sm text-muted-foreground">No available products right now. Check back soon.</p>:<div className="grid grid-cols-2 gap-2 px-3 pb-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{products.map(p=><HomeProductCard key={p.id} product={p}/>)}</div>}
    </section>

    {categories.slice(0,categoryLimit).map(c=><CategoryPreview key={c.id} category={c}/>)}
    {categoryLimit<categories.length&&<button type="button" onClick={()=>setCategoryLimit(n=>n+4)} className="min-h-12 w-full rounded-lg border border-border bg-card text-sm font-bold text-primary">Explore more categories</button>}
  </div>;
}

/** Load category products only as the section approaches the viewport. */
function CategoryPreview({category}:{category:Category}){
  const ref=useRef<HTMLElement>(null);
  const [enabled,setEnabled]=useState(false);
  useEffect(()=>{
    if(enabled)return;
    if(!("IntersectionObserver" in window)){setEnabled(true);return;}
    const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setEnabled(true);observer.disconnect();}},{rootMargin:"180px 0px"});
    if(ref.current)observer.observe(ref.current);
    return()=>observer.disconnect();
  },[enabled]);
  const {data:items,isPending,isError,refetch}=useProductPreview(category.name,6,enabled);
  if(enabled&&items?.length===0&&!isError)return null;
  return <section ref={ref} className="min-w-0 overflow-hidden rounded-xl bg-primary-soft">
    <Heading title={category.name} category={category.name}/>
    {!enabled||isPending?<SkeletonRail/>:isError&&!items?.length?<button type="button" onClick={()=>void refetch()} className="mx-3 mb-3 min-h-11 text-sm font-semibold text-primary">Retry {category.name}</button>:<ProductRail items={items??[]}/>}
  </section>;
}
