import { useSiteContent, telHref } from "@/lib/site-content";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronRight, Grid2X2, PackageOpen, Phone, ShieldCheck, ShoppingBag, Truck, UtensilsCrossed, Zap } from "lucide-react";
import { ProductCard } from "@/components/ProductCard";
import { ProductGridSkeleton } from "@/components/ProductCardSkeleton";
import { EmptyState } from "@/components/EmptyState";
import { BannerSlider } from "@/components/BannerSlider";
import { useProductPreview, useProductsByIds } from "@/lib/products";
import { useCategories, type Category } from "@/lib/categories";
import { useBanners } from "@/lib/banners";
import { useActiveFlashSale, flashPriceMap } from "@/lib/flash-sales";
import type { Product } from "@/lib/store";

export const Route = createFileRoute("/")({
  component: Home,

  head: () => ({
    meta: [
      { title: "Kivora Ghana – Everything You Need" },
      {
        name: "description",
        content:
          "Shop electronics, fashion, groceries, beauty products and more on Kivora Ghana. Fast delivery, secure payments and amazing deals.",
      },
      { property: "og:title", content: "Kivora Ghana – Everything You Need" },
      { property: "og:description", content: "Shop electronics, fashion, groceries, beauty and more on Kivora Ghana with fast delivery and secure payments." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});


function Countdown({ to }: { to: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (now === null) return <span>--:--:--</span>;
  const seconds = Math.max(0, Math.floor((new Date(to).getTime() - now) / 1000));
  return <span className="rounded-lg bg-background/90 px-2 py-1 text-xs font-bold tabular-nums text-foreground">{[Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, "0")).join(":")}</span>;
}

function Heading({ title, subtitle, category }: { title: string; subtitle?: string; category?: string }) {
  return <div className="mb-3 flex items-end justify-between gap-3">
    <div className="min-w-0">
      <h2 className="text-xl font-bold tracking-tight sm:text-2xl">{title}</h2>
      {subtitle && <p className="mt-0.5 text-xs text-muted-foreground sm:text-sm">{subtitle}</p>}
    </div>
    <Link to="/categories" search={category ? { c: category } : {}} className="inline-flex min-h-11 shrink-0 items-center gap-1 text-xs font-bold text-primary sm:text-sm">View all <ChevronRight size={16}/></Link>
  </div>;
}

function Home() {
  const site = useSiteContent();
  const { data: products = [], isLoading, isError: productsError, refetch: retryProducts } = useProductPreview(undefined,12);
  const { data: categories = [] } = useCategories();
  const { data: activeBanners = [], isLoading: bannersLoading } = useBanners(true);
  const { data: flashSale } = useActiveFlashSale();
  const flashMap = flashPriceMap(flashSale);
  const { data: saleItems = [] } = useProductsByIds(Array.from(flashMap.keys()));
  const flashProducts: Product[] = flashSale ? saleItems.filter(p => flashMap.has(p.id)).map(p => {
    const price = flashMap.get(p.id) ?? p.price;
    return { ...p, oldPrice: p.price, price, discount: p.price > 0 ? Math.round((p.price - price) / p.price * 100) : undefined };
  }) : [];

  return (
    <div className="marketplace-products mx-auto w-full max-w-[1440px] space-y-7 px-4 pb-10 pt-4 sm:space-y-9 sm:px-6 sm:pt-6">
      <section aria-label="Welcome to Kivora" className="overflow-hidden rounded-3xl">
        {bannersLoading ? <div className="aspect-[16/10] animate-pulse rounded-3xl bg-muted sm:aspect-[5/2]"/> : activeBanners.length > 0 ? <div className="-mx-4 -mt-1"><BannerSlider banners={activeBanners}/></div> : (
          <div className="relative isolate overflow-hidden rounded-3xl bg-[#24201e] px-6 py-7 text-white sm:px-10 sm:py-12">
            <div aria-hidden="true" className="absolute -right-16 -top-20 -z-10 h-64 w-64 rounded-full bg-[#ff7a00]/25 sm:h-96 sm:w-96"/>
            <ShoppingBag aria-hidden="true" strokeWidth={1} className="absolute -right-4 bottom-3 -z-10 h-40 w-40 rotate-[-12deg] text-[#ff9a42]/40 sm:right-12 sm:h-56 sm:w-56"/>
            <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-[#ffb76c]">Your everyday marketplace</p>
            <h1 className="max-w-xl font-display text-3xl font-bold leading-tight tracking-tight sm:text-5xl">Everything you need.<br/>One place.</h1>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-white/80 sm:text-base">Discover products and local food sellers across Ghana.</p>
            <Link to="/categories" className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-full bg-[#ff7a00] px-5 py-2.5 text-sm font-bold text-[#20150c] hover:bg-[#ff9a42]">Start shopping <ArrowRight size={17}/></Link>
          </div>
        )}
      </section>

      <section aria-label="Shop by category">
        <Heading title="Shop by category"/>
        <div className="grid grid-cols-4 gap-x-2 gap-y-4 sm:grid-cols-6 lg:grid-cols-8">
          {categories.slice(0, 7).map(category => (
            <Link key={category.id} to="/categories" search={{ c: category.name }} className="group flex min-w-0 flex-col items-center gap-2 text-center">
              <span className="grid aspect-square w-full max-w-[88px] place-items-center overflow-hidden rounded-2xl border border-border/70 bg-card transition group-hover:border-primary/60">
                {category.image_url ? <img src={category.image_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-contain p-2"/> : <ShoppingBag size={26} className="text-primary"/>}
              </span>
              <span className="line-clamp-2 text-xs font-semibold leading-tight sm:text-sm">{category.name}</span>
            </Link>
          ))}
          <Link to="/categories" className="group flex min-w-0 flex-col items-center gap-2 text-center">
            <span className="grid aspect-square w-full max-w-[88px] place-items-center rounded-2xl bg-primary-soft text-primary"><Grid2X2 size={26}/></span>
            <span className="text-xs font-semibold sm:text-sm">All categories</span>
          </Link>
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-2">
        <Link to="/food" className="flex min-h-24 items-center gap-3 rounded-2xl bg-primary-soft p-4 text-foreground transition hover:opacity-90">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-card text-primary"><UtensilsCrossed size={24}/></span>
          <span className="min-w-0 flex-1"><span className="block font-bold">Food & groceries</span><span className="mt-1 block text-xs text-muted-foreground">Explore local menus and food sellers</span></span><ChevronRight size={20}/>
        </Link>
        <Link to="/account" className="flex min-h-24 items-center gap-3 rounded-2xl border border-border bg-card p-4 transition hover:border-primary">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary"><ShoppingBag size={24}/></span>
          <span className="min-w-0 flex-1"><span className="block font-bold">Your Kivora account</span><span className="mt-1 block text-xs text-muted-foreground">Orders, rewards and more</span></span><ChevronRight size={20}/>
        </Link>
      </div>

      {flashSale && flashProducts.length > 0 && <section id="flash-sales" className="scroll-mt-24 rounded-3xl border border-border bg-card p-3 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight"><Zap size={21} className="text-primary"/>{flashSale.title || "Flash sale"}</h2>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">Ends in <Countdown to={flashSale.ends_at}/></div>
        </div>
        <div className="flex snap-x gap-3 overflow-x-auto pb-2 scrollbar-none">
          {flashProducts.map(p => <div key={p.id} className="w-[158px] shrink-0 snap-start sm:w-[190px]"><ProductCard product={p}/></div>)}
        </div>
      </section>}

      <section>
        <Heading title="Discover products" subtitle="Find something you love"/>
        {isLoading ? <ProductGridSkeleton count={8}/> : productsError && products.length === 0 ? <div className="rounded-2xl border border-border bg-card p-5 text-center"><p className="text-sm font-semibold">Unable to load products.</p><button type="button" onClick={()=>retryProducts()} className="mt-2 min-h-11 font-semibold text-primary">Try again</button></div> : products.length === 0 ? <EmptyState icon={PackageOpen} title="No products yet" description="Check back soon for new arrivals."/> : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {products.slice(0, 12).map(p => <ProductCard key={p.id} product={p}/>)}
          </div>
        )}
      </section>

      {categories.map(category => <CategoryPreview key={category.id} category={category}/>)}

      <div className="grid gap-2 rounded-2xl border border-border bg-card p-3 sm:grid-cols-3 sm:p-4">
        <Link to="/shipping" className="flex min-h-11 items-center gap-3 rounded-xl p-2 hover:bg-muted"><Truck size={22} className="shrink-0 text-primary"/><span className="text-sm font-semibold">Delivery information</span></Link>
        <Link to="/help" className="flex min-h-11 items-center gap-3 rounded-xl p-2 hover:bg-muted"><ShieldCheck size={22} className="shrink-0 text-primary"/><span className="text-sm font-semibold">Shopping help</span></Link>
        <a href={telHref(site.phone_primary)} className="flex min-h-11 items-center gap-3 rounded-xl p-2 hover:bg-muted"><Phone size={22} className="shrink-0 text-primary"/><span className="text-sm font-semibold">Call to order</span></a>
      </div>
    </div>
  );
}

/** Fetch each category preview as it approaches the viewport, never the whole catalogue at once. */
function CategoryPreview({category}:{category:Category}) {
  const ref=useRef<HTMLElement>(null);
  const [enabled,setEnabled]=useState(false);
  useEffect(()=>{
    if(enabled)return;
    if(!("IntersectionObserver" in window)){setEnabled(true);return;}
    const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setEnabled(true);observer.disconnect();}},{rootMargin:"300px 0px"});
    if(ref.current)observer.observe(ref.current);
    return()=>observer.disconnect();
  },[enabled]);
  const {data:items,isPending,isError,refetch}=useProductPreview(category.name,10,enabled);
  if(enabled && items?.length===0 && !isError)return null;
  return <section ref={ref} className="min-w-0">
    <Heading title={category.name} category={category.name}/>
    {!enabled || isPending ? <div className="flex gap-3 overflow-hidden" aria-hidden="true">{[0,1,2].map(i=><div key={i} className="h-56 w-[158px] shrink-0 animate-pulse rounded-2xl bg-muted"/>)}</div> : isError && !items?.length ? <button type="button" onClick={()=>refetch()} className="min-h-11 text-sm font-semibold text-primary">Retry loading {category.name}</button> :
      <div className="flex snap-x gap-3 overflow-x-auto pb-2 scrollbar-none">{items?.map(p=><div key={p.id} className="w-[158px] shrink-0 snap-start sm:w-[190px]"><ProductCard product={p}/></div>)}</div>}
  </section>;
}
