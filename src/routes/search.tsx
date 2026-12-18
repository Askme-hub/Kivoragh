import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useEffect,useMemo,useRef,useState,type FormEvent } from "react";
import { ArrowLeft,Search,Clock3,X,ChevronRight,SlidersHorizontal } from "lucide-react";
import { ProductCard } from "@/components/ProductCard";
import { ProductCardSkeleton } from "@/components/ProductCardSkeleton";
import { ShoppingItemPhoto } from "@/components/ShoppingItemPhoto";
import { useCategories } from "@/lib/categories";
import { cleanSearch,searchTerms,useSearchPages,useSearchSections,useSearchSuggestions,type SearchSort } from "@/lib/catalogue-search";
import { formatGHC } from "@/lib/store";
import { clearRecentSearches,getRecentSearches,rememberSearch,removeRecentSearch } from "@/lib/search-history";

export const Route=createFileRoute("/search")({
  validateSearch:(s:Record<string,unknown>):{q:string}=>({q:typeof s.q==="string"?cleanSearch(s.q):""}),
  component:SearchPage,
  head:()=>({meta:[{title:"Search – Kivora Ghana"}]}),
});
function SearchPage(){
  const {q}=Route.useSearch();
  const router=useRouter();
  const input=useRef<HTMLInputElement>(null);
  const [value,setValue]=useState(q);
  const [recent,setRecent]=useState<string[]>([]);
  const [suggest,setSuggest]=useState(false);
  const [debounced,setDebounced]=useState("");
  const [sort,setSort]=useState<SearchSort>("newest");
  const categories=useCategories();
  const results=useSearchPages(q,sort,true);
  const typing=suggest&&cleanSearch(value)!==q&&searchTerms(value).join("").length>=2;
  const suggestions=useSearchSuggestions(debounced,typing&&debounced===cleanSearch(value));
  const sections=useSearchSections(q);
  const typedSections=useSearchSections(typing?value:"").slice(0,4);
  useEffect(()=>{setRecent(getRecentSearches());const frame=requestAnimationFrame(()=>{if(!q)input.current?.focus();});return()=>cancelAnimationFrame(frame);},[]);
  useEffect(()=>{setValue(q);setSuggest(false);if(q)setRecent(rememberSearch(q));},[q]);
  useEffect(()=>{const t=setTimeout(()=>setDebounced(cleanSearch(value)),250);return()=>clearTimeout(t);},[value]);
  const items=useMemo(()=>{
    const unique=new Map<string,NonNullable<typeof results.data>["pages"][number]["items"][number]>();
    for(const page of results.data?.pages??[])for(const p of page.items)unique.set(p.id,p);
    return [...unique.values()];
  },[results.data]);
  const total=results.data?.pages[0]?.total;
  const submit=(term:string)=>{
    const clean=cleanSearch(term);
    if(!searchTerms(clean).length)return;
    setValue(clean);setSuggest(false);setRecent(rememberSearch(clean));input.current?.blur();
    void router.navigate({to:"/search",search:{q:clean}});
  };
  const reset=()=>{setValue("");setSuggest(false);void router.navigate({to:"/search",search:{q:""}});input.current?.focus();};
  const run=(e:FormEvent)=>{e.preventDefault();submit(value);};
  return <div className="reference-search-page min-h-dvh bg-background pb-6">
    <section className="sticky top-0 z-40 border-b border-border bg-card pt-[env(safe-area-inset-top)] md:static md:pt-0">
      <div className="mx-auto flex max-w-6xl items-center gap-2 px-2 py-2 sm:px-4">
        <button type="button" aria-label="Go back" onClick={()=>router.history.canGoBack()?router.history.back():void router.navigate({to:"/"})} className="grid h-11 w-9 shrink-0 place-items-center"><ArrowLeft size={22}/></button>
        <form role="search" onSubmit={run} className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-full bg-muted px-3">
          <Search size={19} className="shrink-0 text-muted-foreground"/>
          <input ref={input} type="search" enterKeyHint="search" autoComplete="off" aria-label="Search Kivora products" placeholder="Search on Kivora" maxLength={120} value={value} onChange={e=>{setValue(e.target.value);setSuggest(true);}} onFocus={()=>setSuggest(true)} onKeyDown={e=>{if(e.key==="Escape")setSuggest(false);}} className="min-h-11 min-w-0 flex-1 bg-transparent text-base outline-none"/>
          {value&&<button type="button" aria-label="Clear search" onClick={reset} className="grid h-11 w-9 shrink-0 place-items-center"><X size={18}/></button>}
        </form>
        <button type="button" onClick={()=>submit(value)} disabled={!searchTerms(value).length} className="min-h-12 shrink-0 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground disabled:opacity-50">Search</button>
      </div>
    </section>
    <div className="mx-auto max-w-6xl space-y-3 px-3 pt-3 sm:px-4">
      {typing?<section aria-label="Search suggestions" className="divide-y divide-border rounded-lg border border-border bg-card">
        <div className="flex min-h-12 items-center justify-between gap-2 px-3"><h2 className="text-sm font-bold">Suggestions</h2><button type="button" onClick={()=>setSuggest(false)} className="min-h-11 text-xs font-semibold text-primary">Close</button></div>
        {typedSections.map(s=><Link key={s.id} to="/categories" search={{c:s.category_name,s:s.id}} onClick={()=>setRecent(rememberSearch(value))} className="flex min-w-0 items-center gap-2 p-3">
          <div className="h-12 w-12 shrink-0 overflow-hidden rounded bg-product-backdrop"><ShoppingItemPhoto key={s.image_url??""} src={s.image_url??""} alt=""/></div><div className="min-w-0 flex-1"><p className="line-clamp-1 text-sm font-semibold">{s.name}</p><p className="truncate text-xs text-muted-foreground">in {s.group_name||s.category_name}</p></div><ChevronRight size={16} className="shrink-0"/>
        </Link>)}
        {debounced!==cleanSearch(value)||suggestions.isPending?<p className="p-3 text-sm text-muted-foreground">Finding products…</p>:suggestions.isError?<button type="button" onClick={()=>void suggestions.refetch()} className="min-h-11 px-3 text-sm text-primary">Retry suggestions</button>:suggestions.data?.map(p=><Link key={p.id} to="/products/$id" params={{id:p.id}} onClick={()=>setRecent(rememberSearch(value))} className="flex min-w-0 items-center gap-2 p-3">
          <div className="h-12 w-12 shrink-0 overflow-hidden rounded bg-product-backdrop"><ShoppingItemPhoto key={p.image} src={p.image} alt=""/></div><div className="min-w-0 flex-1"><p className="line-clamp-2 text-sm">{p.name}</p><p className="text-xs font-semibold">{formatGHC(p.price)}</p></div><ChevronRight size={16} className="shrink-0"/>
        </Link>)}
        <button type="button" onClick={()=>submit(value)} className="min-h-12 w-full break-words px-3 text-left text-sm font-semibold text-primary">Search for “{cleanSearch(value)}” <span aria-hidden="true">→</span></button>
      </section>:null}
      {!q?<div className="space-y-3">
        {recent.length>0&&<section className="rounded-lg bg-card"><div className="flex min-h-12 items-center justify-between px-3"><h2 className="text-base font-bold">Recent searches</h2><button type="button" onClick={()=>{clearRecentSearches();setRecent([]);}} className="min-h-11 text-sm font-semibold text-primary">Clear all</button></div><div className="divide-y divide-border">{recent.map(term=><div key={term} className="flex items-center gap-2 px-3"><button type="button" onClick={()=>submit(term)} className="flex min-h-12 min-w-0 flex-1 items-center gap-3 text-left"><Clock3 size={17} className="shrink-0 text-muted-foreground"/><span className="truncate text-sm">{term}</span></button><button type="button" aria-label={"Remove "+term+" from history"} onClick={()=>setRecent(removeRecentSearch(term))} className="grid h-11 w-11 shrink-0 place-items-center"><X size={17}/></button></div>)}</div></section>}
        <section className="rounded-lg bg-card p-3"><div className="mb-2 flex items-center justify-between gap-2"><h2 className="text-base font-bold">Explore categories</h2><Link to="/categories" className="flex min-h-11 items-center text-sm font-semibold text-primary">See all</Link></div>
          {categories.isError?<button type="button" onClick={()=>void categories.refetch()} className="min-h-11 text-sm text-primary">Retry categories</button>:categories.isLoading?<div className="grid grid-cols-4 gap-2">{[0,1,2,3].map(i=><div key={i} className="aspect-square rounded bg-muted"/>)}</div>:<div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-6">{(categories.data??[]).slice(0,12).map(c=><Link key={c.id} to="/categories" search={{browse:c.name}} className="flex min-w-0 flex-col gap-1 text-center"><div className="aspect-square overflow-hidden rounded bg-product-backdrop"><ShoppingItemPhoto key={c.image_url??""} src={c.image_url??""} alt=""/></div><span className="break-words text-xs">{c.name}</span></Link>)}</div>}
        </section>
      </div>:<section aria-label="Search results" className="space-y-3">
        <div className="rounded-lg bg-card p-3"><h1 className="break-words text-lg font-bold">Results for “{q}”</h1><p aria-live="polite" className="mt-1 text-xs text-muted-foreground">{!searchTerms(q).length?"Enter a product name or keyword":results.isPending?"Searching…":results.isError&&!results.data?"Unable to load results":total==null?items.length+" loaded":total+" products"}</p><div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border pt-2"><label className="flex items-center gap-1"><SlidersHorizontal size={16}/><span className="sr-only">Sort results</span><select value={sort} onChange={e=>setSort(e.target.value as SearchSort)} className="min-h-11 rounded border border-border bg-card px-2 text-sm"><option value="newest">Newest matches</option><option value="price-low">Price: low to high</option><option value="price-high">Price: high to low</option><option value="name">Name: A to Z</option></select></label><span className="text-xs text-muted-foreground">Available products only</span></div></div>
        {sections.length>0&&<section aria-label="Matching subcategories" className="rounded-lg bg-card p-3"><h2 className="mb-2 text-sm font-bold">Shop by subcategory</h2><div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8">{sections.map(s=><Link key={s.id} to="/categories" search={{c:s.category_name,s:s.id}} className="flex min-w-0 flex-col gap-1 text-center"><div className="aspect-square overflow-hidden rounded bg-product-backdrop"><ShoppingItemPhoto key={s.image_url??""} src={s.image_url??""} alt=""/></div><span className="line-clamp-2 break-words text-[11px] leading-tight">{s.name}</span><span className="truncate text-[10px] text-muted-foreground">{s.group_name||s.category_name}</span></Link>)}</div></section>}
        {results.isPending&&searchTerms(q).length>0?<div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">{Array.from({length:8},(_,i)=><ProductCardSkeleton key={i}/>)}</div>:results.isError&&!results.data?<div className="rounded-lg bg-card p-4 text-center text-sm">Search could not be loaded.<button type="button" onClick={()=>void results.refetch()} className="block min-h-11 w-full font-semibold text-primary">Try again</button></div>:!items.length?<div className="rounded-lg bg-card p-5 text-center"><h2 className="font-bold">No available matching products</h2><p className="mt-1 text-sm text-muted-foreground">Try a shorter keyword or a different spelling.</p><Link to="/categories" className="mt-3 flex min-h-11 items-center justify-center text-sm font-bold text-primary">Browse categories</Link></div>:<>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{items.map(p=><ProductCard key={p.id} product={p}/>)}</div>
          {(results.hasNextPage||results.isFetchNextPageError)&&<button type="button" disabled={results.isFetchingNextPage} onClick={()=>void results.fetchNextPage()} className="min-h-12 w-full rounded-lg border border-border bg-card text-sm font-bold text-primary disabled:opacity-50">{results.isFetchingNextPage?"Loading…":results.isFetchNextPageError?"Retry loading more":"Load more products"}</button>}
        </>}
      </section>}
    </div>
  </div>;
}
