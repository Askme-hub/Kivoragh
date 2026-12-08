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
  return data as Record<string, unknown>;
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
    return result as Record<string, unknown>;
  });
