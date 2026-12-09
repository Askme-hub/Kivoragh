import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const Id = z.string().uuid();
const Money = z.number().finite().positive().max(1000000000).refine(n => Math.abs(n * 100 - Math.round(n * 100)) < 0.00001, "Use exact pesewa amounts");
const Price = z.number().finite().nonnegative().max(1000000000).refine(n => Math.abs(n * 100 - Math.round(n * 100)) < 0.00001);
const Phone = z.string().trim().min(9).max(20).regex(/^[0-9+\-\s()]+$/);
const Name = z.string().trim().min(2).max(100);
const Qty = z.number().int().min(1).max(99);

// Live SQL migrations are ahead of generated Supabase types. Keep the
// temporary RPC type boundary here; identity always comes from middleware.
// The SQL functions independently enforce feature flags, pricing and ownership.
async function trustedRpc(name: string, args: Record<string, unknown>) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await (supabaseAdmin as any).rpc(name, args);
  if (error) {
    console.error("Grouped checkout RPC failed", { name, code: error.code });
    throw new Error("Grouped checkout could not be prepared. Review your cart or contact support.");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Unexpected checkout response.");
  return data as Record<string, string | number | boolean | null>;
}

export const prepareGroupedDoorCod = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({
    request_key: Id,
    items: z.array(z.object({ product_id: Id, qty: Qty })).min(2).max(100),
    delivery: z.object({
      name: Name, phone: Phone, region: z.string().trim().min(2).max(80),
      city: z.string().trim().min(2).max(80),
      address: z.string().trim().min(5).max(500),
      notes: z.string().trim().max(500).optional(),
      latitude: z.number().finite().min(-90).max(90).nullable().optional(),
      longitude: z.number().finite().min(-180).max(180).nullable().optional(),
    }),
    expected_total: Money,
  }).parse(input))
  .handler(async ({ data, context }) => {
    // Additional application release gate; do not enable until SQL tests pass.
    if (process.env.KIVORA_GROUPED_CHECKOUT_ENABLED !== "true") throw new Error("Grouped checkout is not available yet.");
    return trustedRpc("create_grouped_door_cod_checkout", {
      _customer_id: context.userId, _request_key: data.request_key,
      _items: data.items, _delivery: data.delivery, _expected_total: data.expected_total,
    });
  });

export const prepareGroupedPickup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({
    request_key: Id,
    quotes: z.array(z.object({
      quote_id: Id, expected_total: Money,
      items: z.array(z.object({ product_id: Id, qty: Qty, price: Price })).min(1).max(30),
    })).min(2).max(30),
    delivery_name: Name, delivery_phone: Phone, expected_total: Money,
  }).parse(input))
  .handler(async ({ data, context }) => {
    if (process.env.KIVORA_GROUPED_CHECKOUT_ENABLED !== "true") throw new Error("Grouped checkout is not available yet.");
    // No provider submission here. The payment lifecycle is a separate release.
    if (process.env.KIVORA_GROUPED_PAYMENT_ENABLED !== "true") throw new Error("Grouped prepaid checkout is not available yet.");
    return trustedRpc("create_grouped_pickup_checkout", {
      _customer_id: context.userId, _request_key: data.request_key,
      _quotes: data.quotes, _delivery_name: data.delivery_name,
      _delivery_phone: data.delivery_phone, _expected_total: data.expected_total,
    });
  });

export const getGroupedPaymentWorkspace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({ group_id: Id }).parse(input))
  .handler(async ({ data, context }) => {
    // User-scoped RPC: auth.uid() is enforced by the database.
    const { data: result, error } = await (context.supabase as any)
      .rpc("my_checkout_group_payment", { _group_id: data.group_id });
    if (error || !result) throw new Error("Checkout unavailable.");
    return result as Record<string, string | number | boolean | null>;
  });

export const reviewGroupedPickupQuotes=createServerFn({method:"POST"})
 .middleware([requireSupabaseAuth])
 .inputValidator(input=>z.object({location:z.object({addressId:Id,region:z.string().trim().min(1).max(80),town:z.string().trim().min(1).max(100)}),shops:z.array(z.object({seller_id:Id,quote_id:Id,items:z.array(z.object({product_id:Id,qty:Qty})).min(1).max(30)})).min(2).max(30)}).parse(input))
 .handler(async({context,data})=>{
 const shops=data.shops;
 if(new Set(shops.map(s=>s.seller_id)).size!==shops.length||new Set(shops.map(s=>s.quote_id)).size!==shops.length)throw Error("Choose one distinct quotation per seller.");
 const signature=(items:{product_id:string;qty:number}[])=>JSON.stringify(items.map(i=>[i.product_id,i.qty]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
 const allIds=shops.flatMap(s=>s.items.map(i=>i.product_id));
 if(new Set(allIds).size!==allIds.length)throw Error("Duplicate cart item.");
 const {data:products,error}=await context.supabase.from("products").select("id,seller_id").in("id",allIds);
 if(error||!products||products.length!==allIds.length||shops.some(s=>s.items.some(i=>!products.some(p=>p.id===i.product_id&&p.seller_id===s.seller_id))))throw Error("Cart seller verification failed.");
 const Review=z.object({enabled:z.boolean(),already_prepared:z.literal(false),quote_id:Id,station_name:z.string(),station_code:z.string(),station_address:z.string(),station_region:z.string(),station_town:z.string(),product_subtotal:Price,handling_fee:Price,transport_fee:Price,total:Money,quote_expires_at:z.string(),items:z.array(z.object({product_id:Id,name:z.string(),qty:Qty,price:Price})).min(1).max(30)});
 const reviews=await Promise.all(shops.map(async s=>{
 const r=await(context.supabase as any).rpc("pickup_review_quote_checkout",{_quote_id:s.quote_id});
 if(r.error||!r.data||r.data.already_prepared===true)throw Error("Quotation unavailable, already ordered or expired.");
 const v=Review.parse(r.data);
 const eligible=await(context.supabase as any).rpc("pickup_quote_location_eligible",{_quote_id:s.quote_id,_address_id:data.location.addressId});
 if(eligible.error||eligible.data!==true)throw Error("Pickup station does not match the selected delivery location.");
 if(v.quote_id!==s.quote_id||signature(v.items)!==signature(s.items)||!Number.isFinite(Date.parse(v.quote_expires_at))||Date.parse(v.quote_expires_at)<=Date.now())throw Error("Quotation no longer matches your cart.");
 if(Math.round(v.product_subtotal*100)!==v.items.reduce((n,i)=>n+Math.round(i.price*100)*i.qty,0)||Math.round(v.total*100)!==Math.round(v.product_subtotal*100)+Math.round(v.handling_fee*100)+Math.round(v.transport_fee*100))throw Error("Quotation total mismatch.");
 return {...v,seller_id:s.seller_id};
 }));
 const sum=(field:"product_subtotal"|"handling_fee"|"transport_fee"|"total")=>reviews.reduce((n,r)=>n+Math.round(r[field]*100),0)/100;
 return {reviews,product_subtotal:sum("product_subtotal"),handling_fee:sum("handling_fee"),transport_fee:sum("transport_fee"),total:sum("total"),payment_enabled:false};
 });
