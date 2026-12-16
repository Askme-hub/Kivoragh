import { router, Stack } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { ActivityIndicator, Platform, ScrollView, Share, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/lib/auth/provider";
import { useReferralActivity, useReferralCode, useReferralProgram, useWalletBalance } from "@/lib/account/data";
import { orderDate, orderMoney } from "@/lib/account/order-presentation";
import { inviteLink } from "@/lib/account/rewards-model";
import { useScreenHeader } from "@/lib/header";
import { readable } from "@/lib/layout";
import { openSite } from "@/lib/links";
import { symbolProps } from "@/lib/symbols";
import { space, useThemeColors } from "@/lib/theme";

const pretty=(s:string)=>s.replaceAll("_"," ").replace(/^./,c=>c.toUpperCase());
function Rewards({userId}: {userId:string}) {
  const [page,setPage]=useState(0);
  const wallet=useWalletBalance(userId);
  const code=useReferralCode(userId);
  const program=useReferralProgram(userId);
  const events=useReferralActivity(userId,page);
  const colors=useThemeColors();
  const toast=useToast();
  const link=code.data?inviteLink(code.data.code):"";
  const share=async()=>{
    if(!link)return;
    try {await Share.share({message:"Join me on Kivora: "+link});}
    catch {toast.show({message:"Could not share. Select your invite link to copy it.",symbol:"info.circle"});}
  };
  const refreshing=wallet.isFetching||code.isFetching||program.isFetching||events.isFetching;
  const refresh=()=>{void wallet.refetch();void code.refetch();void program.refetch();void events.refetch();};
  return <View className="gap-item">
    <View className="gap-item rounded-hero border-hairline border-border bg-card p-inset">
      <View className="flex-row items-center gap-item">
        <View className="h-[48px] w-[48px] items-center justify-center rounded-full bg-primary-soft"><SymbolView {...symbolProps("gift")} size={26} tintColor={colors.primary}/></View>
        <View className="flex-1 gap-inline"><Text className="font-ui-medium text-[14px] text-muted-foreground">Kivora store credit</Text><Text className="font-ui-bold text-[30px] leading-[38px] text-primary">{wallet.isPending?"Loading…":wallet.isError?"Unavailable":orderMoney(wallet.data)}</Text></View>
      </View>
      <Text className="text-[13px] leading-[19px] text-muted-foreground">Promotional store credit can be used on eligible Kivora purchases. It is not cash and cannot be withdrawn.</Text>
      {wallet.isError?<Button variant="tinted" onPress={()=>void wallet.refetch()}>Retry balance</Button>:null}
    </View>
    <View className="gap-item rounded-card bg-card p-inset">
      <View className="flex-row items-center gap-stack"><SymbolView {...symbolProps("person.2")} tintColor={colors.primary} size={24}/><Text className="font-ui-bold text-[18px]">Invite & earn</Text></View>
      {program.isPending?<Text className="text-muted-foreground">Checking programme availability…</Text>:program.isError?<Text className="text-muted-foreground">Programme availability could not be confirmed.</Text>:program.data?<Text className="text-primary font-ui-medium">Referral programme active</Text>:<View className="gap-stack rounded-control bg-secondary p-item"><Text className="font-ui-medium">Referral programme is not active yet</Text><Text className="text-[13px] text-muted-foreground">Rewards will begin when Kivora activates the programme.</Text></View>}
      {code.isPending?<ActivityIndicator color={colors.primary}/>:code.isError||!code.data?<View className="gap-stack"><Text className="text-muted-foreground">Referral code unavailable.</Text><Button variant="tinted" onPress={()=>void code.refetch()}>Retry referral code</Button></View>:<>
        <View className="gap-inline rounded-control bg-primary-soft p-item"><Text className="text-[12px] text-muted-foreground">{pretty(code.data.userType)} referral code</Text><Text selectable className="font-ui-bold text-[26px] text-primary">{code.data.code}</Text></View>
        <Text className="font-ui-medium">Your invite link</Text>
        <View className="rounded-control bg-secondary p-item"><Text selectable className="text-[13px] leading-[20px]">{link}</Text></View>
        {Platform.OS!=="web"?<Button onPress={()=>void share()}>Share invite</Button>:<Text className="text-[12px] text-muted-foreground">Select and copy the invite link above to share it.</Text>}
        <Text className="text-[13px] leading-[19px] text-muted-foreground">Your friend must use your referral code when registering. Signing up alone does not qualify for a reward.</Text>
      </>}
    </View>
    <View className="gap-stack rounded-card bg-card p-inset">
      <View className="flex-row items-center justify-between gap-stack"><Text className="font-ui-bold text-[18px]">Referral activity</Text><Button variant="ghost" disabled={refreshing} onPress={refresh}>{refreshing?"Checking…":"Refresh"}</Button></View>
      {events.isPending?<ActivityIndicator color={colors.primary}/>:events.isError?<View className="gap-stack"><Text className="text-muted-foreground">Could not load activity.</Text><Button variant="tinted" onPress={()=>void events.refetch()}>Try again</Button></View>:<>
        {!events.data.rows.length?<Text className="text-muted-foreground">{page?"No more activity.":"No referral activity yet."}</Text>:events.data.rows.map((event,index)=><View key={event.id} className={"gap-stack py-stack "+(index?"border-t-hairline border-border":"")}>
          <View className="flex-row items-start justify-between gap-item"><View className="flex-1 gap-inline"><Text className="font-ui-medium">{pretty(event.referred_user_type)} referral</Text><Text className="text-[13px] text-muted-foreground">{pretty(event.event_type)}</Text></View><Text className={event.status==="qualified"?"font-ui-bold text-primary":"font-ui-medium text-muted-foreground"}>{pretty(event.status)}</Text></View>
          <Text className="text-[12px] text-muted-foreground">Created: {orderDate(event.created_at)||"Not recorded"}</Text>
          {event.qualified_at?<Text className="text-[12px] text-muted-foreground">Qualified: {orderDate(event.qualified_at)||"Not recorded"}</Text>:null}
          {typeof event.qualification_amount==="number"&&Number.isFinite(event.qualification_amount)&&event.qualification_amount>0&&event.currency==="GHS"?<Text className="text-[13px] text-muted-foreground">Qualifying activity: {orderMoney(event.qualification_amount)}</Text>:null}
        </View>)}
        {page||events.data.hasMore?<View className="flex-row items-center justify-between gap-stack">
          <Button variant="tinted" disabled={!page} className={!page?"opacity-40":""} onPress={()=>setPage(p=>p-1)}>Previous</Button>
          <Text className="text-muted-foreground">Page {page+1}</Text>
          <Button variant="tinted" disabled={!events.data.hasMore} className={!events.data.hasMore?"opacity-40":""} onPress={()=>setPage(p=>p+1)}>Next</Button>
        </View>:null}
      </>}
    </View>
    <Button variant="ghost" onPress={()=>openSite("/referrals")}>Open referrals on website</Button>
  </View>;
}
export default function CustomerRewardsScreen() {
  const header=useScreenHeader("Rewards & referrals");
  const insets=useSafeAreaInsets();
  const auth=useAuth();
  const colors=useThemeColors();
  return <>
    <Stack.Screen options={header}/>
    <ScrollView className="flex-1 bg-background" contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[readable,{padding:space.item,paddingBottom:insets.bottom+space.group}]}>
      {auth.status==="loading"?<ActivityIndicator color={colors.primary}/>:auth.status!=="signed-in"?<View className="gap-item rounded-card bg-card p-inset"><Text>Sign in to view rewards.</Text><Button onPress={()=>router.push("/sign-in")}>Sign in</Button></View>:<Rewards key={auth.user.id} userId={auth.user.id}/>}
    </ScrollView>
  </>;
}
