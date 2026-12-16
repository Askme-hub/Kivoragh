import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Pressable,RefreshControl,ScrollView,useWindowDimensions,View } from "react-native";
import { Notice } from "@/components/kivora/Notice";
import { RemotePhoto } from "@/components/kivora/RemotePhoto";
import { ShopHeader } from "@/components/kivora/ShopHeader";
import { useTabInsets } from "@/components/kivora/TabScreen";
import { Text } from "@/components/ui/Text";
import { useCategories,useProductPreview,useRefresh,useSubcategories,type Category,type Subcategory } from "@/lib/catalog/hooks";
import { readable } from "@/lib/layout";
import { categoryLayout } from "@/lib/storefront-layout";
import { symbolProps } from "@/lib/symbols";
import { space,useThemeColors } from "@/lib/theme";

function browse(category?:string,subcategoryId?:string){router.push({pathname:"/products",params:{...(category?{category}:{}),...(subcategoryId?{subcategoryId}:{})}});}
function groupByName(items:Subcategory[]){
  const groups=new Map<string,{title:string;items:Subcategory[]}>();
  for(const item of items){const title=item.group_name?.trim()||"More in this category",key=title.toLowerCase();const group=groups.get(key)??{title,items:[]};group.items.push(item);groups.set(key,group);}
  return [...groups.values()];
}
function Tile({name,image,width,onPress}:{name:string;image:string|null|undefined;width:number;onPress:()=>void}){
  const colors=useThemeColors();
  return <Pressable accessibilityRole="button" accessibilityLabel={name} onPress={onPress} style={{width}} className="gap-stack active:opacity-70">
    <View className="items-center justify-center overflow-hidden rounded-[10px] bg-muted" style={{aspectRatio:1}}>
      {image?<RemotePhoto uri={image}/>:<SymbolView {...symbolProps("square.grid.2x2")} size={27} tintColor={colors.mutedForeground}/>}
    </View>
    <Text numberOfLines={2} className="min-h-[34px] text-center text-[13px] leading-[17px]">{name}</Text>
  </Pressable>;
}
function Panel({category,tileWidth}:{category:Category;tileWidth:number}){
  const colors=useThemeColors();
  const sub=useSubcategories(category.id);
  const groups=groupByName(sub.data??[]);
  const fallback=sub.isError||sub.isSuccess&&!groups.length;
  const preview=useProductPreview(category.name,6,fallback);
  const [expanded,setExpanded]=useState<Record<string,boolean>>({});
  return <View className="gap-stack">
    <Pressable accessibilityRole="button" onPress={()=>browse(category.name)} className="min-h-[54px] flex-row items-center gap-item rounded-[12px] bg-card px-item py-stack">
      <View className="flex-1"><Text className="font-ui-bold text-[16px] leading-[21px]">{category.name}</Text><Text className="text-[12px] text-muted-foreground">Browse all products</Text></View>
      <SymbolView {...symbolProps("arrow.right")} size={23} tintColor={colors.primary}/>
    </Pressable>
    {sub.isPending?<View className="flex-row flex-wrap gap-stack rounded-[12px] bg-card p-stack">{[0,1,2,3].map(i=><View key={i} style={{width:tileWidth,height:tileWidth}} className="rounded-[10px] bg-muted"/>)}</View>:null}
    {groups.map(group=><View key={group.title} className="overflow-hidden rounded-[12px] bg-card">
      <View className="min-h-[48px] flex-row items-center gap-stack border-b-hairline border-border px-stack py-stack">
        <Text accessibilityRole="header" className="flex-1 font-ui-bold text-[15px] leading-[20px]">{group.title}</Text>
        {group.items.length>6?<Pressable accessibilityRole="button" accessibilityLabel={(expanded[group.title]?"Show fewer ":"Show all ")+group.title} onPress={()=>setExpanded(old=>({...old,[group.title]:!old[group.title]}))} className="min-h-[44px] justify-center px-inline"><Text className="font-ui-medium text-[12px] text-primary">{expanded[group.title]?"Less":"See all"}</Text></Pressable>:null}
      </View>
      <View className="flex-row flex-wrap gap-stack p-stack">{(expanded[group.title]?group.items:group.items.slice(0,6)).map(item=><Tile key={item.id} name={item.name} image={item.image_url} width={tileWidth} onPress={()=>browse(category.name,item.id)}/>)}</View>
    </View>)}
    {sub.isError?<Notice message="Sections unavailable." action={{label:"Retry",onPress:()=>void sub.refetch()}}/>:null}
    {fallback?<View className="gap-stack rounded-[12px] bg-card p-stack">
      <Text accessibilityRole="header" className="font-ui-bold text-[15px]">Explore products</Text>
      {preview.isPending?<View className="h-[90px] rounded-control bg-muted"/>:preview.isError?<Notice message="Products unavailable." action={{label:"Retry",onPress:()=>void preview.refetch()}}/>:preview.data?.length?<View className="flex-row flex-wrap gap-stack">{preview.data.map(p=><Tile key={p.id} name={p.name} image={p.image} width={tileWidth} onPress={()=>router.push({pathname:"/product/[id]",params:{id:p.id}})}/>)}</View>:<Text className="py-stack text-[13px] text-muted-foreground">No available products right now.</Text>}
    </View>:null}
  </View>;
}

