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
      {
        name: "description",
        content: "Shop electronics, fashion, groceries, beauty products and more on Kivora Ghana.",
      },
      { property: "og:title", content: "Kivora Ghana – Everything You Need" },
      {
        property: "og:description",
        content: "Discover products and local food sellers on Kivora Ghana.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function Photo({
  src,
  alt = "",
  className = "",
}: {
  src?: string | null;
  alt?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return null;
  return (
    <img
      src={src}
      alt={alt}
      width={200}
      height={200}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

function Heading({
  title,
  category,
  subtitle,
}: {
  title: string;
  category?: string;
  subtitle?: string;
}) {
  return (
    <div className="section-heading">
      <div className="min-w-0">
        <h2 className="text-xl font-extrabold leading-tight tracking-tight sm:text-2xl">{title}</h2>
        {subtitle && <p className="mt-1 text-xs text-muted-foreground sm:text-sm">{subtitle}</p>}
      </div>
      <Link
        to="/categories"
        search={category ? { c: category } : title === "New arrivals" ? { view: "products" } : {}}
        className="section-link"
      >
        See all <ChevronRight size={17} />
      </Link>
    </div>
  );
}

function ProductRail({ items }: { items: Product[] }) {
  return (
    <div className="product-rail flex snap-x snap-proximity gap-3 overflow-x-auto px-3 pb-4 scrollbar-none">
      {items.map((p) => (
        <div
          key={p.id}
          className="w-[calc(50%_-_6px)] min-w-[148px] max-w-[238px] shrink-0 snap-start"
        >
          <HomeProductCard product={p} />
        </div>
      ))}
    </div>
  );
}

function SkeletonRail() {
  return (
    <div aria-hidden="true" className="flex gap-3 overflow-hidden px-3 pb-4">
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="skeleton-shimmer h-64 w-[calc(50%_-_6px)] min-w-[148px] max-w-[238px] shrink-0 rounded-2xl bg-muted"
        />
      ))}
    </div>
  );
}

function FlashSection() {
  const { data: sale, refetch } = useActiveFlashSale();
  const [limit, setLimit] = useState(12);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setLimit(12);
  }, [sale?.id]);
  useEffect(() => {
    if (!sale) return;
    const tick = () => setNow(Date.now());
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [sale?.id, sale?.ends_at]);
  const remaining =
    now === null
      ? null
      : Math.max(0, Math.floor((new Date(sale?.ends_at ?? 0).getTime() - now) / 1000));
  useEffect(() => {
    if (sale && remaining === 0) void refetch();
  }, [sale?.id, remaining, refetch]);
  const prices = useMemo(() => flashPriceMap(sale), [sale]);
  const ids = Array.from(prices.keys()).slice(0, limit);
  const {
    data: products = [],
    isPending,
    isError,
    refetch: retry,
  } = useProductsByIds(remaining === 0 ? [] : ids, true, true);
  if (!sale || remaining === 0 || !ids.length) return null;
  const items = products.filter(
    (p) => p.priceStatus === "promotion" && prices.get(p.id) === p.price,
  );
  if (!isPending && !isError && !items.length && limit >= prices.size) return null;
  const countdown =
    remaining === null
      ? "--:--:--"
      : [Math.floor(remaining / 3600), Math.floor(remaining / 60) % 60, remaining % 60]
          .map((n) => String(n).padStart(2, "0"))
          .join(":");
  return (
    <section className="marketplace-flash-section overflow-hidden rounded-3xl bg-flash text-flash-foreground">
      <div className="flash-heading-row">
        <div>
          <p className="flash-kicker">Limited-time deals</p>
          <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
            {sale.title || "Flash sales"}
          </h2>
        </div>
        <Link
          to="/categories"
          search={{ view: "products" }}
          className="flash-see-all"
          aria-label="See all flash sale products"
        >
          <ArrowRight size={24} />
        </Link>
      </div>
      <div className="flash-timer">
        <span className="flash-timer-label">Ends in</span>
        <span className="tabular-nums">{countdown}</span>
      </div>
      {isPending ? (
        <SkeletonRail />
      ) : isError ? (
        <button
          type="button"
          onClick={() => void retry()}
          className="m-3 min-h-11 rounded-xl bg-card px-3 text-sm font-semibold text-foreground"
        >
          Retry flash sales
        </button>
      ) : items.length ? (
        <ProductRail items={items} />
      ) : (
        <p className="px-3 pb-4 text-sm">No available offers in this group.</p>
      )}
      {limit < prices.size && (
        <button
          type="button"
          disabled={isPending}
          onClick={() => setLimit((n) => n + 12)}
          className="mx-3 mb-4 min-h-11 rounded-full bg-white px-5 text-sm font-bold text-[#a81939] transition-transform hover:scale-[1.02] disabled:opacity-60"
        >
          Show more offers
        </button>
      )}
    </section>
  );
}

