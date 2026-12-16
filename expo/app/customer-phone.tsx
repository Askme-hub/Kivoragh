import { router,Stack } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { SymbolView } from "expo-symbols";
import { useEffect,useRef,useState } from "react";
import { ActivityIndicator,ScrollView,View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useAuth } from "@/lib/auth/provider";
import { useAccountProfile,type Profile } from "@/lib/auth/profile";
import { normalizePhone } from "@/lib/auth/identity";
import { requestVerification,confirmVerification } from "@/lib/settings/phone";
import { otpState,validOtp } from "@/lib/settings/model";
import { useScreenHeader } from "@/lib/header";
import { readable } from "@/lib/layout";
import { openSite } from "@/lib/links";
import { symbolProps } from "@/lib/symbols";
import { space,useThemeColors } from "@/lib/theme";

function Verification({userId,profile,refresh}:{userId:string;profile:Profile;refresh:()=>Promise<{data?:Profile|null;isError?:boolean}>}) {
  const [phone,setPhone]=useState(profile.phone??"");
  const [challenge,setChallenge]=useState<{id:string;phone:string;expires:number}|null>(null);
  const [code,setCode]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [retryAt,setRetryAt]=useState(0);
  const [now,setNow]=useState(Date.now());
  const lock=useRef(false);
  const qc=useQueryClient();
  const colors=useThemeColors();
  const normalized=normalizePhone(phone);
  const status=otpState(normalized,normalizePhone(profile.phone??""),profile.phone_verified_at,now);
  const seconds=Math.max(0,Math.ceil((retryAt-now)/1000));
  const expired=!!challenge&&now>=challenge.expires;
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[]);
  const send=async()=>{
    if(lock.current||!normalized||seconds>0)return;
    lock.current=true;setBusy(true);setMessage("");setChallenge(null);setCode("");
    // Cooldown starts even if the network response is lost, avoiding duplicate SMS requests.
    const started=Date.now();setRetryAt(started+60_000);setNow(started);
    try {const id=await requestVerification(userId,normalized);setChallenge({id,phone:normalized,expires:started+5*60_000});setMessage("A verification code was sent to the number you entered.");}
    catch(e){setMessage(e instanceof Error?e.message:"Unable to send a code.");}
    finally{lock.current=false;setBusy(false);}
  };
  const verify=async()=>{
    if(lock.current||!challenge||challenge.phone!==normalized||expired||!validOtp(code))return;
    lock.current=true;setBusy(true);setMessage("");
    try {
      await confirmVerification(userId,challenge.phone,challenge.id,code);
      const result=await refresh();
      if(result.isError||normalizePhone(result.data?.phone??"")!==challenge.phone||otpState(challenge.phone,normalizePhone(result.data?.phone??""),result.data?.phone_verified_at??null)!=="fresh")throw new Error("Could not confirm the updated profile. Refresh your account before retrying.");
      await qc.invalidateQueries({queryKey:["private","profile",userId]});
      setCode("");setChallenge(null);setMessage("Phone number verified.");
    }catch(e){setMessage(e instanceof Error?e.message:"Verification failed.");}
    finally{lock.current=false;setBusy(false);}
  };
  return <View className="gap-item">
    <View className="gap-item rounded-hero bg-card p-inset">
      <View className="flex-row items-center gap-item">
        <View className="h-[48px] w-[48px] items-center justify-center rounded-full bg-primary-soft"><SymbolView {...symbolProps(status==="unverified"?"phone":"checkmark.circle.fill")} size={24} tintColor={status==="unverified"?colors.primary:colors.success}/></View>
        <View className="flex-1 gap-inline"><Text className="font-ui-bold text-[19px]">{status==="fresh"?"Phone verified":status==="renew"?"Verified — renewal available":"Verify your phone"}</Text><Text className="text-[13px] text-muted-foreground">Verify your Ghana phone number with an SMS code.</Text></View>
      </View>
      <Text className="text-[13px] leading-[20px] text-muted-foreground">Use the same number on your delivery address. Door Pay on Delivery requires verification within the last 24 hours.</Text>
      <View className="gap-stack"><Text className="font-ui-medium">Phone number</Text><Input accessibilityLabel="Ghana phone number" value={phone} onChangeText={v=>{setPhone(v);setChallenge(null);setCode("");setMessage("");}} editable={!busy} keyboardType="phone-pad" maxLength={20} placeholder="024 123 4567"/></View>
      {status!=="fresh"||challenge?<Button disabled={busy||!normalized||seconds>0} className={busy||!normalized||seconds>0?"opacity-50":""} onPress={()=>void send()}>{busy?"Please wait…":seconds>0?"Send again in "+seconds+"s":challenge?"Resend SMS":status==="renew"?"Renew verification":"Send verification code"}</Button>:null}
      {challenge&&!expired?<View className="gap-stack border-t-hairline border-border pt-item">
        <Text className="font-ui-medium">Six-digit SMS code</Text>
        <Input accessibilityLabel="SMS verification code" value={code} onChangeText={v=>setCode(v.replace(/\D/g,"").slice(0,6))} keyboardType="number-pad" maxLength={6} editable={!busy} secureTextEntry/>
        <Button disabled={busy||!validOtp(code)} className={busy||!validOtp(code)?"opacity-50":""} onPress={()=>void verify()}>{busy?"Verifying…":"Verify and save number"}</Button>
      </View>:challenge&&expired?<Text className="text-muted-foreground">This code has expired. Request another SMS.</Text>:null}
      {message?<Text accessibilityRole="alert" className="text-[13px] leading-[20px] text-muted-foreground">{message}</Text>:null}
      <Text className="text-[12px] text-muted-foreground">Your account phone number changes only after successful verification. Never share the SMS code.</Text>
    </View>
    <Button variant="tinted" onPress={()=>openSite("/settings#profile")}>Verify on website instead</Button>
  </View>;
}
function SignedInPhone({userId}:{userId:string}) {
  const profile=useAccountProfile(userId);
  const colors=useThemeColors();
  if(profile.isPending)return <ActivityIndicator color={colors.primary}/>;
  if(profile.isError||!profile.data)return <View className="gap-item rounded-card bg-card p-inset"><Text>Could not load your phone details.</Text><Button onPress={()=>void profile.refetch()}>Try again</Button></View>;
  return <Verification userId={userId} profile={profile.data} refresh={()=>profile.refetch()}/>;
}
export default function CustomerPhone() {
  const auth=useAuth();
  const insets=useSafeAreaInsets();
  const header=useScreenHeader("Phone verification");
  const colors=useThemeColors();
  return <>
    <Stack.Screen options={header}/>
    <ScrollView className="flex-1 bg-background" keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[readable,{padding:space.item,paddingBottom:insets.bottom+space.group}]}>
      {auth.status==="loading"?<ActivityIndicator color={colors.primary}/>:auth.status!=="signed-in"?<View className="gap-item rounded-card bg-card p-inset"><Text>Sign in to verify your number.</Text><Button onPress={()=>router.push("/sign-in")}>Sign in</Button></View>:<SignedInPhone key={auth.user.id} userId={auth.user.id}/>}
    </ScrollView>
  </>;
}
