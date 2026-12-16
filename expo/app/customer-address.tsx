import { router, Stack, useLocalSearchParams } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/lib/auth/provider";
import { addressDraft, addressValues, GHANA_REGIONS, locationChanged, type AddressDraft } from "@/lib/account/address-model";
import { deleteAddress, saveAddress, useAddressDetail } from "@/lib/account/data";
import { hasMapPin, isOrderId } from "@/lib/account/detail-model";
import type { Address } from "@/lib/account/model";
import { useScreenHeader } from "@/lib/header";
import { readable } from "@/lib/layout";
import { openSite } from "@/lib/links";
import { space, useThemeColors } from "@/lib/theme";

function Field({ label, value, change, placeholder, maxLength, busy, multiline, phone }: {label:string;value:string;change:(s:string)=>void;placeholder?:string;maxLength:number;busy:boolean;multiline?:boolean;phone?:boolean}) {
  return <View className="gap-stack"><Text className="font-ui-medium text-[14px]">{label}</Text>
    <Input accessibilityLabel={label} value={value} onChangeText={change} placeholder={placeholder} maxLength={maxLength} editable={!busy} multiline={multiline} keyboardType={phone ? "phone-pad" : "default"} className={multiline ? "min-h-[86px]" : ""}/>
  </View>;
}
function Editor({userId,original}: {userId:string;original:Address|null}) {
  const [draft,setDraft] = useState(() => addressDraft(original));
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [regions,setRegions] = useState(false);
  const [confirmDelete,setConfirmDelete] = useState(false);
  const [confirmPin,setConfirmPin] = useState(false);
  const lock = useRef(false);
  const qc = useQueryClient();
  const toast = useToast();
  const change = (key:keyof AddressDraft, next:string) => {
    setDraft(current=>({...current,[key]:next})); setConfirmPin(false); setError("");
  };
  const pinLost = !!original && hasMapPin(original.latitude,original.longitude) && locationChanged(draft,original);
  const done = async () => {
    await qc.invalidateQueries({queryKey:["private","addresses",userId]});
    await qc.invalidateQueries({queryKey:["private","address-detail",userId]});
    if (router.canGoBack()) router.back();
    else router.replace({pathname:"/customer-account",params:{section:"addresses"}});
  };
  const save = async () => {
    if (lock.current) return;
    setError("");
    try { addressValues(draft,original); } catch(e) { setError(e instanceof Error ? e.message : "Check your address details."); return; }
    if (pinLost && !confirmPin) { setConfirmPin(true); return; }
    lock.current=true;setBusy(true);
    try { await saveAddress(userId,draft,original); toast.show({message:"Address saved",symbol:"checkmark.circle"}); await done(); }
    catch { setError("Could not confirm the address was saved. Refresh your saved addresses before retrying, or reopen this address if it was changed elsewhere."); }
    finally { lock.current=false;setBusy(false); }
  };
  const remove = async () => {
    if (!original || lock.current) return;
    lock.current=true;setBusy(true);setError("");
    try { await deleteAddress(userId,original);toast.show({message:"Address removed",symbol:"checkmark.circle"});await done(); }
    catch { setError("Could not confirm removal. Refresh your addresses before retrying."); }
    finally { lock.current=false;setBusy(false); }
  };
  return <View className="gap-item">
    <View className="gap-item rounded-card bg-card p-inset">
      <Field label="Address label (optional)" value={draft.label} change={s=>change("label",s)} placeholder="Home or work" maxLength={60} busy={busy}/>
      <Field label="Recipient name" value={draft.full_name} change={s=>change("full_name",s)} placeholder="Full name" maxLength={100} busy={busy}/>
      <Field label="Contact phone" value={draft.phone} change={s=>change("phone",s)} placeholder="024 123 4567" maxLength={20} busy={busy} phone/>
      <View className="gap-stack">
        <Text className="font-ui-medium text-[14px]">Region</Text>
        <Pressable accessibilityRole="button" accessibilityState={{expanded:regions}} accessibilityLabel="Choose Ghana region" disabled={busy} onPress={()=>setRegions(v=>!v)} className="min-h-[48px] justify-center rounded-control border-hairline border-border bg-input px-inset">
          <Text className="font-ui-medium">{draft.region || "Select region"} {regions ? "▴" : "▾"}</Text>
        </Pressable>
        {regions ? <View className="gap-stack">
          {GHANA_REGIONS.map(region=><Pressable key={region} accessibilityRole="button" accessibilityState={{selected:draft.region===region}} disabled={busy} onPress={()=>{change("region",region);setRegions(false);}} className={"min-h-[44px] justify-center rounded-control px-item "+(draft.region===region?"bg-primary-soft":"bg-secondary")}><Text className={draft.region===region?"font-ui-bold text-primary":"text-foreground"}>{region}</Text></Pressable>)}
        </View> : null}
      </View>
      <Field label="Town / city" value={draft.city} change={s=>change("city",s)} placeholder="Town or city" maxLength={100} busy={busy}/>
      <Field label="Street / house / GhanaPost GPS address" value={draft.address} change={s=>change("address",s)} placeholder="Street, house number or digital address" maxLength={300} busy={busy} multiline/>
      <Field label="Landmark or delivery notes (optional)" value={draft.notes} change={s=>change("notes",s)} placeholder="Directions for the delivery rider" maxLength={500} busy={busy} multiline/>
      <View className="gap-stack rounded-control bg-secondary p-item">
        <Text className="font-ui-medium">Map pin</Text>
        <Text className="text-[13px] leading-[19px] text-muted-foreground">{pinLost ? "Changing the location will remove the old map pin, so it cannot direct a rider to the wrong address." : original && hasMapPin(original.latitude,original.longitude) ? "Your saved map pin will be retained while the location stays unchanged." : "You can save this address now and add a map pin on the website."}</Text>
        <Button variant="ghost" disabled={busy} onPress={()=>openSite("/settings#delivery-addresses")}>Manage map pin on website</Button>
      </View>
      {error ? <Text accessibilityRole="alert" className="text-[13px] text-muted-foreground">{error}</Text> : null}
      {confirmPin && pinLost ? <View className="gap-stack rounded-control bg-secondary p-item"><Text className="font-ui-medium">Remove the old map pin and save the changed address?</Text><Button onPress={()=>void save()} disabled={busy}>{busy?"Saving…":"Confirm and save"}</Button><Button variant="ghost" onPress={()=>setConfirmPin(false)} disabled={busy}>Cancel confirmation</Button></View> : <Button disabled={busy || confirmDelete} className={busy || confirmDelete?"opacity-50":""} onPress={()=>void save()}>{busy?"Saving…":"Save address"}</Button>}
    </View>
    {original ? <View className="gap-stack rounded-card bg-card p-inset">
      {confirmDelete ? <>
        <Text className="font-ui-bold">Delete this saved address?</Text>
        <Text className="text-[13px] text-muted-foreground">This removes the address from your account. It does not change addresses already recorded on placed orders.</Text>
        <Button disabled={busy} onPress={()=>void remove()}>{busy?"Removing…":"Confirm delete"}</Button>
        <Button variant="ghost" disabled={busy} onPress={()=>setConfirmDelete(false)}>Cancel</Button>
      </> : <Button variant="ghost" disabled={busy} onPress={()=>{setConfirmDelete(true);setConfirmPin(false);}}>Delete saved address</Button>}
    </View> : null}
  </View>;
}
function ExistingAddress({userId,addressId}:{userId:string;addressId:string}) {
  const query=useAddressDetail(userId,addressId);
  const colors=useThemeColors();
  if(query.isPending)return <ActivityIndicator color={colors.primary}/>;
  if(query.isError)return <View className="gap-item rounded-card bg-card p-inset"><Text>Unable to load address</Text><Button onPress={()=>void query.refetch()}>Try again</Button></View>;
  if(!query.data || query.data.delivery_type!=="door")return <View className="gap-item rounded-card bg-card p-inset"><Text>Door-delivery address unavailable.</Text><Button variant="tinted" onPress={()=>openSite("/settings#delivery-addresses")}>Manage addresses on website</Button></View>;
  return <Editor key={query.data.id+query.data.updated_at} userId={userId} original={query.data}/>;
}
export default function CustomerAddressScreen() {
  const {id}=useLocalSearchParams<{id?:string}>();
  const header=useScreenHeader(id?"Edit delivery address":"Add delivery address");
  const insets=useSafeAreaInsets();
  const auth=useAuth();
  const colors=useThemeColors();
  return <>
    <Stack.Screen options={header}/>
    <ScrollView keyboardShouldPersistTaps="handled" className="flex-1 bg-background" contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[readable,{padding:space.item,paddingBottom:insets.bottom+space.group}]}>
      {auth.status==="loading"?<ActivityIndicator color={colors.primary}/>:auth.status!=="signed-in"?<View className="gap-item rounded-card bg-card p-inset"><Text>Sign in to manage addresses.</Text><Button onPress={()=>router.push("/sign-in")}>Sign in</Button></View>:id!==undefined?isOrderId(id)?<ExistingAddress key={auth.user.id+id} userId={auth.user.id} addressId={id}/>:<Text>Invalid address</Text>:<Editor key={auth.user.id} userId={auth.user.id} original={null}/>}
    </ScrollView>
  </>;
}
