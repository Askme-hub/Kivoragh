import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {useAuth} from "@/hooks/use-auth";
import {ArrowLeft} from "lucide-react";
import {Button} from "@/components/ui/button";
import { ProductForm } from "@/components/ProductForm";

export const Route = createFileRoute("/seller/products/$id")({
  component: EditProduct,
  head: () => ({
    meta: [
      { title: "Edit product — Kivora Seller Hub" },
      { name: "description", content: "Update your product details, price and stock on Kivora." },
    ],
  }),
});

function EditProduct() {
  const { id } = Route.useParams();
  const router = useRouter();
  const {user,loading}=useAuth();

  const { data, isLoading, error,refetch } = useQuery({
    queryKey: ["seller-product", user?.id,id],
    enabled:!!user,
    queryFn: async () => {
      const { data, error } = await supabase.from("products").select("*").eq("id", id).eq("seller_id",user!.id).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  if (loading||isLoading) return <div className="space-y-3 p-4" aria-label="Loading product"><div className="h-12 animate-pulse rounded-xl bg-muted"/><div className="h-64 animate-pulse rounded-xl bg-muted"/><div className="h-48 animate-pulse rounded-xl bg-muted"/></div>;
  if (error)
    return <div role="alert" className="space-y-3 p-6"><p>Could not load this product.</p><Button variant="outline" onClick={()=>refetch()}>Retry</Button></div>;
  if (!data)
    return (
      <div className="p-8 text-center">
        <p className="text-sm">Product not found, or you don’t have access to it.</p>
        <Link to="/seller/products" className="mt-3 inline-block font-semibold text-primary">
          Back to my products
        </Link>
      </div>
    );

  return (
    <main className="dashboard-canvas mx-auto w-full min-w-0 max-w-7xl space-y-3 px-3 py-4 sm:px-5 lg:px-6">
      <Link to="/seller/products" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary"><ArrowLeft size={16}/> Back to inventory</Link>
      <h1 className="text-2xl font-bold">Edit product</h1><p className="break-words text-sm text-muted-foreground">{data.name} · {data.approval_status}</p>
      <ProductForm key={id} initial={data} onSaved={() => router.navigate({ to: "/seller/products" })} />
    </main>
  );
}
