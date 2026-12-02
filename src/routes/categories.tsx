import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ChevronRight, LayoutGrid, PackageOpen, ShoppingBag, SlidersHorizontal, UtensilsCrossed, X } from "lucide-react";
import { ProductCard } from "@/components/ProductCard";
import { ProductCardSkeleton } from "@/components/ProductCardSkeleton";
import { EmptyState } from "@/components/EmptyState";
import { useCategories } from "@/lib/categories";
import { useProducts } from "@/lib/products";
import { trackProductView } from "@/lib/popup-campaigns";

export const Route = createFileRoute("/categories")({
  component: Categories,
  validateSearch: (search: Record<string, unknown>): { c?: string } =>
    typeof search.c === "string" && search.c ? { c: search.c } : {},
  head: () => ({
    meta: [
      { title: "Shop by Category – Kivora Ghana" },
      {
        name: "description",
        content:
          "Browse Kivora Ghana by category — electronics, fashion, groceries, beauty and more, with fast delivery across Ghana.",
      },
      { property: "og:title", content: "Shop by Category – Kivora Ghana" },
      {
        property: "og:description",
        content: "Find exactly what you need on Kivora Ghana, category by category.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});


type Sort = "newest" | "price-low" | "price-high" | "name";
const PAGE_SIZE = 24;

function Categories() {
  const { data: categories = [], isLoading: loadingCategories, isError: categoriesError, refetch: retryCategories } = useCategories();
  const navigate = Route.useNavigate();
  const { c } = Route.useSearch();
  const active = c || "";
  const [sort, setSort] = useState<Sort>("newest");
  const [inStock, setInStock] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const { data: products = [], isLoading: loadingProducts, isError: productsError, refetch: retryProducts } = useProducts(active || undefined);

  useEffect(() => { if (c) trackProductView(c); }, [c]);
  useEffect(() => { setLimit(PAGE_SIZE); }, [active, sort, inStock]);

  const visibleProducts = useMemo(() => {
    const items = inStock ? products.filter(p => (p.stock ?? 0) > 0) : [...products];
    switch (sort) {
      case "price-low": return items.sort((a, b) => a.price - b.price);
      case "price-high": return items.sort((a, b) => b.price - a.price);
      case "name": return items.sort((a, b) => a.name.localeCompare(b.name));
      default: return items;
    }
  }, [products, sort, inStock]);

  const chooseCategory = (name: string) => {
    setLimit(PAGE_SIZE);
    navigate({ search: name ? { c: name } : {} });
  };

  const choices = [{ id: "all-products", name: "", image_url: null }, ...categories];
  return (
    <div className="mx-auto w-full max-w-7xl px-4 pb-10 pt-5 sm:px-6 sm:pt-7">
      <div className="mb-5">
        <nav aria-label="Breadcrumb" className="mb-3 flex items-center gap-1 text-xs text-muted-foreground">
          <Link to="/" className="hover:text-primary">Home</Link><ChevronRight size={13}/><span aria-current="page">Categories</span>
        </nav>
        <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">Shop by category</h1>
        <p className="mt-1 text-sm text-muted-foreground">Explore the marketplace and find what you need.</p>
      </div>

      <div className="grid min-w-0 gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside aria-label="Product categories" className="min-w-0">
          <div className="lg:rounded-2xl lg:border lg:border-border lg:bg-card lg:p-3">
            <h2 className="mb-3 hidden px-2 text-sm font-bold lg:block">Browse categories</h2>
            {loadingCategories ? (
              <div className="flex gap-3 overflow-hidden lg:flex-col">
                {Array.from({ length: 5 }, (_, i) => <div key={i} className="h-20 w-20 shrink-0 animate-pulse rounded-2xl bg-muted lg:h-12 lg:w-full"/>)}
              </div>
            ) : (
              <div className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-2 scrollbar-none sm:-mx-6 sm:px-6 lg:mx-0 lg:flex-col lg:gap-1 lg:overflow-visible lg:p-0">
                {choices.map(category => {
                  const selected = category.name === active;
                  return <button key={category.id} type="button" onClick={() => chooseCategory(category.name)} aria-pressed={selected}
                    className={`group flex w-[86px] shrink-0 snap-start flex-col items-center gap-1.5 rounded-2xl border p-2 text-center transition lg:w-full lg:flex-row lg:gap-3 lg:rounded-xl lg:text-left ${selected ? "border-primary bg-primary-soft text-foreground" : "border-border bg-card hover:border-primary/50 lg:border-transparent"}`}>
                    <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-background text-primary lg:h-9 lg:w-9">
                      {category.image_url ? <img src={category.image_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-contain p-1"/> : category.name ? <ShoppingBag size={23}/> : <LayoutGrid size={23}/>}
                    </span>
                    <span className="line-clamp-2 text-[11px] font-semibold leading-tight lg:flex-1 lg:text-sm">{category.name || "All products"}</span>
                    {selected && <ChevronRight size={16} className="hidden shrink-0 text-primary lg:block"/>}
                  </button>;
                })}
              </div>
            )}
            {categoriesError && <button type="button" onClick={() => retryCategories()} className="mt-2 text-sm font-semibold text-primary underline">Retry loading categories</button>}
            <Link to="/food" className="mt-3 flex min-h-11 items-center gap-3 rounded-xl bg-primary-soft px-3 py-2 text-sm font-semibold text-foreground hover:opacity-90"><UtensilsCrossed size={20} className="shrink-0 text-primary"/><span className="flex-1">Food & groceries</span><ChevronRight size={16}/></Link>
          </div>
        </aside>

        <section aria-label="Product results" className="min-w-0">
          <div className="mb-4 rounded-2xl border border-border bg-card p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xl font-bold tracking-tight sm:text-2xl">{active || "All products"}</h2>
                <p aria-live="polite" className="mt-0.5 text-xs text-muted-foreground">{loadingProducts ? "Loading products…" : productsError ? "Unable to load products" : `${visibleProducts.length} product${visibleProducts.length === 1 ? "" : "s"}`}</p>
              </div>
              {active && <button type="button" onClick={() => chooseCategory("")} className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-primary"><X size={15}/> Clear category</button>}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-border pt-3">
              <label className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
                <SlidersHorizontal size={17} className="shrink-0"/>
                <span className="sr-only">Sort products</span>
                <select value={sort} onChange={e => setSort(e.target.value as Sort)} className="min-h-11 max-w-full rounded-xl border border-border bg-background px-2 text-xs font-semibold text-foreground sm:px-3 sm:text-sm">
                  <option value="newest">Newest first</option><option value="price-low">Price: low to high</option><option value="price-high">Price: high to low</option><option value="name">Name: A to Z</option>
                </select>
              </label>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border bg-background px-3 text-xs font-semibold sm:text-sm">
                <input type="checkbox" checked={inStock} onChange={e => setInStock(e.target.checked)} className="h-4 w-4 accent-primary"/> In stock only
              </label>
              {(inStock || sort !== "newest") && <button type="button" onClick={() => { setInStock(false); setSort("newest"); }} className="min-h-11 text-xs font-semibold text-primary">Reset filters</button>}
            </div>
          </div>
          {loadingProducts ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <ProductCardSkeleton key={i}/>)}</div>
          ) : productsError ? (
            <div className="rounded-2xl border border-border bg-card p-6 text-center"><p className="font-semibold">Products could not be loaded.</p><button type="button" onClick={() => retryProducts()} className="mt-3 min-h-11 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground">Try again</button></div>
          ) : visibleProducts.length === 0 ? (
            <><EmptyState icon={PackageOpen} title={inStock ? "No in-stock products" : "No products yet"} description={inStock ? "Try turning off the stock filter to see more products." : "Explore another category or check back soon."}/>
            <div className="mt-3 flex justify-center"><button type="button" onClick={() => { setInStock(false); chooseCategory(""); }} className="min-h-11 rounded-xl border border-border bg-card px-4 text-sm font-semibold">Browse all products</button></div></>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                {visibleProducts.slice(0, limit).map(p => <ProductCard key={p.id} product={p}/>)}
              </div>
              {visibleProducts.length > limit && <div className="mt-6 text-center"><p className="mb-3 text-xs text-muted-foreground">Showing {limit} of {visibleProducts.length} products</p><button type="button" onClick={() => setLimit(n => n + PAGE_SIZE)} className="min-h-11 rounded-xl border border-border bg-card px-6 text-sm font-bold hover:border-primary">Load more products</button></div>}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