export default function CategoriesScreen(){
  const {width}=useWindowDimensions();
  const {sidebar,tileWidth}=categoryLayout(width);
  const {bottom}=useTabInsets();
  const colors=useThemeColors();
  const categories=useCategories();
  const refresh=useRefresh();
  const [selectedId,setSelectedId]=useState("");
  const items=categories.data??[];
  const selected=items.find(c=>c.id===selectedId)??items[0];
  return <View className="flex-1 bg-card">
    <ShopHeader/>
    <View className="flex-1 flex-row bg-muted" style={readable}>
      <ScrollView className="border-r-hairline border-border bg-card" style={{width:sidebar,flexGrow:0}} contentContainerStyle={{paddingBottom:bottom+space.group}} contentInsetAdjustmentBehavior="automatic" showsVerticalScrollIndicator={false}>
        {categories.isPending?[0,1,2,3,4,5].map(n=><View key={n} className="m-stack h-[54px] rounded-control bg-muted"/>):items.map(c=>{
          const active=selected?.id===c.id;
          return <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={c.name} accessibilityState={{selected:active}} onPress={()=>setSelectedId(c.id)}
            className={`min-h-[72px] justify-center gap-inline border-b-hairline border-border px-stack py-stack ${active?"bg-primary-soft":"bg-card active:bg-muted"}`}
            style={{borderLeftWidth:4,borderLeftColor:active?colors.primary:"transparent"}}>
            <Text className={`text-[13px] leading-[18px] ${active?"font-ui-bold text-primary":"font-ui-medium"}`}>{c.name}</Text>
          </Pressable>;
        })}
        <Pressable accessibilityRole="button" onPress={()=>browse()} className="min-h-[54px] justify-center border-b-hairline border-border p-stack"><Text className="font-ui-bold text-[13px] text-primary">All products</Text></Pressable>
        <Pressable accessibilityRole="button" onPress={()=>router.push("/food")} className="min-h-[54px] justify-center border-b-hairline border-border p-stack"><Text className="font-ui-bold text-[13px] text-primary">Kivora Food</Text></Pressable>
      </ScrollView>
      <ScrollView key={selected?.id??"loading"} className="flex-1" contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{padding:space.stack,paddingBottom:bottom+space.group}}
        refreshControl={<RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} tintColor={colors.primary} colors={[colors.primary]}/>}>
        {selected?<Panel key={selected.id} category={selected} tileWidth={tileWidth}/>:categories.isPending?<View className="gap-stack"><View className="h-[54px] rounded-control bg-card"/><View className="h-[160px] rounded-control bg-card"/></View>:<Notice message={categories.isError?"Categories unavailable.":"No categories yet."} action={{label:"Retry",onPress:()=>void categories.refetch()}}/>}
      </ScrollView>
    </View>
  </View>;
}
