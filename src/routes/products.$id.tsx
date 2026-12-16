import { useWishlist } from "@/lib/wishlist/provider";
import { useAuth } from "@/hooks/use-auth";
import { resolveRegionalDelivery, formatDeliveryDate } from "@/lib/regional-delivery";
import { useSellerDelivery } from "@/lib/seller-delivery";
import { useDeliveryZones } from "@/lib/use-delivery-zones";
import { DELIVERY_ZONES, doorDeliveryFee } from "@/lib/delivery-zones";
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
import { useSellerBadge, useStoreProducts } from "@/lib/stores";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { MessageSellerButton } from "@/components/MessageSellerButton";
import { SellerFollow } from "@/components/SellerFollow";
import { ProductGallery } from "@/components/ProductGallery";
import { ProductReviews } from "@/components/ProductReviews";
import { useProductRating, useSellerRating } from "@/lib/reviews";
import { ArrowLeft, Heart, ShoppingCart, Truck, Shield, PackageX, Minus, Plus, ChevronRight, Star, Store, MapPin, House, Phone, Share2 } from "lucide-react";
import { toast } from "sonner";
import { useSiteContent, telHref } from "@/lib/site-content";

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
  const {user}=useAuth();
  const site=useSiteContent();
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
  const wishlist = useWishlist();
  useEffect(() => { if (data?.id) trackViewed(data.id); }, [data?.id]);
  const wished = !!data && wishlist.items.some(w=>w.id===data.id);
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
  const own=!!user&&product.sellerId===user.id;
  const images = Array.from(new Set([product.image, ...(data.image_urls ?? [])].filter(Boolean))) as string[];
  const oldPrice = product.oldPrice && product.oldPrice > product.price ? product.oldPrice : null;
  const savings = oldPrice ? oldPrice - product.price : 0;
  const money = (value:number) => `GH₵ ${value.toLocaleString("en-GH",{minimumFractionDigits:Number.isInteger(value)?0:2,maximumFractionDigits:2}).replace(/,/g," ")}`;
  const discount = oldPrice ? Math.round(savings / oldPrice * 100) : 0;

  const wishlistButton = (
    <button
      type="button"
      disabled={!wishlist.ready || wishlist.busy}
      onClick={async () => {
        if(await wishlist.setSaved(product,!wished))toast.success(wished ? "Removed from wishlist" : "Added to wishlist");
        else toast.error("Could not confirm wishlist change. Please try again.");
      }}
      aria-label={wished ? "Remove from wishlist" : "Add to wishlist"}
      aria-pressed={wished}
      className={`reference-product-wishlist grid h-11 w-11 place-items-center ${
        wished
          ? "bg-card text-flash"
          : "bg-card text-foreground"
      }`}
    >
      <Heart size={18} fill={wished ? "currentColor" : "none"} />
    </button>
  );

  const share = async () => {
    try {
      if(navigator.share) await navigator.share({title:product.name,url:window.location.href});
      else if(navigator.clipboard) {await navigator.clipboard.writeText(window.location.href);toast.success("Product link copied");}
      else toast.info("Copy this product link from your browser.");
    } catch(e) {if(!(e instanceof Error&&e.name==="AbortError"))toast.error("Unable to share product");}
  };
  const add = () => {
    if(own){toast.info("You cannot purchase products from your own shop.");return false;}
    if (data.stock <= 0 || (useShop.getState().cart.find(c=>c.product.id===product.id)?.qty??0) >= data.stock) return false;
    const ok = addToCart(product);
    if (!ok) toast.error("Not enough stock available");
    return ok;
  };
  const buyNow = () => {
    if(own){toast.info("You cannot purchase products from your own shop.");return;}
    if (data.stock <= 0) return;
    if ((useShop.getState().cart.find(c=>c.product.id===product.id)?.qty??0)>0 || add()) void router.navigate({ to: "/cart", search:{mode:product.productType==="food"?"food":"marketplace"} });
  };
  const buyBox = own ? <div role="status" className="rounded-lg border border-border bg-muted p-3 text-sm font-semibold">This product belongs to your shop. You can buy products from other sellers.</div> : (
    <div className="flex items-center gap-2">
      {cartQty > 0 ? (
        <div className="flex min-h-12 flex-1 items-center justify-between rounded-lg border border-border bg-card">
          <button type="button" onClick={() => updateQty(product.id, (useShop.getState().cart.find(c=>c.product.id===product.id)?.qty??1)-1)} aria-label="Decrease quantity" className="grid h-12 w-12 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground"><Minus size={17}/></button>
          <span className="text-center text-base font-bold">{cartQty}</span>
          <button type="button" disabled={cartQty >= data.stock} onClick={add} aria-label="Increase quantity" className="grid h-12 w-12 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground disabled:opacity-40"><Plus size={17}/></button>
        </div>
      ) : (
        <button type="button" disabled={data.stock <= 0} onClick={() => { if (add()) toast.success("Added to cart"); }} className="flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-lg border border-primary bg-card px-2 text-sm font-bold text-foreground disabled:opacity-40">
          <ShoppingCart size={17}/> Add to cart
        </button>
      )}
      <button type="button" disabled={data.stock <= 0} onClick={buyNow} className="min-h-12 flex-1 rounded-lg bg-primary px-2 text-base font-bold text-primary-foreground disabled:opacity-40">{data.stock <= 0 ? "Sold out" : cartQty > 0 ? "View cart" : "Buy now"}</button>
    </div>
  );

  return (
    <div className="reference-product pb-[calc(104px+env(safe-area-inset-bottom))] lg:pb-10">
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
            <div className="reference-product-gallery order-1 overflow-hidden bg-card md:rounded-lg md:border md:border-border">
              <ProductGallery
                key={data.id}
                images={images}
                alt={product.name}
                
              />
            </div>

            <div className="reference-product-description order-3 mt-2 bg-card p-4 lg:mt-0 lg:rounded-lg lg:border lg:border-border">
              <h2 className="mb-3 text-lg font-semibold text-foreground">Product Details</h2>
              <p className="whitespace-pre-line text-base leading-relaxed text-foreground/80">
                {data.description ?? "No description provided for this product."}
              </p>
            </div>

            <div id="reviews" className="order-4 mt-2 scroll-mt-28 lg:mt-0"><ProductReviews key={data.id} productId={data.id} /></div>
            <div className="order-5 mt-2 lg:mt-0"><SellerCard sellerId={data.seller_id ?? null} productId={data.id}/></div>
          </div>

          {/* RIGHT: buy box */}
          <div className="reference-product-info order-2 mt-2 min-w-0 space-y-2 lg:mt-0 lg:space-y-3">
            <section className="reference-product-overview bg-card p-4 sm:p-5 lg:rounded-lg lg:border lg:border-border">
              <h1 className="break-words text-lg font-semibold leading-snug text-foreground lg:text-2xl">{product.name}</h1>
              {product.category&&<div className="mt-1 text-sm">Category: <Link to="/categories" search={{c:product.category}} className="reference-product-link">{product.category}</Link></div>}
              <div className="reference-product-price mt-3 flex flex-wrap items-center gap-2">
                <span className="break-words text-2xl font-bold text-foreground">{money(product.price)}</span>
                {oldPrice!==null&&<span className="text-base text-muted-foreground line-through">{money(oldPrice)}</span>}
                {discount>0&&<span className="reference-shopping-discount">-{discount}%</span>}
              </div>
              <p className={"mt-2 text-sm font-medium "+(data.stock<=0?"text-destructive":"text-muted-foreground")}>{data.stock<=0?"Out of stock":data.stock<=5?"Only "+data.stock+" left in stock":"In stock"}</p>
              <div className="mt-2 text-sm">Need advice or assistance to place an order? <br/>{site.phone_primary&&<>Contact us at <a href={telHref(site.phone_primary)}>{site.phone_primary}</a>{" "}</>}<Link to="/help" className="reference-product-link">See options</Link></div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <a href="#reviews" className="reference-product-link inline-flex min-h-11 flex-wrap items-center gap-1 text-sm">
                  {avgRating!==null&&<span className="flex gap-0.5" aria-label={avgRating.toFixed(1)+" out of 5"}>{[1,2,3,4,5].map(n=><Star key={n} size={14} fill="currentColor" className={n<=Math.round(avgRating)?"text-[#efa91b]":"text-muted-foreground/40"}/>)}</span>}
                  <span>{reviewsLoading?"Loading reviews…":reviewsError&&!reviewData?"View reviews":"("+reviewCount+" rating"+(reviewCount===1?"":"s")+")"}</span>
                </a>
                <div className="flex items-center gap-1"><button type="button" aria-label="Share product" onClick={()=>void share()} className="grid h-11 w-11 place-items-center text-primary"><Share2 size={23}/></button>{wishlistButton}</div>
              </div>
              <div className="mt-4 hidden lg:block">{buyBox}</div>
            </section>

            <DeliveryInformation sellerId={data.seller_id??null} />


          </div>
        </div>
      </div>

      {product.category&&<RelatedProducts key={product.id} category={product.category} productId={product.id}/>}

      {/* Sticky mobile buy bar */}
      <div className="reference-product-buybar fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card px-4 pt-2 pb-[calc(8px+env(safe-area-inset-bottom))] lg:hidden">
        <div className="mx-auto flex max-w-xl items-center gap-2">{!own&&<><Link to="/" aria-label="Home" className="grid h-12 w-12 shrink-0 place-items-center rounded border border-primary text-primary"><House size={22}/></Link>{site.phone_primary?<a href={telHref(site.phone_primary)} aria-label="Call to order" className="grid h-12 w-12 shrink-0 place-items-center rounded border border-primary text-primary"><Phone size={22}/></a>:<Link to="/help" aria-label="Help" className="grid h-12 w-12 shrink-0 place-items-center rounded border border-primary text-primary"><Phone size={22}/></Link>}</>}<div className="min-w-0 flex-1">{own?buyBox:cartQty>0?<div className="flex items-center justify-between gap-1"><button type="button" aria-label="Decrease quantity" onClick={()=>updateQty(product.id,(useShop.getState().cart.find(c=>c.product.id===product.id)?.qty??1)-1)} className="grid h-12 w-12 shrink-0 place-items-center rounded bg-primary text-primary-foreground"><Minus size={22}/></button><Link to="/cart" search={{mode:product.productType==="food"?"food":"marketplace"}} aria-label="View cart" className="flex min-h-12 flex-1 items-center justify-center text-base">{cartQty}</Link><button type="button" aria-label="Increase quantity" disabled={cartQty>=data.stock} onClick={add} className="grid h-12 w-12 shrink-0 place-items-center rounded bg-primary text-primary-foreground disabled:opacity-40"><Plus size={22}/></button></div>:<button type="button" disabled={data.stock<=0} onClick={()=>{if(add())toast.success("Added to cart");}} className="min-h-12 w-full rounded bg-primary px-2 text-base font-bold text-primary-foreground disabled:opacity-50">{data.stock<=0?"Out Of Stock":"Add To Cart"}</button>}</div></div>
      </div>
    </div>
  );
}


