import { trackProductView } from "@/lib/popup-campaigns";
import { trackViewed } from "@/lib/recently-viewed";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { Skeleton } from "@/components/ui/skeleton";
import { useShop } from "@/lib/store";
import { toProduct, type DbProduct } from "@/lib/products";
import { useSellerBadge } from "@/lib/stores";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { MessageSellerButton } from "@/components/MessageSellerButton";
import { ProductGallery } from "@/components/ProductGallery";
import { ProductReviews } from "@/components/ProductReviews";
import { useProductReviews } from "@/lib/reviews";
import { ArrowLeft, Heart, ShoppingCart, Truck, Shield, PackageX, Minus, Plus, ChevronRight, Star, PackageCheck, BadgeCheck, Store } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/products/$id")({
  loader: async ({ params }) => {
    const { data, error } = await supabase
      .from("products")
      .select("*")
      .eq("id", params.id).eq("approval_status", "approved")
      .maybeSingle();
    if (error) throw error;
    return { product: (data ?? null) as DbProduct | null };
  },
  head: ({ loaderData }) => {
    const p = loaderData?.product;
    if (!p) return { meta: [{ title: "Product – Kivora Ghana" }] };
    const desc = (p.description ?? `Buy ${p.name} on Kivora Ghana with fast delivery and secure payments.`).slice(0, 155);
    return {
      meta: [
        { title: `${p.name} – Kivora Ghana` },
        { name: "description", content: desc },
        { property: "og:title", content: p.name },
        { property: "og:description", content: desc },
        { property: "og:type", content: "product" },
        ...(p.image_url ? [{ property: "og:image", content: p.image_url }] : []),
        { name: "twitter:card", content: p.image_url ? "summary_large_image" : "summary" },
      ],
    };
  },
  component: ProductDetails,
  errorComponent: () => (
    <div>
      <PageHeader title="Product" />
      <EmptyState
        icon={PackageX}
        title="Something went wrong"
        description="We couldn't load this product. Please try again."
        action={{ label: "Back to home", to: "/" }}
      />
    </div>
  ),
  notFoundComponent: () => (
    <div>
      <PageHeader title="Product" />
      <EmptyState
        icon={PackageX}
        title="Product not found"
        description="This item may have been removed or is no longer available."
        action={{ label: "Continue shopping", to: "/" }}
      />
    </div>
  ),
});

function ProductSkeleton() {
  return (
    <div>
      <PageHeader title="Product Details" />
      <div className="bg-card">
        <Skeleton className="aspect-square w-full rounded-none" />
      </div>
      <div className="mt-2 space-y-3 bg-card p-4">
        <Skeleton className="h-6 w-3/4" />
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-8 w-1/2" />
      </div>
      <div className="mt-2 space-y-2 bg-card p-4">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    </div>
  );
}

