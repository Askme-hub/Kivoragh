import { useWishlist } from "@/lib/wishlist/provider";
import { useAuth } from "@/hooks/use-auth";
import { memo, useState } from "react";
import { type Product, useShop } from "@/lib/store";
import { Heart, Star, Minus, Plus } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { useProductRating } from "@/lib/reviews";

function ProductPhoto({ src, name, eager }: { src: string; name: string; eager: boolean }) {
  const [failed, setFailed] = useState(false);
  return src && !failed ? (
    <img
      src={src}
      alt={name}
      width={320}
      height={320}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      onError={() => setFailed(true)}
      className="h-full w-full object-contain"
    />
  ) : (
    <span className="grid h-full place-items-center px-2 text-center text-xs text-muted-foreground">
      Photo unavailable
    </span>
  );
}

/** Shared image-first storefront card with cached ratings and real stock-aware cart actions. */
export const ProductCard = memo(function ProductCard({
  product,
  eager = false,
}: {
  product: Product;
  eager?: boolean;
  home?: boolean;
}) {
  const displayPrice = (value: number) => `GH₵ ${value.toLocaleString("en-GH", { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 }).replace(/,/g, " ")}`;
  const { user } = useAuth();
  const own = !!user && product.sellerId === user.id;
  const qty = useShop((s) => s.cart.find((c) => c.product.id === product.id)?.qty ?? 0);
  const wishlist = useWishlist();
  const wished = wishlist.items.some((p) => p.id === product.id);
  const addToCart = useShop((s) => s.addToCart);
  const updateQty = useShop((s) => s.updateQty);
  const stock = product.stock ?? 0;
  const { data: rating } = useProductRating(stock > 0 ? product.id : undefined);
  const old =
    product.oldPrice != null &&
    Number.isFinite(product.oldPrice) &&
    product.oldPrice > product.price
      ? product.oldPrice
      : undefined;
  const discount = old ? Math.round(((old - product.price) * 100) / old) : 0;
  const add = () => {
    if (own) {
      toast.info("You cannot purchase products from your own shop.");
      return;
    }
    const current = useShop.getState().cart.find((c) => c.product.id === product.id)?.qty ?? 0;
    if (current >= stock) return;
    if (addToCart(product)) {
      if (current === 0) toast.success("Added to cart");
    } else toast.error("Not enough stock");
  };
  // Defensive fallback for any legacy caller supplying an unavailable item.
  if (!Number.isFinite(stock) || stock <= 0) return null;
  return (
    <article className="product-card group flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-border/70 bg-card text-card-foreground">
      <div className="relative">
        <Link
          to="/products/$id"
          params={{ id: product.id }}
          className="product-card-image block aspect-[0.94] overflow-hidden bg-product-backdrop sm:aspect-square"
          aria-label={"View " + product.name}
        >
          <ProductPhoto key={product.image} src={product.image} name={product.name} eager={eager} />
        </Link>
        <button
          type="button"
          aria-pressed={wished}
          aria-label={
            (wished ? "Remove " : "Save ") +
            product.name +
            (wished ? " from wishlist" : " to wishlist")
          }
          disabled={!wishlist.ready || wishlist.busy}
          onClick={async () => {
            if(await wishlist.setSaved(product,!wished))toast.success(wished ? "Removed from wishlist" : "Saved to wishlist");
            else toast.error("Could not confirm wishlist change. Please try again.");
          }}
          className={
            "product-card-wishlist absolute left-2 top-2 grid h-10 w-10 place-items-center rounded-full border bg-card/95 backdrop-blur-sm transition-transform hover:scale-105 " +
            (wished ? "text-flash" : "text-foreground")
          }
        >
          <Heart size={18} fill={wished ? "currentColor" : "none"} />
        </button>
        {stock > 0 && qty === 0 && !own && (
          <button
            type="button"
            data-add-cart
            aria-label={"Add " + product.name + " to cart"}
            onClick={add}
            className="product-card-add absolute right-2 top-2 grid h-11 w-11 place-items-center rounded-full bg-[#303030] text-white shadow-lg transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Plus size={23} />
          </button>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 px-3 pb-3 pt-3">
        <Link
          to="/products/$id"
          params={{ id: product.id }}
          className="line-clamp-2 min-h-10 break-words text-sm leading-5 transition-colors group-hover:text-primary"
        >
          {product.name}
        </Link>
        <p className="break-words text-lg font-extrabold leading-snug tabular-nums sm:text-xl">
          {displayPrice(product.price)}
        </p>
        {old !== undefined && (
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span className="text-xs text-muted-foreground line-through">{displayPrice(old)}</span>
            {discount > 0 && (
              <span className="rounded-md bg-success-soft px-1.5 py-0.5 text-xs font-extrabold text-success-ink">
                -{discount}%
              </span>
            )}
          </div>
        )}
        {rating && rating.count > 0 && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <Star size={14} className="shrink-0 text-warning" fill="currentColor" />
            <span className="font-semibold text-foreground">{rating.avg.toFixed(1)}</span>
            <span>({rating.count})</span>
          </div>
        )}
        <div className="mt-auto pt-1">
          {stock <= 5 ? (
            <p className="text-xs font-medium text-warning-ink">Only {stock} left</p>
          ) : null}
          {own && <p className="text-xs font-semibold text-muted-foreground">Your shop</p>}
          {qty > 0 && (
            <div className="flex items-center justify-between gap-1 rounded-full bg-muted p-1">
              <button
                type="button"
                aria-label={"Decrease " + product.name + " quantity"}
                onClick={() =>
                  updateQty(
                    product.id,
                    (useShop.getState().cart.find((c) => c.product.id === product.id)?.qty ?? 1) -
                      1,
                  )
                }
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-card transition-colors hover:bg-primary-soft"
              >
                <Minus size={16} />
              </button>
              <span className="text-sm font-bold" aria-live="polite">
                {qty}
              </span>
              <button
                type="button"
                aria-label={"Increase " + product.name + " quantity"}
                onClick={add}
                disabled={own || qty >= stock}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-opacity disabled:opacity-40"
              >
                <Plus size={16} />
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
});

