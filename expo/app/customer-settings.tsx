import { router, Stack } from "expo-router";
import { SymbolView, type SFSymbol } from "expo-symbols";
import Constants from "expo-constants";
import { useRef,useState } from "react";
import { Pressable,ScrollView,View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "@/components/ui/Text";
import { Button } from "@/components/ui/Button";
import { LinkRow } from "@/components/kivora/LinkRow";
import { useAuth } from "@/lib/auth/provider";
import { useToast } from "@/components/ui/Toast";
import { changeAppearance,useAppearancePreference } from "@/lib/settings/appearance";
import { type AppearanceMode } from "@/lib/settings/model";
import { useScreenHeader } from "@/lib/header";
import { readable } from "@/lib/layout";
import { openSite } from "@/lib/links";
import { symbolProps } from "@/lib/symbols";
import { space,useThemeColors } from "@/lib/theme";

const choices:{mode:AppearanceMode;title:string;symbol:SFSymbol;detail:string}[]=[
  {mode:"system",title:"System",symbol:"iphone",detail:"Match your device"},
  {mode:"light",title:"Light",symbol:"sun.max",detail:"Always light"},
  {mode:"dark",title:"Dark",symbol:"moon",detail:"Always dark"},
];
function Appearance() {
  const pref=useAppearancePreference();
  const colors=useThemeColors();
  return <View className="gap-item rounded-card bg-card p-inset">
    <Text className="font-ui-bold text-[18px]">Appearance</Text>
    <Text className="text-[13px] leading-[19px] text-muted-foreground">Choose how Kivora looks on this device.</Text>
    <View className="flex-row gap-stack">
      {choices.map(choice=><Pressable key={choice.mode} accessibilityRole="radio" accessibilityState={{selected:pref.mode===choice.mode,disabled:!pref.ready}} disabled={!pref.ready} onPress={()=>changeAppearance(choice.mode)} className={"flex-1 min-h-[112px] items-center justify-center gap-stack rounded-control border-hairline p-stack "+(pref.mode===choice.mode?"border-primary bg-primary-soft":"border-border bg-secondary")}>
        <SymbolView {...symbolProps(choice.symbol)} size={24} tintColor={pref.mode===choice.mode?colors.primary:colors.foreground}/>
        <Text className={"font-ui-bold text-[13px] "+(pref.mode===choice.mode?"text-primary":"")}>{choice.title}</Text>
        <Text className="text-center text-[11px] text-muted-foreground">{choice.detail}</Text>
      </Pressable>)}
    </View>
    {pref.storageError?<Text className="text-[13px] text-muted-foreground">Your appearance preference could not be saved. You may need to choose it again after reopening.</Text>:null}
  </View>;
}
function SessionSettings() {
  const auth=useAuth();
  const toast=useToast();
  const lock=useRef(false);
  const [busy,setBusy]=useState(false);
  const signOut=async()=>{
    if(lock.current)return;lock.current=true;setBusy(true);
    try{await auth.signOut();toast.show({message:"Signed out of this device",symbol:"checkmark.circle"});router.replace("/(tabs)/account");}
    catch{toast.show({message:"Could not sign out. Please retry.",symbol:"info.circle"});}
    finally{lock.current=false;setBusy(false);}
  };
  return <View className="gap-item">
    <View className="overflow-hidden rounded-card bg-card">
      <LinkRow symbol={{ios:"person.circle",android:"account_circle"}} label="Profile details" onPress={()=>router.push({pathname:"/customer-account",params:{section:"profile"}})}/>
      <LinkRow separated symbol={{ios:"phone",android:"call"}} label="Phone verification" onPress={()=>router.push("/customer-phone")}/>
      <LinkRow separated symbol={{ios:"photo",android:"image"}} label="Profile picture" detail="Manage photo on website" onPress={()=>openSite("/settings#profile")}/>
      <LinkRow separated symbol={{ios:"lock",android:"lock"}} label="Password" detail="Manage password on website" onPress={()=>openSite("/settings#password")}/>
      <LinkRow separated symbol={{ios:"bell",android:"notifications"}} label="Notification preferences" detail="Manage website preferences" onPress={()=>openSite("/settings?view=notifications")}/>
    </View>
    <View className="gap-stack rounded-card bg-card p-inset">
      <Text className="font-ui-bold text-[17px]">Account session</Text>
      <Text className="text-[13px] text-muted-foreground">Sign out of this device only.</Text>
      <Button variant="ghost" disabled={busy} onPress={()=>void signOut()}>{busy?"Signing out…":"Sign out"}</Button>
    </View>
  </View>;
}
export default function CustomerSettings() {
  const auth=useAuth();
  const insets=useSafeAreaInsets();
  const header=useScreenHeader("Account settings");
  return <>
    <Stack.Screen options={header}/>
    <ScrollView className="flex-1 bg-background" contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[readable,{padding:space.item,paddingBottom:insets.bottom+space.group}]}>
      <View className="gap-item">
        <Appearance/>
        {auth.status==="signed-in"?<SessionSettings key={auth.user.id}/>:null}
        <View className="gap-stack rounded-card bg-card p-inset"><Text className="font-ui-bold text-[17px]">App information</Text><Text className="text-muted-foreground">Country: Ghana</Text><Text className="text-muted-foreground">Language: English</Text>{Constants.expoConfig?.version?<Text className="text-muted-foreground">Version {Constants.expoConfig.version}</Text>:null}<Button variant="ghost" onPress={()=>openSite("/help")}>Get help</Button></View>
      </View>
    </ScrollView>
  </>;
}
