import { estimatedDeliveryDate, resolveRegionalDelivery, type RegionalDelivery } from "./regional-delivery";
import { validStorefrontPrice } from "./pricing";
// Server-only: builds a pending online order with server-computed totals (shared by online payment providers).
import { doorDeliveryFee, normalizeZones, zoneForRegion } from "./delivery-zones";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type OnlineOrderInput = {
  items: { product_id?: string | null; name: string; price: number; old_price?: number | null; image_url?: string | null; qty: number }[];
  delivery: { name: string; phone: string; region: string; city: string; address: string; notes?: string; delivery_type: "door" | "pickup"; pickup_station?: string; latitude?:number|null; longitude?:number|null };
  coupon_code?: string;
  expected_order_total?: number;
  food_order?: { scheduled_for?: string | null };
};

/** Shared authoritative calculation; no order or provider writes. */
export async function priceOnlineOrder(userId: string, data: OnlineOrderInput, mobileSellerId?: string) {
    // Re-price every item from the database (never trust client prices)
    if (data.items.some((i) => !i.product_id) || new Set(data.items.map(i=>i.product_id)).size !== data.items.length) throw new Error("Invalid or duplicate cart item");
    const { data: dbProds, error: productError } = await supabaseAdmin
      .from("storefront_product_prices").select("id, name, price, old_price, image_url, stock, approval_status, regular_price, price_status, promotion_ends_at, seller_id, product_type")
      .in("id", data.items.map((i) => i.product_id!));
    if(productError)throw new Error("Could not verify product prices. Please try again.");
    const pmap = new Map((dbProds ?? []).map((p) => [p.id, p]));
    data = { ...data, items: data.items.map((i) => {
      const p = pmap.get(i.product_id!);
      if (!p || p.approval_status !== "approved") throw new Error(`${i.name} is no longer available`);
      if(mobileSellerId&&(p.seller_id!==mobileSellerId||p.seller_id===userId||p.product_type!=="marketplace"))throw new Error("Product seller or category changed.");
      if(!validStorefrontPrice(p))throw new Error("Product pricing unavailable. Please return to your cart.");
      if (p.stock < i.qty) throw new Error(`Only ${p.stock} unit(s) left for ${p.name}`);
      const price=p.price;
      if(data.expected_order_total!==undefined&&Math.round(price*100)!==Math.round(i.price*100))throw new Error("Product prices changed. Please return to your cart and review the updated prices.");
      return { ...i, name: p.name, price, old_price: p.old_price, image_url: p.image_url };
    }) };

    // Validate food seller ownership, opening hours and scheduling on the server.
    const { validateFoodCheckout } = await import("./food-orders.server");
    const foodOrderDetails = await validateFoodCheckout(supabaseAdmin, data.items, data.delivery, data.food_order);

    // server-side total (don't trust client)
    const itemsTotal = data.items.reduce((a, i) => a + i.price * i.qty, 0);
    const itemCount = data.items.reduce((a, i) => a + i.qty, 0);

    // Delivery fee comes from the sellers' store settings
    const { data: zoneRows, error: zonesError } = await supabaseAdmin.from("delivery_zones").select("*").order("sort");
    if(zonesError)throw new Error("Could not verify delivery fees");
    const zones = normalizeZones(zoneRows);
    const productIds = data.items.map((i) => i.product_id).filter(Boolean) as string[];
    const validPoint=(lat:unknown,lng:unknown)=>typeof lat==="number"&&typeof lng==="number"&&Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180?{lat,lng}:null;
    let destination=data.delivery.delivery_type==="door"?validPoint(data.delivery.latitude,data.delivery.longitude):null;
    if(data.delivery.delivery_type==="door"&&(data.delivery.latitude!=null||data.delivery.longitude!=null)&&!destination)throw new Error("Invalid delivery location pin");
    let estimatedDate:string|null=null;
    let shipping = data.delivery.delivery_type === "pickup" ? 10 : (itemsTotal >= 150 ? 0 : zoneForRegion(data.delivery.region, zones).fee);
    if (productIds.length > 0) {
      const { data: prods, error: sellerLookupError } = await supabaseAdmin
        .from("products")
        .select("seller_id")
        .in("id", productIds);
      if(sellerLookupError)throw new Error("Could not verify delivery sellers");
      const sellerIds = [...new Set((prods ?? []).map((p) => p.seller_id).filter(Boolean))] as string[];
      if(mobileSellerId&&(prods?.length!==productIds.length||sellerIds.length!==1||sellerIds[0]!==mobileSellerId||prods?.some(p=>p.seller_id!==mobileSellerId)))throw new Error("Product seller changed.");
      if(data.delivery.delivery_type==="pickup"&&(sellerIds.length!==1||prods?.length!==productIds.length||prods?.some(p=>!p.seller_id)))throw new Error("Pickup requires products from one seller. Choose door delivery or separate your cart.");
      if (sellerIds.length > 0) {
        const { data: sellers, error: deliveryError } = await supabaseAdmin
          .from("seller_profiles")
          .select("user_id, status, door_delivery_fee, pickup_enabled, pickup_fee, pickup_station, pickup_latitude, pickup_longitude")
          .in("user_id", sellerIds);
        if(deliveryError||sellers?.length!==sellerIds.length)throw new Error("Could not verify seller delivery settings");
        if(mobileSellerId&&(sellerIds.length!==1||sellerIds[0]!==mobileSellerId||sellers?.[0]?.status!=="approved"))throw new Error("Seller changed or is no longer approved.");
        if (sellers && sellers.length > 0) {
          if (data.delivery.delivery_type === "pickup") {
            const seller=sellers[0];
            if(!seller.pickup_enabled||!seller.pickup_station||seller.pickup_station!==data.delivery.pickup_station)throw new Error("Pickup station is no longer available. Choose a valid station.");
            shipping=Number(seller.pickup_fee??10);
            destination=validPoint(seller.pickup_latitude,seller.pickup_longitude);
          } else {
            const regional = await (supabaseAdmin as any).from("seller_regional_delivery").select("seller_id,region,delivery_enabled,delivery_fee,delivery_days,cod_enabled").in("seller_id",sellerIds);
            if(regional.error)throw Error("Could not verify regional delivery prices");
            const rates:RegionalDelivery[]=(regional.data??[]).map((r:RegionalDelivery)=>({...r,delivery_fee:Number(r.delivery_fee)}));
            const configuredDays:number[]=[];
            shipping=sellers.reduce((sum,s)=>{
              const q=resolveRegionalDelivery(rates,s.user_id,data.delivery.region);
              if(q.mode==="unavailable")throw Error("Seller does not deliver to the selected region");
              
              if(q.mode==="configured")configuredDays.push(q.rate.delivery_days);
              return sum+(q.mode==="configured"?q.rate.delivery_fee:doorDeliveryFee(data.delivery.region,[Number(s.door_delivery_fee??0)],zones));
            },0);
            if(!foodOrderDetails&&configuredDays.length===sellers.length&&configuredDays.length>0)estimatedDate=estimatedDeliveryDate(Math.max(...configuredDays));
          }
        }
      }
    }
    // Coupon discount is always recomputed server-side
    let discount = 0;
    if (data.coupon_code) {
      const { computeCouponDiscount } = await import("./coupons.functions");
      const res = await computeCouponDiscount(data.coupon_code, data.items, userId);
      if (!res.valid) throw new Error(res.message);
      discount = res.discount;
    }
    const total = Math.max(0, itemsTotal + shipping - discount);
    if(!Number.isFinite(shipping)||shipping<0||!Number.isFinite(total))throw new Error("Invalid delivery total");
    if(data.expected_order_total!==undefined&&Math.round(total*100)!==Math.round(data.expected_order_total*100))throw new Error("Order total changed. Review your cart and delivery fees before confirming.");
    if (total <= 0) throw new Error("Invalid cart total");

    return { data, total, itemCount, shipping, discount, destination, estimatedDate, zones, foodOrderDetails };
}