function ProductDetails() {
  const { product: data } = Route.useLoaderData();
  useEffect(() => { if (data?.id) trackProductView(data.category); }, [data?.id]);
  const router = useRouter();
  const { data: reviewData } = useProductReviews(data?.id);
  const reviewCount = reviewData?.length ?? 0;
  const avgRating = reviewCount > 0
    ? Math.round((reviewData!.reduce((a, r) => a + r.rating, 0) / reviewCount) * 10) / 10
    : null;
  const addToCart = useShop((s) => s.addToCart);
  const updateQty = useShop((s) => s.updateQty);
  const toggleWishlist = useShop((s) => s.toggleWishlist);
  useEffect(() => { if (data?.id) trackViewed(data.id); }, [data?.id]);
  const productId = data?.id;

  useEffect(() => {
    if (!productId) return;
    const channel = supabase
      .channel(`product-${productId}-${Math.random().toString(36).slice(2)}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "products", filter: `id=eq.${productId}` },
        () => { void router.invalidate(); }
      )
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [productId, router]);

  const wished = useShop((s) => (data ? s.wishlist.some((w) => w.id === data.id) : false));
  const cartQty = useShop((s) => (data ? s.cart.find((c) => c.product.id === data.id)?.qty ?? 0 : 0));

  if (router.state.isLoading && !data) return <ProductSkeleton />;

  if (!data) {
    return (
      <div>
        <PageHeader title="Product" />
        <EmptyState
          icon={PackageX}
          title="Product not found"
          description="This item may have been removed or is no longer available."
          action={{ label: "Continue shopping", to: "/" }}
        />
      </div>
    );
  }

  const product = toProduct(data);
  const images = Array.from(new Set([product.image, ...((data as DbProduct & { image_urls?: string[] }).image_urls ?? [])].filter(Boolean))) as string[];
  const oldPrice = product.oldPrice && product.oldPrice > product.price ? product.oldPrice : null;
  const savings = oldPrice ? oldPrice - product.price : 0;
  const money = (value: number) => `GH₵ ${value.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const discount = oldPrice ? Math.round(savings / oldPrice * 100) : 0;

  const wishlistButton = (
    <button
      onClick={() => {
        toggleWishlist(product);
        toast.success(wished ? "Removed from wishlist" : "Added to wishlist");
      }}
      aria-label={wished ? "Remove from wishlist" : "Add to wishlist"}
      aria-pressed={wished}
      className={`absolute right-3 top-3 rounded-full p-2.5 shadow-sm backdrop-blur transition ${
        wished
          ? "bg-primary text-primary-foreground"
          : "bg-background/90 text-foreground hover:bg-primary hover:text-primary-foreground"
      }`}
    >
      <Heart size={18} fill={wished ? "currentColor" : "none"} />
    </button>
  );

  const add = () => {
    if (data.stock <= 0 || cartQty >= data.stock) return false;
    const ok = addToCart(product);
    if (!ok) toast.error("Not enough stock available");
    return ok;
  };
  const buyNow = () => {
    if (data.stock <= 0) return;
    if (cartQty > 0 || add()) void router.navigate({ to: "/cart" });
  };
  const buyBox = (
    <div className="flex items-center gap-2">
      {cartQty > 0 ? (
        <div className="flex min-h-12 flex-1 items-center justify-between rounded-xl border border-border bg-background">
          <button type="button" onClick={() => updateQty(product.id, cartQty - 1)} aria-label="Decrease quantity" className="grid h-11 w-10 shrink-0 place-items-center text-foreground hover:bg-muted"><Minus size={17}/></button>
          <span className="text-center text-xs font-bold">{cartQty} in cart</span>
          <button type="button" disabled={cartQty >= data.stock} onClick={add} aria-label="Increase quantity" className="grid h-11 w-10 shrink-0 place-items-center text-foreground hover:bg-muted disabled:opacity-40"><Plus size={17}/></button>
        </div>
      ) : (
        <button type="button" disabled={data.stock <= 0} onClick={() => { if (add()) toast.success("Added to cart"); }} className="flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl border border-primary bg-card px-2 text-sm font-bold text-foreground transition hover:bg-primary-soft disabled:opacity-40">
          <ShoppingCart size={17}/> Add to cart
        </button>
      )}
      <button type="button" disabled={data.stock <= 0} onClick={buyNow} className="min-h-12 flex-1 rounded-xl bg-primary px-2 text-sm font-bold text-primary-foreground transition hover:brightness-95 disabled:opacity-40">{data.stock <= 0 ? "Sold out" : cartQty > 0 ? "View cart" : "Buy now"}</button>
    </div>
  );

  return (
    <div className="pb-24 lg:pb-10">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 pt-3 lg:px-6">
        <button type="button" aria-label="Go back" onClick={() => { if (router.history.canGoBack()) router.history.back(); else void router.navigate({ to: "/categories" }); }} className="grid h-11 w-11 place-items-center rounded-xl border border-border bg-card hover:bg-muted"><ArrowLeft size={20}/></button>
        <span className="text-sm font-semibold">Product details</span>
      </div>

      <div className="mx-auto w-full max-w-6xl px-4 lg:px-6">
        {/* BREADCRUMB */}
        <nav className="flex items-center gap-1 py-3 text-xs text-muted-foreground">
          <Link to="/" className="hover:text-foreground">Home</Link>
          <ChevronRight size={12} />
          <Link to="/categories" className="hover:text-foreground">Categories</Link>
          {data.category && (
            <>
              <ChevronRight size={12} />
              <Link to="/categories" search={{ c: data.category }} className="truncate font-medium text-foreground hover:text-primary">{data.category}</Link>
            </>
          )}
        </nav>

        <div className="flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)] lg:items-start lg:gap-6">
          {/* LEFT: gallery + description */}
          <div className="contents lg:block lg:space-y-4">
            <div className="order-1 overflow-hidden rounded-3xl border border-border bg-card">
              <ProductGallery
                key={data.id}
                images={images}
                alt={product.name}
                overlay={<>
                  {discount > 0 && (
                    <div className="absolute left-3 top-3 rounded-full bg-flash px-2.5 py-1 text-xs font-bold text-flash-foreground shadow">
                      -{discount}%
                    </div>
                  )}
                  {wishlistButton}
                </>}
              />
            </div>

            <div className="order-3 mt-4 rounded-2xl border border-border bg-card p-4 lg:mt-0">
              <h2 className="mb-2 font-bold text-foreground">Product Description</h2>
              <p className="whitespace-pre-line text-sm text-foreground/80">
                {data.description ?? "No description provided for this product."}
              </p>
            </div>

            <div id="reviews" className="order-4 mt-4 scroll-mt-28 lg:mt-0"><ProductReviews productId={data.id} /></div>
          </div>

          {/* RIGHT: buy box */}
          <div className="order-2 mt-4 min-w-0 lg:mt-0 lg:space-y-4">
            <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
              <h1 className="text-xl font-bold leading-snug tracking-tight text-foreground lg:text-2xl">{product.name}</h1>

              {/* Stat pills */}
              <div className="mt-3 flex flex-wrap gap-2">
                <a href="#reviews" className="inline-flex items-center gap-1.5 rounded-xl border border-border px-2.5 py-1.5 text-xs">
                  <Star size={13} className="text-warning" fill="currentColor" strokeWidth={0} />
                  <span className="font-bold text-foreground">{avgRating ?? "New"}</span>
                  <span className="text-muted-foreground">{reviewCount} review{reviewCount === 1 ? "" : "s"}</span>
                </a>
                <span className={`inline-flex items-center gap-1.5 rounded-xl border border-border px-2.5 py-1.5 text-xs font-bold ${data.stock > 0 ? "text-success-ink" : "text-destructive"}`}>
                  <PackageCheck size={13} />
                  {data.stock > 0 ? `${data.stock} in stock` : "Out of stock"}
                </span>
                {product.discount ? (
                  <span className="inline-flex items-center rounded-xl bg-flash px-2.5 py-1.5 text-xs font-bold text-flash-foreground">
                    -{product.discount}%
                  </span>
                ) : null}
              </div>

              <div className="mt-5 border-y border-border py-4">
                <p className="text-xs font-medium text-muted-foreground">Price</p>
                <div className="mt-1 flex flex-wrap items-baseline gap-2">
                  <span className="text-3xl font-bold tracking-tight text-foreground">{money(product.price)}</span>
                  {oldPrice && <span className="text-sm text-muted-foreground line-through">{money(oldPrice)}</span>}
                </div>
                {savings > 0 && <p className="mt-1 text-sm font-semibold text-success-ink">Save {money(savings)}{discount > 0 ? ` ( ${discount}% )` : ""}</p>}
              </div>
              {data.stock > 0 && data.stock <= 5 && <p className="mt-3 text-sm font-medium text-warning-ink">Only {data.stock} left in stock</p>}
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs font-medium text-muted-foreground">
                <span className="inline-flex items-center gap-1.5"><BadgeCheck size={16} className="text-primary"/> Payment options at checkout</span>
                <span className="inline-flex items-center gap-1.5"><Truck size={16} className="text-primary"/> Delivery information below</span>
              </div>

              {/* Desktop buy box (mobile uses the sticky bar) */}
              <div className="mt-4 hidden lg:block">{buyBox}</div>
            </div>

            <SellerCard sellerId={data.seller_id ?? null} productId={data.id} />

            <div className="mt-4 space-y-4 rounded-2xl border border-border bg-card p-4 lg:mt-0">
              <div className="flex items-center gap-3 text-sm">
                <Truck size={18} className="text-primary" />
                <div>
                  <p className="font-semibold text-foreground">Delivery</p>
                  <p className="text-xs text-muted-foreground">Delivery options and fees depend on your location.</p><Link to="/shipping" className="mt-1 inline-block text-xs font-semibold text-primary">Delivery details</Link>
                </div>
              </div>
              <div className="flex items-center gap-3 text-sm">
                <Shield size={18} className="text-primary" />
                <div>
                  <p className="font-semibold text-foreground">Return Policy</p>
                  <p className="text-xs text-muted-foreground">Check eligibility and return conditions before ordering.</p><Link to="/returns" className="mt-1 inline-block text-xs font-semibold text-primary">Return policy</Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Sticky mobile buy bar */}
      <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-40 border-t border-border bg-card/95 px-4 py-3 backdrop-blur md:bottom-0 lg:hidden">
        <div className="mx-auto max-w-xl">{buyBox}</div>
      </div>
    </div>
  );
}


function SellerCard({ sellerId, productId }: { sellerId: string | null; productId?: string }) {
  const { data: seller } = useSellerBadge(sellerId);
  if (!seller) return null;
  return (
    <div className="mt-4 rounded-2xl border border-border bg-card p-4 lg:mt-0">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Sold by
      </p>
      <div className="mt-2 flex items-center gap-3">
        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-muted">
          {seller.logo_url ? (
            <img src={seller.logo_url} alt={seller.shop_name} className="h-full w-full object-cover" />
          ) : <div className="grid h-full w-full place-items-center text-primary"><Store size={20}/></div>}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {seller.slug ? (
              <Link
                to="/shop/$slug"
                params={{ slug: seller.slug }}
                className="truncate text-sm font-bold text-foreground hover:text-primary"
              >
                {seller.shop_name}
              </Link>
            ) : (
              <span className="truncate text-sm font-bold text-foreground">{seller.shop_name}</span>
            )}
            {seller.verified && <VerifiedBadge explainable />}
          </div>
          {seller.slug && (
            <Link
              to="/shop/$slug"
              params={{ slug: seller.slug }}
              className="text-xs font-semibold text-primary"
            >
              Visit store
            </Link>
          )}
        </div>
      </div>
      {sellerId && (
        <div className="mt-3">
          <MessageSellerButton sellerId={sellerId} productId={productId} />
        </div>
      )}
    </div>
  );
}
