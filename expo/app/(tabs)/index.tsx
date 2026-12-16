import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { FlatList, Pressable, RefreshControl, ScrollView, View } from "react-native";
import { EssentialTile } from "@/components/kivora/EssentialTile";
import { FlashBand } from "@/components/kivora/FlashBand";
import { Notice } from "@/components/kivora/Notice";
import { ProductRail, ProductRailSkeleton } from "@/components/kivora/ProductRail";
import { PromoSlider } from "@/components/kivora/PromoSlider";
import { RemotePhoto } from "@/components/kivora/RemotePhoto";
import { ShopHeader } from "@/components/kivora/ShopHeader";
import { useTabInsets } from "@/components/kivora/TabScreen";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { useCategories,useProductPreview,useRefresh,type Category } from "@/lib/catalog/hooks";
import { SUPPORT_PHONE,telHref } from "@/lib/config";
import { readable } from "@/lib/layout";
import { openExternal } from "@/lib/links";
import { symbolProps } from "@/lib/symbols";
import { space,useThemeColors } from "@/lib/theme";

function openCategory(name:string){router.push({pathname:"/products",params:{category:name}});}
function CollectionHeading({title,subtitle,onPress,inverse=false}:{title:string;subtitle?:string;onPress:()=>void;inverse?:boolean}){
  const colors=useThemeColors();
  return <View className="flex-row items-center gap-item px-item">
    <View className="min-w-0 flex-1">
      <Text accessibilityRole="header" className={`font-ui-bold text-[23px] leading-[29px] ${inverse?"text-white":"text-foreground"}`}>{title}</Text>
      {subtitle?<Text className={`mt-inline text-[13px] leading-[18px] ${inverse?"text-white/85":"text-muted-foreground"}`}>{subtitle}</Text>:null}
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel={"Browse "+title} onPress={onPress} className={`h-[44px] w-[44px] items-center justify-center rounded-[14px] ${inverse?"bg-white":"bg-primary-soft"}`}>
      <SymbolView {...symbolProps("arrow.right")} size={22} tintColor={inverse?"#58311d":colors.primary}/>
    </Pressable>
  </View>;
}
function Collection({title,category,tone="light",subtitle}:{title:string;category?:string;tone?:"light"|"ink"|"orange";subtitle?:string}) {
  const query=useProductPreview(category,8);
  const inverse=tone!=="light";
  const items=query.data??[];
  if(category&&query.isSuccess&&!items.length)return null;
  return <View className={`mx-item gap-item overflow-hidden rounded-[18px] py-item ${tone==="ink"?"bg-[#293d40]":tone==="orange"?"bg-[#ad4517]":"bg-[#fff0e3] dark:bg-[#38251c]"}`}>
    <CollectionHeading title={title} subtitle={subtitle} inverse={inverse} onPress={()=>category?openCategory(category):router.push("/products")}/>
    {query.isPending?<ProductRailSkeleton/>:query.isError&&!items.length?<Notice message="Products could not be loaded." action={{label:"Retry",onPress:()=>void query.refetch()}}/>:items.length?<ProductRail items={items}/>:<Notice message="No products available right now."/>}
  </View>;
}
function CategoryStrip({categories,pending,failed,retry}:{categories:Category[];pending:boolean;failed:boolean;retry:()=>void}){
  return <View className="gap-item py-stack">
    <CollectionHeading title="Explore categories" onPress={()=>router.navigate("/categories")}/>
    {pending?<View className="flex-row gap-stack px-item">{[0,1,2,3].map(n=><View key={n} className="h-[92px] w-[90px] rounded-[15px] bg-muted"/>)}</View>:failed?<Notice message="Categories could not be loaded." action={{label:"Retry",onPress:retry}}/>:
      <FlatList horizontal data={categories} keyExtractor={c=>c.id} showsHorizontalScrollIndicator={false}
        contentContainerStyle={{paddingHorizontal:space.item,gap:space.item}}
        renderItem={({item})=><Pressable accessibilityRole="button" accessibilityLabel={item.name} onPress={()=>openCategory(item.name)} className="w-[90px] gap-stack active:opacity-70">
          <View className="h-[82px] overflow-hidden rounded-[15px] bg-muted"><RemotePhoto uri={item.image_url} fit="cover"/></View>
          <Text numberOfLines={2} className="text-center font-ui-medium text-[12px] leading-[16px]">{item.name}</Text>
        </Pressable>}/>}
  </View>;
}

