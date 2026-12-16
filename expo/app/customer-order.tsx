import { router, Stack, useLocalSearchParams } from "expo-router";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ReactNode } from "react";
import { Text } from "@/components/ui/Text";
import { Button } from "@/components/ui/Button";
import { RemotePhoto } from "@/components/kivora/RemotePhoto";
import { useAuth } from "@/lib/auth/provider";
import { useOrderDetail } from "@/lib/account/data";
import { deliveryLabel, isOrderId, orderSubtotal, paymentLabel, recordedTimeline, type OrderDetail } from "@/lib/account/detail-model";
import { foodDisplayStatus } from "@/lib/account/model";
import { customerOrderStatus, orderDate, orderMoney, orderStatusLabel, orderStatusTone } from "@/lib/account/order-presentation";
import { useScreenHeader } from "@/lib/header";
import { readable } from "@/lib/layout";
import { openSite } from "@/lib/links";
import { symbolProps } from "@/lib/symbols";
import { space, useThemeColors } from "@/lib/theme";

function money(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? orderMoney(value) : "Not recorded";
}
function label(value: string | null | undefined) {
  return value ? value.replaceAll("_", " ").replace(/^./, c => c.toUpperCase()) : "Not recorded";
}
function Stamp({ value }: { value: string }) {
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return null;
  return <Text className="text-[12px] text-muted-foreground">{orderDate(value)} · {d.toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit",timeZone:"Africa/Accra"})}</Text>;
}
function Section({ title, icon, children }: { title: string; icon: SFSymbol; children: ReactNode }) {
  const colors = useThemeColors();
  return <View className="gap-item rounded-card bg-card p-inset">
    <View className="flex-row items-center gap-stack border-b-hairline border-border pb-item">
      <SymbolView {...symbolProps(icon)} size={21} tintColor={colors.primary}/>
      <Text className="flex-1 font-ui-bold text-[17px] leading-[22px]">{title}</Text>
    </View>{children}
  </View>;
}
function Row({ title, value, strong = false }: { title: string; value: string; strong?: boolean }) {
  return <View className="flex-row items-start justify-between gap-item">
    <Text className="flex-1 text-[13px] leading-[20px] text-muted-foreground">{title}</Text>
    <Text className={"flex-1 text-right text-[14px] leading-[20px] " + (strong ? "font-ui-bold" : "font-ui-medium")}>{value}</Text>
  </View>;
}
function Info({ title, value }: { title: string; value: string | null | undefined }) {
  if (!value) return null;
  return <View className="gap-inline"><Text className="text-[12px] text-muted-foreground">{title}</Text><Text className="text-[15px] leading-[21px]">{value}</Text></View>;
}
function Detail({ order }: { order: OrderDetail }) {
  const colors = useThemeColors();
  const status = customerOrderStatus(order, foodDisplayStatus(order));
  const tone = orderStatusTone(status);
  const timeline = recordedTimeline(order);
  const pickup = order.delivery_type === "pickup";
  const subtotal = orderSubtotal(order.total, order.shipping_fee, order.discount);
  const items = order.order_items ?? [];
  const hasCredit = typeof order.store_credit_applied === "number" && order.store_credit_applied > 0;
  const hasDiscount = typeof order.discount === "number" && order.discount > 0;
  return <View className="gap-item">
    <View className="gap-item rounded-hero border-hairline border-border bg-card p-inset">
      <View className="flex-row items-center gap-item">
        <View className="h-[48px] w-[48px] items-center justify-center rounded-full bg-primary-soft">
          <SymbolView {...symbolProps(tone === "success" ? "checkmark.circle" : "shippingbox")} size={25} tintColor={colors.primary}/>
        </View>
        <View className="flex-1 gap-inline"><Text className="font-ui-bold text-[21px] leading-[27px]">{orderStatusLabel(status)}</Text><Text className="text-[13px] text-muted-foreground">Order #{order.order_number}</Text></View>
      </View>
      <View className="gap-stack border-t-hairline border-border pt-item">
        <Row title="Order date" value={orderDate(order.created_at) || "Not recorded"}/>
        <Row title="Quantity" value={String(order.item_count)}/>
        <Row title="Order total" value={money(order.total)} strong/>
        {order.estimated_delivery_date ? <View className="gap-inline rounded-control bg-primary-soft p-item"><Text className="text-[12px] text-muted-foreground">Original estimated delivery date</Text><Text className="font-ui-bold text-[17px] text-primary">{orderDate(order.estimated_delivery_date) || "Not recorded"}</Text></View> : null}
      </View>
    </View>
    <Section title="Items in your order" icon="bag">
      {items.length ? items.map((item,index) => <View key={item.id} className={"gap-stack " + (index ? "border-t-hairline border-border pt-item" : "")}>
        <View className="flex-row items-start gap-item">
          <View className="h-[82px] w-[82px] overflow-hidden rounded-control bg-secondary"><RemotePhoto uri={item.image_url} label={item.name}/></View>
          <View className="flex-1 gap-inline"><Text className="font-ui-medium text-[15px] leading-[21px]">{item.name}</Text>
            <Text className="text-[13px] text-muted-foreground">Qty: {item.qty}</Text>
            <Text className="font-ui-bold text-[16px]">{money(item.price)} <Text className="text-[12px] text-muted-foreground">each</Text></Text>
            {typeof item.old_price === "number" && item.old_price > item.price ? <Text className="text-[12px] text-muted-foreground line-through">{money(item.old_price)}</Text> : null}
            {item.fulfillment_status ? <Text className="text-[13px] text-primary">{orderStatusLabel(item.fulfillment_status)}</Text> : null}
          </View>
        </View>
        {item.fulfillment_status === "shipped" && item.tracking_note ? <View className="rounded-control bg-secondary p-stack"><Info title="Tracking note" value={item.tracking_note}/></View> : null}
      </View>) : <Text className="text-muted-foreground">Item details are unavailable.</Text>}
    </Section>
    <Section title="Payment summary" icon="creditcard">
      <Row title="Payment method" value={paymentLabel(order.payment_method)}/>
      <Row title="Payment status" value={label(order.payment_status)} strong/>
      <View className="gap-stack border-t-hairline border-border pt-item">
        <Row title="Items subtotal" value={money(subtotal)}/>
        <Row title="Delivery fee" value={order.shipping_fee === 0 ? "Free" : money(order.shipping_fee)}/>
        {hasDiscount ? <Row title="Promotion discount" value={"−"+money(order.discount)}/> : null}
        <Row title="Order total" value={money(order.total)} strong/>
        {hasCredit ? <Row title="Store credit applied" value={money(order.store_credit_applied)}/> : null}
        {order.amount_paid != null ? <Row title="Recorded amount paid" value={money(order.amount_paid)}/> : null}
      </View>
      {order.refund_status && !["none","not_applicable"].includes(order.refund_status) ? <View className="gap-stack border-t-hairline border-border pt-item"><Row title="Refund status" value={label(order.refund_status)}/></View> : null}
      <Text className="text-[12px] leading-[18px] text-muted-foreground">For payment, cancellation or refund actions, use the existing order page.</Text>
    </Section>
    <Section title={pickup ? "Collection details" : "Delivery details"} icon="mappin">
      <Row title="Delivery option" value={deliveryLabel(order.delivery_type,order.payment_method)} strong/>
      <Info title="Recipient" value={order.delivery_name}/>
      <Info title="Contact phone" value={order.delivery_phone}/>
      <Info title="Pickup location" value={pickup ? order.pickup_station : null}/>
      <Info title={pickup ? "Contact address" : "Delivery address"} value={order.delivery_address}/>
      <Info title="Town and region" value={[order.delivery_city,order.delivery_region].filter(Boolean).join(", ")}/>
      <Info title="Delivery instructions" value={order.delivery_notes}/>
      {order.food ? <View className="gap-stack border-t-hairline border-border pt-item">
        <Row title="Food order status" value={orderStatusLabel(order.food.status)}/>
        {typeof order.food.preparation_minutes === "number" && order.food.preparation_minutes > 0 ? <Row title="Preparation estimate" value={order.food.preparation_minutes+" min"}/> : null}
        {order.food.requested_for ? <View className="gap-inline"><Text className="text-[12px] text-muted-foreground">Requested for</Text><Stamp value={order.food.requested_for}/></View> : null}
      </View> : null}
    </Section>
    <Section title="Order status history" icon="clock">
      {timeline.length ? timeline.map((entry,index) => <View key={entry.status+entry.created_at} className="flex-row items-start gap-item">
        <View className="w-[15px] items-center self-stretch"><View className={"mt-1 h-[12px] w-[12px] rounded-full "+(index === 0 ? "bg-primary" : "bg-secondary")}/>{index < timeline.length - 1 ? <View className="mt-1 w-hairline flex-1 bg-border"/> : null}</View>
        <View className="flex-1 gap-inline pb-stack"><Text className="font-ui-medium text-[15px]">{entry.status === "order_created" ? "Order created" : orderStatusLabel(entry.status)}</Text><Stamp value={entry.created_at}/></View>
      </View>) : <Text className="text-muted-foreground">No recorded status updates yet.</Text>}
    </Section>
    <View className="gap-stack rounded-card bg-card p-inset">
      <Button onPress={() => openSite("/orders/"+encodeURIComponent(order.id))}>Manage order on website</Button>
      <Button variant="tinted" onPress={() => openSite("/help")}>Get help with your order</Button>
      <Text className="text-[12px] text-muted-foreground">Website sign-in may be required.</Text>
    </View>
  </View>;
}
function SignedInOrder({ userId, orderId }: { userId: string; orderId: string }) {
  const query = useOrderDetail(userId,orderId);
  const colors = useThemeColors();
  if (query.isPending) return <View className="items-center gap-item rounded-card bg-card p-inset"><ActivityIndicator color={colors.primary}/><Text className="text-muted-foreground">Loading order details…</Text></View>;
  if (query.isError) return <View className="gap-item rounded-card bg-card p-inset"><Text className="font-ui-bold">Unable to load order</Text><Button onPress={() => void query.refetch()}>Try again</Button></View>;
  if (!query.data) return <View className="gap-item rounded-card bg-card p-inset"><Text className="font-ui-bold">Order not found</Text><Text className="text-muted-foreground">This order is not available in your account.</Text></View>;
  return <View className="gap-item">
    <View className="flex-row justify-end"><Button variant="ghost" disabled={query.isFetching} onPress={() => void query.refetch()}>{query.isFetching ? "Checking…" : "Refresh order"}</Button></View>
    <Detail order={query.data}/>
  </View>;
}
export default function CustomerOrderScreen() {
  const params = useLocalSearchParams<{id?: string}>();
  const header = useScreenHeader("Order details");
  const auth = useAuth();
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  return <>
    <Stack.Screen options={header}/>
    <ScrollView className="flex-1 bg-background" contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[readable,{padding:space.item,paddingBottom:insets.bottom+space.group}]}>
      {auth.status === "loading" ? <ActivityIndicator color={colors.primary}/> : auth.status !== "signed-in" ? <View className="gap-item rounded-card bg-card p-inset"><Text className="font-ui-bold">Sign in to view your order</Text><Button onPress={() => router.push("/sign-in")}>Sign in</Button></View> : !isOrderId(params.id) ? <Text className="text-muted-foreground">Order unavailable.</Text> : <SignedInOrder key={auth.user.id+params.id} userId={auth.user.id} orderId={params.id}/>}
    </ScrollView>
  </>;
}
