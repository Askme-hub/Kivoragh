import {router,Stack,useFocusEffect} from "expo-router";
import {useCallback,useState,type ReactNode} from "react";
import {ActivityIndicator,Pressable,RefreshControl,ScrollView,View} from "react-native";
import {useSafeAreaInsets} from "react-native-safe-area-context";
import {SymbolView} from "expo-symbols";
import {Button} from "@/components/ui/Button";
import {Text} from "@/components/ui/Text";
import {RemotePhoto} from "@/components/kivora/RemotePhoto";
import {CheckoutPayment} from "@/components/kivora/CheckoutPayment";
import type {NativeQuote} from "@/lib/payment/model";
import {useAuth} from "@/lib/auth/provider";
import {useAddresses} from "@/lib/account/data";
import {formatPrice} from "@/lib/catalog/pricing";
import {useLiveSavedProducts} from "@/lib/shopping/live";
import {useShopping} from "@/lib/shopping/provider";
import {useCheckoutDelivery} from "@/lib/checkout/data";
import {checkoutDeliveryMessage} from "@/lib/checkout/read";
import {checkoutCart,estimatedTotal,quoteDoor,quotePickup,usableAddress} from "@/lib/checkout/model";
import {useScreenHeader} from "@/lib/header";
import {readable} from "@/lib/layout";
import {space,useThemeColors} from "@/lib/theme";

