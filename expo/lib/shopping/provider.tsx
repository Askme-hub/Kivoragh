import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/lib/auth/provider";
import { useNativeWishlist, type SavedProduct } from "@/lib/wishlist/native";
import { success, tick } from "@/lib/haptics";
import type { Product } from "@/lib/catalog/pricing";
import { addLine, cartCount, changeQty, decodeShopping, emptyShopping, encodeShopping, removeWish, restoreLine, saveWish, type ShoppingState } from "./model";

const KEY = "kivora.native.shopping.v1";
type Shopping = Omit<ShoppingState,"wishlist"> & {
  wishlist: SavedProduct[]; wishlistReady:boolean; wishlistSignedIn:boolean; wishlistLoading:boolean; wishlistBusy:boolean; wishlistError:boolean; wishlistMessage:string; wishlistRefreshing:boolean; localWishCount:number; importLocalWishes:()=>Promise<void>; refreshWishlist:()=>Promise<void>;
  ready: boolean; storageError: boolean; count: number;
  add: (product: Product) => void;
  quantity: (id: string, qty: number, live?: Product) => void;
  remove: (id: string) => void;
  toggleWish: (product: Product) => void;
};
const Context = createContext<Shopping | null>(null);

export function ShoppingProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(emptyShopping);
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const ref = useRef(state);
  const readyRef = useRef(false);
  const canPersist = useRef(true);
  const writes = useRef(Promise.resolve());
  const toast = useToast();
  const auth=useAuth();
  const owner=auth.status==="signed-in"?auth.user.id:null;
  const guest=auth.status==="guest";
  const account=useNativeWishlist(owner);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(KEY).then((raw) => {
      if (!active) return;
      ref.current = decodeShopping(raw);
      setState(ref.current);
    }).catch(() => {
      if (!active) return;
      canPersist.current = false;
      setStorageError(true);
    }).finally(() => {
      if (!active) return;
      readyRef.current = true;
      setReady(true);
    });
    return () => { active = false; };
  }, []);

  const apply = useCallback((update: (before: ShoppingState) => ShoppingState) => {
    if (!readyRef.current) return false;
    const next = update(ref.current);
    if (next === ref.current) return false;
    ref.current = next;
    setState(next);
    if (canPersist.current) {
      const packed = encodeShopping(next);
      writes.current = writes.current.then(() => AsyncStorage.setItem(KEY, packed)).then(() => setStorageError(false)).catch(() => setStorageError(true));
    }
    return true;
  }, []);

  const remove = useCallback((id: string) => {
    const line = ref.current.cart.find((x) => x.product.id === id);
    if (!line || !apply((s) => changeQty(s, id, 0))) return;
    tick();
    toast.show({ message: "Removed from cart", action: { label: "Undo", onPress: () => { apply((s) => restoreLine(s, line)); } } });
  }, [apply, toast]);

  const add = useCallback((p: Product) => {
    if (apply((s) => addLine(s, p))) {
      success();
      toast.show({ message: "Added to cart", symbol: "cart.fill" });
    } else toast.show({ message: p.productType === "food" ? "Food ordering is not ready yet" : "Item could not be added. Check stock and price.", symbol: "info.circle" });
  }, [apply, toast]);

  const quantity = useCallback((id: string, qty: number, live?: Product) => {
    if (qty === 0) { remove(id); return; }
    if (apply((s) => changeQty(s, id, qty, live))) tick();
  }, [apply, remove]);

  const toggleLocalWish = useCallback((p: Product) => {
    const saved = ref.current.wishlist.find((x) => x.id === p.id);
    if (saved) {
      if (!apply((s) => removeWish(s, p.id))) return;
      tick();
      toast.show({ message: "Removed from wishlist", action: { label: "Undo", onPress: () => { apply((s) => saveWish(s, saved)); } } });
    } else if (apply((s) => saveWish(s, p))) {
      tick();
      toast.show({ message: "Saved to wishlist", symbol: "heart.fill" });
    } else toast.show({ message: "Could not save this item", symbol: "info.circle" });
  }, [apply, toast]);

  const toggleWish=(p:Product)=>{
    if(guest){toggleLocalWish(p);return;}
    if(!owner||!account.ready||account.busy)return;
    const save=!account.items.some(w=>w.id===p.id);
    void account.change([p],save).then(ids=>{
      if(ids.includes(p.id)){tick();toast.show({message:save?"Saved to wishlist":"Removed from wishlist",symbol:save?"heart.fill":"checkmark"});}
      else toast.show({message:"Wishlist change not confirmed. Please refresh.",symbol:"info.circle"});
    });
  };
  const importLocalWishes=async()=>{
    if(!owner||!ready||!account.ready||account.busy)return;
    const confirmed=await account.change(ref.current.wishlist,true);
    if(confirmed.length){
      const ids=new Set(confirmed);
      apply(s=>({...s,wishlist:s.wishlist.filter(p=>!ids.has(p.id))}));
      toast.show({message:confirmed.length+" device favourites imported",symbol:"checkmark"});
    }else toast.show({message:"No items imported. Please retry.",symbol:"info.circle"});
  };
  // Account wishlist lives only in the private, user-keyed query cache, not in AsyncStorage.
  const value:Shopping={...state,ready,storageError,count:cartCount(state),add,quantity,remove,toggleWish,
    wishlist:owner?account.items:guest?state.wishlist:[],
    wishlistReady:guest?ready:account.ready,wishlistSignedIn:!!owner,wishlistLoading:auth.status==="loading"||account.loading||!ready,
    wishlistBusy:account.busy,wishlistError:auth.status==="unavailable"||account.error,wishlistMessage:auth.status==="unavailable"?"Reconnect to verify your account.":account.message,
    wishlistRefreshing:account.refreshing,localWishCount:owner?state.wishlist.length:0,importLocalWishes,
    refreshWishlist:async()=>{if(auth.status==="unavailable")await auth.retry();else await account.refresh();},
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useShopping(): Shopping {
  const value = useContext(Context);
  if (!value) throw new Error("ShoppingProvider missing");
  return value;
}

