import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  X,
  CalendarClock,
  ChefHat,
  Clock3,
  MapPin,
  PackageOpen,
  Search,
  Store,
  UtensilsCrossed,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useShop } from "@/lib/store";
import { EmptyState } from "@/components/EmptyState";

type FoodSeller = {
  user_id: string;
  slug: string;
  shop_name: string;
  bio: string | null;
  logo_url: string | null;
  banner_url: string | null;
  location: string | null;
  business_category: string | null;
  verification_status: string;
  product_count: number;
  accepting_orders: boolean;
  is_open_now: boolean;
  opens_at: string;
  closes_at: string;
  days_open: string[];
  default_preparation_minutes: number;
  scheduled_orders_enabled: boolean;
};

type OrderFilter = "all" | "open";

export const Route = createFileRoute("/food")({
  component: FoodDiscoveryPage,
  head: () => ({
    meta: [
      { title: "Food & Groceries in Sefwi Wiawso — Kivora" },
      {
        name: "description",
        content:
          "Discover restaurants, cooked food, groceries, bakeries and drinks from local sellers on Kivora.",
      },
      { property: "og:title", content: "Food & Groceries — Kivora" },
      {
        property: "og:description",
        content: "Browse local food sellers and their menus on Kivora.",
      },
    ],
  }),
});