function Panel({title,children}:{title:string;children:ReactNode}){
  return <View className="gap-item rounded-card border-hairline border-border bg-card p-inset">
    <Text accessibilityRole="header" className="font-ui-bold text-[17px]">{title}</Text>{children}
  </View>;
}
function Notice({children}:{children:ReactNode}){
  return <View className="rounded-control bg-muted p-item"><Text className="text-[13px] leading-[19px] text-muted-foreground">{children}</Text></View>;
}
function Choice({title,description,selected,onPress,disabled=false}:{title:string;description?:string;selected:boolean;onPress:()=>void;disabled?:boolean}){
  const colors=useThemeColors();
  return <Pressable accessibilityRole="radio" accessibilityState={{checked:selected,disabled}} disabled={disabled} onPress={onPress}
    className="flex-row items-center gap-item rounded-control border p-item"
    style={{borderColor:selected?colors.primary:colors.border,opacity:disabled?0.6:1}}>
    <SymbolView name={{ios:selected?"largecircle.fill.circle":"circle",android:selected?"radio_button_checked":"radio_button_unchecked",web:selected?"radio_button_checked":"radio_button_unchecked"}} size={22} tintColor={selected?colors.primary:colors.mutedForeground}/>
    <View className="flex-1 gap-inline"><Text className="font-ui-bold text-[15px]">{title}</Text>{description?<Text className="text-[13px] leading-[19px] text-muted-foreground">{description}</Text>:null}</View>
  </Pressable>;
}
function SummaryLine({title,amount,bold=false}:{title:string;amount:string;bold?:boolean}){
  return <View className="flex-row items-center justify-between gap-item"><Text className={bold?"font-ui-bold text-[17px]":"text-[14px] text-muted-foreground"}>{title}</Text><Text className={bold?"font-ui-bold text-[20px] text-primary":"font-ui-medium text-[15px]"}>{amount}</Text></View>;
}
function dateLabel(date:string){
  return new Intl.DateTimeFormat("en-GB",{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(date+"T00:00:00Z"));
}
function Review({userId}:{userId:string}){
  const shop=useShopping(),colors=useThemeColors(),insets=useSafeAreaInsets();
  const [method,setMethod]=useState<"door"|"pickup">("door");
  const [page,setPage]=useState(0);
  const [selectedId,setSelectedId]=useState("");
  const [review,setReview]=useState(false);
  const ids=shop.cart.map(l=>l.product.id);
  const live=useLiveSavedProducts(ids,shop.ready);
  const basket=checkoutCart(shop.cart,live.byId,live.confirmed,userId,live.now);
  // Preserve the chosen address and method when a periodic refresh temporarily
  // invalidates the quote. Never present cached amounts as confirmed.
  const known=checkoutCart(shop.cart,live.byId,true,userId,live.now);
  const delivery=useCheckoutDelivery(userId,known.ok?known.sellerId:"",ids);
  const addresses=useAddresses(userId,page);
  const reloadAddresses=addresses.refetch;
  useFocusEffect(useCallback(()=>{void reloadAddresses();const timer=setInterval(()=>void reloadAddresses(),30_000);return()=>clearInterval(timer);},[reloadAddresses]));
  const addressFresh=addresses.isSuccess&&!addresses.isFetching&&live.now-addresses.dataUpdatedAt<=45_000;
  const options=(addresses.data?.rows??[]).filter(a=>usableAddress(a,userId));
  const selected=options.find(a=>a.id===selectedId)??(!selectedId?options.find(a=>a.is_default)??options[0]:undefined);
  const deliveryFresh=delivery.isSuccess&&!delivery.isFetching&&live.now-delivery.dataUpdatedAt<=45_000;
  const data=deliveryFresh?delivery.data:undefined;
  const pickup=data?quotePickup(data):null;
  const quote=data&&selected&&addressFresh?(method==="door"?quoteDoor(data,selected.region,live.now):quotePickup(data)):null;
  const total=basket.ok&&quote?.kind==="ready"?estimatedTotal(basket.subtotal,quote.fee):null;
  const ready=shop.ready&&basket.ok&&total!==null;
  const paymentQuote:NativeQuote|null=ready&&basket.ok&&total!==null&&selected?.updated_at&&data&&basket.items.every(i=>i.qty<=99)?{address_id:selected.id,address_updated_at:selected.updated_at,method,pickup_station:method==='pickup'?data.seller.pickup_station:null,expected_total:total,items:basket.items.map(i=>({product_id:i.product.id,qty:i.qty,price:i.product.price}))}:null;
  const busy=!shop.ready||(ids.length>0&&live.checking)||addresses.isFetching||delivery.isFetching;
  const deliveryMessage=delivery.isFetching?"Checking seller delivery options…":checkoutDeliveryMessage(delivery.error);
  const reviewBlocker=!shop.ready?"Loading your cart…":!basket.ok?(live.checking&&ids.length?"Checking current prices and stock…":basket.reason):!deliveryFresh?deliveryMessage:!addressFresh?(addresses.isFetching?"Checking your delivery addresses…":"Refresh your saved delivery addresses."):!selected?"Choose a saved delivery address.":quote?.kind==="unavailable"?quote.message:total===null?"Delivery total could not be confirmed.":null;
  const refresh=()=>{if(busy)return;if(ids.length)void live.refetch();void addresses.refetch({cancelRefetch:false});if(known.ok)void delivery.refetch({cancelRefetch:false});};
  return <View className="flex-1 bg-background">
    <ScrollView className="flex-1" contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[readable,{padding:space.item,gap:space.item,paddingBottom:space.group}]}
      refreshControl={<RefreshControl refreshing={busy} onRefresh={refresh} tintColor={colors.primary} colors={[colors.primary]}/>}>
      <View className="flex-row gap-stack rounded-card bg-card p-item">
        <View className="flex-1 gap-stack"><View className="h-[4px] rounded-full bg-primary"/><Text className="font-ui-bold text-primary text-[13px]">Delivery</Text></View>
        <View className="flex-1 gap-stack"><View className={review?"h-[4px] rounded-full bg-primary":"h-[4px] rounded-full bg-border"}/><Text className={review?"font-ui-bold text-primary text-[13px]":"text-muted-foreground text-[13px]"}>Order review</Text></View>
      </View>
      {!shop.ready||(!basket.ok&&live.checking&&ids.length>0)?<Panel title="Checking your cart"><ActivityIndicator color={colors.primary}/></Panel>:!basket.ok?<Panel title="Review your cart"><Notice>{basket.reason}</Notice><Button onPress={()=>router.navigate("/(tabs)/cart")}>Back to cart</Button></Panel>:<>
        <Panel title={review?"Your delivery details":"Choose delivery method"}>
          {data?<Text className="text-[13px] text-muted-foreground">Sold by {data.seller.shop_name}</Text>:<Notice>{deliveryMessage}</Notice>}
          {review?<><Text className="font-ui-bold">{method==="door"?"Door delivery":"Seller shop pickup"}</Text>{method==="pickup"&&data?.seller.pickup_station?<Text>{data.seller.pickup_station}{data.seller.pickup_region? " · "+data.seller.pickup_region:""}</Text>:null}<Button variant="tinted" onPress={()=>setReview(false)}>Change delivery</Button></>:<>
            <Choice title="Door delivery" description="Deliver to an address you choose." selected={method==="door"} onPress={()=>setMethod("door")}/>
            <Choice title="Seller shop pickup" description={pickup?.kind==="ready"&&data?data.seller.pickup_station??"Collect from the seller’s shop.":pickup?.kind==="unavailable"?pickup.message:"Checking shop availability…"} selected={method==="pickup"} disabled={pickup?.kind!=="ready"} onPress={()=>setMethod("pickup")}/>
            {method==="pickup"&&pickup?.kind==="ready"&&data?.seller.pickup_region?<Text className="text-[13px] text-muted-foreground">{data.seller.pickup_region}</Text>:null}
          </>}
        </Panel>
        <Panel title={method==="door"?"Delivery address":"Collection contact"}>
          {!addressFresh?<Notice>{addresses.isFetching?"Loading your saved addresses…":"Could not confirm saved addresses. Pull to refresh."}</Notice>:!options.length?<Notice>{method==="pickup"?"Add a saved address for your recipient name and phone.":"Add or choose a valid door-delivery address."}</Notice>:review&&selected?<View className="gap-inline"><Text className="font-ui-bold">{selected.full_name}</Text><Text>{selected.phone}</Text>{method==="door"?<Text className="text-muted-foreground">{selected.address}, {selected.city}, {selected.region}</Text>:null}</View>:options.map(a=><Choice key={a.id} title={a.full_name+(a.is_default?" · Default":"")} description={method==="door"?[a.phone,a.address,a.city,a.region].join(" · "):[a.phone,a.label||a.city].join(" · ")} selected={selected?.id===a.id} onPress={()=>setSelectedId(a.id)}/>)}
          {!review?<>
            {addressFresh&&selected?<Button variant="ghost" onPress={()=>router.push({pathname:"/customer-address",params:{id:selected.id}})}>Edit selected address</Button>:null}
            <Button variant="tinted" onPress={()=>router.push("/customer-address")}>Add address</Button>
            {page>0||addresses.data?.hasMore?<View className="flex-row justify-between gap-stack">
              <Button disabled={page===0} className={page===0?"opacity-40":""} variant="ghost" onPress={()=>{setSelectedId("");setPage(p=>Math.max(0,p-1));}}>Previous</Button>
              <Text className="self-center text-muted-foreground">Page {page+1}</Text>
              <Button disabled={!addresses.data?.hasMore} className={!addresses.data?.hasMore?"opacity-40":""} variant="ghost" onPress={()=>{setSelectedId("");setPage(p=>p+1);}}>Next</Button>
            </View>:null}
          </>:null}
          {quote?.kind==="unavailable"?<Notice>{quote.message}</Notice>:quote?.kind==="ready"?<View className="gap-inline rounded-control bg-primary/10 p-item"><Text className="font-ui-bold text-primary">{method==="door"?"Delivery":"Pickup"} fee · {formatPrice(quote.fee)}</Text><Text className="text-[13px]">{quote.date?"Estimated arrival: "+dateLabel(quote.date):method==="pickup"?"Collection date to be confirmed":"Delivery date to be confirmed"}</Text></View>:null}
        </Panel>
        {review?<Panel title={`Order items (${shop.count})`}>
          {basket.items.map(({product,qty})=><View className="flex-row items-center gap-item border-b-hairline border-border pb-item" key={product.id}>
            <View className="h-[64px] w-[64px] overflow-hidden rounded-control bg-background"><RemotePhoto uri={product.image} label={product.name}/></View>
            <View className="flex-1 gap-inline"><Text numberOfLines={2} className="font-ui-medium">{product.name}</Text><Text className="text-[13px] text-muted-foreground">Qty {qty} · {formatPrice(product.price)} each</Text><Text className="font-ui-bold">{formatPrice(Math.round(product.price*100)*qty/100)}</Text></View>
          </View>)}
        </Panel>:null}
        <Panel title="Order summary">
          <SummaryLine title="Items subtotal" amount={formatPrice(basket.subtotal)}/>
          <SummaryLine title={method==="door"?"Delivery fee":"Pickup fee"} amount={quote?.kind==="ready"?formatPrice(quote.fee):"Not confirmed"}/>
          <View className="h-hairline bg-border"/>
          <SummaryLine title="Estimated total" amount={total===null?"—":formatPrice(total)} bold/>
          <Text className="text-[12px] leading-[18px] text-muted-foreground">Before vouchers or store credit. Final price, availability, payment eligibility and delivery will be confirmed by Kivora at checkout.</Text>
        </Panel>
      </>}
      <CheckoutPayment userId={userId} visible={review} quote={review?paymentQuote:null}/>
    </ScrollView>
    <View className="border-t-hairline border-border bg-card" style={{paddingBottom:Math.max(insets.bottom,space.item)}}>
      <View style={[readable,{paddingHorizontal:space.item,paddingTop:space.item,gap:space.stack}]}>
        {review?<Button variant="tinted" onPress={()=>router.navigate("/(tabs)/cart")}>Back to cart</Button>:<Button disabled={!ready} className={!ready?"opacity-50":""} onPress={()=>setReview(true)}>Review order</Button>}
        {review?<Text className="text-center text-[12px] text-muted-foreground">Check payment status before starting another order.</Text>:null}
        {!ready&&reviewBlocker?<Text accessibilityLiveRegion="polite" className="text-center text-[12px] leading-[16px] text-muted-foreground">{reviewBlocker}</Text>:null}
        {!ready?<Button variant="ghost" disabled={busy} className={busy?"opacity-60":""} onPress={refresh}>{busy?"Checking checkout…":"Refresh checkout"}</Button>:null}
      </View>
    </View>
  </View>;
}
export default function CheckoutScreen(){
  const auth=useAuth(),header=useScreenHeader("Checkout"),colors=useThemeColors();
  return <><Stack.Screen options={header}/>{auth.status==="signed-in"?<Review key={auth.user.id} userId={auth.user.id}/>:<View style={[readable,{padding:space.item,gap:space.item}]} className="flex-1 justify-center bg-background">
    {auth.status==="loading"?<ActivityIndicator color={colors.primary}/>:<Panel title={auth.status==="guest"?"Sign in to continue":"Account unavailable"}>
      <Text className="text-muted-foreground">{auth.status==="guest"?"Use your Kivora account to access your saved delivery addresses.":"We could not verify your account. Please try again."}</Text>
      {auth.status==="guest"?<Button onPress={()=>router.push("/sign-in")}>Sign in</Button>:<Button onPress={()=>void auth.retry()}>Try again</Button>}
      <Button variant="ghost" onPress={()=>router.navigate("/(tabs)/cart")}>Back to cart</Button>
    </Panel>}
  </View>}</>;
}