/** The optional ID is reserved by a trusted server-side payment attempt, never a client. */
export async function createPendingOnlineOrder(userId: string, input: OnlineOrderInput, reservedOrderId?: string, mobileSellerId?: string) {
    const { data, total, itemCount, shipping, discount, destination, estimatedDate, zones, foodOrderDetails } = await priceOnlineOrder(userId, input, mobileSellerId);
    const { saveFoodOrderDetails } = await import('./food-orders.server');
    // fetch user email
    const { data: profile } = await supabaseAdmin
      .from("profiles").select("email").eq("id", userId).maybeSingle();
    const email = profile?.email ?? `${userId}@user.local`;

    // create order
    const { data: order, error } = await supabaseAdmin
      .from("orders")
      .insert({
        ...(reservedOrderId ? { id: reservedOrderId } : {}),
        user_id: userId,
        total,
        item_count: itemCount,
        status: "pending_payment",
        payment_status: "pending",
        delivery_name: data.delivery.name,
        delivery_phone: data.delivery.phone,
        delivery_region: data.delivery.region,
        delivery_city: data.delivery.city,
        delivery_address: data.delivery.address,
        delivery_notes: data.delivery.notes || null,
        delivery_type: data.delivery.delivery_type,
        pickup_station: data.delivery.pickup_station || null,
        destination_latitude:destination?.lat??null,
        destination_longitude:destination?.lng??null,
        shipping_fee: shipping,
        estimated_delivery_date: estimatedDate,
        delivery_zone: data.delivery.delivery_type === "pickup" ? null : zoneForRegion(data.delivery.region, zones).id,
        discount,
        coupon_code: data.coupon_code ? data.coupon_code.trim().toUpperCase() : null,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);

    // insert items
    const { error: ie } = await supabaseAdmin.from("order_items").insert(
      data.items.map((i) => ({ ...i, order_id: order.id }))
    );
    if (ie) {
      await supabaseAdmin.from("orders").delete().eq("id", order.id);
      throw new Error(ie.message);
    }

    try {
      await saveFoodOrderDetails(supabaseAdmin, order.id, foodOrderDetails, shipping);
    } catch (foodError: any) {
      await supabaseAdmin.from("orders").delete().eq("id", order.id);
      throw new Error(foodError?.message ?? "Could not save food order details");
    }

    return { order, total, email };
}