export default function HomeScreen(){
  const {bottom}=useTabInsets();
  const colors=useThemeColors();
  const categories=useCategories();
  const refresh=useRefresh();
  const all=categories.data??[];
  const priorities=["phones-tablets","fashion","home-office","electronics","groceries"];
  const featured=[...all.filter(c=>priorities.includes(c.slug)).sort((a,b)=>priorities.indexOf(a.slug)-priorities.indexOf(b.slug)),...all.filter(c=>!priorities.includes(c.slug))].slice(0,3);
  // Virtualize the vertical collection list. A Quick view should not mount every
  // product rail and its rating queries before the first screen is visible.
  type HomeSection = {key:string;kind:"flash"|"latest"|"categories"} | {key:string;kind:"collection";category:Category;index:number};
  const sections:HomeSection[]=[
    {key:"flash",kind:"flash"},{key:"latest",kind:"latest"},{key:"categories",kind:"categories"},
    ...featured.map((category,index)=>({key:category.id,kind:"collection" as const,category,index}))
  ];
  const header=<View className="gap-item pb-item">
      <Pressable accessibilityRole="button" accessibilityLabel={"Call Kivora "+SUPPORT_PHONE} onPress={()=>openExternal(telHref(SUPPORT_PHONE))} className="mx-item flex-row items-center gap-stack rounded-[12px] bg-muted px-item py-stack">
        <SymbolView {...symbolProps("phone")} size={18} tintColor={colors.primary}/>
        <Text className="flex-1 font-ui-bold text-[14px] leading-[20px]">Call to order: {SUPPORT_PHONE}</Text>
        <SymbolView {...symbolProps("chevron.right")} size={16} tintColor={colors.mutedForeground}/>
      </Pressable>
      <PromoSlider/>
      <View className="mx-item gap-item overflow-hidden rounded-[18px] bg-[#fff0e3] py-item dark:bg-[#38251c]">
        <Text accessibilityRole="header" className="px-item font-ui-bold text-[21px] leading-[27px] text-[#a74713] dark:text-[#ffb078]">The Kivora essentials</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-stack px-item">
          <EssentialTile kind="shop" title="Shop Kivora" caption="Explore products" color="#b84c16" onPress={()=>router.navigate("/categories")}/>
          <EssentialTile kind="delivery" title="Delivery options" caption="Door or shop pickup" color="#22766d" onPress={()=>router.push("/delivery")}/>
          <EssentialTile kind="support" title="Call to order" caption="Speak to us" color="#81516f" onPress={()=>openExternal(telHref(SUPPORT_PHONE))}/>
          <EssentialTile kind="food" title="Kivora Food" caption="Order local food" color="#936021" onPress={()=>router.push("/food")}/>
        </ScrollView>
      </View>
  </View>;
  return <View className="flex-1 bg-card">
    <ShopHeader/>
    <FlatList<HomeSection>
      className="flex-1" data={sections} keyExtractor={section=>section.key}
      initialNumToRender={2} maxToRenderPerBatch={1} windowSize={3} removeClippedSubviews={false}
      ListHeaderComponent={header}
      renderItem={({item})=>{
        if(item.kind==="flash")return <FlashBand/>;
        if(item.kind==="latest")return <Collection title="New on Kivora" subtitle="Latest products from local sellers" tone="ink"/>;
        if(item.kind==="categories")return <CategoryStrip categories={all} pending={categories.isPending} failed={categories.isError&&!all.length} retry={()=>void categories.refetch()}/>;
        if(item.kind==="collection")return <Collection title={item.category.name} category={item.category.name} tone={item.index===1?"orange":"light"}/>;
        return null;
      }}
      ItemSeparatorComponent={()=> <View style={{height:space.item}}/>}
      ListFooterComponent={<Button variant="tinted" className="mx-item mt-item min-h-[48px]" onPress={()=>router.push("/products")}>Browse all products</Button>}
      contentInsetAdjustmentBehavior="automatic" showsVerticalScrollIndicator={false}
      contentContainerStyle={[readable,{paddingTop:space.stack,paddingBottom:bottom+space.group}]}
      refreshControl={<RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} tintColor={colors.primary} colors={[colors.primary]}/>}/>
  </View>;
}
