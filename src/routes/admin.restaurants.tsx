import { createFileRoute } from "@tanstack/react-router";
import { ChefHat } from "lucide-react";
import { RestaurantPlanAdmin } from "@/components/RestaurantSubscriptionPlans";

export const Route = createFileRoute("/admin/restaurants")({
 component: RestaurantAdmin,
 head: () => ({meta:[{title:"Restaurant subscriptions – Kivora Control"},{name:"robots",content:"noindex"}]}),
});
function RestaurantAdmin(){
 return <main className="space-y-4">
  <header className="flex items-center gap-3"><ChefHat className="text-primary" size={28}/><div><h1 className="text-2xl font-bold">Restaurant subscriptions</h1><p className="text-sm text-muted-foreground">Assign restaurant access and manage separate plans.</p></div></header>
  <RestaurantPlanAdmin/>
 </main>;
}
