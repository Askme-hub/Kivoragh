import { useSiteContent, telHref } from "@/lib/site-content";
import { ClientOnly, createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { Minus, Plus, Trash2, Truck, ShoppingBag, ChevronRight, Phone, ShoppingCart, ArrowLeft, Store, Heart, ImageOff, Loader2 } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { useShop, type Product } from "@/lib/store";
import { useProducts } from "@/lib/products";
import { useSellerBadge } from "@/lib/stores";
import { ProductCard } from "@/components/ProductCard";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useState } from "react";

export const Route = createFileRoute("/cart")({
  component: () => <ClientOnly fallback={<PageHeader title="Cart" />}><Cart /></ClientOnly>,
  head: () => ({
    meta: [
      { title: "Your Cart – Kivora Ghana" },
      { name: "description", content: "Review the items in your Kivora Ghana cart and check out securely." },
      { property: "og:title", content: "Your Cart – Kivora Ghana" },
      { property: "og:description", content: "Review the items in your Kivora Ghana cart and check out securely." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
});


const money = (value: number) => `GH₵ ${Number(value).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
type CartItem = { product: Product; qty: number };

function SellerHeading({ sellerId }: { sellerId?: string }) {
  const { data: seller } = useSellerBadge(sellerId);
  return (
    <div className="flex min-w-0 items-center gap-2 border-b border-border bg-muted/30 px-3 py-3 sm:px-4">
      <Store size={17} className="shrink-0 text-primary"/>
      {seller?.slug ? <Link to="/shop/$slug" params={{ slug: seller.slug }} className="flex min-h-9 min-w-0 flex-1 items-center gap-1 text-sm font-semibold hover:text-primary"><span className="min-w-0 break-words">{seller.shop_name}</span><ChevronRight size={15} className="shrink-0"/></Link> : <span className="min-w-0 flex-1 break-words text-sm font-semibold">{seller?.shop_name || (sellerId ? "Marketplace seller" : "Other items")}</span>}
    </div>
  );
}

function Cart() {
  const site = useSiteContent();
  const router = useRouter();
  const cart = useShop(s => s.cart);
  const updateQty = useShop(s => s.updateQty);
  const removeFromCart = useShop(s => s.removeFromCart);
  const wishlist = useShop(s => s.wishlist);
  const addToCart = useShop(s => s.addToCart);
  const toggleWishlist = useShop(s => s.toggleWishlist);
  const total = useShop(s => s.cartTotal());
  const { data: products = [], isLoading: loadingProducts } = useProducts();
  const [going, setGoing] = useState(false);
  const itemCount = cart.reduce((a, c) => a + c.qty, 0);
  const inCart = new Set(cart.map(c => c.product.id));
  const saved = wishlist.filter(p => !inCart.has(p.id));
  const suggestions = products.filter(p => !inCart.has(p.id) && (p.stock ?? 0) > 0).slice(0, 6);
  const groups = new Map<string | undefined, CartItem[]>();
  for (const item of cart) {
    const key = item.product.sellerId;
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  const unavailable = cart.some(({product, qty}) => product.stock != null && qty > product.stock);
  const checkout = async () => {
    if (!cart.length || going || unavailable) return;
    setGoing(true);
    try {
      const { data, error } = await supabase.auth.getUser();
      if (error && !data.user && error.name !== "AuthSessionMissingError") throw error;
      if (!data.user) {
        toast.info("Log in to complete your order");
        await router.navigate({ to: "/login" });
        return;
      }
      await router.navigate({ to: "/checkout" });
    } catch {
      toast.error("Unable to open checkout. Check your connection and try again.");
    } finally {
      setGoing(false);
    }
  };
  const save = (product: Product) => {
    if (!useShop.getState().wishlist.some(p => p.id === product.id)) toggleWishlist(product);
    removeFromCart(product.id);
    toast.success("Saved for later");
  };
  const checkoutButton = (mobile = false) => (
    <button type="button" onClick={checkout} disabled={going || unavailable} className={`flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-xl bg-primary px-3 text-sm font-bold text-primary-foreground hover:brightness-95 disabled:opacity-50 ${mobile ? "flex-1" : "w-full"}`}>
      {going ? <><Loader2 size={17} className="animate-spin"/> Loading…</> : <>Continue to checkout <ChevronRight size={16} className="shrink-0"/></>}
    </button>
  );

  return (
    <div className={`mx-auto w-full min-w-0 max-w-6xl px-3 pt-4 sm:px-6 sm:pt-6 ${cart.length ? "pb-[calc(180px+env(safe-area-inset-bottom))] md:pb-8" : "pb-[calc(88px+env(safe-area-inset-bottom))] md:pb-8"}`}>
      <div className="mb-4 flex items-center gap-3">
        <button type="button" aria-label="Go back" onClick={() => { if (router.history.canGoBack()) router.history.back(); else void router.navigate({ to: "/" }); }} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-border bg-card hover:bg-muted"><ArrowLeft size={21}/></button>
        <div className="min-w-0 flex-1"><h1 className="font-display text-xl min-[360px]:text-2xl font-bold tracking-tight sm:text-3xl">Shopping cart</h1><p className="text-xs text-muted-foreground">{itemCount} item{itemCount === 1 ? "" : "s"}</p></div>
        <Link to="/categories" className="inline-flex min-h-11 items-center text-right text-xs font-semibold text-primary">Keep shopping</Link>
      </div>
      {cart.length === 0 ? (
        <div className="rounded-3xl border border-border bg-card px-4 py-12 text-center">
          <div className="mx-auto grid h-20 w-20 place-items-center rounded-3xl bg-primary-soft text-primary"><ShoppingBag size={34}/></div>
          <h2 className="mt-4 text-xl font-bold">Your cart is empty</h2>
          <p className="mx-auto mt-2 max-w-xs text-sm text-muted-foreground">Find something you love and add it to your cart.</p>
          <Link to="/categories" className="mt-5 inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 text-sm font-bold text-primary-foreground">Start shopping</Link>
        </div>
      ) : (
        <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,1fr)_minmax(250px,320px)] md:items-start">
          <div className="min-w-0 space-y-3">
            <Link to="/shipping" className="flex min-w-0 items-center gap-2 rounded-2xl border border-border bg-card p-3 text-sm">
              <Truck size={21} className="shrink-0 text-primary"/><span className="min-w-0 flex-1">Delivery fees are calculated at checkout.</span><ChevronRight size={16} className="shrink-0 text-muted-foreground"/>
            </Link>
            {Array.from(groups.entries()).map(([sellerId, items]) => (
              <section key={sellerId ?? "unknown-seller"} className="min-w-0 overflow-hidden rounded-2xl border border-border bg-card">
                <SellerHeading sellerId={sellerId}/>
                <div className="divide-y divide-border">
                  {items.map(({product, qty}) => {
                    const atMax = product.stock != null && qty >= product.stock;
                    return (
                      <article key={product.id} className="min-w-0 p-3 sm:p-4">
                        <div className="flex min-w-0 items-start gap-3">
                          <Link to="/products/$id" params={{id:product.id}} className="grid h-[76px] w-[76px] shrink-0 place-items-center overflow-hidden rounded-xl bg-product-backdrop sm:h-24 sm:w-24">
                            {product.image ? <img src={product.image} alt={product.name} loading="lazy" decoding="async" className="h-full w-full object-contain p-1"/> : <ImageOff size={22} className="text-muted-foreground"/>}
                          </Link>
                          <div className="min-w-0 flex-1">
                            <Link to="/products/$id" params={{id:product.id}} className="line-clamp-2 break-words text-sm font-semibold leading-snug hover:text-primary sm:text-base">{product.name}</Link>
                            <p className="mt-1 text-sm font-bold">{money(product.price)} <span className="text-xs font-normal text-muted-foreground">each</span></p>
                            {product.oldPrice != null && product.oldPrice > product.price && <p className="text-xs text-muted-foreground line-through">{money(product.oldPrice)}</p>}
                            {product.stock != null && <p className={`mt-1 text-xs font-medium ${product.stock < qty ? "text-destructive" : product.stock <= 5 ? "text-warning-ink" : "text-success-ink"}`}>{product.stock <= 0 ? "Out of stock" : qty > product.stock ? `Only ${product.stock} available — reduce quantity` : product.stock <= 5 ? `Only ${product.stock} left` : "In stock"}</p>}
                          </div>
                          <button type="button" onClick={() => { removeFromCart(product.id); toast.success("Item removed"); }} aria-label={`Remove ${product.name}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><Trash2 size={18}/></button>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="inline-flex items-center rounded-xl border border-border bg-background">
                            <button type="button" onClick={() => updateQty(product.id, qty - 1)} aria-label={`Decrease quantity of ${product.name}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-l-xl hover:bg-muted"><Minus size={17}/></button>
                            <span className="min-w-8 px-1 text-center text-sm font-bold" aria-live="polite">{qty}</span>
                            <button type="button" disabled={atMax} onClick={() => { if (!updateQty(product.id, qty + 1)) toast.error("Not enough stock available"); }} aria-label={`Increase quantity of ${product.name}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-r-xl hover:bg-muted disabled:opacity-35"><Plus size={17}/></button>
                          </div>
                          <div className="min-w-0 text-right"><p className="text-[11px] text-muted-foreground">Item total</p><p className="break-words text-sm font-bold sm:text-base">{money(product.price * qty)}</p></div>
                        </div>
                        <button type="button" onClick={() => save(product)} className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-primary"><Heart size={15}/> Save for later</button>
                      </article>
                    );
                  })}
                </div>
                <div className="flex flex-wrap justify-between gap-2 border-t border-border px-3 py-3 text-xs font-semibold text-muted-foreground sm:px-4"><span>Seller subtotal</span><span className="text-foreground">{money(items.reduce((sum, item) => sum + item.product.price * item.qty, 0))}</span></div>
              </section>
            ))}
          </div>
          <aside className="min-w-0 rounded-2xl border border-border bg-card p-4">
            <h2 className="text-lg font-bold">Order summary</h2>
            <div className="mt-4 space-y-3 text-sm">
              <div className="flex flex-wrap justify-between gap-2"><span className="text-muted-foreground">Items ({itemCount})</span><span className="font-semibold">{money(total)}</span></div>
              <div className="flex flex-wrap justify-between gap-2"><span className="text-muted-foreground">Delivery</span><span className="text-xs font-medium">At checkout</span></div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3"><span className="font-semibold">Subtotal</span><span className="text-xl font-bold">{money(total)}</span></div>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Final amount includes any applicable delivery fees and discounts at checkout.</p>
            {unavailable && <p role="alert" className="mt-3 text-sm font-medium text-destructive">Adjust quantities for unavailable items before checkout.</p>}
            <div className="mt-4 hidden md:block">{checkoutButton()}</div>
            {site.phone_primary && <a href={telHref(site.phone_primary)} className="mt-2 flex min-h-11 items-center justify-center gap-2 text-sm font-medium text-muted-foreground hover:text-primary"><Phone size={16}/> Need help ordering?</a>}
          </aside>
        </div>
      )}

      {saved.length > 0 && <section className="mt-6 min-w-0">
        <div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-lg font-bold">Saved for later</h2><Link to="/wishlist" className="inline-flex min-h-11 items-center text-xs font-semibold text-primary">See wishlist</Link></div>
        <div className="flex min-w-0 gap-2 overflow-x-auto pb-2 scrollbar-none">
          {saved.map(item => {
            const product = products.find(p => p.id === item.id);
            const available = !!product && (product.stock ?? 0) > 0;
            return <article key={item.id} className="flex w-40 shrink-0 flex-col rounded-2xl border border-border bg-card p-2">
              <Link to="/products/$id" params={{id:item.id}}><div className="grid aspect-square place-items-center rounded-xl bg-product-backdrop">{item.image ? <img src={item.image} alt={item.name} loading="lazy" className="h-full w-full object-contain p-2"/> : <ImageOff size={22}/>}</div><p className="mt-2 line-clamp-2 min-h-10 break-words text-sm font-medium">{item.name}</p></Link>
              <p className="my-2 text-sm font-bold">{money(product?.price ?? item.price)}</p>
              <button type="button" disabled={!available} onClick={() => { if (!product) return; if (addToCart(product)) { if (useShop.getState().wishlist.some(p => p.id === item.id)) toggleWishlist(item); toast.success("Moved to cart"); } else toast.error("Not enough stock"); }} className="mt-auto flex min-h-11 items-center justify-center gap-1 rounded-xl border border-border px-1 text-xs font-semibold hover:border-primary disabled:opacity-50"><ShoppingCart size={14}/>{loadingProducts ? "Checking…" : available ? "Move to cart" : "Unavailable"}</button>
            </article>;
          })}
        </div>
      </section>}
      {suggestions.length > 0 && <section className="mt-6 min-w-0"><h2 className="mb-3 text-lg font-bold">You may also like</h2><div className="flex min-w-0 gap-2 overflow-x-auto pb-2 scrollbar-none">{suggestions.map(p => <div key={p.id} className="w-[150px] shrink-0 sm:w-[190px]"><ProductCard product={p}/></div>)}</div></section>}

      {cart.length > 0 && <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-40 border-t border-border bg-card/95 px-3 py-3 backdrop-blur md:hidden">
        <div className="mx-auto flex max-w-xl flex-col gap-2">
          <div className="flex flex-wrap items-baseline justify-between gap-1"><span className="text-xs text-muted-foreground">Subtotal · {itemCount} items</span><span className="text-lg font-bold">{money(total)}</span></div>
          {checkoutButton(true)}
        </div>
      </div>}
    </div>
  );
}
