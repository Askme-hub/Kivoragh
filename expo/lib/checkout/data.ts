import {useQuery} from "@tanstack/react-query";
import {useFocusEffect} from "expo-router";
import {useCallback} from "react";
import {readRows} from "@/lib/catalog/rest";
import {isProductId} from "@/lib/catalog/queries";
import type {DeliveryData,Seller,Rate,Zone} from "./model";

// Only public-approved seller shipping information and product classification.
// All responses are read-only, scoped, complete and independently checked.
export function useCheckoutDelivery(sellerId:string,productIds:string[]){
  const ids=[...new Set(productIds)].sort();
  const enabled=isProductId(sellerId)&&ids.length>0&&ids.every(isProductId);
  const query=useQuery({
    queryKey:["checkout-delivery",sellerId,ids],
    enabled,staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:"always",refetchInterval:enabled?30_000:false,
    queryFn:async({signal}):Promise<DeliveryData>=>{
      if(!enabled)throw Error("Invalid seller");
      const sellerFilter=encodeURIComponent("eq."+sellerId);
      const [seller,rates,classification,zones]=await Promise.all([
        readRows<Seller>("seller_profiles","select=user_id,shop_name,door_delivery_fee,pickup_enabled,pickup_station,pickup_region,pickup_fee&user_id="+sellerFilter,{signal,count:true}),
        readRows<Rate>("seller_regional_delivery","select=seller_id,region,delivery_enabled,delivery_fee,delivery_days,cod_enabled&seller_id="+sellerFilter,{signal,count:true}),
        readRows<{id:string;seller_id:string;product_type:string}>("storefront_product_prices","select=id,seller_id,product_type&approval_status=eq.approved&id="+encodeURIComponent("in.("+ids.join(",")+")"),{signal,count:true}),
        readRows<Zone>("delivery_zones","select=fee,regions&order=sort.asc",{signal,count:true}),
      ]);
      if(![seller,rates,classification,zones].every(r=>Array.isArray(r.rows)&&r.total===r.rows.length))throw Error("Incomplete delivery data");
      if(seller.rows.length!==1||seller.rows[0].user_id!==sellerId||typeof seller.rows[0].shop_name!=="string"||!seller.rows[0].shop_name.trim()||rates.rows.some(r=>r.seller_id!==sellerId))throw Error("Unknown seller");
      if(classification.rows.length!==ids.length||new Set(classification.rows.map(r=>r.id)).size!==ids.length||classification.rows.some(r=>!ids.includes(r.id)||r.seller_id!==sellerId||r.product_type!=="marketplace"))throw Error("Product classification changed");
      return {seller:seller.rows[0],rates:rates.rows,zones:zones.rows};
    },
  });
  const {refetch}=query;
  const key=ids.join(",");
  useFocusEffect(useCallback(()=>{if(enabled)void refetch();},[enabled,sellerId,key,refetch]));
  return query;
}
