import { PublicPickupLocations } from "@/components/PublicPickupLocations";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  MapPin,
  Phone,
  Search,
  Store,
  PackageOpen,
  Star,
  ShieldAlert,
  Ticket,
  QrCode,
  CalendarDays,
  Truck,
  Clock3,
  X,
  ArrowUpDown,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useSellerReviews, useSellerRating } from "@/lib/reviews";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ShopCardStudio } from "@/components/ShopCardStudio";
import { fetchPublicStore } from "@/lib/stores.functions";
import { useStoreProducts } from "@/lib/stores";
import { DineInMenu } from "@/components/DineInMenu";
import { useCategories, useSubcategories } from "@/lib/categories";
import { linkedSubcategories, matchesShopTaxonomy, shopCategories } from "@/lib/shop-filters";
import { StarRating } from "@/components/StarRating";
import { ProductCard } from "@/components/ProductCard";
import { ProductCardSkeleton } from "@/components/ProductCardSkeleton";
import { EmptyState } from "@/components/EmptyState";
import { ShareStore } from "@/components/ShareStore";
import { KivoraVerificationIcon } from "@/components/KivoraVerificationIcon";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { MessageSellerButton } from "@/components/MessageSellerButton";
import { SellerFollow } from "@/components/SellerFollow";

const SITE = "https://kivoragh.shop";

type SortKey = "newest" | "price-asc" | "price-desc" | "name";

export const Route = createFileRoute("/shop/$slug")({
  validateSearch: (s: Record<string,unknown>): {menu?: boolean;table?:string} => ({menu:s.menu===true||s.menu==="true"?true:undefined,table:s.table===undefined?undefined:typeof s.table==="string"&&s.table.length<=64?s.table:"invalid"}),
  loader: ({ params }) => fetchPublicStore({ data: { slug: params.slug } }),
  head: ({ params, loaderData }) => {
    const store = loaderData as {
      shop_name?: string;
      bio?: string | null;
      banner_url?: string | null;
    } | null;
    if (!store?.shop_name) {
      return {
        meta: [
          { title: "Store not available — Kivora Ghana" },
          { name: "robots", content: "noindex" },
        ],
      };
    }
    const title = `${store.shop_name} — Kivora Ghana`;
    const description = store.bio?.slice(0, 155) || `Shop ${store.shop_name} on Kivora Ghana.`;
    const url = `${SITE}/shop/${params.slug}`;
    const image =
      store.banner_url && /^https:\/\//.test(store.banner_url) ? store.banner_url : null;
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { property: "og:url", content: url },
        ...(image
          ? [
              { property: "og:image", content: image },
              { name: "twitter:image", content: image },
            ]
          : []),
        { name: "twitter:card", content: image ? "summary_large_image" : "summary" },
      ],
      links: [{ rel: "canonical", href: url }],
    };
  },
  component: StorePage,
  errorComponent: () => <StoreMissing message="We couldn't load this store right now." />,
  notFoundComponent: () => <StoreMissing message="This store doesn't exist." />,
});

function StoreMissing({ message }: { message: string }) {
  return (
    <div className="mx-auto max-w-md px-4 py-16 text-center">
      <ShieldAlert className="mx-auto mb-3 text-muted-foreground" size={40} />
      <h1 className="text-lg font-bold text-foreground">Store unavailable</h1>
      <p className="mt-1 text-sm text-muted-foreground">{message}</p>
      <Link
        to="/"
        className="mt-5 inline-block rounded-full gradient-primary px-5 py-2.5 text-sm font-bold text-primary-foreground"
      >
        Back to Kivora
      </Link>
    </div>
  );
}

