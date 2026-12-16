import { router } from "expo-router";
import { RefreshControl,View } from "react-native";
import { EmptyPanel } from "@/components/kivora/EmptyPanel";
import { CartRow,ShoppingLoading } from "@/components/kivora/SavedRows";
import { ProductRail } from "@/components/kivora/ProductRail";
import { SectionHeading } from "@/components/kivora/SectionHeading";
import { TabScreen } from "@/components/kivora/TabScreen";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { formatPrice } from "@/lib/catalog/pricing";
import { useLiveSavedProducts } from "@/lib/shopping/live";
import { confirmedSubtotal } from "@/lib/shopping/model";
import { useShopping } from "@/lib/shopping/provider";
import { useThemeColors } from "@/lib/theme";

export default function CartScreen(){
  const shop=useShopping();
  const colors=useThemeColors();
  const live=useLiveSavedProducts(shop.cart.map(line=>line.product.id),shop.ready);
  // Show only refreshed wishlist products in the cart; stale snapshots cannot authorize a purchase.
  const saved=useLiveSavedProducts(shop.wishlist.slice(0,6).map(p=>p.id),shop.wishlistReady);
  const suggestions=saved.confirmed?shop.wishlist.slice(0,6).flatMap(p=>{const item=saved.byId.get(p.id);return item&&item.stock>0?[item]:[]}):[];
  const subtotal=confirmedSubtotal(shop.cart,live.byId,live.confirmed,live.now);
  const amount=shop.ready&&shop.cart.length===0?formatPrice(0):subtotal===null?"—":formatPrice(subtotal);

  return <TabScreen title={shop.count?`Cart (${shop.count})`:"Cart"}
    refreshControl={<RefreshControl refreshing={live.refreshing||saved.refreshing||shop.wishlistRefreshing} onRefresh={()=>{if(shop.cart.length)void live.refetch();if(shop.wishlist.length)void saved.refetch();void shop.refreshWishlist();}} tintColor={colors.primary} colors={[colors.primary]}/>}>
    <View className="gap-item">
      <View className="mx-item overflow-hidden rounded-[14px] border-hairline border-border bg-card">
        <View className="border-b-hairline border-border px-inset py-stack"><Text accessibilityRole="header" className="font-ui-bold text-[13px] text-muted-foreground">Cart summary</Text></View>
        <View className="flex-row items-center justify-between gap-item p-inset">
          <Text className="font-ui-medium text-[16px]">Subtotal</Text><Text className="font-ui-bold text-[22px]">{amount}</Text>
        </View>
        <Text className="px-inset pb-item text-[12px] leading-[18px] text-muted-foreground">{subtotal===null&&shop.cart.length?"Confirm availability or adjust quantities.":"Before delivery and final checkout pricing."}</Text>
      </View>
      {shop.storageError?<Text className="mx-item rounded-control bg-card p-item text-[13px] text-destructive">Device storage is unavailable. Changes may not survive closing the app.</Text>:null}
      {!shop.ready?<ShoppingLoading/>:!shop.cart.length?<EmptyPanel symbol={{ios:"cart",android:"shopping_cart"}} title="Your cart is empty" body="Discover products you love." action={{label:"Start shopping",onPress:()=>router.navigate("/")}}/>:<View className="gap-stack px-item">
        <Text className="font-ui-bold text-[17px]">Items ({shop.count})</Text>
        <Text className="text-[12px] text-muted-foreground">Saved on this device. Stock is not reserved.</Text>
        {!live.confirmed?<View className="gap-stack rounded-control bg-card p-item">
          <Text className="text-[13px] text-muted-foreground">{live.checking?"Checking your items…":"Could not confirm current prices and stock."}</Text>
          {!live.checking?<Button variant="tinted" onPress={()=>void live.refetch()}>Try again</Button>:null}
        </View>:null}
        {shop.cart.map(line=><CartRow key={line.product.id} line={line} live={live.byId.get(line.product.id)} confirmed={live.confirmed} checking={live.checking} now={live.now}/>)}
        <View className="gap-stack rounded-[14px] bg-card p-item">
          <Button onPress={()=>router.push("/checkout")}>Checkout</Button>
          <Text className="text-center text-[12px] text-muted-foreground">Review delivery and the estimated total before payment.</Text>
          <Button variant="tinted" onPress={()=>router.navigate("/")}>Continue shopping</Button>
        </View>
      </View>}
      {shop.wishlist.length>0?<View className="mx-item gap-item overflow-hidden rounded-[14px] bg-card py-item">
        <SectionHeading title={`Wishlist (${shop.wishlist.length})`} onSeeAll={()=>router.navigate("/(tabs)/wishlist")}/>
        {suggestions.length?<ProductRail items={suggestions}/>:shop.wishlistReady&&saved.checking?<View className="mx-item h-[100px] rounded-control bg-muted"/>:<Text className="px-item text-[13px] text-muted-foreground">Open your wishlist to check saved items.</Text>}
      </View>:null}
    </View>
  </TabScreen>;
}
