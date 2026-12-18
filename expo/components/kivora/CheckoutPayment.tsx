import {randomUUID} from "expo-crypto";
import {router,useFocusEffect} from "expo-router";
import {useCallback,useEffect,useRef,useState} from "react";
import {ActivityIndicator,Pressable,View} from "react-native";
import {SymbolView} from "expo-symbols";
import {Button} from "@/components/ui/Button";
import {Input} from "@/components/ui/Input";
import {Text} from "@/components/ui/Text";
import {formatPrice} from "@/lib/catalog/pricing";
import {acknowledgeCollection,placeCollection,acknowledgePayment,availability,checkPayment,startPayment,submitPaymentCode,verifyQuote} from "@/lib/payment/api";
import {isTerminal,quoteKey,type CollectionReceipt,type Attempt,type Availability,type NativeQuote,type Network,type VerifiedQuote} from "@/lib/payment/model";
import {useThemeColors} from "@/lib/theme";

const labels:Record<Network,string>={MTN:"MTN MoMo",TELECEL:"Telecel Cash",AT:"AT Money"};
const networks:Network[]=["MTN","TELECEL","AT"];
const descriptions:Record<Attempt["state"],string>={
  preparing:"Preparing your order. Do not start another payment.",
  collecting:"Waiting for the payment provider. Do not try again.",
  otp:"Enter the one-time code Moolre sent to your verified number.",
  otp_submitting:"Checking the code. Do not send another request.",
  prompt:"Approve the Mobile Money prompt on your phone. Never share your MoMo PIN.",
  review:"Payment is not confirmed. Check its status before attempting another purchase. Contact Kivora support if it remains unresolved.",
  paid:"Payment verified. Your order has been confirmed.",
  failed:"The provider confirmed this payment failed. No new payment is sent automatically.",
  aborted:"This attempt ended before collection could begin. Review your cart before starting again.",
};
function Msg({children}:{children:string}){return <View className="rounded-control bg-muted p-item"><Text className="text-[13px] leading-[19px] text-muted-foreground">{children}</Text></View>;}
export function CheckoutPayment({userId,visible,quote}:{userId:string;visible:boolean;quote:NativeQuote|null}){
  const colors=useThemeColors();
  const [service,setService]=useState<Availability|null>(null);
  const [receipt,setReceipt]=useState<CollectionReceipt|null>(null);
  const [collectionUncertain,setCollectionUncertain]=useState(false);
  const collectionKey=useRef<string|null>(null);
  const [attempt,setAttempt]=useState<Attempt|null>(null);
  const [network,setNetwork]=useState<Network|null>(null);
  const [method,setMethod]=useState<"momo"|"cod">("momo");
  const [verified,setVerified]=useState<{key:string;quote:VerifiedQuote}|null>(null);
  const [code,setCode]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [uncertain,setUncertain]=useState(false);
  const lock=useRef(false);
  const alive=useRef(true),keyRef=useRef<string|null>(null);
  const currentKey=quoteKey(quote);
  const quoteRef=useRef(currentKey);
  quoteRef.current=currentKey;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const run=useCallback(async(work:()=>Promise<void>,failure:string)=>{
    if(lock.current)return;
    lock.current=true;
    setBusy(true);setMessage("");
    try{await work();}catch(e){if(alive.current)setMessage(e instanceof Error&&e.message.length<220?e.message:failure);}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  },[]);
  const refresh=useCallback(()=>run(async()=>{
    const result=await availability(userId);if(!alive.current)return;
    setService(result);
    if(result.collection?.receipt){setReceipt(result.collection.receipt);setCollectionUncertain(false);}
    else if(result.collection?.ready&&result.collection.enabled)setCollectionUncertain(false);
    if(result.attempt){setAttempt(result.attempt);setUncertain(false);}
  },"Payment service unavailable. Try refreshing."),[run,userId]);
  useFocusEffect(useCallback(()=>{void refresh();},[refresh]));
  const check=useCallback((id:string)=>run(async()=>{
    const result=await checkPayment(userId,id);if(alive.current)setAttempt(result);
  },"Payment status is not confirmed."),[run,userId]);
  // Poll only while this screen is focused, never launch a new collection automatically.
  const attemptId=attempt?.id;
  const state=attempt?.state;
  useFocusEffect(useCallback(()=>{
    if(!attemptId||!state||!["collecting","otp_submitting","prompt"].includes(state))return;
    const stopAt=Date.now()+180_000;
    const timer=setInterval(()=>{if(Date.now()<stopAt)void check(attemptId);},12_000);
    return()=>clearInterval(timer);
  },[attemptId,state,check]));
  const confirm=()=>{if(!quote||!currentKey)return;const q=quote,k=currentKey;void run(async()=>{
    const v=await verifyQuote(userId,q);if(alive.current&&quoteRef.current===k)setVerified({key:k,quote:v});
  },"Could not verify your total. Refresh checkout.");};
  const start=()=>{
    if(method!=="momo"||!service?.ready||!service.enabled||!service.phone||!service.pilot_limit||!network||!quote||verified?.key!==currentKey||quote.expected_total>service.pilot_limit||attempt||receipt||collectionUncertain||uncertain||lock.current)return;
    const q=quote,channel=network,k=keyRef.current??randomUUID();keyRef.current=k;
    setUncertain(true);
    void run(async()=>{
      const a=await startPayment(userId,q,channel,k);if(alive.current){setAttempt(a);setUncertain(false);}
    },"Payment request not confirmed. Check the existing request before paying again.");
  };
  const submit=()=>{if(!attempt||attempt.state!=="otp"||attempt.otp_remaining<1||!/^\d{4,10}$/.test(code)||lock.current)return;const id=attempt.id,otp=code;setCode("");
    void run(async()=>{const a=await submitPaymentCode(userId,id,otp);if(alive.current)setAttempt(a);},"Code submission not confirmed. Check payment status.");
  };
  const reset=()=>{if(!attempt||!isTerminal(attempt)||lock.current)return;const finished=attempt;void run(async()=>{
    await acknowledgePayment(userId,finished.id);
    if(!alive.current)return;
    setAttempt(null);setUncertain(false);setVerified(null);keyRef.current=null;
    if(finished.state==="paid"){router.navigate("/(tabs)/cart");return;}
    const result=await availability(userId);if(alive.current){setService(result);if(result.attempt)setAttempt(result.attempt);}
  },"Could not confirm acknowledgment. Try again.");};
  const place=()=>{
    if(method!=="cod"||quote?.method!=="pickup"||!service?.collection?.enabled||!service.collection.limit||verified?.key!==currentKey||verified.quote.total>service.collection.limit||attempt||receipt||uncertain||collectionUncertain||lock.current)return;
    const k=collectionKey.current??randomUUID();collectionKey.current=k;
    const q=quote;setCollectionUncertain(true);
    void run(async()=>{const r=await placeCollection(userId,q,k);if(alive.current){setReceipt(r);setCollectionUncertain(false);}},"Order not confirmed. Recover the original order before retrying.");
  };
  const doneCollection=()=>{if(!receipt||lock.current)return;const id=receipt.order_id;void run(async()=>{
    await acknowledgeCollection(userId,id);
    if(alive.current){setReceipt(null);setVerified(null);setCollectionUncertain(false);collectionKey.current=null;router.navigate("/(tabs)/cart");}
  },"Could not acknowledge the order. Try again.");};
  if(!visible&&!attempt&&!uncertain&&!receipt&&!collectionUncertain)return null;
  if(receipt)return <View className="gap-item rounded-card border-hairline border-border bg-card p-inset">
    <Text accessibilityRole="header" className="font-ui-bold text-[21px]">Order placed</Text>
    <Text className="text-muted-foreground">Order #{receipt.order_number} · Pay on Collection</Text>
    <Text className="font-ui-bold text-primary text-[26px]">{formatPrice(receipt.amount)}</Text>
    <Msg>Pay directly at the seller’s shop when you collect your order. No online payment was requested. Your cart is unchanged.</Msg>
    {message?<Msg>{message}</Msg>:null}
    <Button onPress={()=>router.push({pathname:"/customer-order",params:{id:receipt.order_id}})}>View order</Button>
    <Button variant="tinted" disabled={busy} onPress={doneCollection}>Done — back to cart</Button>
  </View>;
  if(attempt)return <View className="gap-item rounded-card border-hairline border-border bg-card p-inset">
    <View className="flex-row items-center gap-item"><SymbolView name={{ios:attempt.state==="paid"?"checkmark.circle.fill":"creditcard",android:attempt.state==="paid"?"check_circle":"credit_card",web:attempt.state==="paid"?"check_circle":"credit_card"}} size={30} tintColor={attempt.state==="paid"?colors.primary:colors.mutedForeground}/>
      <View className="flex-1 gap-inline"><Text accessibilityRole="header" className="font-ui-bold text-[18px]">{attempt.state==="paid"?"Order confirmed":"Mobile Money payment"}</Text><Text className="text-[13px] text-muted-foreground">{labels[attempt.channel]}</Text></View></View>
    <Text className="font-ui-bold text-primary text-[26px]">{formatPrice(attempt.amount)}</Text>
    <Msg>{descriptions[attempt.state]}</Msg>
    {attempt.state==="otp"?<View className="gap-stack">
      <Text className="font-ui-medium">One-time code</Text><Input accessibilityLabel="Moolre one-time code" value={code} onChangeText={v=>setCode(v.replace(/\D/g,"").slice(0,10))} keyboardType="number-pad" secureTextEntry maxLength={10} editable={!busy} placeholder="Enter code"/>
      <Text className="text-[12px] text-muted-foreground">{attempt.otp_remaining} attempts remaining</Text>
      <Button disabled={busy||code.length<4||!attempt.otp_remaining} className={busy||code.length<4?"opacity-50":""} onPress={submit}>Verify code</Button>
    </View>:null}
    {busy?<ActivityIndicator color={colors.primary}/>:null}
    {message?<Msg>{message}</Msg>:null}
    {!isTerminal(attempt)?<><Button variant="tinted" disabled={busy} onPress={()=>void check(attempt.id)}>Check payment status</Button><Text className="text-[12px] text-muted-foreground">You can leave this screen and return to Checkout to recover your payment.</Text></>:null}
    {attempt.order_id?<Button onPress={()=>router.push({pathname:"/customer-order",params:{id:attempt.order_id!}})}>View order</Button>:null}
    {attempt.state==="paid"?<><Msg>Your cart is unchanged. Remove purchased items before placing another order.</Msg><Button variant="tinted" disabled={busy} onPress={reset}>Done — back to cart</Button></>:null}
    {attempt.state==="failed"||attempt.state==="aborted"?<Button variant="ghost" disabled={busy} onPress={reset}>Review cart again</Button>:null}
  </View>;
  const verifiedCurrent=!!quote&&verified?.key===currentKey;
  const canPay=method==="momo"&&!!service?.ready&&service.enabled&&!!service.phone&&!!service.pilot_limit&&!!network&&verifiedCurrent&&!!verified&&verified.quote.total<=service.pilot_limit&&!busy&&!uncertain&&!collectionUncertain;
  const canCollection=method==="cod"&&quote?.method==="pickup"&&!!service?.collection?.enabled&&!!service.collection.limit&&verifiedCurrent&&!!verified&&verified.quote.total<=service.collection.limit&&!busy&&!uncertain&&!collectionUncertain;
  const cashLabel=quote?.method==="pickup"?"Pay on Collection":"Pay on Delivery";
  return <View className="gap-item rounded-card border-hairline border-border bg-card p-inset">
    <View className="flex-row items-center gap-stack"><SymbolView name={{ios:"creditcard",android:"credit_card",web:"credit_card"}} size={23} tintColor={colors.primary}/><Text accessibilityRole="header" className="font-ui-bold text-[18px]">Payment method</Text></View>
    <View className="flex-row gap-stack">
      <Pressable accessibilityRole="radio" accessibilityState={{checked:method==="momo",disabled:busy||uncertain||collectionUncertain}} disabled={busy||uncertain||collectionUncertain} onPress={()=>setMethod("momo")} className="flex-1 rounded-control border p-item" style={{borderColor:method==="momo"?colors.primary:colors.border}}><Text className="font-ui-bold">Mobile Money</Text></Pressable>
      <Pressable accessibilityRole="radio" accessibilityState={{checked:method==="cod",disabled:busy||uncertain||collectionUncertain}} disabled={busy||uncertain||collectionUncertain} onPress={()=>setMethod("cod")} className="flex-1 rounded-control border p-item" style={{borderColor:method==="cod"?colors.primary:colors.border}}><Text className="font-ui-bold">{cashLabel}</Text></Pressable>
    </View>
    {method==="momo"?<>
    <Text className="font-ui-medium">Choose network</Text>
    <Text className="text-[13px] text-muted-foreground">Choose your network. Payment is sent only to the verified phone on your Kivora account.</Text>
    {networks.map(n=><Pressable key={n} accessibilityRole="radio" accessibilityState={{checked:network===n,disabled:busy||uncertain||collectionUncertain}} disabled={busy||uncertain||collectionUncertain} onPress={()=>setNetwork(n)} className="flex-row items-center gap-item rounded-control border p-item" style={{borderColor:n===network?colors.primary:colors.border}}>
      <SymbolView name={{ios:n===network?"largecircle.fill.circle":"circle",android:n===network?"radio_button_checked":"radio_button_unchecked",web:n===network?"radio_button_checked":"radio_button_unchecked"}} size={22} tintColor={n===network?colors.primary:colors.mutedForeground}/>
      <Text className="font-ui-bold">{labels[n]}</Text>
    </Pressable>)}
    {service?.phone?<Text className="font-ui-medium">Verified number: +{service.phone}</Text>:service?.ready?<Button variant="tinted" onPress={()=>router.push("/customer-phone")}>Verify your phone number</Button>:null}
    </>:<Msg>{quote?.method==="pickup"?"Pay directly at the seller’s own shop.":"Pay the seller on delivery if your account and delivery qualify."}</Msg>}
    {!quote?<Msg>Confirm your delivery, current prices and quantities before payment. Native checkout supports up to 99 units of each item.</Msg>:null}
    {verifiedCurrent&&verified?<View className="gap-inline rounded-control bg-primary/10 p-item"><Text className="text-[13px]">Server-confirmed order total</Text><Text className="font-ui-bold text-[24px] text-primary">{formatPrice(verified.quote.total)}</Text></View>:<Button variant="tinted" disabled={!quote||busy||uncertain||collectionUncertain} className={!quote||busy||uncertain||collectionUncertain?"opacity-50":""} onPress={confirm}>Verify order total</Button>}
    {method==="cod"?<>
      {verifiedCurrent&&verified?.quote.cod?<Msg>{verified.quote.cod.reason}</Msg>:<Msg>Verify your order total to check Pay on Delivery rules.</Msg>}
      {quote?.method==="pickup"&&service?.collection?.enabled&&service.collection.limit?<Msg>{`Collection test • one real order up to ${formatPrice(service.collection.limit)}. Pay at the shop; no MoMo prompt.`}</Msg>:<Msg>{quote?.method==="pickup"?"Native collection is not enabled for this account.":"Native Pay on Delivery placement is not enabled yet. Eligible cash orders can still be placed on the website."}</Msg>}
      {quote?.method==="pickup"&&service?.collection?.limit&&verifiedCurrent&&verified&&verified.quote.total>service.collection.limit?<Msg>This total exceeds the collection test limit.</Msg>:null}
      </>:service?.enabled&&service.pilot_limit?<Msg>{`Live test • up to ${formatPrice(service.pilot_limit)} including delivery. Requesting payment uses real funds. Only one test attempt is permitted.`}</Msg>:service&&!service.enabled?<Msg>Native payments are not enabled for a new test on this account. You can verify the total without sending money.</Msg>:!service?<Msg>Payment service is being checked. If this persists, refresh after the website update is published.</Msg>:null}
    {method==="momo"&&verifiedCurrent&&verified&&service?.pilot_limit&&verified.quote.total>service.pilot_limit?<Msg>This order exceeds the live test limit. Choose a lower-priced order.</Msg>:null}
    {collectionUncertain?<Msg>Your order may already exist. Recover the original order or check My Orders before retrying.</Msg>:null}
    {uncertain?<Msg>Your request may have reached Kivora. Check for the original payment before making another request.</Msg>:null}
    {message?<Msg>{message}</Msg>:null}
    {busy?<ActivityIndicator color={colors.primary}/>:null}
    {method==="momo"?<Button disabled={!canPay} className={!canPay?"opacity-50":""} onPress={start}>{verifiedCurrent&&verified?"Request "+formatPrice(verified.quote.total)+" payment":"Request MoMo payment"}</Button>:quote?.method==="pickup"?<Button disabled={!canCollection} className={!canCollection?"opacity-50":""} onPress={place}>Place order · Pay on Collection</Button>:null}
    <Button variant="ghost" disabled={busy} onPress={()=>void refresh()}>{collectionUncertain?"Recover collection order":uncertain?"Recover existing payment":"Refresh payment service"}</Button>
  </View>;
}
