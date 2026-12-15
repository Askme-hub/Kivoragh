import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ChevronRight, ArrowLeft, SlidersHorizontal } from "lucide-react";
import { ProductCard } from "@/components/ProductCard";
import { ProductCardSkeleton } from "@/components/ProductCardSkeleton";
import { useCategories, useSubcategories, groupSubcategories, DEFAULT_CATEGORY_IMAGES, type Category } from "@/lib/categories";
import { useCataloguePages, useProductPreview, type CatalogueSort } from "@/lib/products";
import { trackProductView } from "@/lib/popup-campaigns";

type CategorySearch = { c?: string; s?: string; browse?: string; view?: "products" };
export const Route = createFileRoute("/categories")({
  component: Categories,
  validateSearch: (search: Record<string, unknown>): CategorySearch => {
    if(typeof search.c==="string"&&search.c.trim())return {c:search.c,...(typeof search.s==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(search.s)?{s:search.s}:{})};
    if(search.view==="products")return {view:"products"};
    return typeof search.browse==="string"&&search.browse.trim()?{browse:search.browse}:{};
  },
  head: () => ({
    meta: [
      { title: "Shop by Category – Kivora Ghana" },
      { name: "description", content: "Browse electronics, fashion, groceries, beauty and more on Kivora Ghana." },
      { property: "og:title", content: "Shop by Category – Kivora Ghana" },
      { property: "og:description", content: "Find what you need on Kivora Ghana, category by category." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

function Photo({src,alt,className=""}:{src?:string|null;alt:string;className?:string}){
  const [failed,setFailed]=useState(false);
  return src&&!failed?<img src={src} alt={alt} width={240} height={240} loading="lazy" decoding="async" onError={()=>setFailed(true)} className={"h-full w-full object-contain "+className}/>:<span className="grid h-full place-items-center p-1 text-center text-[10px] text-muted-foreground">Photo unavailable</span>;
}

function Categories(){
  const {c,s,browse,view}=Route.useSearch();
  const listing=!!c||view==="products";
  useEffect(()=>{if(c)trackProductView(c);},[c]);
  return listing?<Catalogue key={JSON.stringify([c,s])} category={c||""} subcategoryId={s}/>:<CategoryBrowser browse={browse}/>;
}

function CategoryBrowser({browse}:{browse?:string}){
  const {data:categories=[],isLoading,isError,refetch}=useCategories();
  const selected=categories.find(c=>c.name===browse)??categories[0];
  const foodPhoto=categories.find(c=>c.slug==="groceries")?.image_url||DEFAULT_CATEGORY_IMAGES.groceries;
  return <div className="reference-category-browser mx-auto max-w-7xl md:px-4 md:py-4">
    <h1 className="sr-only md:not-sr-only md:mb-4 md:text-2xl md:font-bold">Shop by category</h1>
    <div className="reference-category-columns grid min-w-0 grid-cols-[minmax(88px,25%)_minmax(0,1fr)] h-[calc(100dvh_-_124px_-_env(safe-area-inset-top)_-_env(safe-area-inset-bottom))] min-h-[220px] overflow-hidden md:h-[calc(100dvh_-_200px)] md:min-h-[440px] md:grid-cols-[220px_minmax(0,1fr)] md:rounded-lg md:border md:border-border">
      <nav aria-label="Product categories" className="reference-category-sidebar min-w-0 overflow-y-auto overscroll-contain border-r border-border bg-card scrollbar-none">
        {isLoading?<div className="space-y-1 p-1">{Array.from({length:6},(_,i)=><div key={i} className="h-16 bg-muted"/>)}</div>:categories.map(c=>{
          const active=selected?.id===c.id;
          return <Link key={c.id} to="/categories" search={{browse:c.name}} aria-current={active?"page":undefined} className={"flex min-h-[64px] items-center justify-center border-b border-l-4 border-b-border px-2 py-3 text-center text-xs leading-snug break-words sm:text-sm md:justify-start md:text-left "+(active?"border-l-primary bg-background font-bold text-foreground":"border-l-transparent text-foreground")}>{c.name}</Link>;
        })}
        {isError&&categories.length===0&&<button type="button" onClick={()=>void refetch()} className="min-h-12 w-full px-2 text-xs font-semibold text-primary">Retry categories</button>}
        <Link to="/categories" search={{view:"products"}} className="flex min-h-16 items-center justify-center border-b border-border px-2 text-center text-xs font-semibold text-primary sm:text-sm">All products</Link>
        <Link to="/food" className="flex min-h-16 items-center justify-center border-b border-border px-2 text-center text-xs font-semibold text-primary sm:text-sm">Food & groceries</Link>
      </nav>
      <div key={selected?.id??"none"} className="reference-category-content min-w-0 overflow-y-auto overscroll-contain bg-background p-2 sm:p-3 md:p-4">
        {isLoading?<div className="space-y-3"><div className="h-12 rounded-lg bg-card"/><div className="aspect-[2/1] rounded-lg bg-muted"/><div className="grid grid-cols-2 gap-2">{[0,1,2,3].map(i=><div key={i} className="aspect-square rounded bg-muted"/>)}</div></div>:selected?<CategoryPanel category={selected}/>:<div className="rounded-lg bg-card p-3 text-sm text-muted-foreground">{isError?"Categories could not be loaded. Use Retry categories or browse all products.":"No categories have been added yet."}</div>}
        <Link to="/food" className="mt-3 hidden min-h-20 items-center gap-2 rounded-lg bg-card p-2 md:flex sm:p-3">
          {foodPhoto&&<div className="h-16 w-16 shrink-0 overflow-hidden rounded bg-product-backdrop"><Photo key={foodPhoto} src={foodPhoto} alt=""/></div>}
          <span className="min-w-0 flex-1 text-sm font-semibold">Food & groceries</span><ChevronRight size={16} className="shrink-0 text-primary"/>
        </Link>
      </div>
    </div>
  </div>;
}

function CategoryPanel({category}:{category:Category}){
  const subcategories=useSubcategories(category.id);
  const groups=groupSubcategories(subcategories.data??[]);
  const showPreview=subcategories.isError||(subcategories.isSuccess&&!groups.length);
  const {data:items=[],isLoading,isError,refetch}=useProductPreview(category.name,9,showPreview);
  const [focusedGroup,setFocusedGroup]=useState<string|null>(null);
  const visibleGroups=focusedGroup?groups.filter(g=>g.name===focusedGroup):groups;
  return <div className="reference-category-panel space-y-2">
    <Link to="/categories" search={{c:category.name}} className="reference-category-all flex min-h-12 items-center justify-between gap-2 rounded bg-card px-4 text-sm font-medium sm:text-base">All Products <ChevronRight size={19} className="shrink-0"/></Link>
    {focusedGroup&&<button type="button" onClick={()=>setFocusedGroup(null)} className="flex min-h-11 w-full items-center gap-2 rounded bg-card px-3 text-sm text-primary"><ArrowLeft size={16}/> All sections</button>}
    {subcategories.isPending?<div className="grid grid-cols-3 gap-2 rounded bg-card p-3" aria-label="Loading subcategories">{[0,1,2,3,4,5].map(i=><div key={i} className="skeleton-shimmer aspect-square rounded bg-muted"/>)}</div>:visibleGroups.map(g=><section key={g.name} className="reference-category-group overflow-hidden rounded bg-card">
      <div className="reference-category-heading flex min-h-12 items-center justify-between gap-2 border-b border-border px-4 py-2">
        <h2 className="min-w-0 break-words text-sm font-medium sm:text-lg">{g.name}</h2>
        {!focusedGroup&&<button type="button" onClick={()=>setFocusedGroup(g.name)} className="min-h-11 shrink-0 text-sm font-bold text-primary">See All</button>}
      </div>
      <div className="reference-category-tiles grid grid-cols-3 gap-x-2 gap-y-3 p-4 md:grid-cols-4 lg:grid-cols-5">{(focusedGroup?g.items:g.items.slice(0,6)).map(s=><Link key={s.id} to="/categories" search={{c:category.name,s:s.id}} className="flex min-w-0 flex-col gap-1.5 text-center">
        <div className="aspect-square overflow-hidden rounded-t bg-product-backdrop"><Photo key={s.image_url??""} src={s.image_url} alt=""/></div><span className="line-clamp-2 break-words text-xs leading-tight sm:text-sm">{s.name}</span>
      </Link>)}</div>
    </section>)}
    {subcategories.isError&&<button type="button" onClick={()=>void subcategories.refetch()} className="min-h-11 px-3 text-sm font-semibold text-primary">Retry loading subcategories</button>}
    {showPreview&&<section className="reference-category-group overflow-hidden rounded bg-card">
      <div className="reference-category-heading flex min-h-12 items-center justify-between gap-2 border-b border-border px-4"><h2 className="text-sm font-medium">Explore products</h2><Link to="/categories" search={{c:category.name}} className="min-h-11 flex items-center text-sm font-bold text-primary">See All</Link></div>
      {isLoading?<div className="grid grid-cols-3 gap-2 p-4">{[0,1,2,3,4,5].map(i=><div key={i} className="skeleton-shimmer aspect-square rounded bg-muted"/>)}</div>:isError&&!items.length?<button type="button" onClick={()=>void refetch()} className="min-h-11 px-4 text-sm font-semibold text-primary">Retry products</button>:!items.length?<p className="p-4 text-xs text-muted-foreground">No available products in this category right now.</p>:<div className="reference-category-tiles grid grid-cols-3 gap-x-2 gap-y-3 p-4 md:grid-cols-4 lg:grid-cols-5">
        {items.map(p=><Link key={p.id} to="/products/$id" params={{id:p.id}} className="flex min-w-0 flex-col gap-1.5 text-center"><div className="aspect-square overflow-hidden rounded-t bg-product-backdrop"><Photo key={p.image} src={p.image} alt=""/></div><span className="line-clamp-2 break-words text-xs leading-tight sm:text-sm">{p.name}</span></Link>)}
      </div>}
    </section>}
  </div>;
}

function Catalogue({category,subcategoryId}:{category:string;subcategoryId?:string}){
  const [sort,setSort]=useState<CatalogueSort>("newest");
  const {data:categories=[]}=useCategories();
  const parent=subcategoryId?categories.find(c=>c.name===category):undefined;
  const subcategories=useSubcategories(parent?.id);
  const selected=subcategories.data?.find(s=>s.id===subcategoryId);
  const {data,isLoading,isError,refetch,fetchNextPage,hasNextPage,isFetchingNextPage,isFetchNextPageError}=useCataloguePages(category,sort,true,subcategoryId);
  const items=useMemo(()=>{
    const map=new Map<string,NonNullable<typeof data>["pages"][number]["items"][number]>();
    for(const page of data?.pages??[])for(const p of page.items)map.set(p.id,p);
    return [...map.values()];
  },[data]);
  const total=data?.pages[0]?.total;
  return <section aria-label="Product results" className="mx-auto w-full max-w-7xl space-y-3 px-3 pb-6 pt-3 sm:px-5">
    <div className="rounded-lg bg-card px-3 py-2">
      <Link to="/categories" search={category?{browse:category}:{}} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary"><ArrowLeft size={18}/> Categories</Link>
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h1 className="break-words text-xl font-bold">{subcategoryId?(selected?.name||"Subcategory"):category||"All products"}</h1><p aria-live="polite" className="text-xs text-muted-foreground">{isLoading?"Loading…":isError&&!data?"Unavailable":total==null?items.length+" loaded":total+" products"}</p></div>
      {subcategoryId&&<Link to="/categories" search={{c:category}} className="inline-flex min-h-11 items-center text-xs font-semibold text-primary">See all {category} <ChevronRight size={14}/></Link>}
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-2">
        <label className="flex min-w-0 items-center gap-1.5"><SlidersHorizontal size={16}/><span className="sr-only">Sort products</span><select value={sort} onChange={e=>setSort(e.target.value as CatalogueSort)} className="min-h-11 max-w-full rounded border border-border bg-card px-2 text-xs text-foreground sm:text-sm"><option value="newest">Newest first</option><option value="price-low">Price: low to high</option><option value="price-high">Price: high to low</option><option value="name">Name: A to Z</option></select></label>
        <span className="text-xs text-muted-foreground">Available products only</span>
        {sort!=="newest"&&<button type="button" onClick={()=>setSort("newest")} className="min-h-11 text-xs font-semibold text-primary">Reset filters</button>}
      </div>
    </div>
    {isLoading?<div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{Array.from({length:8},(_,i)=><ProductCardSkeleton key={i}/>)}</div>:isError&&!data?<div className="rounded-lg bg-card p-4 text-center text-sm"><p>Products could not be loaded.</p><button type="button" onClick={()=>void refetch()} className="mt-2 min-h-11 rounded bg-primary px-4 font-bold text-primary-foreground">Try again</button></div>:!items.length?<div className="rounded-lg bg-card p-4 text-center text-sm"><p>No available products right now.</p><Link to="/categories" search={category?{view:"products"}:{}} className="inline-flex min-h-11 items-center font-semibold text-primary">{category?"Browse all products":"Browse categories"}</Link></div>:<>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{items.map(p=><ProductCard key={p.id} product={p}/>)}</div>
      {(hasNextPage||isFetchNextPageError)&&<div className="rounded-lg bg-card p-3 text-center"><p className="mb-2 text-xs text-muted-foreground">Showing {items.length}{total!=null?" of "+total:""} products</p><button type="button" disabled={isFetchingNextPage} onClick={()=>void fetchNextPage()} className="min-h-11 rounded border border-border px-5 text-sm font-bold text-primary disabled:opacity-50">{isFetchingNextPage?"Loading…":isFetchNextPageError?"Retry loading more":"Load more products"}</button></div>}
    </>}
  </section>;
}
