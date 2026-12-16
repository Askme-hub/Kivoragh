import { router } from "expo-router";
import type { BottomTabBarProps } from "expo-router/js-tabs";
import { SymbolView } from "expo-symbols";
import { Pressable,Text,View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useThemeColors } from "@/lib/theme";
import { useToastClearance } from "@/lib/toast-clearance";
import type { TabAction } from "./tab-action-shared";

const BAR_HEIGHT=64;
export function useTabBarClearance(){return BAR_HEIGHT+useSafeAreaInsets().bottom;}

/** Kivora's full-width navigation, with a small active-tab rail instead of floating glass. */
export function FloatingTabBar({state,descriptors,emitter,navigateToTab,action}:BottomTabBarProps&{action?:TabAction}){
  const colors=useThemeColors();
  const insets=useSafeAreaInsets();
  useToastClearance(BAR_HEIGHT);
  const routes=state.routes.filter(route=>{
    const options=descriptors[route.key].options as {href?:string|null;tabBarItemStyle?:{display?:string}};
    return options.href!==null&&options.tabBarItemStyle?.display!=="none";
  });
  return <View style={{position:"absolute",left:0,right:0,bottom:0,backgroundColor:colors.card,borderTopWidth:1,borderColor:colors.border,paddingBottom:insets.bottom}}>
    <View accessibilityRole="tablist" style={{height:BAR_HEIGHT,flexDirection:"row",width:"100%",maxWidth:640,alignSelf:"center"}}>
      {routes.map(route=>{
        const {options}=descriptors[route.key];
        const focused=state.routes[state.index]?.key===route.key;
        const tint=focused?(options.tabBarActiveTintColor??colors.primary):colors.mutedForeground;
        const label=typeof options.tabBarLabel==="string"?options.tabBarLabel:(options.title??route.name);
        const badge=options.tabBarBadge;
        return <Pressable key={route.key} accessibilityRole="tab" accessibilityState={{selected:focused}} accessibilityLabel={options.tabBarAccessibilityLabel??label}
          onPress={()=>{const event=emitter.emit({type:"tabPress",target:route.key,canPreventDefault:true});if(!focused&&!event.defaultPrevented)navigateToTab(route.key);}}
          style={{flex:1,minWidth:0,minHeight:44,alignItems:"center",justifyContent:"center",gap:4,paddingHorizontal:2}}>
          {focused?<View style={{position:"absolute",top:0,width:28,height:3,borderBottomLeftRadius:3,borderBottomRightRadius:3,backgroundColor:colors.primary}}/>:null}
          <View>
            {options.tabBarIcon?.({focused,color:tint,size:24})}
            {badge!=null?<View style={{position:"absolute",top:-5,right:-9,minWidth:18,height:18,borderRadius:9,paddingHorizontal:4,alignItems:"center",justifyContent:"center",backgroundColor:colors.primary}}><Text style={{color:colors.primaryForeground,fontSize:10,fontFamily:"Ubuntu_700Bold"}}>{String(badge)}</Text></View>:null}
          </View>
          <Text numberOfLines={1} style={{fontSize:11.5,fontFamily:focused?"Ubuntu_700Bold":"Ubuntu_500Medium",color:tint}}>{label}</Text>
        </Pressable>;
      })}
      {action?<Pressable accessibilityRole="button" accessibilityLabel={action.title} onPress={()=>router.push(action.href)} style={{width:56,alignItems:"center",justifyContent:"center"}}><SymbolView name={{web:action.web} as never} size={26} tintColor={colors.primary}/></Pressable>:null}
    </View>
  </View>;
}
