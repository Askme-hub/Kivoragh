import Constants from "expo-constants";
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { LinkRow } from "@/components/kivora/LinkRow";
import { RemotePhoto } from "@/components/kivora/RemotePhoto";
import { TabScreen } from "@/components/kivora/TabScreen";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { visibleEmail } from "@/lib/auth/identity";
import { useAuth } from "@/lib/auth/provider";
import { useAccountProfile } from "@/lib/auth/profile";
import { useWalletBalance } from "@/lib/account/data";
import { orderMoney } from "@/lib/account/order-presentation";
import { SUPPORT_EMAIL, SUPPORT_PHONE, SUPPORT_WHATSAPP, telHref, whatsappHref } from "@/lib/config";
import { openExternal, openSite } from "@/lib/links";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

function RewardsLink({userId}:{userId:string}) {
  const balance=useWalletBalance(userId);
  return <LinkRow separated symbol={{ ios: "gift", android: "redeem" }} label="Rewards & referrals" detail={balance.isPending?"Checking store credit…":balance.isError?"Store credit unavailable":orderMoney(balance.data)+" store credit"} onPress={() => router.push("/customer-rewards")}/>;
}

function AccountIdentity() {
  const colors = useThemeColors();
  const auth = useAuth();
  const profile = useAccountProfile(auth.user?.id);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const signOut = async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await auth.signOut();
      toast.show({ message: "Signed out of this device", symbol: "checkmark.circle" });
    } catch {
      toast.show({ message: "Could not sign out. Please retry.", symbol: "info.circle" });
    } finally { setBusy(false); lock.current = false; }
  };
  if (auth.status === "loading") return <View className="mx-item flex-row items-center gap-item rounded-card bg-card p-inset">
    <ActivityIndicator color={colors.primary} /><Text className="text-[14px] text-muted-foreground">Checking your account…</Text>
  </View>;
  if (auth.status !== "signed-in") return <View className="mx-item gap-item rounded-hero border-hairline border-border bg-card p-inset">
    <View className="flex-row items-center gap-item">
      <View className="h-[62px] w-[62px] items-center justify-center rounded-full bg-primary-soft">
        <SymbolView {...symbolProps("person.fill")} size={30} tintColor={colors.primary} />
      </View>
      <View className="flex-1 gap-inline">
        <Text className="font-ui-bold text-[21px] leading-[27px]">{auth.status === "unavailable" ? "Account unavailable" : "Hello, welcome to Kivora"}</Text>
        <Text className="text-[13px] leading-[18px] text-muted-foreground">{auth.status === "unavailable" ? "Reconnect to verify your previous session, or sign in again." : "Sign in to access your Kivora account."}</Text>
      </View>
    </View>
    {auth.status === "unavailable" ? <Button variant="tinted" onPress={() => void auth.retry()}>Retry connection</Button> : null}
    <Button className="min-h-[50px]" onPress={() => router.push("/sign-in")}>Sign in</Button>
    {auth.status === "guest" ? <Button variant="tinted" onPress={() => router.push({ pathname: "/sign-in", params: { mode: "signup" } })}>Create an account</Button> : null}
  </View>;

  const data = profile.data;
  const metadataName = typeof auth.user.user_metadata?.display_name === "string" ? auth.user.user_metadata.display_name : null;
  const email = visibleEmail(data?.email) ?? visibleEmail(auth.user.email);
  const name = data?.display_name?.trim() || metadataName?.trim() || "Kivora customer";
  const phone = data?.phone ?? (auth.user.phone || null);
  return <View className="gap-item">
    <View className="mx-item gap-item rounded-hero border-hairline border-border bg-card p-inset">
      <View className="flex-row items-center gap-item">
        <View className="h-[68px] w-[68px] items-center justify-center overflow-hidden rounded-full bg-primary-soft">
          {data?.avatar_url ? <RemotePhoto uri={data.avatar_url} fit="cover" /> :
            <Text className="font-ui-bold text-[30px] text-primary">{Array.from(name)[0]?.toUpperCase() || "K"}</Text>}
        </View>
        <View className="flex-1 gap-inline">
          <Text className="font-ui-bold text-[21px] leading-[27px]" numberOfLines={2}>{name}</Text>
          {email ? <Text className="text-[13px] leading-[18px] text-muted-foreground" numberOfLines={2}>{email}</Text> : null}
          <Text className="font-ui-medium text-[13px] text-primary">Signed in</Text>
        </View>
      </View>
      {profile.isPending ? <Text className="text-[13px] text-muted-foreground">Loading account details…</Text> :
        profile.isError ? <View className="gap-stack"><Text className="text-[13px] text-muted-foreground">Profile details could not be loaded.</Text><Button variant="tinted" onPress={() => void profile.refetch()}>Try again</Button></View> :
        <View className="gap-stack border-t-hairline border-border pt-item">
          <View className="flex-row items-center justify-between gap-item">
            <Text className="text-[13px] text-muted-foreground">Phone number</Text>
            <Text className="flex-1 text-right font-ui-medium text-[14px]">{phone || "Not added"}</Text>
          </View>
          <View className="flex-row items-center gap-stack">
            <SymbolView {...symbolProps(data?.phone_verified_at && phone ? "checkmark.circle.fill" : "info.circle")} size={18} tintColor={data?.phone_verified_at && phone ? colors.success : colors.mutedForeground} />
            <Text className="flex-1 text-[13px] text-muted-foreground">{data?.phone_verified_at && phone ? "Phone verified" : "Phone verification is required for some orders."}</Text>
          </View>
        </View>}
      <Button variant="tinted" onPress={() => router.push({ pathname: "/customer-account", params: { section: "profile" } })}>Edit profile</Button>
    </View>
    <View className="mx-item overflow-hidden rounded-card bg-card">
      <LinkRow symbol={{ ios: "shippingbox", android: "inventory_2" }} label="My orders" detail="Purchases and delivery updates" onPress={() => router.push({ pathname: "/customer-account", params: { section: "orders" } })} />
      <LinkRow separated symbol={{ ios: "mappin", android: "location_on" }} label="Saved delivery addresses" onPress={() => router.push({ pathname: "/customer-account", params: { section: "addresses" } })} />
      <LinkRow separated symbol={{ ios: "heart", android: "favorite" }} label="Wishlist" detail="Synced across devices" onPress={() => router.push("/(tabs)/wishlist")} />
      <RewardsLink key={auth.user.id} userId={auth.user.id}/>
      <LinkRow separated symbol={{ ios: "gear", android: "settings" }} label="Account settings" detail="Appearance and account security" onPress={() => router.push("/customer-settings")} />
    </View>
    <View className="mx-item overflow-hidden rounded-card bg-card">
      <Button variant="ghost" disabled={busy} className={busy ? "opacity-60" : ""} onPress={() => void signOut()}>{busy ? "Signing out…" : "Sign out of this device"}</Button>
    </View>
  </View>;
}
export default function AccountScreen() {
  const version = Constants.expoConfig?.version;
  return (
    <TabScreen title="Account">
      <AccountIdentity />
      <Text className="px-inset pb-stack pt-item font-ui-medium text-[13px] leading-[18px] text-muted-foreground">Help and contact</Text>
      <View className="mx-inset overflow-hidden rounded-card bg-card">
        <LinkRow symbol={{ ios: "message", android: "chat" }} label="Chat on WhatsApp" detail={SUPPORT_WHATSAPP} onPress={() => openExternal(whatsappHref(SUPPORT_WHATSAPP))} />
        <LinkRow separated symbol={{ ios: "phone", android: "call" }} label="Call Kivora" detail={SUPPORT_PHONE} onPress={() => openExternal(telHref(SUPPORT_PHONE))} />
        <LinkRow separated symbol={{ ios: "envelope", android: "mail" }} label="Email support" detail={SUPPORT_EMAIL} onPress={() => openExternal(`mailto:${SUPPORT_EMAIL}`)} />
        <LinkRow separated symbol={{ ios: "globe", android: "language" }} label="Open kivoragh.shop" onPress={() => openSite("/")} />
      </View>
      {version ? <Text className="mt-group text-center text-[13px] leading-[18px] text-muted-foreground">Kivora {version}</Text> : null}
    </TabScreen>
  );
}




