import { useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState, useRef } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { RemotePhoto } from "@/components/kivora/RemotePhoto";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { useAccountProfile } from "@/lib/auth/profile";
import { useAuth } from "@/lib/auth/provider";
import { visibleEmail } from "@/lib/auth/identity";
import { saveDisplayName, useAddresses, useOrders } from "@/lib/account/data";
import { displayName, foodDisplayStatus, type Order } from "@/lib/account/model";
import { customerOrderStatus, orderDate, orderMoney, orderStatusLabel, orderStatusTone } from "@/lib/account/order-presentation";
import { useScreenHeader } from "@/lib/header";
import { readable } from "@/lib/layout";
import { openSite } from "@/lib/links";
import { space, useThemeColors } from "@/lib/theme";

function Waiting({ label = "Loading your account…" }: { label?: string }) {
  const colors = useThemeColors();
  return <View className="items-center gap-item rounded-card bg-card p-inset"><ActivityIndicator color={colors.primary} /><Text className="text-muted-foreground">{label}</Text></View>;
}
function Message({ title, detail, retry }: { title: string; detail?: string; retry?: () => void }) {
  return <View className="gap-item rounded-card bg-card p-inset"><Text className="font-ui-bold text-[18px]">{title}</Text>{detail ? <Text className="text-[14px] leading-[20px] text-muted-foreground">{detail}</Text> : null}{retry ? <Button variant="tinted" onPress={retry}>Try again</Button> : null}</View>;
}
function Pager({ page, more, change }: { page: number; more: boolean; change: (page: number) => void }) {
  if (!page && !more) return null;
  return <View className="flex-row items-center justify-between gap-stack">
    <Button variant="tinted" disabled={page === 0} className={page === 0 ? "opacity-40" : ""} onPress={() => change(page - 1)}>Previous</Button>
    <Text className="text-muted-foreground">Page {page + 1}</Text>
    <Button variant="tinted" disabled={!more} className={more ? "" : "opacity-40"} onPress={() => change(page + 1)}>Next</Button>
  </View>;
}
function ProfileEditor({ userId, initial }: { userId: string; initial: string }) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const qc = useQueryClient();
  const toast = useToast();
  const save = async () => {
    if (lock.current) return;
    setError("");
    let value: string;
    try { value = displayName(name); } catch { setError("Enter a display name between 1 and 100 characters."); return; }
    lock.current = true; setBusy(true);
    try {
      await saveDisplayName(userId, value);
      await qc.invalidateQueries({ queryKey: ["private", "profile", userId] });
      toast.show({ message: "Profile updated", symbol: "checkmark.circle" });
    } catch { setError("Could not confirm your update. Refresh your profile before retrying."); }
    finally { lock.current = false; setBusy(false); }
  };
  return <View className="gap-stack">
    <Text className="font-ui-medium">Display name</Text>
    <Input accessibilityLabel="Display name" value={name} onChangeText={setName} editable={!busy} maxLength={100} autoCapitalize="words" />
    {error ? <Text accessibilityRole="alert" className="text-[13px] text-muted-foreground">{error}</Text> : null}
    <Button disabled={busy || name.trim() === initial.trim()} className={busy || name.trim() === initial.trim() ? "opacity-50" : ""} onPress={() => void save()}>{busy ? "Saving…" : "Save name"}</Button>
  </View>;
}
function Profile({ userId }: { userId: string }) {
  const profile = useAccountProfile(userId);
  const auth = useAuth();
  if (profile.isPending) return <Waiting />;
  if (profile.isError) return <Message title="Profile unavailable" retry={() => void profile.refetch()} />;
  if (!profile.data) return <Message title="Profile unavailable" detail="Manage your account on the website." retry={() => void profile.refetch()} />;
  const p = profile.data;
  const email = visibleEmail(p.email) ?? visibleEmail(auth.user?.email);
  return <View className="gap-item">
    <View className="gap-item rounded-card bg-card p-inset">
      <View className="flex-row items-center gap-item">
        <View className="h-[62px] w-[62px] items-center justify-center overflow-hidden rounded-full bg-primary-soft">
          {p.avatar_url ? <RemotePhoto uri={p.avatar_url} fit="cover" /> : <Text className="font-ui-bold text-[26px] text-primary">{Array.from(p.display_name?.trim() || "K")[0]?.toUpperCase()}</Text>}
        </View>
        <View className="flex-1 gap-inline"><Text className="font-ui-bold text-[20px]">{p.display_name || "Kivora customer"}</Text>{email ? <Text className="text-muted-foreground">{email}</Text> : null}</View>
      </View>
      <ProfileEditor key={p.display_name || ""} userId={userId} initial={p.display_name || ""} />
    </View>
    <View className="gap-item rounded-card bg-card p-inset">
      <Text className="font-ui-bold text-[17px]">Phone number</Text>
      <Text>{p.phone || "Not added"}</Text>
      <Text className="text-[13px] text-muted-foreground">{p.phone && p.phone_verified_at ? "Verified phone number" : "Phone verification required"}</Text>
      <Button variant="tinted" onPress={() => openSite("/settings")}>Manage phone and security on website</Button>
      <Text className="text-[12px] text-muted-foreground">Website sign-in may be required.</Text>
    </View>
  </View>;
}
function Addresses({ userId }: { userId: string }) {
  const [page, setPage] = useState(0);
  const result = useAddresses(userId, page);
  return <View className="gap-item">
    <View className="gap-stack rounded-card bg-card p-inset">
      <Button variant="tinted" onPress={() => openSite("/settings#delivery-addresses")}>Manage delivery addresses on website</Button>
      <Text className="text-[12px] text-muted-foreground">Add, edit or remove addresses securely on the website. Return here and refresh to see changes.</Text>
      <Button variant="ghost" onPress={() => void result.refetch()}>Refresh addresses</Button>
    </View>
    {result.isPending ? <Waiting label="Loading saved addresses…" /> : result.isError ? <Message title="Addresses unavailable" retry={() => void result.refetch()} /> : <>
      {result.data.rows.length ? result.data.rows.map((a) => <View key={a.id} className="gap-stack rounded-card bg-card p-inset">
        <View className="flex-row items-center gap-stack"><Text className="flex-1 font-ui-bold text-[17px]">{a.label || a.full_name}</Text>{a.is_default ? <Text className="text-primary font-ui-medium">Default</Text> : null}</View>
        <Text>{a.full_name}</Text><Text>{a.address}</Text><Text className="text-muted-foreground">{a.city}, {a.region}</Text>
        <Text className="text-muted-foreground">{a.phone}</Text>
        <Text className="text-[13px] text-muted-foreground">{a.delivery_type === "door" ? "Door delivery" : "Pickup address"}</Text>
        {a.notes ? <Text className="text-[13px] text-muted-foreground">{a.notes}</Text> : null}
      </View>) : <Message title={page ? "No more addresses" : "No saved addresses"} detail="You can add an address on the Kivora website." />}
      <Pager page={page} more={result.data.hasMore} change={setPage} />
    </>}
  </View>;
}
function OrderCard({ order }: { order: Order }) {
  const [expanded, setExpanded] = useState(false);
  const status = customerOrderStatus(order, foodDisplayStatus(order));
  const tone = orderStatusTone(status);
  const items = order.order_items ?? [];
  const history = [...(order.order_status_history ?? [])].sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return <View className="gap-item rounded-card bg-card p-inset">
    <View className="flex-row items-start justify-between gap-stack">
      <View className="flex-1 gap-inline"><Text className="font-ui-bold text-[16px]">Order #{order.order_number}</Text><Text className="text-[12px] text-muted-foreground">{orderDate(order.created_at) || "Date unavailable"}</Text></View>
      <Text className={tone === "success" ? "font-ui-bold text-[13px] text-primary" : "font-ui-medium text-[13px] text-muted-foreground"}>{orderStatusLabel(status)}</Text>
    </View>
    <View className="gap-stack">
      {(expanded ? items : items.slice(0, 2)).map((item) => <View key={item.id} className="flex-row items-center gap-item">
        <View className="h-[62px] w-[62px] overflow-hidden rounded-control bg-secondary"><RemotePhoto uri={item.image_url} label={item.name}/></View>
        <View className="flex-1 gap-inline"><Text numberOfLines={2}>{item.name}</Text><Text className="text-[12px] text-muted-foreground">Qty: {item.qty}</Text></View>
      </View>)}
      {!expanded && items.length > 2 ? <Text className="text-muted-foreground">+{items.length - 2} more products</Text> : null}
    </View>
    <View className="flex-row justify-between gap-stack border-t-hairline border-border pt-stack"><Text className="text-muted-foreground">{order.item_count} items</Text><Text className="font-ui-bold">{typeof order.total === "number" && Number.isFinite(order.total) ? orderMoney(order.total) : "Total unavailable"}</Text></View>
    {order.estimated_delivery_date && !["cancelled","cancelled_payment_failed","returned","refunded","delivered","completed"].includes(status) ? <Text className="text-[13px] text-muted-foreground">Estimated delivery: {orderDate(order.estimated_delivery_date) || "Not confirmed"}</Text> : null}
    <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)} className="min-h-[44px] justify-center"><Text className="font-ui-medium text-primary">{expanded ? "Hide details" : "View order updates"}</Text></Pressable>
    {expanded ? <View className="gap-stack border-t-hairline border-border pt-item">
      <Text className="font-ui-bold">Order updates</Text>
      <Text className="text-[13px] text-muted-foreground">Current status: {orderStatusLabel(status)}</Text>
      {history.length ? history.map((entry, index) => <View key={entry.created_at + entry.status + index} className="flex-row justify-between gap-stack"><Text className="flex-1">{orderStatusLabel(entry.status)}</Text><Text className="text-muted-foreground">{orderDate(entry.created_at) || "—"}</Text></View>) : <Text className="text-muted-foreground">No recorded updates yet.</Text>}
      <Button variant="tinted" onPress={() => openSite("/orders/" + encodeURIComponent(order.id))}>Manage order on website</Button>
    </View> : null}
  </View>;
}
function Orders({ userId }: { userId: string }) {
  const [page, setPage] = useState(0);
  const result = useOrders(userId, page);
  return <View className="gap-item">
    <View className="flex-row items-center justify-between gap-item"><Text className="flex-1 text-[13px] text-muted-foreground">Latest orders first</Text><Button variant="ghost" disabled={result.isFetching} onPress={() => void result.refetch()}>{result.isFetching ? "Checking…" : "Refresh"}</Button></View>
    {result.isPending ? <Waiting label="Loading orders…" /> : result.isError ? <Message title="Orders unavailable" retry={() => void result.refetch()} /> : <>
      {result.data.rows.length ? result.data.rows.map((order) => <OrderCard order={order} key={order.id}/>) : <Message title={page ? "No more orders" : "No orders yet"} detail={page ? undefined : "Your Kivora orders will appear here."} />}
      <Pager page={page} more={result.data.hasMore} change={setPage} />
    </>}
  </View>;
}
export default function CustomerAccountScreen() {
  const { section } = useLocalSearchParams<{ section?: string }>();
  const kind = section === "orders" || section === "addresses" ? section : "profile";
  const header = useScreenHeader(kind === "orders" ? "My orders" : kind === "addresses" ? "Saved addresses" : "My profile");
  const auth = useAuth();
  const insets = useSafeAreaInsets();
  return <>
    <Stack.Screen options={header} />
    <ScrollView className="flex-1 bg-background" keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[readable,{ padding: space.item, paddingBottom: insets.bottom + space.group }]}>
      {auth.status === "loading" ? <Waiting /> : auth.status !== "signed-in" ? <View className="gap-item rounded-card bg-card p-inset">
        <Text className="font-ui-bold text-[18px]">Sign in to access your account</Text>
        {auth.status === "unavailable" ? <Button variant="tinted" onPress={() => void auth.retry()}>Retry connection</Button> : null}
        <Button onPress={() => router.push("/sign-in")}>Sign in</Button>
      </View> : kind === "orders" ? <Orders key={auth.user.id} userId={auth.user.id}/> : kind === "addresses" ? <Addresses key={auth.user.id} userId={auth.user.id}/> : <Profile key={auth.user.id} userId={auth.user.id}/>}
    </ScrollView>
  </>;
}