function DeliveryInformation({sellerId}:{sellerId:string|null}){
  const [region,setRegion]=useState("");
  const sellerQuery=useSellerDelivery(sellerId?[sellerId]:[]);
  const zoneQuery=useDeliveryZones();
  const seller=sellerQuery.data?.find(s=>s.user_id===sellerId);
  const regions=DELIVERY_ZONES.flatMap(z=>z.regions);
  const ready=!!region&&!!seller&&zoneQuery.isSuccess&&!sellerQuery.isError;
  const zones=zoneQuery.data??DELIVERY_ZONES;
  const regional=seller&&region?resolveRegionalDelivery(seller.regional_rates,seller.user_id,region):null;
  return <section className="reference-delivery divide-y divide-border bg-card lg:rounded-lg lg:border lg:border-border">
    <h2 className="px-4 py-4 text-lg font-semibold">Delivery and Returns Info</h2>
    <div className="space-y-3 p-4">
      <label htmlFor="product-delivery-region" className="block text-base font-semibold">Choose Location</label>
      <select id="product-delivery-region" value={region} onChange={e=>setRegion(e.target.value)} className="min-h-12 w-full rounded-md border border-border bg-background px-3 text-base"><option value="">Select region</option>{regions.map(r=><option key={r} value={r}>{r}</option>)}</select>
      <div className="flex items-start gap-3 py-2"><Truck size={22} className="mt-1 shrink-0 text-primary"/><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><h3 className="text-base font-semibold">Door delivery</h3><Link to="/shipping" className="text-sm font-semibold text-primary">Details</Link></div><p className="mt-1 text-sm">{!ready?"Select your region to estimate the fee.":regional?.mode==="unavailable"?"Delivery unavailable in this region":regional?.mode==="configured"?formatGHC(regional.rate.delivery_fee)+" delivery fee":formatGHC(doorDeliveryFee(region,[seller.door_delivery_fee],zones))+" estimated delivery fee"}</p>{ready&&regional?.mode==="configured"&&<p className="mt-1 text-sm font-semibold text-success-ink">Estimated delivery: {formatDeliveryDate(regional.rate.delivery_days)}</p>}{ready&&regional?.mode==="legacy"&&<p className="mt-1 text-sm text-muted-foreground">Delivery date not yet set by seller.</p>}<p className="mt-1 text-sm text-muted-foreground">Final availability and charges confirmed at checkout.</p></div></div>
      {seller?.pickup_enabled&&seller.pickup_station&&<div className="flex items-start gap-3 border-t border-border pt-3"><MapPin size={22} className="mt-1 shrink-0 text-primary"/><div className="min-w-0 flex-1"><h3 className="text-base font-semibold">Seller shop pickup</h3><p className="mt-1 break-words text-sm">{seller.pickup_station}</p>{seller.pickup_region&&<p className="text-sm text-muted-foreground">{seller.pickup_region}</p>}<p className="mt-1 text-sm">Pickup fee: {formatGHC(seller.pickup_fee)}</p></div></div>}
      {(sellerQuery.isError||zoneQuery.isError)&&<p role="status" className="text-sm text-muted-foreground">Delivery estimate unavailable. Check at checkout.</p>}
    </div>
    <div className="flex items-start gap-3 p-4"><Shield size={22} className="mt-1 shrink-0 text-primary"/><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><h3 className="text-base font-semibold">Return policy</h3><Link to="/returns" className="text-sm font-semibold text-primary">Details</Link></div><p className="mt-1 text-sm text-muted-foreground">Check eligibility and return conditions before ordering.</p></div></div>
  </section>;
}

