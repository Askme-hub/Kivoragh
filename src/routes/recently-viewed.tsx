import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { ProductCard } from "@/components/ProductCard";
import { toPricedProduct, PRICED_PRODUCT_FIELDS } from "@/lib/products";
import { PRICE_REFRESH_MS } from "@/lib/pricing";
import { clearRecentlyViewed, getRecentlyViewed } from "@/lib/recently-viewed";

export const Route = createFileRoute("/recently-viewed")({
  component: RecentlyViewed,
  head: () => ({
    meta: [
      { title: "Recently Viewed – Kivora Ghana" },
      { name: "description", content: "Products you looked at recently on Kivora Ghana." },
      { property: "og:title", content: "Recently Viewed – Kivora Ghana" },
      { property: "og:description", content: "Products you looked at recently on Kivora Ghana." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
});

function RecentlyViewed() {
  const [ids, setIds] = useState<string[] | null>(null);
  useEffect(() => setIds(getRecentlyViewed()), []);
  const { data = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["products","recently-viewed",ids,"available"],
    refetchInterval: PRICE_REFRESH_MS,
    enabled: !!ids && ids.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("storefront_product_prices").select(PRICED_PRODUCT_FIELDS).not("price","is",null).in("id", ids!).eq("approval_status", "approved").gt("stock",0);
      if (error) throw error;
      const map = new Map((data??[]).map((p) => [p.id, toPricedProduct(p)] as const));
      return ids!.map((id) => map.get(id)).filter(Boolean) as ReturnType<typeof toPricedProduct>[];
    },
  });

  return (
    <div className="reference-account-screen mx-auto max-w-5xl pb-10">
      <PageHeader title="Recently Viewed" />
      <div className="max-w-5xl mx-auto p-3">
        {ids && ids.length > 0 && (
          <div className="mb-3 flex justify-end">
            <button onClick={() => { clearRecentlyViewed(); setIds([]); }} className="min-h-11 px-2 text-sm font-medium text-primary">Clear history</button>
          </div>
        )}
        {ids && ids.length === 0 && (
          <div className="py-16 text-center">
            <p className="text-sm text-muted-foreground">Products you open will show up here.</p>
            <Link to="/" className="mt-4 inline-flex min-h-12 items-center justify-center rounded-md bg-primary px-6 py-3 font-medium text-primary-foreground">Start shopping</Link>
          </div>
        )}
        {isLoading && ids && ids.length > 0 && <div role="status" aria-label="Loading recently viewed products" className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">{Array.from({length:4},(_,i)=><div key={i} className="h-56 animate-pulse rounded-lg bg-card"/> )}</div>}
        {ids&&ids.length>0&&!isLoading&&isError&&<button type="button" onClick={()=>void refetch()} className="min-h-11 text-sm font-semibold text-primary">Could not load history. Retry</button>}
        {ids&&ids.length>0&&!isLoading&&!isError&&!data.length&&<p className="py-8 text-sm text-muted-foreground">None of your recently viewed products are available right now.</p>}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
          {data.map((p) => <ProductCard key={p.id} product={p} />)}
        </div>
      </div>
    </div>
  );
}