function Home() {
  const portal = usePortal();
  return portal ? <PortalLanding portal={portal} /> : <MarketplaceHome />;
}

function MarketplaceHome() {
  const site = useSiteContent();
  const {
    data: products = [],
    isLoading,
    isError: productsError,
    refetch: retryProducts,
  } = useProductPreview(undefined, 12);
  const {
    data: categories = [],
    isLoading: categoriesLoading,
    isError: categoriesError,
    refetch: retryCategories,
  } = useCategories();
  const { data: banners = [], isLoading: bannersLoading } = useBanners(true);
  const [categoryLimit, setCategoryLimit] = useState(4);
  const visibleCategories = categories.slice(0, 12);
  const categoryPhoto = (c: Category) =>
    c.image_url || products.find((p) => p.category === c.name && p.image)?.image;
  const groceries =
    categories.find((c) => c.slug === "groceries")?.image_url || DEFAULT_CATEGORY_IMAGES.groceries;

  return (
    <div className="marketplace-products mx-auto w-full max-w-[1440px] space-y-5 px-3 pb-8 pt-4 sm:space-y-6 sm:px-6 lg:px-8">
      {site.phone_primary && (
        <a href={telHref(site.phone_primary)} className="home-order-strip">
          <span className="flex items-center gap-2">
            <Phone size={17} />
            Call to order: <strong>{site.phone_primary}</strong>
          </span>
          <span className="hidden items-center gap-1 text-xs font-semibold sm:flex">
            Speak to us <ArrowRight size={15} />
          </span>
        </a>
      )}
      {bannersLoading ? (
        <div
          className="home-banner-skeleton skeleton-shimmer aspect-[2/1] rounded-2xl bg-muted"
          aria-label="Loading promotions"
        />
      ) : (
        banners.length > 0 && <BannerSlider banners={banners} />
      )}
      <Link
        to="/food"
        className="home-food-banner group relative isolate flex min-h-44 items-center overflow-hidden sm:min-h-56"
      >
        <div className="relative z-10 w-[67%] space-y-2.5 p-5 sm:w-[60%] sm:p-8">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.16em] text-[#b94b00]">
            <UtensilsCrossed size={16} /> Kivora Food
          </div>
          <h2 className="text-2xl font-extrabold leading-[1.05] tracking-tight sm:text-4xl">
            Hungry? Order local food.
          </h2>
          <p className="max-w-sm text-xs leading-relaxed text-[#5d3d2a] sm:text-sm">
            Restaurants and food vendors · Local delivery or shop pickup
          </p>
          <span className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#c64f00] px-4 text-sm font-bold text-white shadow-sm transition-transform group-hover:translate-x-1">
            Explore food <ArrowRight size={17} />
          </span>
        </div>
        <div className="absolute inset-y-0 right-0 w-[42%] overflow-hidden rounded-l-[42%] bg-[#ffc277]">
          <Photo
            src={groceries}
            alt=""
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        </div>
      </Link>
      <section
        aria-label="Shop by category"
        className="marketplace-section marketplace-category-section"
      >
        <Heading title="Shop by category" subtitle="Find what you need, all in one place" />
        {categoriesLoading ? (
          <div className="grid grid-cols-4 gap-3 px-3 pb-4 sm:grid-cols-6 lg:grid-cols-8">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
              <div key={i} className="skeleton-shimmer aspect-square rounded-2xl bg-muted" />
            ))}
          </div>
        ) : categoriesError && categories.length === 0 ? (
          <button
            type="button"
            className="min-h-11 px-3 pb-4 text-sm font-semibold text-primary"
            onClick={() => void retryCategories()}
          >
            Retry categories
          </button>
        ) : (
          <div className="home-category-grid">
            {visibleCategories.map((c) => {
              const photo = categoryPhoto(c);
              return (
                <Link
                  key={c.id}
                  to="/categories"
                  search={{ browse: c.name }}
                  className="home-category-link group"
                >
                  {photo && (
                    <div className="home-category-image">
                      <Photo
                        key={photo}
                        src={photo}
                        className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-105"
                      />
                    </div>
                  )}
                  <span>{c.name}</span>
                </Link>
              );
            })}
            <Link to="/categories" className="home-category-link home-category-all">
              <span className="grid h-12 w-12 place-items-center rounded-full bg-primary-soft">
                <ArrowRight size={22} />
              </span>
              <span>All categories</span>
            </Link>
          </div>
        )}
      </section>

      <section className="home-essentials">
        <div className="section-heading px-0">
          <div>
            <p className="section-eyebrow">Kivora makes it easier</p>
            <h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">
              Your essentials in one place
            </h2>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Link to="/food" className="home-essential-card home-essential-feature group">
            <div className="aspect-[1.75/1] overflow-hidden bg-product-backdrop">
              <Photo
                key={groceries}
                src={groceries}
                className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
            </div>
            <div className="flex min-h-12 items-center justify-between gap-1 p-3 text-sm font-bold">
              Explore food & groceries <ChevronRight size={16} className="shrink-0 text-primary" />
            </div>
          </Link>
          <Link to="/shipping" className="home-essential-card flex flex-col justify-center p-4">
            <span className="mb-3 grid h-10 w-10 place-items-center rounded-full bg-[#d6f2e9] text-[#117454]">
              <ArrowRight size={18} />
            </span>
            <p className="text-base font-bold">Delivery options</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Find out how to receive your orders.
            </p>
            <span className="mt-3 text-xs font-bold text-primary">
              Learn more <ArrowRight size={13} className="inline" />
            </span>
          </Link>
          <Link
            to="/help"
            className="home-essential-card col-span-2 flex min-h-14 items-center justify-between px-4 py-3 text-sm font-semibold sm:col-span-1"
          >
            Shopping help <ChevronRight size={17} className="text-primary" />
          </Link>
        </div>
      </section>

      <FlashSection />

      <section className="marketplace-section overflow-hidden">
        <Heading title="New arrivals" subtitle="Fresh finds from Kivora sellers" />
        {isLoading ? (
          <div className="grid grid-cols-2 gap-3 px-3 pb-4 sm:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="skeleton-shimmer aspect-[3/4] rounded-2xl bg-muted" />
            ))}
          </div>
        ) : productsError && !products.length ? (
          <p className="px-3 pb-4 text-sm">
            Unable to load products.{" "}
            <button
              type="button"
              onClick={() => void retryProducts()}
              className="min-h-11 font-bold text-primary"
            >
              Try again
            </button>
          </p>
        ) : !products.length ? (
          <p className="px-3 pb-4 text-sm text-muted-foreground">
            No available products right now. Check back soon.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3 px-3 pb-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {products.map((p) => (
              <HomeProductCard key={p.id} product={p} />
            ))}
          </div>
        )}
      </section>

      {categories.slice(0, categoryLimit).map((c) => (
        <CategoryPreview key={c.id} category={c} />
      ))}
      {categoryLimit < categories.length && (
        <button
          type="button"
          onClick={() => setCategoryLimit((n) => n + 4)}
          className="min-h-12 w-full rounded-xl border border-border bg-card text-sm font-bold text-primary transition-colors hover:bg-primary-soft"
        >
          Explore more categories
        </button>
      )}
    </div>
  );
}

/** Load category products only as the section approaches the viewport. */
function CategoryPreview({ category }: { category: Category }) {
  const ref = useRef<HTMLElement>(null);
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    if (enabled) return;
    if (!("IntersectionObserver" in window)) {
      setEnabled(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setEnabled(true);
          observer.disconnect();
        }
      },
      { rootMargin: "180px 0px" },
    );
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [enabled]);
  const { data: items, isPending, isError, refetch } = useProductPreview(category.name, 6, enabled);
  if (enabled && items?.length === 0 && !isError) return null;
  return (
    <section ref={ref} className="marketplace-category-band min-w-0 overflow-hidden">
      <Heading
        title={category.name}
        category={category.name}
        subtitle={`Popular picks in ${category.name}`}
      />
      {!enabled || isPending ? (
        <SkeletonRail />
      ) : isError && !items?.length ? (
        <button
          type="button"
          onClick={() => void refetch()}
          className="mx-3 mb-4 min-h-11 text-sm font-semibold text-primary"
        >
          Retry {category.name}
        </button>
      ) : (
        <ProductRail items={items ?? []} />
      )}
    </section>
  );
}