function SellerCard({ sellerId, productId }: { sellerId: string | null; productId?: string }) {
  const { data: seller } = useSellerBadge(sellerId);
  const {data:rating,isError:ratingError,isPending:ratingPending}=useSellerRating(sellerId);
  const {data:storeItems=[]}=useStoreProducts(sellerId??undefined);
  const more=storeItems.filter(p=>p.id!==productId&&p.productType!=="food").slice(0,4);
  if (!seller) return null;
  return (
    <div className="reference-seller bg-card p-4 lg:rounded-lg lg:border lg:border-border">
      <p className="text-lg font-semibold text-foreground">
        Seller information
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
                className="truncate text-base font-bold text-foreground hover:text-primary"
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
      {sellerId && <div className="mt-4"><SellerFollow sellerId={sellerId}/></div>}
      <div className="mt-4 border-t border-border pt-3"><h3 className="text-base font-semibold">Seller Performance</h3><p className="mt-2 text-sm text-muted-foreground">{ratingPending?"Loading rating…":ratingError?"Rating unavailable":rating?`${rating.avg.toFixed(1)}/5 · ${rating.count} customer reviews`:"No seller reviews yet"}</p></div>
      {more.length>0&&<div className="reference-seller-products mt-3 grid grid-cols-2 gap-px border border-border bg-border">{more.map(p=><Link key={p.id} to="/products/$id" params={{id:p.id}} className="relative min-w-0 bg-card p-2 text-center"><div className="aspect-square overflow-hidden">{p.image?<img src={p.image} alt={p.name} loading="lazy" className="h-full w-full object-contain"/>:<span className="grid h-full place-items-center text-xs text-muted-foreground">Photo unavailable</span>}</div>{p.oldPrice!=null&&p.oldPrice>p.price&&<span className="reference-shopping-discount absolute right-2 top-2">-{Math.round((p.oldPrice-p.price)/p.oldPrice*100)}%</span>}<p className="mt-1 truncate text-sm">{p.name}</p><p className="mt-1 text-lg font-medium">{formatGHC(p.price)}</p></Link>)}</div>}
      {sellerId && (
        <div className="reference-seller-chat mt-3">
          <p className="mb-2 text-center text-base">Any questions about this product?</p><MessageSellerButton sellerId={sellerId} productId={productId} label="Chat Now" className="mx-auto flex min-h-11 items-center justify-center gap-2 text-base font-bold text-primary disabled:opacity-50" />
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
  return <section ref={ref} className="reference-related mx-auto mt-2 max-w-6xl bg-card p-3 lg:mt-5 lg:rounded-lg lg:border lg:border-border">
    <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-bold">More in {category}</h2><Link to="/categories" search={{c:category}} className="inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-semibold text-primary">See all <ChevronRight size={16}/></Link></div>
    {!enabled||isPending?<div aria-hidden="true" className="h-36 rounded bg-muted"/>:isError&&!related.length?<button type="button" onClick={()=>void refetch()} className="min-h-11 text-sm font-semibold text-primary">Retry products</button>:<div className="flex snap-x gap-2 overflow-x-auto pb-2 scrollbar-none">{related.map(p=><div key={p.id} className="w-[calc(50%_-_4px)] min-w-[136px] max-w-[210px] shrink-0 snap-start"><ProductCard product={p}/></div>)}</div>}
  </section>;
}

