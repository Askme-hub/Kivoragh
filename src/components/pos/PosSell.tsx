import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { BarcodeScanner } from "./BarcodeScanner";
import { PhonePair } from "./PhoneScanner";
import { CashierShiftPanel, useStaffShifts } from "./StaffShifts";
import {
  Search,
  Minus,
  Plus,
  Trash2,
  Loader2,
  Printer,
  MessageCircle,
  Receipt,
  X,
  ShoppingCart,
  Banknote,
  ScanBarcode,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { formatGHC } from "@/lib/store";
import { toast } from "sonner";
import { beep, chime, errorBuzz } from "@/lib/pos-sound";
import { PauseCircle, PlayCircle } from "lucide-react";

type Product = {
  id: string;
  name: string;
  price: number;
  stock: number;
  image_url: string | null;
  category: string | null;
  approval_status?: string | null;
  barcode?: string | null;
};
type Line = { product_id: string; name: string; price: number; qty: number };
type Sale = {
  id: string;
  cashier_name?: string | null;
  receipt_number: string;
  subtotal: number;
  discount: number;
  total: number;
  payment_method: string;
  customer_name: string | null;
  customer_phone: string | null;
  items: Line[];
  created_at: string;
};

const PAY_LABEL: Record<string, string> = {
  cash: "Cash",
  momo: "MoMo",
  card: "Card",
};

export type StaffPosContext = { membership_id: string; seller_id: string; shop_name: string; logo_url: string | null; location: string | null; employee_name: string; role: string; can_discount: boolean };
type StaffPendingSale = { version?: 2; shiftId?: string; requestId: string; items: { product_id: string; qty: number; expected_price?: number }[]; method: "cash" | "momo" | "card" };
const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function parseStaffPending(raw:string):StaffPendingSale {
  const v=JSON.parse(raw) as StaffPendingSale;
  if(!v||!uuidPattern.test(v.requestId)||!Array.isArray(v.items)||v.items.length<1||v.items.length>100||
      !["cash","momo","card"].includes(v.method)|| (v.shiftId!==undefined&&!uuidPattern.test(v.shiftId))||
      (v.version!==undefined&&v.version!==2)||v.items.some(i=>!i||!uuidPattern.test(i.product_id)||!Number.isInteger(i.qty)||i.qty<1||i.qty>999999)||
      (v.version===2&&(!v.shiftId||v.items.some(i=>typeof i.expected_price!=="number"||!Number.isFinite(i.expected_price)||i.expected_price<0))))throw new Error("Invalid saved request");
  return v;
}
export function PosSell({ staff }: { staff?: StaffPosContext } = {}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const sellerId = staff?.seller_id ?? user?.id;
  const shifts = useStaffShifts(staff ? user?.id : undefined, staff?.seller_id);
  const activeShift = staff && !shifts.isError ? shifts.data?.find(s=>s.status==="open"&&s.membership_id===staff.membership_id) : undefined;
  const activeShiftId = activeShift?.id;
  const previousShift = useRef<string|undefined>(undefined);
  const [shiftClosing,setShiftClosing]=useState(false);
  const [salesPage,setSalesPage] = useState(0);
  const pendingKey = staff && user ? "pos-staff-pending:" + user.id + ":" + staff.membership_id : null;
  const [pendingSale,setPendingSale] = useState<StaffPendingSale|null>(null);
  const pendingRef = useRef<StaffPendingSale|null>(null);
  const [pendingReady,setPendingReady] = useState(!staff);
  const [pendingError,setPendingError] = useState("");
  const [checkoutNotice,setCheckoutNotice]=useState("");
  const checkoutLock = useRef(false);
  useEffect(()=>{
    if (!staff || !pendingKey) return;
    setPendingReady(false);setPendingError("");
    try {
      const raw=localStorage.getItem(pendingKey);
      const value=raw?parseStaffPending(raw):null;
      pendingRef.current=value;setPendingSale(value);setPendingReady(true);
    }catch{setPendingError("Cannot read the saved checkout request. Ask the store owner to reconcile recent sales before continuing.");}
  },[pendingKey,staff?.membership_id]);
  const searchRef = useRef<HTMLInputElement>(null);

  const [q, setQ] = useState("");
  const [category, setCategory] = useState<string>("all");
  const [inStockOnly, setInStockOnly] = useState(true);
  const [cart, setCart] = useState<Record<string, Line>>({});
  const cartRef = useRef(cart);
  cartRef.current = cart;
  const [pay, setPay] = useState<"cash" | "momo" | "card">("cash");
  const [discount, setDiscount] = useState("");
  const [custName, setCustName] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [cashTendered, setCashTendered] = useState("");
  const [receipt, setReceipt] = useState<Sale | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [held, setHeld] = useState<{ id: string; at: string; label: string; cart: Record<string, Line> }[]>([]);
  const [heldOpen, setHeldOpen] = useState(false);
  const heldKey = user?.id ? (staff ? activeShiftId ? "pos-held:" + user.id + ":" + staff.membership_id + ":" + activeShiftId : null : "pos-held:" + user.id) : null;
  useEffect(()=>{
    if(!staff || !shifts.isSuccess)return;
    if(previousShift.current!==activeShiftId){
      if(previousShift.current!==undefined){
        cartRef.current={};setCart({});setCashTendered("");setCartOpen(false);setScanOpen(false);setHeldOpen(false);
        toast.info("Shift changed. Previous cart cleared.");
      }
      previousShift.current=activeShiftId;
      setShiftClosing(false);
    }
  },[activeShiftId,staff?.membership_id,shifts.isSuccess]);
  useEffect(() => {
    setHeld([]);
    if (!heldKey) return;
    try { const saved = JSON.parse(localStorage.getItem(heldKey) || "[]"); if (Array.isArray(saved)) setHeld(saved); } catch {}
  }, [heldKey]);
  const saveHeld = (h: typeof held) => {
    if (!heldKey) return;
    try { localStorage.setItem(heldKey, JSON.stringify(h)); setHeld(h); return true; }
    catch { toast.error("Unable to save held sales on this device"); return false; }
  };
  const scanBuffer = useRef("");
  const scanTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) searchRef.current?.focus();
  }, []);

  const { data: shop } = useQuery({
    queryKey: ["pos-shop", user?.id],
    enabled: !!user && !staff,
    queryFn: async () => {
      const { data } = await supabase
        .from("seller_profiles")
        .select("shop_name, phone, whatsapp_number, location, slug, logo_url")
        .eq("user_id", user!.id)
        .maybeSingle();
      return data;
    },
  });

  const { data: products = [], isLoading, isError: productsError, refetch: refetchProducts } = useQuery({
    queryKey: staff ? ["pos-products", user?.id, sellerId] : ["pos-products", user?.id],
    enabled: !!user,
    queryFn: async () => {
      if(staff){
        const rows:Product[]=[];
        let after:string|undefined;
        for(let page=0;page<100;page++){
          const {data,error}=await supabase.rpc("get_staff_pos_catalog",{_seller_id:staff.seller_id,_after:after});
          if(error)throw error;
          if(!Array.isArray(data))throw new Error("Invalid catalogue response");
          const batch=data as unknown as Product[];
          rows.push(...batch);
          if(batch.length<200)return rows.sort((a,b)=>a.name.localeCompare(b.name));
          after=batch[batch.length-1].id;
        }
        throw new Error("Catalogue is too large for this terminal. Contact support.");
      }
      const { data, error } = await supabase
        .from("products")
        .select("id, name, price, stock, image_url, category, approval_status, barcode")
        .eq("seller_id", user!.id)
        .order("name");
      if (error) throw error;
      return (data ?? []) as Product[];
    },
  });

  const { data: sales = [], isError: salesError, isLoading: salesLoading } = useQuery({
    queryKey: staff ? ["pos-sales", user?.id, sellerId, salesPage] : ["pos-sales", user?.id],
    enabled: !!user,
    queryFn: async () => {
      if(staff){
        const {data,error}=await supabase.rpc("get_my_staff_pos_sales",{_seller_id:staff.seller_id,_page:salesPage});
        if(error)throw error;
        if(!Array.isArray(data))throw new Error("Invalid sales response");
        return data as unknown as Sale[];
      }
      const { data, error } = await supabase
        .from("pos_sales")
        .select("*")
        .eq("seller_id", user!.id)
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      return data as unknown as Sale[];
    },
  });

  const sellable = useMemo(
    () =>
      products.filter(
        (p) => !p.approval_status || p.approval_status === "approved"
      ),
    [products]
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    sellable.forEach((p) => {
      if (p.category?.trim()) set.add(p.category.trim());
    });
    return ["all", ...Array.from(set).sort()];
  }, [sellable]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return sellable.filter((p) => {
      if (inStockOnly && p.stock <= 0) return false;
      if (category !== "all" && (p.category ?? "").trim() !== category) return false;
      if (!s) return true;
      return (
        p.name.toLowerCase().includes(s) ||
        (p.category ?? "").toLowerCase().includes(s)
      );
    });
  }, [sellable, q, category, inStockOnly]);

  const lines = Object.values(cart);
  const itemCount = lines.reduce((a, l) => a + l.qty, 0);
  const subtotal = lines.reduce((a, l) => a + l.price * l.qty, 0);
  const disc = staff ? 0 : Math.min(Math.max(Number(discount) || 0, 0), subtotal);
  const total = subtotal - disc;
  const tendered = Number(cashTendered) || 0;
  const change = pay === "cash" && tendered > 0 ? Math.max(0, tendered - total) : 0;

  const todaySales = sales.filter(
    (s) => new Date(s.created_at).toDateString() === new Date().toDateString()
  );
  const todayTotal = todaySales.reduce((a, s) => a + Number(s.total), 0);

  const add = (p: Product, silent = false) => {
    if(staff && (!activeShiftId || shiftClosing || pendingRef.current || checkoutLock.current || productsError))return false;
    const current = cartRef.current;
    const qty = current[p.id]?.qty ?? 0;
    if (qty >= p.stock) {
      errorBuzz();
      toast.error(p.stock <= 0 ? "Out of stock" : `Only ${p.stock} in stock`);
      return false;
    }
    const next = { ...current, [p.id]: { product_id: p.id, name: p.name, price: Number(p.price), qty: qty + 1 } };
    cartRef.current = next;
    setCart(next);
    beep();
    if (!silent) toast.success(`${p.name} added`, { duration: 1200 });
    return true;
  };

  const findByCode = (code: string) => {
    const c = code.trim().toLowerCase();
    if (!c) return null;
    return (
      sellable.find((p) => (p.barcode ?? "").trim().toLowerCase() === c) ||
      sellable.find((p) => p.id.toLowerCase() === c) ||
      null
    );
  };

  /** Handle a scanned / typed barcode: match product and add to cart */
  const handleScanCode = (code: string) => {
    const raw = code.trim();
    if (!raw) return;
    const p = findByCode(raw);
    if (!p) {
      errorBuzz();
      toast.error(`No product for barcode "${raw}"`);
      setQ(raw);
      return;
    }
    add(p);
    setQ("");
  };

  const setQty = (id: string, qty: number) => {
    if(staff && (shiftClosing || pendingRef.current || checkoutLock.current))return;
    const p = products.find((x) => x.id === id);
    if (p && qty > p.stock) return toast.error(`Only ${p.stock} in stock`);
    const next = { ...cartRef.current };
    if (qty <= 0) delete next[id];
    else next[id] = { ...next[id], qty };
    cartRef.current = next;
    setCart(next);
  };

  // USB / Bluetooth scanners act as a keyboard: rapid keystrokes + Enter
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (scanOpen || receipt || heldOpen) return;
      const tag = (e.target as HTMLElement)?.tagName;
      const isInput =
        tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.isContentEditable;
      // When focused in search box, Enter is handled by the input onKeyDown
      if (isInput) return;
      // Ignore shortcuts with modifiers
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === "Enter") {
        if (scanBuffer.current.length >= 3) {
          e.preventDefault();
          handleScanCode(scanBuffer.current);
          scanBuffer.current = "";
        }
        return;
      }
      if (e.key.length === 1) {
        scanBuffer.current += e.key;
        if (scanTimer.current) clearTimeout(scanTimer.current);
        scanTimer.current = setTimeout(() => {
          scanBuffer.current = "";
        }, 80);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (scanTimer.current) clearTimeout(scanTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sellable, scanOpen, receipt, cart, heldOpen]);

  const holdSale = () => {
    if (!lines.length || (staff && (shiftClosing || checkoutLock.current))) return;
    const label = custName.trim() || `Customer ${held.length + 1}`;
    if (!saveHeld([...held, { id: String(Date.now()), at: new Date().toISOString(), label, cart }])) return;
    clearCart();
    setCartOpen(false);
    toast.success(`Sale held for ${label}`);
  };
  const resumeSale = (id: string) => {
    if(staff && (shiftClosing || checkoutLock.current || !activeShiftId))return;
    const h = held.find((x) => x.id === id);
    if (!h) return;
    if (lines.length) {
      toast.error("Finish or hold the current sale first");
      return;
    }
    if (!saveHeld(held.filter((x) => x.id !== id))) return;
    cartRef.current = h.cart;
    setCart(h.cart);
    setCustName(h.label.startsWith("Customer ") ? "" : h.label);
    setHeldOpen(false);
  };
  const clearCart = () => {
    cartRef.current = {};
    setCart({});
    setDiscount("");
    setCashTendered("");
    setCustName("");
    setCustPhone("");
  };

  const checkout = useMutation({
    mutationFn: async () => {
      if (staff) {
        if (!pendingReady || !pendingKey) throw new Error("Checkout recovery is unavailable");
        let saved = pendingRef.current;
        if (!saved) {
          const existing=localStorage.getItem(pendingKey);
          if(existing){
            const other=parseStaffPending(existing);
            pendingRef.current=other;setPendingSale(other);
            throw new Error("Another checkout is awaiting confirmation. Recover it before starting a new sale.");
          }
          if (!activeShiftId || shiftClosing || shifts.isError) throw new Error("Open shift required");
          if (productsError || isLoading) throw new Error("Product access unavailable");
          if (!lines.length) throw new Error("Cart is empty");
          if (pay==="cash" && tendered<total) throw new Error("Enter the full cash amount received");
          if(lines.some(l=>!Number.isFinite(l.price)||l.price<0))throw new Error("Invalid quoted price");
          saved={version:2,shiftId:activeShiftId,requestId:crypto.randomUUID(),items:lines.map(l=>({product_id:l.product_id,qty:l.qty,expected_price:l.price})),method:pay};
          setCheckoutNotice("");
          localStorage.setItem(pendingKey,JSON.stringify(saved));
          pendingRef.current=saved;setPendingSale(saved);
        }
        const request=saved;
        const clearSaved=()=>{
          const raw=localStorage.getItem(pendingKey);
          if(raw&&parseStaffPending(raw).requestId===request.requestId)localStorage.removeItem(pendingKey);
          pendingRef.current=null;setPendingSale(null);setPendingError("");
        };
        if(saved.version!==2){
          // Older requests lack confirmed prices. Never replay them as new sales.
          const {data,error}=await supabase.rpc("recover_staff_pos_sale",{_seller_id:staff.seller_id,_request_id:saved.requestId});
          if(error)throw error;
          if(!data||typeof data!=="object"||Array.isArray(data))throw new Error("Recovery response unavailable");
          if(data.status==="not_found")throw new Error("No recorded sale found. Do not collect payment again. Ask the store owner to reconcile this saved request.");
          const recovered=data.receipt;
          if(data.status!=="recorded"||(saved.shiftId&&data.shift_id!==saved.shiftId)||!recovered||typeof recovered!=="object"||Array.isArray(recovered)||typeof recovered.id!=="string")throw new Error("Sale recovery could not be confirmed");
          clearSaved();
          return recovered as unknown as Sale;
        }
        if(!saved.shiftId)throw new Error("Saved shift is missing");
        const args={_seller_id:staff.seller_id,_request_id:saved.requestId,_items:saved.items.map(i=>({product_id:i.product_id,qty:i.qty,expected_price:i.expected_price!})),_payment_method:saved.method,_shift_id:saved.shiftId};
        const {data,error}=await supabase.rpc("record_staff_shift_sale_checked",args);
        if(error){
          // These explicit database rejections follow the existing-request lookup.
          // Do not reuse a rejected quote, and never assume physical tender was reversed.
          if(error.code==="P0001" && /^(POS_PRICE_CHANGED:|Product unavailable in this store|Insufficient stock for |Invalid product price)/.test(error.message)){
            clearSaved();clearCart();setCartOpen(false);
            setCheckoutNotice("Sale rejected: "+error.message+". No new transaction was recorded. Reconcile any cash or other tender already received before rebuilding the cart.");
            void qc.invalidateQueries({queryKey:["pos-products"]});
          }
          throw error;
        }
        if(!data||typeof data!=="object"||Array.isArray(data)||typeof data.id!=="string")throw new Error("Sale confirmation unavailable");
        clearSaved();
        return data as unknown as Sale;
      }
      if (!lines.length) throw new Error("Cart is empty");
      const { data: id, error } = await supabase.rpc("record_pos_sale", {
        _items: lines.map((l) => ({ product_id: l.product_id, qty: l.qty })),
        _payment_method: pay,
        _discount: disc,
        _customer_name: custName || undefined,
        _customer_phone: custPhone || undefined,
      });
      if (error) throw error;
      const { data } = await supabase
        .from("pos_sales")
        .select("*")
        .eq("id", id as string)
        .single();
      return data as unknown as Sale;
    },
    onSuccess: (sale) => {
      chime();
      toast.success("Sale recorded — stock updated");
      clearCart();
      setCartOpen(false);
      setReceipt(sale);
      setSalesPage(0);
      qc.invalidateQueries({ queryKey: ["pos-products"] });
      qc.invalidateQueries({ queryKey: ["pos-sales"] });
      qc.invalidateQueries({ queryKey: ["seller-products-summary"] });
      if(staff){void qc.invalidateQueries({queryKey:["staff-shifts",user?.id,staff.seller_id]});void qc.invalidateQueries({queryKey:["staff-shifts-history",user?.id,staff.seller_id]});}
    },
    onError: (e: Error) => {if(staff&&pendingRef.current)setPendingError(e.message||"Checkout confirmation unavailable");toast.error(e.message);},
    onSettled: () => { checkoutLock.current=false; },
  });
  const submitCheckout=()=>{if(checkoutLock.current)return;checkoutLock.current=true;checkout.mutate();};

  const receivePhoneCode = (code: string) => {
    if (checkoutLock.current || checkout.isPending || pendingRef.current || receipt || scanOpen || heldOpen || (staff && (!activeShiftId || shiftClosing))) return {ok:false,message:"POS is busy. Finish the current action and scan again."};
    if (productsError) return {ok:false,message:"Product access unavailable. Check the terminal."};
    if (isLoading) return {ok:false,message:"Products are still loading. Try again."};
    const product = findByCode(code);
    if (!product) { errorBuzz(); toast.error("Barcode not found: " + code); return {ok:false,message:"Barcode not found in this shop."}; }
    if (!add(product)) return {ok:false,message:"Stock limit reached."};
    setQ("");
    return {ok:true,message:product.name + " added to the POS cart."};
  };

  const cartPanel = (
    <div className="flex min-w-0 flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
        <div>
          <h2 className="font-bold">Current sale</h2>
          <p className="text-xs text-muted-foreground">
            {itemCount === 0
              ? "No items yet"
              : `${itemCount} item${itemCount === 1 ? "" : "s"}`}
          </p>
        </div>
        {lines.length > 0 && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={holdSale}
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary"
            >
              <PauseCircle className="h-4 w-4" /> Hold
            </button>
            <button
              type="button"
              onClick={clearCart}
              className="text-xs font-semibold text-destructive"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      <div className="min-w-0 py-3">
        {lines.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Tap products to add them to the cart.
          </p>
        ) : (
          <ul className="space-y-3">
            {lines.map((l) => (
              <li key={l.product_id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-border p-2">
                <div className="min-w-0 basis-full">
                  <p className="break-words text-sm font-semibold">{l.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatGHC(l.price)} each
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setQty(l.product_id, l.qty - 1)}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-border bg-background"
                    aria-label="Decrease"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="w-7 text-center text-sm font-bold">{l.qty}</span>
                  <button
                    type="button"
                    onClick={() => setQty(l.product_id, l.qty + 1)}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-border bg-background"
                    aria-label="Increase"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setQty(l.product_id, 0)}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-destructive"
                    aria-label="Remove"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <p className="ml-auto min-w-0 break-words text-right text-sm font-bold">
                  {formatGHC(l.price * l.qty)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-3 border-t border-border pt-3">
        <div className="grid grid-cols-3 gap-2">
          {(["cash", "momo", "card"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setPay(m)}
              className={`rounded-xl border px-2 py-2.5 text-xs font-bold transition ${
                pay === m
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background"
              }`}
            >
              {PAY_LABEL[m]}
            </button>
          ))}
        </div>

        {!staff && <input
          value={discount}
          onChange={(e) => setDiscount(e.target.value)}
          inputMode="decimal"
          placeholder="Discount (GH₵)"
          className="min-h-12 w-full min-w-0 rounded-xl border border-input bg-background px-3 py-2.5 text-sm"
        />}

        {pay === "cash" && (
          <div className="space-y-1.5">
            <div className="relative">
              <Banknote className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={cashTendered}
                onChange={(e) => setCashTendered(e.target.value)}
                inputMode="decimal"
                placeholder="Cash received (optional)"
                className="min-h-12 w-full min-w-0 rounded-xl border border-input bg-background py-2.5 pl-9 pr-3 text-sm"
              />
            </div>
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6 xl:grid-cols-3">
              {[10, 20, 50, 100, 200].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setCashTendered(String(n))}
                  className="rounded-lg border border-border bg-background py-2 text-[11px] font-bold hover:border-primary"
                >
                  ₵{n}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setCashTendered(String(total))}
                className="rounded-lg bg-primary/10 py-2 text-[11px] font-bold text-primary"
              >
                Exact
              </button>
            </div>
            {tendered > 0 && tendered < total && (
              <p className="text-xs font-semibold text-destructive">
                Short by {formatGHC(total - tendered)}
              </p>
            )}
            {tendered > 0 && (
              <p className="text-xs font-semibold text-success-ink">
                Change: {formatGHC(change)}
              </p>
            )}
          </div>
        )}

        {!staff && <div className="grid min-w-0 grid-cols-1 gap-2 min-[400px]:grid-cols-2">
          <input
            value={custName}
            onChange={(e) => setCustName(e.target.value)}
            placeholder="Customer name"
            className="min-h-12 w-full min-w-0 rounded-xl border border-input bg-background px-3 py-2.5 text-base"
          />
          <input
            value={custPhone}
            onChange={(e) => setCustPhone(e.target.value)}
            inputMode="tel"
            placeholder="Phone"
            className="min-h-12 w-full min-w-0 rounded-xl border border-input bg-background px-3 py-2.5 text-base"
          />
        </div>}

        <div className="space-y-1 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Subtotal</span>
            <span>{formatGHC(subtotal)}</span>
          </div>
          {disc > 0 && (
            <div className="flex justify-between text-muted-foreground">
              <span>Discount</span>
              <span>-{formatGHC(disc)}</span>
            </div>
          )}
          <div className="flex justify-between text-lg font-bold">
            <span>Total</span>
            <span className="text-primary">{formatGHC(total)}</span>
          </div>
        </div>

        <button
          type="button"
          disabled={!lines.length || checkout.isPending || (!!staff && (!activeShiftId || shiftClosing || !pendingReady || productsError || (pay==="cash" && tendered<total)))}
          onClick={submitCheckout}
          className="flex w-full items-center justify-center gap-2 btn-hot py-3.5 text-sm font-bold  disabled:opacity-50"
        >
          {checkout.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Receipt className="h-4 w-4" />
          )}
          Complete sale · {formatGHC(total)}
        </button>
      </div>
    </div>
  );

  const receiptShop = staff ? { shop_name:staff.shop_name, logo_url:staff.logo_url, location:staff.location, phone:null, whatsapp_number:null, slug:null } : shop ?? null;
  if(staff && (!pendingReady || pendingSale)) return <section className="mx-auto max-w-xl space-y-3 p-4"><h2 className="text-lg font-bold">Checkout recovery</h2><p role="status" className="text-sm text-muted-foreground">{pendingError || (pendingSale ? "A previous checkout is awaiting confirmation. Retry the original request only; do not collect payment again." : "Checking for unfinished checkout…")}</p>{pendingSale && <><p className="break-all text-xs text-muted-foreground">Request: {pendingSale.requestId}</p><p className="text-sm">{pendingSale.items.length} product lines · {pendingSale.method}</p>{pendingSale.version!==2&&<p className="text-xs text-muted-foreground">Legacy checkout: receipt lookup only. This action cannot create a sale. If no receipt is found, keep this request and ask the owner to reconcile any tender received.</p>}<button type="button" disabled={checkout.isPending} onClick={submitCheckout} className="min-h-12 w-full rounded-xl bg-primary font-bold text-primary-foreground disabled:opacity-50">{checkout.isPending?"Verifying checkout…":pendingSale.version===2?"Retry original checkout":"Look up recorded receipt"}</button><p className="text-xs text-muted-foreground">If the store denies this request, ask the owner to reconcile it before starting another sale.</p></>}</section>;
  const shiftPanel = staff && user ? <CashierShiftPanel userId={user.id} sellerId={staff.seller_id} shifts={(shifts.data??[]).filter(s=>s.membership_id===staff.membership_id)} busySale={!!lines.length||!!held.length||checkout.isPending||!!receipt||!!pendingSale} onClosingChange={setShiftClosing} onChanged={()=>{void shifts.refetch();}}/> : null;
  if(staff && (shifts.isError || !shifts.data))return <section className="p-4 space-y-3"><p role="status" className="text-sm">{shifts.isError?"Shift access unavailable. No new sales can be recorded until access is confirmed.":"Checking shift…"}</p><button className="min-h-11 rounded-xl border border-border px-3 text-sm font-bold" onClick={()=>void shifts.refetch()}>Retry shift check</button>{receipt&&<ReceiptDialog sale={receipt} shop={receiptShop} onClose={()=>setReceipt(null)}/>}</section>;
  if(staff && !activeShiftId)return <div className="mx-auto max-w-xl space-y-4 p-4">{shiftPanel}{receipt&&<ReceiptDialog sale={receipt} shop={receiptShop} onClose={()=>setReceipt(null)}/>}</div>;
  return (
    <div className="w-full min-w-0 space-y-4 px-3 pb-[calc(100px+env(safe-area-inset-bottom))] pt-4 sm:px-5 xl:pb-6">
      {shiftPanel}
      {staff&&checkoutNotice&&<div role="alert" className="rounded-xl border border-destructive/40 bg-card p-3 text-sm text-destructive"><p>{checkoutNotice}</p><button type="button" className="mt-2 min-h-11 font-semibold" onClick={()=>setCheckoutNotice("")}>Dismiss after reconciliation</button></div>}
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight">Ring up a sale</h2>
          <p className="text-sm text-muted-foreground">
            {staff ? "Cashier mode · discounts disabled · record only payments received" : "No commission · stock updates instantly"}
          </p>
        </div>
        <div className="flex gap-2">
          {held.length > 0 && (
            <button
              type="button"
              onClick={() => setHeldOpen(true)}
              className="flex items-center gap-2 rounded-2xl border border-primary/40 bg-primary/5 px-4 py-2 text-left"
            >
              <PlayCircle className="h-5 w-5 text-primary" />
              <span>
                <span className="block text-[11px] text-muted-foreground">Held sales</span>
                <span className="font-display text-lg font-bold text-primary">{held.length}</span>
              </span>
            </button>
          )}
          <div className="rounded-2xl border border-border bg-card px-4 py-2 text-right">
            <p className="text-[11px] text-muted-foreground">{staff ? "Today on this page" : "Today"}</p>
            <p className="font-display text-lg font-bold text-primary">
              {formatGHC(todayTotal)}
            </p>
            <p className="text-[10px] text-muted-foreground">
              {todaySales.length} sale{todaySales.length === 1 ? "" : "s"}
            </p>
          </div>
        </div>
      </div>

      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(340px,400px)]">
        {/* Products */}
        <div className="min-w-0 space-y-3">
          {user && !shiftClosing && <PhonePair key={user.id + ":" + (staff?.membership_id ?? "owner") + ":" + (activeShiftId ?? "")} userId={user.id} staffSellerId={staff?.seller_id} onCode={receivePhoneCode}/>}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={searchRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  const code = q.trim();
                  if (!code) return;
                  const byCode = findByCode(code);
                  if (byCode) {
                    handleScanCode(code);
                  }
                  // else keep text filter active
                }
              }}
              aria-label="Search or scan barcode"
              placeholder="Search or scan barcode…"
              className="min-h-12 w-full min-w-0 rounded-xl border border-input bg-background py-3 pl-10 pr-14 text-base"
              autoComplete="off"
            />
            <button
              type="button"
              onClick={() => {if(!shiftClosing)setScanOpen(true);}}
              className="absolute right-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-xl text-primary hover:bg-primary/10"
              aria-label="Scan barcode with camera"
              title="Camera barcode scan"
            >
              <ScanBarcode className="h-5 w-5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setInStockOnly((v) => !v)}
              className={`min-h-11 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                inStockOnly
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              In stock only
            </button>
            <div className="flex max-w-full gap-1.5 overflow-x-auto scrollbar-none">
              {categories.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCategory(c)}
                  className={`min-h-11 shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    category === c
                      ? "bg-foreground text-background"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {c === "all" ? "All" : c}
                </button>
              ))}
            </div>
          </div>

          {productsError ? <div role="alert" className="rounded-xl border p-4 text-sm">Product access unavailable. <button className="font-bold text-primary" onClick={()=>void refetchProducts()}>Retry</button></div> : isLoading ? (
            <div className="p-8 text-center text-sm text-muted-foreground">Loading products…</div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
              No products match. Try another search or turn off “In stock only”.
            </div>
          ) : (
            <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 2xl:grid-cols-4">
              {filtered.map((p) => {
                const inCart = cart[p.id]?.qty ?? 0;
                const out = p.stock <= 0;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => add(p)}
                    disabled={out || (!!staff && shiftClosing)}
                    className="relative min-w-0 overflow-hidden rounded-2xl border border-border bg-card text-left transition active:scale-[0.98] hover:border-primary disabled:opacity-45"
                  >
                    {inCart > 0 && (
                      <span className="absolute right-2 top-2 z-10 grid h-6 min-w-6 place-items-center rounded-full bg-primary px-1.5 text-[11px] font-bold text-primary-foreground">
                        {inCart}
                      </span>
                    )}
                    <div className="aspect-square bg-muted">
                      {p.image_url ? (
                        <img
                          src={p.image_url}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <div className="grid h-full place-items-center text-xs text-muted-foreground">
                          No image
                        </div>
                      )}
                    </div>
                    <div className="p-2.5">
                      <p className="line-clamp-2 text-sm font-semibold leading-snug">{p.name}</p>
                      <p className="mt-1 font-bold text-primary">{formatGHC(Number(p.price))}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {out ? "Out of stock" : `${p.stock} left`}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Desktop cart */}
        <div className="hidden h-fit min-w-0 rounded-2xl border border-border bg-card p-4 xl:sticky xl:top-32 xl:block">
          {cartPanel}
        </div>
      </div>

      {/* Recent sales */}
      <section className="rounded-2xl border border-border bg-card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-bold">{staff ? "My sales" : "Recent walk-in sales"}</h2>
          <span className="text-xs text-muted-foreground">{sales.length} shown</span>
        </div>
        {salesError ? <p role="alert" className="text-sm text-destructive">Sales history unavailable.</p> : salesLoading ? <p className="text-sm text-muted-foreground">Loading sales…</p> : sales.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No sales yet.</p>
        ) : (
          <div className="divide-y divide-border">
            {sales.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setReceipt(s)}
                className="flex w-full items-center justify-between gap-3 py-3 text-left text-sm transition hover:text-primary"
              >
                <div className="min-w-0">
                  <p className="font-semibold">{s.receipt_number}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {new Date(s.created_at).toLocaleString()} · {PAY_LABEL[s.payment_method]}
                    {s.customer_name ? ` · ${s.customer_name}` : ""}
                  </p>
                </div>
                <p className="shrink-0 font-bold">{formatGHC(Number(s.total))}</p>
              </button>
            ))}
          </div>
        )}
        {staff && <div className="mt-3 flex items-center justify-between gap-2 text-xs"><span>Page {salesPage+1}</span><button disabled={salesPage===0} onClick={()=>setSalesPage(p=>p-1)} className="min-h-11 rounded-lg border px-3 disabled:opacity-40">Previous</button><button disabled={sales.length<50} onClick={()=>setSalesPage(p=>p+1)} className="min-h-11 rounded-lg border px-3 disabled:opacity-40">Next</button></div>}
      </section>

      {/* Mobile sticky cart bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 px-3 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] backdrop-blur xl:hidden">
        <button
          type="button"
          onClick={() => setCartOpen(true)}
          className="flex w-full items-center justify-between gap-3 rounded-2xl bg-primary px-4 py-3.5 text-primary-foreground shadow-lg"
        >
          <span className="inline-flex items-center gap-2 font-bold">
            <ShoppingCart className="h-5 w-5" />
            Cart · {itemCount}
          </span>
          <span className="font-display text-lg font-bold">{formatGHC(total)}</span>
        </button>
      </div>

      {/* Mobile cart sheet */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 xl:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-foreground/40"
            aria-label="Close cart"
            onClick={() => setCartOpen(false)}
          />
          <div className="absolute inset-x-0 bottom-0 max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl bg-card px-3 pt-3 pb-[calc(20px+env(safe-area-inset-bottom))] shadow-2xl">
            <div className="mb-2 flex justify-center">
              <span className="h-1.5 w-10 rounded-full bg-muted" />
            </div>
            <div className="mb-2 flex justify-end">
              <button type="button" onClick={() => setCartOpen(false)} aria-label="Close">
                <X className="h-5 w-5" />
              </button>
            </div>
            {cartPanel}
          </div>
        </div>
      )}

      {heldOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/50 p-4" onClick={() => setHeldOpen(false)}>
          <div className="max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-2xl bg-card p-4" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-bold">Held sales</h3>
              <button type="button" onClick={() => setHeldOpen(false)} aria-label="Close"><X className="h-5 w-5" /></button>
            </div>
            <ul className="divide-y divide-border">
              {held.map((h) => {
                const ls = Object.values(h.cart);
                const t = ls.reduce((a, l) => a + l.price * l.qty, 0);
                return (
                  <li key={h.id} className="flex items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{h.label}</p>
                      <p className="text-xs text-muted-foreground">
                        {ls.reduce((a, l) => a + l.qty, 0)} items · {new Date(h.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </p>
                    </div>
                    <span className="text-sm font-bold">{formatGHC(t)}</span>
                    <button type="button" onClick={() => resumeSale(h.id)} className="rounded-xl bg-primary px-3 py-2 text-xs font-bold text-primary-foreground">Resume</button>
                    <button type="button" onClick={() => saveHeld(held.filter((x) => x.id !== h.id))} className="text-destructive" aria-label="Discard"><Trash2 className="h-4 w-4" /></button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      {scanOpen && (
        <BarcodeScanner
          onDetected={(code) => {
            setScanOpen(false);
            handleScanCode(code);
          }}
          onClose={() => setScanOpen(false)}
        />
      )}

      {receipt && (
        <ReceiptDialog sale={receipt} shop={receiptShop} onClose={() => setReceipt(null)} />
      )}
    </div>
  );
}

type Shop = {
  shop_name: string;
  phone: string | null;
  whatsapp_number: string | null;
  location: string | null;
  slug: string | null;
  logo_url: string | null;
} | null;

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
}

function ReceiptDialog({
  sale,
  shop,
  onClose,
}: {
  sale: Sale;
  shop: Shop;
  onClose: () => void;
}) {
  const storeUrl = shop?.slug
    ? `https://kivoragh.shop/shop/${shop.slug}`
    : "https://kivoragh.shop";
  const { data: qr } = useQuery({
    queryKey: ["qr", storeUrl],
    queryFn: () => QRCode.toDataURL(storeUrl, { margin: 1, width: 240 }),
  });
  const date = new Date(sale.created_at).toLocaleString();

  const print = (width: "80mm" | "148mm") => {
    const w = window.open("", "_blank", "width=420,height=700");
    if (!w) return toast.error("Allow pop-ups to print");
    const rows = sale.items
      .map(
        (i) =>
          `<tr><td>${esc(i.name)}<br><small>${i.qty} × ${formatGHC(Number(i.price))}</small></td><td style="text-align:right">${formatGHC(Number(i.price) * i.qty)}</td></tr>`
      )
      .join("");
    w.document.write(`<!doctype html><html><head><title>${esc(sale.receipt_number)}</title><style>
      @page{size:${width} auto;margin:4mm}body{font-family:Arial,sans-serif;width:${width === "80mm" ? "72mm" : "136mm"};margin:0 auto;color:#111;font-size:12px}
      h1{font-size:18px;margin:0;text-align:center}.c{text-align:center}.m{color:#555;font-size:11px}table{width:100%;border-collapse:collapse}td{padding:4px 0;border-bottom:1px dashed #ccc;vertical-align:top}
      .t{display:flex;justify-content:space-between}.big{font-size:16px;font-weight:bold}hr{border:0;border-top:1px dashed #999}.brand{color:#F97316;font-weight:bold}
    </style></head><body>
      <h1>${esc(shop?.shop_name ?? "Kivora Seller")}</h1>
      <div class="c m">${esc(shop?.location ?? "")}${shop?.phone ? `<br>Tel: ${esc(shop.phone)}` : ""}</div>
      <hr><div class="c"><b>OFFICIAL RECEIPT</b><br><span class="m">${esc(sale.receipt_number)} · ${esc(date)}</span></div>${sale.cashier_name ? `<div class="m">Cashier: ${esc(sale.cashier_name)}</div>` : ""}
      ${sale.customer_name || sale.customer_phone ? `<div class="m">Customer: ${esc(sale.customer_name ?? "")} ${esc(sale.customer_phone ?? "")}</div>` : ""}
      <hr><table>${rows}</table>
      <div class="t" style="margin-top:6px"><span>Subtotal</span><span>${formatGHC(Number(sale.subtotal))}</span></div>
      ${Number(sale.discount) > 0 ? `<div class="t"><span>Discount</span><span>-${formatGHC(Number(sale.discount))}</span></div>` : ""}
      <div class="t big"><span>TOTAL</span><span>${formatGHC(Number(sale.total))}</span></div>
      <div class="t m"><span>Paid by</span><span>${PAY_LABEL[sale.payment_method]}</span></div>
      <hr><div class="c">${qr ? `<img src="${qr}" width="110" height="110">` : ""}<br>Re-order anytime from our online store<br><b>${esc(storeUrl.replace("https://", ""))}</b></div>
      <hr><div class="c m">Thank you for shopping with us!<br>Powered by <span class="brand">Kivora</span></div>
      <script>window.onload=()=>{setTimeout(()=>window.print(),300)}</script></body></html>`);
    w.document.close();
  };

  const whatsapp = () => {
    const lines = sale.items
      .map((i) => `• ${i.name} x${i.qty} — ${formatGHC(Number(i.price) * i.qty)}`)
      .join("\n");
    const text = `*${shop?.shop_name ?? "Kivora Seller"}* — Official Receipt\n${sale.receipt_number}\n${date}\n\n${lines}\n\n${Number(sale.discount) > 0 ? `Discount: -${formatGHC(Number(sale.discount))}\n` : ""}*Total: ${formatGHC(Number(sale.total))}*\nPaid by ${PAY_LABEL[sale.payment_method]}\n\nRe-order anytime: ${storeUrl}\nThank you!`;
    const digits = (sale.customer_phone ?? "").replace(/\D/g, "");
    const to = digits.startsWith("0") ? `233${digits.slice(1)}` : digits;
    window.open(`https://wa.me/${to}?text=${encodeURIComponent(text)}`, "_blank");
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/50 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-2xl bg-card p-5 text-card-foreground"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-primary">
              Official receipt
            </div>
            <div className="text-lg font-bold">{shop?.shop_name}</div>
            <div className="text-xs text-muted-foreground">
              {sale.receipt_number} · {date}
            </div>
            {sale.cashier_name && <p className="text-xs text-muted-foreground">Cashier: {sale.cashier_name}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <ul className="my-4 space-y-1.5 border-y border-dashed border-border py-3 text-sm">
          {sale.items.map((i) => (
            <li key={i.product_id} className="flex justify-between gap-2">
              <span>
                {i.name} × {i.qty}
              </span>
              <span>{formatGHC(Number(i.price) * i.qty)}</span>
            </li>
          ))}
        </ul>
        <div className="space-y-1 text-sm">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span>{formatGHC(Number(sale.subtotal))}</span>
          </div>
          {Number(sale.discount) > 0 && (
            <div className="flex justify-between text-muted-foreground">
              <span>Discount</span>
              <span>-{formatGHC(Number(sale.discount))}</span>
            </div>
          )}
          <div className="flex justify-between text-base font-bold">
            <span>Total</span>
            <span className="text-primary">{formatGHC(Number(sale.total))}</span>
          </div>
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Paid by</span>
            <span>{PAY_LABEL[sale.payment_method]}</span>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => print("80mm")}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border py-2.5 text-sm font-semibold"
          >
            <Printer className="h-4 w-4" /> 80mm
          </button>
          <button
            type="button"
            onClick={() => print("148mm")}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border py-2.5 text-sm font-semibold"
          >
            <Printer className="h-4 w-4" /> A5
          </button>
          <button
            type="button"
            onClick={whatsapp}
            className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#25D366] py-2.5 text-sm font-semibold text-white"
          >
            <MessageCircle className="h-4 w-4" /> Send on WhatsApp
          </button>
        </div>
      </div>
    </div>
  );
}


