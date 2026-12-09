import { PublicPickupLocations } from "@/components/PublicPickupLocations";
import { trackProductView } from "@/lib/popup-campaigns";
import { trackViewed } from "@/lib/recently-viewed";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { Skeleton } from "@/components/ui/skeleton";
import { formatGHC, useShop } from "@/lib/store";
import { toPricedProduct, useProductPreview, type PricedProductRow } from "@/lib/products";
import { validStorefrontPrice, PRICE_REFRESH_MS } from "@/lib/pricing";
import { useQuery } from "@tanstack/react-query";
import { ProductCard } from "@/components/ProductCard";
import { useSellerBadge } from "@/lib/stores";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { MessageSellerButton } from "@/components/MessageSellerButton";
import { ProductGallery } from "@/components/ProductGallery";
import { ProductReviews } from "@/components/ProductReviews";
import { useProductRating } from "@/lib/reviews";
import { ArrowLeft, Heart, ShoppingCart, Truck, Shield, PackageX, Minus, Plus, ChevronRight, Star, Store } from "lucide-react";
import { toast } from "sonner";

async function loadPricedDetail(id:string):Promise<PricedProductRow|null>{
  const {data,error}=await supabase.from("storefront_product_prices").select("*").eq("id",id).maybeSingle();
  if(error)throw error;
  return data;
}
export const Route = createFileRoute("/products/$id")({
  loader: async ({ params }) => ({product:await loadPricedDetail(params.id)}),
  head: ({ loaderData }) => {
    const p = loaderData?.product;
    if (!p || !p.name) return { meta: [{ title: "Product – Kivora Ghana" }] };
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
  const { product: initial } = Route.useLoaderData();
  const {id}=Route.useParams();
  const detail=useQuery({queryKey:["products","priced-detail",id],queryFn:()=>loadPricedDetail(id),initialData:initial,staleTime:0,refetchInterval:PRICE_REFRESH_MS});
  const data=detail.data;
  useEffect(() => { if (data?.id) trackProductView(data.category); }, [data?.id]);
  const router = useRouter();
  const { data: reviewData, isLoading: reviewsLoading, isError: reviewsError } = useProductRating(data?.id ?? undefined);
  const reviewCount=reviewData?.count??0;
  const avgRating=reviewData?.avg??null;
  const addToCart = useShop((s) => s.addToCart);
  const updateQty = useShop((s) => s.updateQty);
  const toggleWishlist = useShop((s) => s.toggleWishlist);
  useEffect(() => { if (data?.id) trackViewed(data.id); }, [data?.id]);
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

  if(detail.isError||!validStorefrontPrice(data))return <div><PageHeader title="Product"/><EmptyState icon={PackageX} title="Price unavailable" description="We cannot confirm the current price. Please try again shortly." action={{label:"Continue shopping",to:"/"}}/><button type="button" onClick={()=>void detail.refetch()} className="mx-auto block min-h-11 font-semibold text-primary">Retry price</button></div>;
  const product = toPricedProduct(data);
  const images = Array.from(new Set([product.image, ...(data.image_urls ?? [])].filter(Boolean))) as string[];
  const oldPrice = product.oldPrice && product.oldPrice > product.price ? product.oldPrice : null;
  const savings = oldPrice ? oldPrice - product.price : 0;
  const money = formatGHC;
  const discount = oldPrice ? Math.round(savings / oldPrice * 100) : 0;

  const wishlistButton = (
    <button
      type="button"
      onClick={() => {
        toggleWishlist(product);
        toast.success(wished ? "Removed from wishlist" : "Added to wishlist");
      }}
      aria-label={wished ? "Remove from wishlist" : "Add to wishlist"}
      aria-pressed={wished}
      className={`absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-full border border-border ${
        wished
          ? "bg-card text-flash"
          : "bg-card text-foreground"
      }`}
    >
      <Heart size={18} fill={wished ? "currentColor" : "none"} />
    </button>
  );

  const add = () => {
    if (data.stock <= 0 || (useShop.getState().cart.find(c=>c.product.id===product.id)?.qty??0) >= data.stock) return false;
    const ok = addToCart(product);
    if (!ok) toast.error("Not enough stock available");
    return ok;
  };
  const buyNow = () => {
    if (data.stock <= 0) return;
    if ((useShop.getState().cart.find(c=>c.product.id===product.id)?.qty??0)>0 || add()) void router.navigate({ to: "/cart" });
  };
  const buyBox = (
    <div className="flex items-center gap-2">
      {cartQty > 0 ? (
        <div className="flex min-h-12 flex-1 items-center justify-between rounded-lg border border-border bg-card">
          <button type="button" onClick={() => updateQty(product.id, (useShop.getState().cart.find(c=>c.product.id===product.id)?.qty??1)-1)} aria-label="Decrease quantity" className="grid h-11 w-10 shrink-0 place-items-center text-foreground hover:bg-muted"><Minus size={17}/></button>
          <span className="text-center text-xs font-bold">{cartQty} in cart</span>
          <button type="button" disabled={cartQty >= data.stock} onClick={add} aria-label="Increase quantity" className="grid h-11 w-10 shrink-0 place-items-center text-foreground hover:bg-muted disabled:opacity-40"><Plus size={17}/></button>
        </div>
      ) : (
        <button type="button" disabled={data.stock <= 0} onClick={() => { if (add()) toast.success("Added to cart"); }} className="flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-lg border border-primary bg-card px-2 text-sm font-bold text-foreground disabled:opacity-40">
          <ShoppingCart size={17}/> Add to cart
        </button>
      )}
      <button type="button" disabled={data.stock <= 0} onClick={buyNow} className="min-h-12 flex-1 rounded-lg bg-primary px-2 text-sm font-bold text-primary-foreground disabled:opacity-40">{data.stock <= 0 ? "Sold out" : cartQty > 0 ? "View cart" : "Buy now"}</button>
    </div>
  );

  return (
    <div className="pb-[calc(104px+env(safe-area-inset-bottom))] lg:pb-10">
      <div className="mx-auto hidden max-w-6xl items-center gap-3 px-4 pt-3 md:flex lg:px-6">
        <button type="button" aria-label="Go back" onClick={() => { if (router.history.canGoBack()) router.history.back(); else void router.navigate({ to: "/categories" }); }} className="grid h-11 w-11 place-items-center rounded-xl border border-border bg-card hover:bg-muted"><ArrowLeft size={20}/></button>
        <span className="text-sm font-semibold">Product details</span>
      </div>

      <div className="mx-auto w-full max-w-6xl md:px-4 lg:px-6">
        {/* BREADCRUMB */}
        <nav className="hidden items-center gap-1 py-3 text-xs text-muted-foreground md:flex">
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
            <div className="order-1 overflow-hidden bg-card md:rounded-lg md:border md:border-border">
              <ProductGallery
                key={data.id}
                images={images}
                alt={product.name}
                overlay={<>
                  {discount > 0 && (
                    <div className="absolute left-3 top-3 rounded bg-flash px-2.5 py-1 text-xs font-bold text-flash-foreground">
                      -{discount}%
                    </div>
                  )}
                  {wishlistButton}
                </>}
              />
            </div>

            <div className="order-3 mt-2 bg-card p-4 lg:mt-0 lg:rounded-lg lg:border lg:border-border">
              <h2 className="mb-2 font-bold text-foreground">Product Description</h2>
              <p className="whitespace-pre-line text-sm text-foreground/80">
                {data.description ?? "No description provided for this product."}
              </p>
            </div>

            <div id="reviews" className="order-4 mt-2 scroll-mt-28 lg:mt-0"><ProductReviews key={data.id} productId={data.id} /></div>
          </div>

          {/* RIGHT: buy box */}
          <div className="order-2 mt-2 min-w-0 space-y-2 lg:mt-0 lg:space-y-3">
            <section className="bg-card p-4 sm:p-5 lg:rounded-lg lg:border lg:border-border">
              <h1 className="break-words text-lg font-semibold leading-snug text-foreground lg:text-2xl">{product.name}</h1>
              <a href="#reviews" className="mt-2 inline-flex min-h-8 items-center gap-1.5 text-sm text-muted-foreground">
                {avgRating!==null&&<><Star size={15} className="text-warning" fill="currentColor"/><span className="font-semibold text-foreground">{avgRating.toFixed(1)}</span></>}
                <span>{reviewsLoading?"Loading reviews…":reviewsError&&!reviewData?"View reviews":reviewCount===0?"No reviews yet":reviewCount+" review"+(reviewCount===1?"":"s")}</span><ChevronRight size={14}/>
              </a>
              <div className="mt-2 flex flex-wrap items-baseline gap-2">
                <span className="break-words text-3xl font-bold tabular-nums text-foreground">{money(product.price)}</span>
                {discount>0&&<span className="rounded bg-success-soft px-2 py-1 text-xs font-bold text-success-ink">-{discount}%</span>}
              </div>
              {oldPrice!==null&&<div className="mt-1 flex flex-wrap items-center gap-2 text-sm"><span className="text-muted-foreground line-through">{money(oldPrice)}</span><span className="font-medium text-success-ink">Save {money(savings)}</span></div>}
              <p className={"mt-2 text-sm font-medium "+(data.stock<=0?"text-destructive":data.stock<=5?"text-warning-ink":"text-success-ink")}>{data.stock<=0?"Out of stock":data.stock<=5?"Only "+data.stock+" left in stock":"In stock"}</p>
              <div className="mt-4 hidden lg:block">{buyBox}</div>
            </section>

            <SellerCard sellerId={data.seller_id ?? null} productId={data.id} />
            {data.seller_id&&data.stock>0&&<PublicPickupLocations key={data.id} sellerId={data.seller_id} productId={data.id}/> }

            <div className="divide-y divide-border bg-card px-4 lg:rounded-lg lg:border lg:border-border">
              <div className="flex items-start gap-3 py-3 text-sm">
                <Truck size={18} className="text-primary" />
                <div>
                  <p className="font-semibold text-foreground">Delivery</p>
                  <p className="text-xs text-muted-foreground">Delivery options and fees depend on your location.</p><Link to="/shipping" className="inline-flex min-h-9 items-center text-xs font-semibold text-primary">Delivery details</Link>
                </div>
              </div>
              <div className="flex items-start gap-3 py-3 text-sm">
                <Shield size={18} className="text-primary" />
                <div>
                  <p className="font-semibold text-foreground">Return Policy</p>
                  <p className="text-xs text-muted-foreground">Check eligibility and return conditions before ordering.</p><Link to="/returns" className="inline-flex min-h-9 items-center text-xs font-semibold text-primary">Return policy</Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {product.category&&<RelatedProducts key={product.id} category={product.category} productId={product.id}/>}

      {/* Sticky mobile buy bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] lg:hidden">
        <div className="mx-auto max-w-xl">{buyBox}</div>
      </div>
    </div>
  );
}


function SellerCard({ sellerId, productId }: { sellerId: string | null; productId?: string }) {
  const { data: seller } = useSellerBadge(sellerId);
  if (!seller) return null;
  return (
    <div className="bg-card p-4 lg:rounded-lg lg:border lg:border-border">
      <p className="text-sm font-semibold text-muted-foreground">
        Sold by
      </p>
      <div className="mt-2 flex items-center gap-3">
        <div className="h-12 w-12 shrink-0 overflow-hidden rounded bg-muted">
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

function RelatedProducts({category,productId}:{category:string;productId:string}){
  const ref=useRef<HTMLElement>(null);
  const [enabled,setEnabled]=useState(false);
  useEffect(()=>{
    if(enabled)return;
    if(!("IntersectionObserver" in window)){setEnabled(true);return;}
    const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setEnabled(true);observer.disconnect();}},{rootMargin:"160px 0px"});
    if(ref.current)observer.observe(ref.current);
    return()=>observer.disconnect();
  },[enabled]);
  const {data:items=[],isPending,isError,refetch}=useProductPreview(category,7,enabled);
  const related=items.filter(p=>p.id!==productId).slice(0,6);
  if(enabled&&!isPending&&!isError&&!related.length)return null;
  return <section ref={ref} className="mx-auto mt-2 max-w-6xl bg-card p-3 lg:mt-5 lg:rounded-lg lg:border lg:border-border">
    <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-bold">More in {category}</h2><Link to="/categories" search={{c:category}} className="inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-semibold text-primary">See all <ChevronRight size={16}/></Link></div>
    {!enabled||isPending?<div aria-hidden="true" className="h-36 rounded bg-muted"/>:isError&&!related.length?<button type="button" onClick={()=>void refetch()} className="min-h-11 text-sm font-semibold text-primary">Retry products</button>:<div className="flex snap-x gap-2 overflow-x-auto pb-2 scrollbar-none">{related.map(p=><div key={p.id} className="w-[calc(50%_-_4px)] min-w-[136px] max-w-[210px] shrink-0 snap-start"><ProductCard product={p}/></div>)}</div>}
  </section>;
}
