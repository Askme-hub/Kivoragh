import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useToast } from "@/components/ui/Toast";
import { success, tick } from "@/lib/haptics";
import type { Product } from "@/lib/catalog/pricing";
import { addLine, cartCount, changeQty, decodeShopping, emptyShopping, encodeShopping, removeWish, restoreLine, saveWish, type ShoppingState } from "./model";

const KEY = "kivora.native.shopping.v1";
type Shopping = ShoppingState & {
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

  const toggleWish = useCallback((p: Product) => {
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

  const value = useMemo(() => ({ ...state, ready, storageError, count: cartCount(state), add, quantity, remove, toggleWish }), [state, ready, storageError, add, quantity, remove, toggleWish]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useShopping(): Shopping {
  const value = useContext(Context);
  if (!value) throw new Error("ShoppingProvider missing");
  return value;
}
