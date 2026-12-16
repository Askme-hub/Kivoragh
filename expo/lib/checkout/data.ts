import {useQuery} from "@tanstack/react-query";
import {useFocusEffect} from "expo-router";
import {useCallback} from "react";
import {authClient} from "@/lib/auth/client";
import {isProductId} from "@/lib/catalog/queries";
import {CheckoutDeliveryError,readCheckoutDelivery} from "./read";
import type {DeliveryData} from "./model";

// These are signed-in checkout reads, not public catalogue reads. Scope the
// cache to the verified user so AuthProvider clears it on sign-out/switch.
export function useCheckoutDelivery(userId:string,sellerId:string,productIds:string[]){
  const ids=[...new Set(productIds)].sort();
  const enabled=isProductId(userId)&&isProductId(sellerId)&&userId!==sellerId&&ids.length>0&&ids.every(isProductId);
  const query=useQuery({
    queryKey:["private","checkout-delivery",userId,sellerId,ids],
    enabled,staleTime:0,retry:false,refetchOnMount:"always",refetchOnWindowFocus:"always",refetchInterval:enabled?30_000:false,
    queryFn:async({signal}):Promise<DeliveryData>=>{
      if(!enabled)throw new CheckoutDeliveryError("Invalid checkout.");
      const {data,error}=await authClient.getSession();
      if(error)throw new CheckoutDeliveryError("Sign in again to confirm seller delivery.");
      return readCheckoutDelivery(userId,data.session,sellerId,ids,signal);
    },
  });
  const {refetch}=query;
  const key=ids.join(",");
  useFocusEffect(useCallback(()=>{if(enabled)void refetch({cancelRefetch:false});},[enabled,userId,sellerId,key,refetch]));
  return query;
}
