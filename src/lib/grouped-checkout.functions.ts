import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const Id = z.string().uuid();
const Money = z.number().finite().positive().max(1000000000)
  .refine(n => Math.abs(n * 100 - Math.round(n * 100)) < 0.00001, "Use pesewa precision");
const Phone = z.string().trim().regex(/^(?:0[0-9]{9}|[0-9]{9}|(?:\\+?233)[0-9]{9})$/);
const Name = z.string().trim().min(2).max(100);
const Item = z.object({ product_id: Id, qty: z.number().int().min(1).max(99) });
const Quote = z.object({ quote_id: Id, expected_total: Money, items: z.array(Item.extend({ price: z.number().finite().nonnegative().max(1000000000) })).min(1).max(30) });

export const prepareGroupedPickupCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({
    request_key: Id, quotes: z.array(Quote).min(2).max(30),
    delivery_name: Name, delivery_phone: Phone, expected_total: Money,
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await (supabaseAdmin as any).rpc("create_grouped_pickup_checkout", {
      _customer_id: context.userId, _request_key: data.request_key,
      _quotes: data.quotes, _delivery_name: data.delivery_name,
      _delivery_phone: data.delivery_phone, _expected_total: data.expected_total,
    });
    if (error) throw new Error(error.message);
    return result;
  });

export const prepareGroupedDoorCodCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({
    request_key: Id, items: z.array(Item).min(2).max(100), expected_total: Money,
    delivery: z.object({
      name: Name, phone: Phone, region: z.string().trim().min(2).max(80),
      city: z.string().trim().min(2).max(80), address: z.string().trim().min(5).max(500),
      notes: z.string().trim().max(500).optional(),
      latitude: z.number().finite().min(-90).max(90).nullable().optional(),
      longitude: z.number().finite().min(-180).max(180).nullable().optional(),
    }),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await (supabaseAdmin as any).rpc("create_grouped_door_cod_checkout", {
      _customer_id: context.userId, _request_key: data.request_key, _items: data.items,
      _delivery: data.delivery, _expected_total: data.expected_total,
    });
    if (error) throw new Error(error.message);
    return result;
  });

export const getGroupedCheckoutPayment = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({ group_id: Id }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: result, error } = await (context.supabase as any).rpc("my_checkout_group_payment", { _group_id: data.group_id });
    if (error) throw new Error(error.message);
    return result;
  });