function StorePage() {
  const store=Route.useLoaderData();
  const {slug}=Route.useParams();
  const {table}=Route.useSearch();
  if(table!==undefined&&store)return <DineInMenu key={slug+":"+table} store={store} token={table} slug={slug}/>;
  return <RegularStorePage/>;
}
function RegularStorePage() {
  const store = Route.useLoaderData();
  const { slug } = Route.useParams();
  const {menu}=Route.useSearch();
  const { data: products, isLoading, isError, refetch } = useStoreProducts(store?.user_id);
  const { data: rating } = useSellerRating(store?.user_id);
  const { data: reviews } = useSellerReviews(store?.user_id);

  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string | null>(null);
  const [subcat, setSubcat] = useState<string | null>(null);
  const chooseCategory=(value:string|null)=>{setCat(value);setSubcat(null);};
  const [sort, setSort] = useState<SortKey>("newest");
  const [limit, setLimit] = useState(24);
  const [tab, setTab] = useState<"products" | "menu" | "reviews" | "about">(menu?"menu":"products");

  useEffect(() => { setQ(""); setCat(null); setSubcat(null); setSort("newest"); setTab(menu?"menu":"products"); setLimit(24); }, [slug,menu]);
  useEffect(() => { setLimit(24); }, [q, cat, subcat, sort, tab]);

  const { data: foodSellers } = useQuery({
    queryKey: ["public-food-sellers"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("public_food_sellers");
      if (error) throw error;
      return (data ?? []) as { user_id: string; is_open_now: boolean; accepting_orders: boolean; default_preparation_minutes: number; scheduled_orders_enabled: boolean; opens_at: string | null; closes_at: string | null }[];
    },
    staleTime: 60_000,
    refetchInterval: 60_000,
    enabled: !!store?.user_id,
  });
  const food = foodSellers?.find(s => s.user_id === store?.user_id);
  const { data: vouchers } = useQuery({
    queryKey: ["public-vouchers"],
    queryFn: async () => (await supabase.rpc("public_vouchers")).data ?? [],
  });
  const deals = (vouchers ?? []).filter(
    (v: { shop_name?: string }) => v.shop_name && v.shop_name === store?.shop_name,
  );

  const activeProducts=useMemo(()=>(products??[]).filter(p=>tab==="menu"?!!food&&p.productType==="food":p.productType==="marketplace"),[products,tab,food]);
  const categories=useMemo(()=>shopCategories(activeProducts),[activeProducts]);
  const taxonomy=useCategories();
  const parent=taxonomy.data?.find(c=>c.name===cat);
  const subcategories=useSubcategories(parent?.id);
  const subOptions=useMemo(()=>linkedSubcategories(activeProducts,cat,subcategories.data??[]),[activeProducts,cat,subcategories.data]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    let list = activeProducts.filter(
      (p) =>
        (p.stock ?? 0) > 0 &&
        matchesShopTaxonomy(p,cat,subcat) &&
        (!term ||
          p.name.toLowerCase().includes(term) ||
          (p.description ?? "").toLowerCase().includes(term)),
    );

    switch (sort) {
      case "price-asc":
        list = [...list].sort((a, b) => a.price - b.price);
        break;
      case "price-desc":
        list = [...list].sort((a, b) => b.price - a.price);
        break;
      case "name":
        list = [...list].sort((a, b) => a.name.localeCompare(b.name));
        break;
      default:
        break;
    }
    return list;
  }, [activeProducts, q, cat, subcat, sort]);

  if (!store) {
    return (
      <StoreMissing message="This store is not available. It may be pending approval or suspended." />
    );
  }

  const url = `${SITE}/shop/${slug}`;
  const phone = store.whatsapp_number?.replace(/[^\d]/g, "");
  const waNumber = phone
    ? phone.startsWith("0")
      ? `233${phone.slice(1)}`
      : phone
    : null;
  const count = (products??[]).filter(p=>p.productType==="marketplace").length;
  const menuCount=(products??[]).filter(p=>p.productType==="food").length;
  const since = new Date(store.created_at).toLocaleDateString("en-GB", {
    month: "short",
    year: "numeric",
  });
  const isVerified =
    store.verification_status === "verified";

  return (
    <div className="reference-shop mx-auto w-full min-w-0 max-w-6xl px-3 pb-8 pt-3 sm:px-6 sm:pt-5">
      <div className="reference-shop-profile relative min-w-0 overflow-hidden rounded-lg border border-border bg-card">
        <div className="relative aspect-[2.5/1] max-h-64 min-h-28 overflow-hidden bg-[#26231f]">
          {store.banner_url ? <img src={store.banner_url} alt="" className="h-full w-full object-cover" decoding="async"/> : <div className="flex h-full w-full items-center justify-center text-[#ff9a42]"><Store size={56} strokeWidth={1.4}/></div>}
        </div>
        <div className="px-3 pb-4 sm:px-6 sm:pb-6">
          <div className="relative -mt-7 flex min-w-0 items-end gap-3 sm:-mt-10">
            <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-2xl border-4 border-card bg-muted text-primary sm:h-24 sm:w-24">
              {store.logo_url ? <img src={store.logo_url} alt="" className="h-full w-full object-cover"/> : <Store size={29}/>}
            </div>
            <div className="min-w-0 flex-1 pt-8">
              <h1 className="break-words text-2xl font-bold leading-tight sm:text-3xl">{store.shop_name}</h1>
              {isVerified && <div className="mt-1"><VerifiedBadge explainable/></div>}
            </div>
          </div>
          <div className="mt-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
            {food && <span className={`inline-flex items-center gap-1 font-semibold ${food.is_open_now ? "text-success-ink" : "text-muted-foreground"}`}><span className={`h-2 w-2 rounded-full ${food.is_open_now ? "bg-success" : "bg-muted-foreground"}`}/>{food.is_open_now ? "Open now" : food.accepting_orders ? "Closed now" : "Not taking orders"}</span>}
            {store.business_category && <span className="break-words">{store.business_category}</span>}
            {store.location && <span className="inline-flex min-w-0 max-w-full items-start gap-1"><MapPin size={15} className="shrink-0 text-primary"/><span className="min-w-0 break-words">{store.location}</span></span>}
            <span className="inline-flex items-center gap-1"><Star size={14} className="text-primary"/>{rating ? `${rating.avg} · ${rating.count} reviews` : "New seller"}</span>
            <span className="inline-flex items-center gap-1"><PackageOpen size={14}/>{count} products</span>
          </div>
          {food && <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
            {food.default_preparation_minutes > 0 && <span className="inline-flex items-center gap-1 rounded-lg bg-muted px-2 py-1.5"><Clock3 size={13}/>{food.default_preparation_minutes} min prep</span>}
            {food.opens_at && food.closes_at && <span className="rounded-lg bg-muted px-2 py-1.5">{food.opens_at.slice(0,5)}–{food.closes_at.slice(0,5)}</span>}
            {food.scheduled_orders_enabled && <span className="rounded-lg bg-primary-soft px-2 py-1.5">Scheduled orders</span>}
          </div>}
          {store.bio && <p className="mt-3 line-clamp-3 break-words text-sm leading-relaxed text-muted-foreground">{store.bio}</p>}
          <div className="mt-4"><SellerFollow sellerId={store.user_id}/></div>
          <div className="reference-shop-actions mt-4 grid min-w-0 grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            <MessageSellerButton sellerId={store.user_id} label="Message seller" className="flex min-h-12 min-w-0 items-center justify-center gap-1.5 rounded-xl bg-primary px-2 text-xs font-bold text-primary-foreground disabled:opacity-50 sm:px-4 sm:text-sm"/>
            {waNumber && <a href={`https://wa.me/${waNumber}`} target="_blank" rel="noopener noreferrer" className="flex min-h-12 min-w-0 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-2 text-xs font-semibold sm:px-4 sm:text-sm"><Phone size={16} className="shrink-0"/> WhatsApp</a>}
            <ShareStore shopName={store.shop_name} url={url} className="flex min-h-12 min-w-0 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-2 text-xs font-semibold sm:px-4 sm:text-sm"/>
            <Dialog>
              <DialogTrigger className="flex min-h-12 min-w-0 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-2 text-xs font-semibold sm:px-4 sm:text-sm"><QrCode size={16}/> Shop card</DialogTrigger>
              <DialogContent className="max-h-[90dvh] w-[calc(100%-1rem)] overflow-y-auto rounded-2xl p-3 sm:p-6">
                <DialogTitle className="mr-6 break-words">{store.shop_name} shop card</DialogTitle>
                <ShopCardStudio shop={{ shop_name: store.shop_name, slug: store.slug, logo_url: store.logo_url, location: store.location, whatsapp_number: store.whatsapp_number, business_category: store.business_category, verified: isVerified }}/>
              </DialogContent>
            </Dialog>
          </div>
        </div>
      </div>
      <div className="min-w-0">
        {deals.length > 0 && (
          <div className="mt-4 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {deals.map((d: any) => (
              <button
                key={d.code}
                type="button"
                onClick={async () => { try { await navigator.clipboard.writeText(d.code); toast.success(`Copied code ${d.code}`); } catch { toast.error("Could not copy code"); } }}
                className="flex max-w-full shrink-0 items-center gap-3 rounded-2xl border border-dashed border-primary/50 bg-primary-soft px-4 py-2.5 text-left transition active:scale-[0.98]"
              >
                <Ticket size={18} className="shrink-0 text-primary" />
                <span className="min-w-0 break-words">
                  <span className="block text-sm font-extrabold text-foreground">
                    {d.discount_type === "percent"
                      ? `${d.value}% off`
                      : `GH₵ ${d.value} off`}
                  </span>
                  <span className="block text-[11px] text-muted-foreground">
                    Code <b className="text-primary">{d.code}</b>
                    {Number(d.min_spend) > 0 ? ` · min GH₵ ${d.min_spend}` : ""} ·
                    tap to copy
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}

        <div className="mt-3 min-w-0">
          <div className={`reference-shop-tabs grid ${food?"grid-cols-4":"grid-cols-3"} border-b border-border bg-card`}>
            {(
              [
                ["products", `Products (${count})`],
                ["menu", `Food Menu (${menuCount})`],
                ["reviews", `Reviews${rating ? ` (${rating.count})` : ""}`],
                ["about", "About"],
              ] as const
            ).filter(([k])=>k!=="menu"||!!food).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => {setTab(k);chooseCategory(null);setQ("");}}
                aria-pressed={tab === k}
                className={`min-h-12 min-w-0 border-b-[3px] px-1 py-2 text-sm font-medium transition ${
                  tab === k
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {tab!=="menu"&&store.user_id&&<PublicPickupLocations key={store.user_id} sellerId={store.user_id}/>}
        {(tab === "products" || tab === "menu") && (
          <div className="mt-4">
            <div className="reference-shop-filters flex flex-col gap-2 rounded-md bg-card p-3 sm:flex-row sm:items-center">
              <div className="relative min-w-0 flex-1">
                <Search
                  size={16}
                  className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground"
                />
                <input
                  type="search"
                  aria-label="Search store products"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={tab==="menu" ? "Search menu" : "Search this store"}
                  className="w-full min-h-12 rounded-full border border-transparent bg-muted py-3 pl-10 pr-4 text-base text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <ArrowUpDown size={14} className="text-muted-foreground" />
                <select
                  aria-label="Sort store products"
                  value={sort}
                  onChange={(e) => setSort(e.target.value as SortKey)}
                  className="min-h-11 min-w-0 rounded-md border border-border bg-card px-2 py-2.5 text-sm font-medium text-foreground outline-none focus:border-primary"
                >
                  <option value="newest">Newest</option>
                  <option value="price-asc">Price: Low → High</option>
                  <option value="price-desc">Price: High → Low</option>
                  <option value="name">Name A–Z</option>
                </select>
                <span className="text-xs text-muted-foreground">Available products only</span>
              </div>
            </div>
            {(q || cat || subcat || sort !== "newest" ) && <button type="button" onClick={() => { setQ(""); chooseCategory(null); setSort("newest"); }} className="mt-2 inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-primary"><X size={15}/> Reset filters</button>}

            {categories.length > 0 && (
              <div role="group" aria-label="Filter by category" className="mt-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <button
                  type="button"
                  onClick={() => chooseCategory(null)}
                  aria-pressed={!cat}
                  className={`min-h-11 max-w-[220px] shrink-0 truncate rounded-full px-4 py-2 text-xs font-bold transition ${
                    !cat
                      ? "gradient-primary text-primary-foreground"
                      : "border border-border bg-card text-muted-foreground hover:border-primary/40"
                  }`}
                >
                  All categories
                </button>
                {categories.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => chooseCategory(c === cat ? null : c)}
                    aria-pressed={cat === c}
                    className={`min-h-11 max-w-[220px] shrink-0 truncate rounded-full px-4 py-2 text-xs font-bold transition ${
                      cat === c
                        ? "gradient-primary text-primary-foreground"
                        : "border border-border bg-card text-muted-foreground hover:border-primary/40"
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            )}

            {cat && (subOptions.length>0||subcat) && (
              <label className="mt-3 flex flex-col gap-1 rounded-md bg-card p-3 text-xs font-semibold text-muted-foreground sm:max-w-sm">
                Subcategory
                <select aria-label="Filter by subcategory" value={subcat??""} onChange={e=>setSubcat(e.target.value||null)} className="min-h-11 w-full rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground outline-none focus:border-primary">
                  <option value="">All subcategories</option>
                  {subcat&&!subOptions.some(s=>s.id===subcat)&&<option value={subcat}>Previously selected</option>}
                  {subOptions.map(s=><option key={s.id} value={s.id}>{s.group_name} — {s.name}</option>)}
                </select>
              </label>
            )}
            {cat&&(taxonomy.isError||subcategories.isError)&&<button type="button" className="mt-2 min-h-11 text-sm font-semibold text-primary" onClick={()=>{void taxonomy.refetch();if(parent)void subcategories.refetch();}}>Retry subcategories</button>}
            <div className="mt-3">
              {isLoading ? (
                <div className="reference-listing-grid grid min-w-0 grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-4">
                  {Array.from({ length: 8 }).map((_, i) => (
                    <ProductCardSkeleton key={i} />
                  ))}
                </div>
              ) : isError ? (
                <div className="rounded-md border border-border bg-card p-5 text-center"><p className="text-sm font-semibold">Unable to load products.</p><button type="button" onClick={() => refetch()} className="mt-2 min-h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground">Try again</button></div>
              ) : filtered.length === 0 ? (
                <EmptyState
                  icon={PackageOpen}
                  title={
                    products && products.length > 0
                      ? "No matching products"
                      : "No available products right now"
                  }
                  description={
                    products && products.length > 0
                      ? "Try a different search, category or subcategory."
                      : `${store.shop_name} hasn't listed any products yet. Check back soon.`
                  }
                />
              ) : (
                <>
                  <p className="mb-3 text-xs text-muted-foreground">
                    Showing {Math.min(limit, filtered.length)} of {filtered.length} {tab==="menu" ? "menu items" : "products"}
                  </p>
                  <div className="reference-listing-grid grid min-w-0 grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-4">
                    {filtered.slice(0, limit).map((p) => (
                      <ProductCard key={p.id} product={p} />
                    ))}
                  </div>
                  {filtered.length > limit && <div className="mt-5 text-center"><button type="button" onClick={() => setLimit(n => n + 24)} className="min-h-12 rounded-xl border border-border bg-card px-5 text-sm font-semibold">Load more</button></div>}
                </>
              )}
            </div>
          </div>
        )}

        {tab === "reviews" && (
          <div className="mt-5 space-y-3">
            {rating && (
              <div className="flex items-center gap-4 rounded-md border border-border bg-card p-4">
                <div className="text-center">
                  <p className="text-3xl font-extrabold text-foreground">
                    {rating.avg.toFixed(1)}
                  </p>
                  <StarRating value={rating.avg} size={16} />
                  <p className="mt-1 text-xs text-muted-foreground">
                    {rating.count} review{rating.count === 1 ? "" : "s"}
                  </p>
                </div>
                <div className="h-12 w-px bg-border" />
                <div className="flex-1 text-sm text-muted-foreground">
                  Real reviews from Kivora buyers who purchased from this shop.
                </div>
              </div>
            )}

            {!reviews || reviews.length === 0 ? (
              <EmptyState
                icon={Star}
                title="No reviews yet"
                description="Be the first to buy and leave a review for this shop."
              />
            ) : (
              reviews.map((r: any) => (
                <div
                  key={r.id}
                  className="rounded-md border border-border bg-card p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-foreground">
                        {r.display_name || "Kivora buyer"}
                      </p>
                      <div className="mt-0.5 flex items-center gap-2">
                        <StarRating value={r.rating} size={12} />
                        <span className="text-[11px] text-muted-foreground">
                          {new Date(r.created_at).toLocaleDateString("en-GB", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })}
                        </span>
                      </div>
                    </div>
                    {r.products?.name && (
                      <span className="max-w-[40%] truncate rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                        {r.products.name}
                      </span>
                    )}
                  </div>
                  {r.comment && (
                    <p className="mt-2 break-words text-sm leading-relaxed text-foreground">
                      {r.comment}
                    </p>
                  )}
                  {r.seller_reply && (
                    <p className="mt-3 rounded-xl bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                      <b className="text-foreground">{store.shop_name}:</b>{" "}
                      {r.seller_reply}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {tab === "about" && (
          <div className="mt-5 grid gap-3 md:grid-cols-2">
            <div className="grid grid-cols-3 gap-1.5 md:col-span-2">
              {[
                { icon: CalendarDays, label: "On Kivora since", value: since },
                { icon: PackageOpen, label: "Products", value: String(count) },
                {
                  icon: Star,
                  label: "Rating",
                  value: rating ? `${rating.avg}/5` : "New",
                },
              ].map(({ icon: Icon, label, value }) => (
                <div
                  key={label}
                  className="min-w-0 rounded-md border border-border bg-card p-2 text-center sm:p-4"
                >
                  <Icon size={18} className="mx-auto text-primary" />
                  <p className="mt-1.5 text-sm font-extrabold text-foreground sm:text-base">
                    {value}
                  </p>
                  <p className="text-[10px] text-muted-foreground sm:text-[11px]">
                    {label}
                  </p>
                </div>
              ))}
            </div>

            <div className="rounded-md border border-border bg-card p-4 sm:p-5">
              <h2 className="flex items-center gap-2 font-bold text-foreground">
                <Store size={16} className="text-primary" />
                About {store.shop_name}
              </h2>
              <p className="mt-2 break-words text-sm leading-relaxed text-muted-foreground">
                {store.bio || "This seller hasn't added a description yet."}
              </p>
              {store.location && (
                <p className="mt-3 flex items-center gap-2 text-sm text-foreground">
                  <MapPin size={14} className="text-primary" />
                  {store.location}
                </p>
              )}
              {store.business_category && (
                <p className="mt-1.5 flex items-center gap-2 text-sm text-foreground">
                  <Store size={14} className="text-primary" />
                  {store.business_category}
                </p>
              )}
              {isVerified && (
                <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
                  <KivoraVerificationIcon size={14} />
                  Kivora Verified Seller
                </p>
              )}
            </div>

            <div className="rounded-md border border-border bg-card p-4 sm:p-5">
              <h2 className="flex items-center gap-2 font-bold text-foreground">
                <Truck size={16} className="text-primary" />
                Delivery & buyer protection
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Delivery options, fees and available payment methods are shown during checkout.
              </p>
              <div className="mt-3 flex flex-wrap gap-3 text-xs font-bold">
                <Link to="/shipping" className="text-primary hover:underline">
                  Shipping info
                </Link>
                <Link to="/returns" className="text-primary hover:underline">
                  Returns policy
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>

    </div>
  );
}
