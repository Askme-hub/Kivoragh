import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import {ArrowLeft} from "lucide-react";
import { ProductForm } from "@/components/ProductForm";

export const Route = createFileRoute("/seller/products/new")({
  component: NewProduct,
  head: () => ({
    meta: [
      { title: "Add a product — Kivora Seller Hub" },
      { name: "description", content: "List a new product on Kivora in a few quick steps." },
    ],
  }),
});

function NewProduct() {
  const router = useRouter();
  return (
    <main className="dashboard-canvas mx-auto w-full min-w-0 max-w-7xl space-y-3 px-3 py-4 sm:px-5 lg:px-6">
      <Link to="/seller/products" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary"><ArrowLeft size={16}/> Back to inventory</Link>
      <h2 className="text-xl font-extrabold md:text-2xl">Add a product</h2>
      <p className="mb-4 mt-1 text-sm text-muted-foreground">
        Add photos, describe your product, set your price and stock, then submit for review.
      </p>
      <ProductForm onSaved={() => router.navigate({ to: "/seller/products" })} />
    </main>
  );
}
