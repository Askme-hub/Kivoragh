import { ProductCard } from "@/components/ProductCard";
import type { Product } from "@/lib/store";

/** Homepage presentation only; all shopping behavior stays in the shared card. */
export function HomeProductCard({ product, eager = false }: { product: Product; eager?: boolean }) {
  return <ProductCard product={product} eager={eager} home />;
}