function FoodDiscoveryPage() {
  const foodCount=useShop(s=>s.cart.reduce((n,c)=>n+(c.product.productType==="food"?c.qty:0),0));
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<OrderFilter>("all");
  const [category, setCategory] = useState("");

  const { data: sellers = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["public-food-sellers"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("public_food_sellers");
      if (error) throw error;
      return (data ?? []) as FoodSeller[];
    },
    staleTime: 60_000,
    refetchInterval: 60_000,
  });

  const visibleSellers = useMemo(() => {
    const term = search.trim().toLowerCase();
    return sellers.filter((seller) => {
      const matchesSearch =
        !term ||
        seller.shop_name.toLowerCase().includes(term) ||
        (seller.location ?? "").toLowerCase().includes(term) ||
        (seller.business_category ?? "").toLowerCase().includes(term) ||
        (seller.bio ?? "").toLowerCase().includes(term);
      const matchesFilter = filter === "all" || seller.is_open_now;
      return matchesSearch && matchesFilter && (!category || seller.business_category === category);
    });
  }, [sellers, search, filter, category]);
  const foodCategories = useMemo(() => Array.from(new Set(sellers.map(s => s.business_category).filter((v): v is string => !!v))).sort((a,b) => a.localeCompare(b)), [sellers]);
  const reset = () => { setSearch(""); setFilter("all"); setCategory(""); };

  return (
    <div className="reference-legacy-page mx-auto w-full min-w-0 max-w-6xl px-3 pb-10 pt-4 sm:px-6 sm:pt-6">
      <section className="reference-food-hero relative isolate overflow-hidden rounded-3xl bg-[#26231f] px-4 py-6 text-white sm:px-8 sm:py-9">
        <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-12 -z-10 h-44 w-44 rounded-full bg-[#ff7a00]/20 sm:h-64 sm:w-64"/>
        <UtensilsCrossed aria-hidden="true" strokeWidth={1} className="pointer-events-none absolute -bottom-2 -right-5 -z-10 h-28 w-28 rotate-[-15deg] text-[#ff9a42]/30 sm:right-6 sm:h-48 sm:w-48"/>
        <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#ffb76c]"><ChefHat size={17}/> Kivora Food & Groceries</div>
        <h1 className="mt-2 max-w-lg font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl">Your favourite meals,<br className="sm:hidden"/> closer to home.</h1>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-white/85">Order from local restaurants, food vendors and grocery shops. Choose local delivery or collect at the vendor’s shop.</p>
      </section>

      <Link to="/cart" search={{mode:"food"}} className="mt-3 flex min-h-12 items-center justify-center rounded-xl border border-primary bg-card text-sm font-bold text-primary">View food cart ({foodCount})</Link>
      <div className="mt-4 min-w-0 space-y-4 sm:mt-6">
        <div className="grid grid-cols-2 gap-2"><div className="rounded-xl border border-border bg-card p-3"><MapPin size={20} className="text-primary"/><p className="mt-1 text-sm font-bold">Local delivery</p><p className="text-xs text-muted-foreground">Within the vendor’s region</p></div><div className="rounded-xl border border-border bg-card p-3"><Store size={20} className="text-primary"/><p className="mt-1 text-sm font-bold">Shop pickup</p><p className="text-xs text-muted-foreground">Collect at the food vendor</p></div></div>
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center">
          <div role="search" className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-2xl border border-border bg-card px-3 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15">
            <Search size={20} className="shrink-0 text-primary"/>
            <input type="search" aria-label="Search food sellers" enterKeyHint="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search restaurants, vendors or towns" className="min-w-0 w-full flex-1 bg-transparent py-3 text-base text-foreground outline-none placeholder:text-sm placeholder:text-muted-foreground"/>
            {search && <button type="button" onClick={() => setSearch("")} aria-label="Clear search" className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted"><X size={18}/></button>}
          </div>
          <div role="group" aria-label="Seller availability" className="grid grid-cols-2 gap-1 rounded-2xl border border-border bg-card p-1 sm:min-w-60">
            {([{ value: "all", label: "All sellers" }, { value: "open", label: "Open now" }] as const).map(option => <button key={option.value} type="button" aria-pressed={filter === option.value} onClick={() => setFilter(option.value)} className={`min-h-11 rounded-xl px-3 text-sm font-semibold transition ${filter === option.value ? "bg-primary-soft text-foreground ring-1 ring-primary/40" : "text-muted-foreground hover:bg-muted"}`}>{option.label}</button>)}
          </div>
        </div>

        {foodCategories.length > 0 && <section aria-label="Food seller categories" className="min-w-0">
          <div className="flex min-w-0 snap-x gap-2 overflow-x-auto pb-1 scrollbar-none">
            {["", ...foodCategories].map(name => <button key={name || "all"} type="button" aria-pressed={category === name} onClick={() => setCategory(name)} className={`min-h-11 max-w-[220px] shrink-0 snap-start truncate rounded-full border px-4 text-xs font-semibold ${category === name ? "border-primary bg-primary-soft text-foreground" : "border-border bg-card text-muted-foreground hover:border-primary/50"}`}>{name || "All food types"}</button>)}
          </div>
        </section>}

        <div className="flex min-w-0 flex-wrap items-end justify-between gap-2 pt-1">
          <div className="min-w-0">
            <h2 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">Restaurants & food vendors</h2>
            <p aria-live="polite" className="mt-1 text-xs text-muted-foreground">{isLoading ? "Finding food sellers…" : isError ? "Unable to load sellers" : `${visibleSellers.length} seller${visibleSellers.length === 1 ? "" : "s"}`}</p>
          </div>
          {(search || category || filter !== "all") && <button type="button" onClick={reset} className="min-h-11 shrink-0 text-xs font-bold text-primary">Reset filters</button>}
        </div>

        {isLoading ? (
          <div className="grid min-w-0 grid-cols-1 gap-3 min-[600px]:grid-cols-2 lg:grid-cols-3 sm:gap-4">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="overflow-hidden rounded-2xl border border-border bg-card">
                <div className="aspect-[16/8] animate-pulse bg-muted" />
                <div className="space-y-3 p-4">
                  <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
                  <div className="h-10 animate-pulse rounded bg-muted" />
                </div>
              </div>
            ))}
          </div>
        ) : isError ? (
          <div className="rounded-2xl border border-border bg-card p-8 text-center">
            <p className="font-semibold text-foreground">Food sellers could not be loaded.</p>
            <p className="mt-1 text-sm text-muted-foreground">Check your connection and try again.</p><button type="button" onClick={() => refetch()} className="mt-4 min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground">Try again</button>
          </div>
        ) : visibleSellers.length === 0 ? (
          <EmptyState
            icon={ChefHat}
            title={search || category || filter === "open" ? "No matching food sellers" : "Food sellers are getting ready"}
            description={
              search || category || filter === "open"
                ? "Try another seller name, location or food type, or change your filters."
                : "Approved sellers who activate Food & Groceries will appear here. Check back soon."
            }
            action={{ label: "Browse all Kivora categories", to: "/categories" }}
          />
        ) : (
          <div className="grid min-w-0 grid-cols-1 gap-3 min-[600px]:grid-cols-2 lg:grid-cols-3 sm:gap-4">
            {visibleSellers.map((seller) => (
              <article
                key={seller.user_id}
                className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card transition hover:border-primary/40"
              >
                <div className="relative aspect-[16/9] overflow-hidden bg-product-backdrop">
                  {seller.banner_url || seller.logo_url ? (
                    <img
                      src={seller.banner_url || seller.logo_url || ""}
                      alt={seller.shop_name}
                      loading="lazy"
                      decoding="async"
                      className={seller.banner_url ? "h-full w-full object-cover" : "h-full w-full object-contain p-6"}
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center bg-primary-soft text-primary">
                      <Store size={42} />
                    </div>
                  )}
                  <span
                    className={`absolute left-2 top-2 max-w-[calc(100%-1rem)] rounded-full px-3 py-1.5 text-[11px] font-bold shadow-sm ${seller.is_open_now ? "bg-success text-success-foreground" : "bg-card/95 text-foreground"}`}
                  >
                    {seller.is_open_now ? "Open now" : seller.accepting_orders ? "Closed now" : "Not taking orders"}
                  </span>
                </div>
                <div className="flex min-w-0 flex-1 flex-col p-3 sm:p-4">
                  <div className="flex items-start gap-3">
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-border bg-muted">
                      {seller.logo_url ? (
                        <img src={seller.logo_url} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full items-center justify-center text-primary">
                          <ChefHat size={22} />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="break-words text-base font-bold leading-snug text-foreground">{seller.shop_name}</h3>
                      <p className="mt-0.5 break-words text-xs text-muted-foreground">
                        {seller.business_category || "Food & Groceries"}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex min-w-0 flex-wrap gap-x-3 gap-y-2 text-xs text-muted-foreground">
                    {seller.location && (
                      <span className="inline-flex min-w-0 max-w-full items-start gap-1"><MapPin size={14} className="mt-0.5 shrink-0"/><span className="min-w-0 break-words">{seller.location}</span></span>
                    )}
                    {seller.opens_at && seller.closes_at && <span className="inline-flex items-center gap-1"><Clock3 size={13}/> {seller.opens_at.slice(0,5)}–{seller.closes_at.slice(0,5)}</span>}
                    <span className="inline-flex items-center gap-1">
                      <PackageOpen size={13} /> {seller.product_count} menu item{seller.product_count === 1 ? "" : "s"}
                    </span>
                  </div>

                  <div className="mb-4 mt-3 flex flex-wrap gap-2">
                    {seller.default_preparation_minutes > 0 && <span className="rounded-lg bg-muted px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground"><Clock3 size={12} className="mr-1 inline"/> {seller.default_preparation_minutes} min prep</span>}
                    {seller.scheduled_orders_enabled && (
                      <span className="rounded-lg bg-primary-soft px-2.5 py-1.5 text-[11px] font-semibold text-primary">
                        <CalendarClock size={12} className="mr-1 inline" />
                        Scheduled orders
                      </span>
                    )}
                  </div>

                  <Link
                    to="/shop/$slug"
                    params={{ slug: seller.slug }}
                    search={{menu:true}}
                    className="mt-auto flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-3 py-3 text-sm font-bold text-primary-foreground transition hover:opacity-90"
                  >
                    Browse menu <ArrowRight size={16} />
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
