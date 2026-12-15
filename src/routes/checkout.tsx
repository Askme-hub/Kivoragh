import { resolveRegionalDelivery, formatDeliveryDate } from "@/lib/regional-delivery";
import {InstantCheckoutRecovery,InstantMasterPayment,useInstantCheckoutStatus} from "@/components/InstantPickupPayment";
import { GroupedPickupReview } from "@/components/GroupedPickupReview";
import { ClientOnly, createFileRoute, Link, redirect, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import {
  ChevronRight,
  ArrowLeft,
  MapPin,
  CreditCard,
  ShieldCheck,
  Truck,
  Store,
  Plus,
  Check,
  Trash2,
  TicketPercent,
  Loader2,
  Package,
  Banknote,
  Smartphone,
  Lock,
  X,
  Home,
  Building2,
  Wallet,
  Clock3,
} from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { PartnerPickupQuotes } from "@/components/PartnerPickupQuotes";
import { useShop, cartForMode, cartModeOf, type CartMode, type CartLine } from "@/lib/store";
import { useShoppingQuotes } from "@/lib/shopping-quotes";
import { supabase } from "@/integrations/supabase/client";
import { startMoolrePayment, submitMoolreOtp, checkMoolrePayment } from "@/lib/moolre.functions";
import { classifyCodDenial, type CodNotice } from "@/lib/cod-notice";
import { placeCODOrder } from "@/lib/cod.functions";
import { sendPhoneOTP, verifyPhoneOTP } from "@/lib/phone-otp.functions";
import { validateCoupon } from "@/lib/coupons.functions";
import { useSellerDelivery } from "@/lib/seller-delivery";
import { useAddresses, useSaveAddress, useDeleteAddress, type Address } from "@/lib/addresses";
import { toast } from "sonner";
import { doorDeliveryFee, zoneForRegion, DELIVERY_ZONES } from "@/lib/delivery-zones";
import { useDeliveryZones } from "@/lib/use-delivery-zones";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import kivoraIcon from "@/assets/kivora-icon.png";
import { Dialog, DialogContent, DialogTitle, DialogTrigger, DialogClose } from "@/components/ui/dialog";
import { LocationPicker,PickupMap,coordinates,type Coordinates } from "@/components/LocationPicker";

export const Route = createFileRoute("/checkout")({
  validateSearch:(s:Record<string,unknown>):{mode?:CartMode}=>({mode:s.mode==="food"?"food":s.mode==="marketplace"?"marketplace":undefined}),
  component: () => <ClientOnly fallback={<PageHeader title="Checkout" />}><Checkout /></ClientOnly>,
  head: () => ({ meta: [
    { title: "Delivery & Payment – Kivora Ghana" },
    { name: "description", content: "Choose your delivery address and payment method, then review your Kivora order." },
    { property: "og:title", content: "Delivery & Payment – Kivora Ghana" },
    { property: "og:description", content: "Review your delivery details and securely complete your Kivora order." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
  beforeLoad: async () => {
    if (typeof window === "undefined") return;
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/login" });
  },
});

const formatGHC = (amount: number) => `GH₵ ${Number(amount).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const GH_REGIONS = [
  "Greater Accra", "Ashanti", "Western", "Central", "Eastern",
  "Volta", "Northern", "Upper East", "Upper West", "Bono",
  "Bono East", "Ahafo", "Western North", "Oti", "Savannah", "North East",
];

type MomoNet = "MTN" | "TELECEL" | "AT";
const MOMO_NETS: { id: MomoNet; label: string }[] = [
  { id: "MTN", label: "MTN MoMo" },
  { id: "TELECEL", label: "Telecel Cash" },
  { id: "AT", label: "AT Money" },
];

function NetworkLogo({ network }: { network: MomoNet }) {
  if (network === "MTN") return (
    <span className="flex h-9 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-[#ffcc00]"><img src="/assets/mtn-momo-logo.jpg" alt="MTN MoMo" className="h-full w-full object-contain" /></span>
  );
  if (network === "TELECEL") return (
    <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-lg bg-[#e21d36] text-[11px] font-black tracking-tight text-white">telecel</span>
  );
  return (
    <span className="flex h-9 w-12 items-center justify-center rounded-lg bg-white text-[19px] font-black italic tracking-tighter">
      <span className="text-[#ed1c24]">A</span><span className="text-[#1769aa]">T</span>
    </span>
  );
}
function toLocalDateTimeInput(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
function guessNet(phone: string): MomoNet {
  const d = phone.replace(/\D/g, "").replace(/^233/, "0");
  const p = d.slice(0, 3);
  if (["020", "050"].includes(p)) return "TELECEL";
  if (["026", "027", "056", "057"].includes(p)) return "AT";
  return "MTN";
}

const Schema = z.object({
  full_name: z.string().trim().min(2, "Enter your full name").max(100),
  phone: z.string().trim().min(7, "Enter a valid phone").max(20).regex(/^[0-9+\-\s()]+$/, "Digits only"),
  region: z.string().min(2, "Select a region"),
  city: z.string().trim().min(2, "Enter a city").max(80),
  address: z.string().trim().min(5, "Enter a delivery address").max(500),
  notes: z.string().trim().max(500).optional(),
  label: z.string().trim().max(40).optional(),
});

function Checkout() {
  const router = useRouter();
  const { data: pickupAccount } = useQuery({
    queryKey: ["checkout-pickup-account"],
    queryFn: async () => {
      const { data, error } = await supabase.auth.getUser();
      if (error) throw error;
      return data.user?.id ?? null;
    },
    staleTime: 0,
  });
  const instantStatus=useInstantCheckoutStatus(pickupAccount);
  const [focusedInstant,setFocusedInstant]=useState<{account:string;group:string}|null>(null);
  const activeInstantGroup=pickupAccount&&instantStatus.data?.found?instantStatus.data.group_id:null;
  // Preserve the unresolved payment until reconciliation is confirmed.
  const legacyBlocksCheckout=!!activeInstantGroup;
  const focusedGroup=pickupAccount&&focusedInstant?.account===pickupAccount?focusedInstant.group:null;
  const allCart = useShop((s) => s.cart);
  const {mode:requestedMode}=Route.useSearch();
  const mode:CartMode=requestedMode??(allCart.some(c=>cartModeOf(c.product)==="food")&&!allCart.some(c=>cartModeOf(c.product)==="marketplace")?"food":"marketplace");
  const cart=useMemo(()=>cartForMode(allCart,mode),[allCart,mode]);
  const submittedLines=useRef<CartLine[]>([]);
  const itemsTotal=cart.reduce((sum,c)=>sum+c.product.price*c.qty,0);
  const itemCount = cart.reduce((a, c) => a + c.qty, 0);
  const quote=useShoppingQuotes(cart.map(c=>c.product.id));
  const payLock=useRef(false);
  const quoteIssue=(fresh:typeof quote.data,items=cart)=>!fresh||items.some(c=>{const p=fresh.products[c.product.id];return !p||fresh.conflicts.includes(c.product.id)||p.stock==null||c.qty>p.stock||p.price!==c.product.price||p.sellerId!==c.product.sellerId||cartModeOf(p)!==mode;});
  const cartIssue=quote.isError?"Unable to verify current prices":!quote.data?"Checking current prices…":quoteIssue(quote.data)?"Your cart prices or availability changed. Review your cart.":null;
  const startMomo = useServerFn(startMoolrePayment);
  const sendMomoOtp = useServerFn(submitMoolreOtp);
  const checkMomo = useServerFn(checkMoolrePayment);
  const [momoNet, setMomoNet] = useState<MomoNet>("MTN");
  const [momoPhone, setMomoPhone] = useState("");
  const [momoOrder, setMomoOrder] = useState<string | null>(null);
  const [momoStage, setMomoStage] = useState<"otp" | "prompt" | "failed" | null>(null);
  const [momoOtp, setMomoOtp] = useState("");
  const [momoMsg, setMomoMsg] = useState("");
  const [momoAmountDue, setMomoAmountDue] = useState<number | null>(null);
  const placeCOD = useServerFn(placeCODOrder);
  const sendOtp = useServerFn(sendPhoneOTP);
  const verifyOtp = useServerFn(verifyPhoneOTP);
  const [otpPhone, setOtpPhone] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [otpBusy, setOtpBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const [otpSending, setOtpSending] = useState(false);
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);
  const requestOtp = async (phone: string) => {
    setOtpPhone(phone);
    setOtpCode("");
    setResendIn(60);
    setOtpSending(true);
    try {
      await sendOtp({ data: { phone } });
      toast.success(`Verification code sent to ${phone}`);
    } catch (e: any) {
      toast.error(e.message ?? "Could not send code");
      setResendIn(0);
    } finally {
      setOtpSending(false);
    }
  };
  const checkCoupon = useServerFn(validateCoupon);
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discount: number } | null>(null);
  const [checkingCoupon, setCheckingCoupon] = useState(false);

  const { data: addresses = [], isLoading: loadingAddrs, isError: addressError, refetch: retryAddresses } = useAddresses();
  const saveAddress = useSaveAddress();
  const deleteAddress = useDeleteAddress();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [deliveryType, setDeliveryType] = useState<"door" | "pickup">("door");
  const [partnerMode,setPartnerMode]=useState(false);
  const [masterQuoteSelections,setMasterQuoteSelections]=useState<Record<string,string>>({});
  const [pickupStation, setPickupStation] = useState("");
  const [mobileStep, setMobileStep] = useState<"delivery" | "details" | "review" | "payment">("delivery");
  const [leavePayment, setLeavePayment] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"online" | "cod">("online");
  const [foodTiming, setFoodTiming] = useState<"now" | "scheduled">("now");
  const [foodScheduleLocal, setFoodScheduleLocal] = useState("");

  const [form, setForm] = useState({
    label: "Home",
    full_name: "",
    phone: "",
    region: "Greater Accra",
    city: "",
    address: "",
    notes: "",
  });
  const [addressPoint,setAddressPoint]=useState<Coordinates|null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveAsDefault, setSaveAsDefault] = useState(true);
  const [paying, setPaying] = useState(false);
  const [codNotice,setCodNotice]=useState<CodNotice|null>(null);
  const [storeCreditBalance, setStoreCreditBalance] = useState(0);
  const [storeCreditAmount, setStoreCreditAmount] = useState(0);
  const [useStoreCredit, setUseStoreCredit] = useState(false);

  // Pick default address once loaded
  useEffect(() => {
    if (selectedId || addresses.length === 0) {
      if (addresses.length === 0 && !loadingAddrs) setShowForm(true);
      return;
    }
    const def = addresses.find((a) => a.is_default) ?? addresses[0];
    setSelectedId(def.id);
    setDeliveryType((def.delivery_type as "door" | "pickup") ?? "door");
    setPickupStation(def.pickup_station ?? "");
  }, [addresses, selectedId, loadingAddrs]);

  const selected = useMemo(
    () => addresses.find((a) => a.id === selectedId) ?? null,
    [addresses, selectedId],
  );
  const selectedRegion = selected?.region ?? "Greater Accra";
  const partnerLocation=selected&&!showForm&&selected.region?.trim()&&selected.city?.trim()?{addressId:selected.id,region:selected.region,town:selected.city}:null;
  const partnerLocationKey=JSON.stringify([selected?.id,partnerLocation?.region,partnerLocation?.town,selected?.latitude,selected?.longitude]);
  const { data: zones = DELIVERY_ZONES, isError: zonesError, isPending: zonesPending } = useDeliveryZones();
  const zone = zoneForRegion(selectedRegion, zones);

  const sellerIds = useMemo(
    () => cart.map((c) => c.product.sellerId).filter(Boolean) as string[],
    [cart],
  );
  const { data: sellerDelivery = [], isError: sellerError, isPending: sellerPending } = useSellerDelivery(sellerIds);
  const { data: publicFoodSellers = [], isError: foodError, isPending: foodPending } = useQuery({
    queryKey: ["public-food-sellers-checkout"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("public_food_sellers");
      if (error) throw error;
      return (data ?? []) as Array<{
        user_id: string; shop_name: string; accepting_orders: boolean; is_open_now: boolean;
        default_preparation_minutes: number; scheduled_orders_enabled: boolean;
      }>;
    },
    staleTime: 60_000,
  });
  const cartSellerIds = [...new Set(sellerIds)];
  const regionalQuotes=sellerDelivery.map(s=>({seller:s,quote:resolveRegionalDelivery(s.regional_rates,s.user_id,selectedRegion)}));
  const regionalUnavailable=deliveryType==="door"&&!!selected&&regionalQuotes.some(r=>r.quote.mode==="unavailable");
  const configuredDays=regionalQuotes.flatMap(r=>r.quote.mode==="configured"?[r.quote.rate.delivery_days]:[]);
  const deliveryDateLabel=!!selected&&!regionalUnavailable&&configuredDays.length===sellerDelivery.length&&configuredDays.length>0?formatDeliveryDate(Math.max(...configuredDays)):"Delivery date to be confirmed";
  const deliveryIssue=zonesError||sellerError||foodError?"Could not verify delivery options. Refresh and try again.":zonesPending||foodPending||(cartSellerIds.length>0&&sellerPending)?"Checking delivery options…":sellerDelivery.length!==cartSellerIds.length?"Some seller delivery settings are unavailable.":regionalUnavailable?"This seller does not deliver to your selected region. Choose another address or shop pickup.":null;
  const classification=useQuery({
    queryKey:["checkout-product-types",cart.map(c=>c.product.id).sort()],
    enabled:cart.length>0,
    queryFn:async()=>{
      const ids=[...new Set(cart.map(c=>c.product.id))];
      const {data,error}=await supabase.from("storefront_product_prices").select("id,product_type,seller_id").in("id",ids);
      if(error||data?.length!==ids.length||data.some(p=>!["food","marketplace"].includes(p.product_type??"")))throw Error("Cannot verify product types.");
      return data;
    },
    refetchInterval:15000,
  });
  const foodLines=(classification.data??[]).filter(p=>p.product_type==="food");
  const foodSellerIdsInCart=foodLines.map(p=>p.seller_id);
  const foodSeller = publicFoodSellers.find((seller) => foodSellerIdsInCart.includes(seller.user_id));
  const isFoodOrder = foodLines.length > 0;
  const foodCartMixedSeller = isFoodOrder && (foodLines.length !== classification.data?.length || cartSellerIds.length !== 1 || cartSellerIds[0] !== foodSeller?.user_id);

  // Pickup stations offered by the sellers in this cart
  const stations = useMemo(
    () =>
      (cartSellerIds.length===1&&cart.every(c=>!!c.product.sellerId)?sellerDelivery:[])
        .filter((s) => s.pickup_enabled && s.pickup_station)
        .map((s) => ({
          id: s.user_id,
          label: s.pickup_station as string,
          region: s.pickup_region ?? "",
          fee: s.pickup_fee,
          shop: s.shop_name,
          point:coordinates(s.pickup_latitude,s.pickup_longitude),
        })),
    [sellerDelivery,cartSellerIds.length,cart],
  );

  const { shipping, discount, grand } = useMemo(() => {
    let ship: number;
    if (deliveryType === "pickup") {
      ship = stations.find(s=>s.label===pickupStation)?.fee??10;
    } else {
      ship =
        sellerDelivery.length > 0
          ? sellerDelivery.reduce((sum,s)=>{const q=resolveRegionalDelivery(s.regional_rates,s.user_id,selectedRegion);return sum+(q.mode==="configured"?q.rate.delivery_fee:q.mode==="legacy"?doorDeliveryFee(selectedRegion,[s.door_delivery_fee],zones):0);},0)
          : itemsTotal >= 150
            ? 0
            : zoneForRegion(selectedRegion, zones).fee;
    }
    const couponDiscount = appliedCoupon?.discount ?? 0;
    return {
      shipping: ship,
      discount: couponDiscount,
      grand: Math.max(0, itemsTotal + ship - couponDiscount),
    };
  }, [deliveryType, itemsTotal, sellerDelivery, appliedCoupon, selectedRegion, zones, stations, pickupStation]);

  // Explain the existing shipping calculation without introducing additional charges.
  const shippingBreakdown = useMemo(() => {
    if (deliveryType === "pickup") {
      const station = stations.find(s => s.label === pickupStation);
      return station ? [{ sellerId: station.id, name: station.shop, fee: station.fee, reason: "Seller pickup fee · " + station.label }] : [];
    }
    return sellerDelivery.map(s => {
      const ownFee = Number(s.door_delivery_fee) || 0;
      const q=resolveRegionalDelivery(s.regional_rates,s.user_id,selectedRegion);
      return { sellerId: s.user_id, name: s.shop_name, fee:q.mode==="configured"?q.rate.delivery_fee:q.mode==="legacy"?doorDeliveryFee(selectedRegion,[ownFee],zones):0,
        reason:q.mode==="configured"?"Seller rate · "+formatDeliveryDate(q.rate.delivery_days):q.mode==="unavailable"?"Delivery unavailable": "Legacy delivery rate · " + zone.label };
    });
  }, [deliveryType, stations, pickupStation, sellerDelivery, selectedRegion, zones, zone.fee, zone.label]);
  const feesConfirmed = !!selected && !showForm && !cartIssue && !deliveryIssue &&
    cart.every(c => !!c.product.sellerId) &&
    (deliveryType === "door" ? shippingBreakdown.length === cartSellerIds.length && cartSellerIds.length > 0 : shippingBreakdown.length === 1) &&
    Math.round(shippingBreakdown.reduce((sum, row) => sum + row.fee, 0) * 100) === Math.round(shipping * 100);

  const maxStoreCredit = Math.min(storeCreditBalance, grand);
  const appliedStoreCredit = useStoreCredit ? Math.min(maxStoreCredit, Math.max(0, Number(storeCreditAmount) || 0)) : 0;
  const amountDue = Math.max(0, grand - appliedStoreCredit);

  useEffect(() => {
    let active = true;
    supabase.auth.getUser().then(async ({ data }) => {
      if (!active || !data.user) return;
      const { data: wallet, error } = await (supabase as any)
        .from("marketing_wallets")
        .select("promotional_balance")
        .eq("user_id", data.user.id)
        .maybeSingle();
      if (active && !error) {
        const balance = Number(wallet?.promotional_balance ?? 0);
        setStoreCreditBalance(balance);
        setStoreCreditAmount(balance);
        // Store credit is opt-in; the shopper chooses whether to spend it.
      }
    });
    return () => { active = false; };
  }, []);

  const applyCoupon = async () => {
    const code = couponInput.trim();
    if (!code) return;
    setCheckingCoupon(true);
    try {
      const res = await checkCoupon({
        data: {
          code,
          items: cart.map((c) => ({
            product_id: c.product.id,
            price: Number(c.product.price),
            qty: c.qty,
          })),
        },
      });
      if (!res.valid) {
        setAppliedCoupon(null);
        toast.error(res.message);
      } else {
        setAppliedCoupon({ code: res.code ?? code.toUpperCase(), discount: res.discount });
        toast.success(`Coupon applied — you save ${formatGHC(res.discount)}`);
      }
    } catch (e: any) {
      toast.error(e.message ?? "Could not check coupon");
    } finally {
      setCheckingCoupon(false);
    }
  };

  useEffect(() => {
    // Wait for zustand persist hydration before redirecting on empty cart
    const id = setTimeout(() => {
      if (cartForMode(useShop.getState().cart,mode).length === 0 && !paying && !payLock.current && !momoOrder && !momoStage && pickupAccount && instantStatus.isSuccess && !activeInstantGroup) router.navigate({ to: "/cart", search:{mode} });
    }, 300);
    return () => clearTimeout(id);
  }, [cart.length, paying, router,pickupAccount,instantStatus.isSuccess,activeInstantGroup,mode,momoOrder,momoStage]);

  const set = (k: keyof typeof form, v: string) => {
    if(k==="region"||k==="city"||k==="address")setAddressPoint(null);
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: "" }));
  };

  const submitNewAddress = async () => {
    const parsed = Schema.safeParse(form);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      parsed.error.issues.forEach((i) => {
        errs[i.path[0] as string] = i.message;
      });
      setErrors(errs);
      toast.error("Please complete address");
      return;
    }
    try {
      const saved = await saveAddress.mutateAsync({
        label: parsed.data.label ?? "Home",
        full_name: parsed.data.full_name,
        phone: parsed.data.phone,
        region: parsed.data.region,
        city: parsed.data.city,
        address: parsed.data.address,
        notes: parsed.data.notes ?? null,
        delivery_type: "door",
        pickup_station: null,
        latitude:addressPoint?.lat??null,
        longitude:addressPoint?.lng??null,
        is_default: saveAsDefault || addresses.length === 0,
      });
      setSelectedId(saved.id);
      setShowForm(false);
      setAddressPoint(null);
      toast.success("Address saved");
    } catch (e: any) {
      toast.error(e.message ?? "Could not save");
    }
  };

  // Pay on Delivery only when every shop in the cart is in the buyer's region
  const farShops = sellerDelivery.filter(
    (s) => (s.store_region ?? "").trim().toLowerCase() !== selectedRegion.trim().toLowerCase(),
  );
  const codPolicy=useQuery({queryKey:["cod-public-minimum"],retry:false,staleTime:15000,refetchInterval:30000,queryFn:async()=>{const r=await(supabase as any).rpc("cod_public_minimum_order");const n=Number(r.data);if(r.error||r.data==null||!Number.isFinite(n)||n<10||n>200)throw Error("COD policy unavailable");return n;}});
  const doorCodReason=!codPolicy.isSuccess?"Pay on Delivery policy could not be confirmed. Use Mobile Money or refresh.":Math.round(grand*100)<Math.round(codPolicy.data*100)?`Minimum Pay on Delivery order: ${formatGHC(codPolicy.data)}. Pay online or add more products.`:regionalQuotes.some(r=>r.quote.mode==="configured"&&!r.quote.rate.cod_enabled)?"The seller does not accept Pay on Delivery in your selected region.":farShops.length>0?"Pay on Delivery is currently restricted to sellers in your delivery region.":!selected||deliveryIssue?"Confirm delivery details first.":null;
  const collectionMode=deliveryType==="pickup";
  const collectionReason=useStoreCredit||appliedCoupon?"Remove Store Credit and coupons to pay at the shop.":!stations.some(s=>s.label===pickupStation)?"Choose a seller shop first.":null;
  const codReason=collectionMode?collectionReason:doorCodReason;
  const codAllowed=!!selected&&!deliveryIssue&&!codReason&&!partnerMode;
  const cashLabel=collectionMode?"Pay on Collection":"Pay on Delivery";
  useEffect(() => {
    if (selected && !deliveryIssue && !codAllowed && paymentMethod === "cod") setPaymentMethod("online");
  }, [codAllowed, paymentMethod,selected,deliveryIssue]);

  const foodRegionMismatch=isFoodOrder&&deliveryType==="door"&&!!selected&&sellerDelivery.some(s=>!s.store_region?.trim()||s.store_region.trim().toLowerCase()!==selectedRegion.trim().toLowerCase());
  const foodBlocker = !isFoodOrder ? null
    : foodRegionMismatch ? "Food delivery is available only within the vendor’s region. Choose shop pickup or a local delivery address."
    : foodCartMixedSeller ? "Food and marketplace products require separate orders. Choose one food vendor."
    : !foodSeller?.accepting_orders ? "This food seller is not accepting orders right now."
    : foodTiming === "now" && !foodSeller?.is_open_now ? "This food seller is outside opening hours. Choose a scheduled time if available."
    : foodTiming === "scheduled" && !foodSeller?.scheduled_orders_enabled ? "This food seller does not accept scheduled orders."
    : foodTiming === "scheduled" && (!foodScheduleLocal || !Number.isFinite(new Date(foodScheduleLocal).getTime()) || new Date(foodScheduleLocal).getTime() <= Date.now()) ? "Choose a future date and time for your food order."
    : null;

  const pickupValid=deliveryType!=="pickup"||stations.some(s=>s.label===pickupStation);
  const ownProduct=!!pickupAccount&&((classification.data??[]).some(p=>p.seller_id===pickupAccount)||cart.some(c=>c.product.sellerId===pickupAccount));
  const modeMismatch=classification.data?.some(p=>p.product_type!==mode);
  const deliveryBlocker=(modeMismatch?"Your product category changed. Return to the cart and review your items.":null)??(ownProduct?"You cannot purchase products from your own shop. Remove your own products from the cart.":null)??(classification.isError?"Could not verify product types. Refresh checkout.":!classification.isSuccess?"Checking product types…":null)??(!instantStatus.isSuccess?"Could not verify previous payment status. Refresh before placing an order.":null)??(legacyBlocksCheckout?"Manage your unfinished order above before placing another order.":null)??(partnerMode?"Complete your partner pickup quotation below; ordinary checkout is disabled in this mode.":null)??(cartSellerIds.length!==1||cart.some(c=>!c.product.sellerId)?"Check out with one seller at a time. Review your cart.":null)??cartIssue??deliveryIssue??(addressError?"Could not load your addresses":null)??foodBlocker??(!selected||showForm?"Save or select a delivery address":!pickupValid?"Choose an available seller shop":null);
  const blocker = deliveryBlocker ?? (!feesConfirmed ? "Confirm delivery charges before paying" : null) ?? (!selected
    ? "Add a delivery address to continue"
    : !pickupValid
      ? "Choose a seller shop to continue"
      : paymentMethod === "online" && amountDue > 0 && momoPhone.replace(/\D/g, "").length < 9
        ? "Enter your Mobile Money number"
      : paymentMethod === "cod" && !codAllowed
        ? (codReason??"Pay on Delivery unavailable for this delivery option")
        : cart.length === 0
          ? "Your cart is empty"
          : null);

  const pay = async () => {
    if(legacyBlocksCheckout){toast.info("Resolve your existing payment before placing another order.");return;}
    if(partnerMode||payLock.current||momoOrder||momoStage)return;
    if(blocker){toast.info(blocker);return;}
    if (foodBlocker) {
      toast.error(foodBlocker);
      return;
    }
    if (!selected) {
      toast.error("Add a delivery address");
      setShowForm(true);
      document.getElementById("address-section")?.scrollIntoView({ behavior: "auto", block: "start" });
      return;
    }
    if (deliveryType === "pickup" && !pickupStation) {
      toast.error("Select a seller shop");
      document.getElementById("delivery-section")?.scrollIntoView({ behavior: "auto", block: "start" });
      return;
    }
    if (mobileStep !== "payment") return;
    if (cart.length === 0) {
      toast.error("Your cart is empty");
      return;
    }
    payLock.current=true;
    setPaying(true);
    submittedLines.current=cart;
    const cartSnapshot=JSON.stringify(cart.map(c=>[c.product.id,c.qty,c.product.price,c.product.sellerId]));
    const deliveryPayload = {
      name: selected.full_name,
      phone: selected.phone,
      region: selected.region,
      city: selected.city,
      address: selected.address,
      notes: selected.notes ?? "",
      delivery_type: deliveryType,
      pickup_station: deliveryType === "pickup" ? pickupStation : "",
      latitude:deliveryType==="door"?selected.latitude??null:null,
      longitude:deliveryType==="door"?selected.longitude??null:null,
    };
    const foodOrderPayload = isFoodOrder
      ? { scheduled_for: foodTiming === "scheduled" ? new Date(foodScheduleLocal).toISOString() : null }
      : undefined;
    const itemsPayload = cart.map((c) => ({
      product_id: c.product.id,
      name: c.product.name,
      price: Number(c.product.price),
      old_price: c.product.oldPrice ?? null,
      image_url: c.product.image ?? null,
      qty: c.qty,
    }));
    try {
      const fresh=await quote.refetch({throwOnError:true,cancelRefetch:true});
      if(quoteIssue(fresh.data)||JSON.stringify(cartForMode(useShop.getState().cart,mode).map(c=>[c.product.id,c.qty,c.product.price,c.product.sellerId]))!==cartSnapshot){toast.error("Your cart changed. Return to your cart and review it before paying.");return;}
      if (paymentMethod === "cod") {
        let collectionRequestKey:string|undefined;
        let collectionStorageKey:string|undefined;
        if(collectionMode){
          // Retain an identical request across refreshes and ambiguous network failures.
          const {data:auth,error:authError}=await supabase.auth.getUser();
          if(authError||!auth.user)throw Error("Sign in again before placing your collection order.");
          const identity=JSON.stringify([auth.user.id,itemsPayload.map(i=>[i.product_id,i.qty]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))),deliveryPayload,foodOrderPayload??null,grand]);
          const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(identity));
          collectionStorageKey="kivora:collection:"+Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
          collectionRequestKey=localStorage.getItem(collectionStorageKey)??crypto.randomUUID();
          localStorage.setItem(collectionStorageKey,collectionRequestKey);
        }
        const res = await placeCOD({
          data: {
            delivery: deliveryPayload,
            items: itemsPayload,
            coupon_code: appliedCoupon?.code,
            expected_order_total: grand,
            collection_request_key:collectionRequestKey,
            use_store_credit: useStoreCredit,
            store_credit_amount: appliedStoreCredit,
            food_order: foodOrderPayload,
          },
        });
        useShop.getState().removePurchasedLines(submittedLines.current);
        if(collectionStorageKey){try{localStorage.removeItem(collectionStorageKey);}catch{/* order already confirmed */}}
        toast.success(res.paid_with_store_credit ? "Order paid with Kivora Store Credit!" : collectionMode?"Order placed! Pay at the seller shop.":"Order placed! Pay on delivery.");
        await router.navigate({ to: "/orders/$id", params: { id: res.order_id }, search: { placed: true }, replace: true });
        return;
      }
      const res = await startMomo({
        data: { delivery: deliveryPayload, items: itemsPayload, coupon_code: appliedCoupon?.code, expected_order_total: grand, use_store_credit: useStoreCredit, store_credit_amount: appliedStoreCredit, food_order: foodOrderPayload, channel: momoNet, payer: amountDue<=0?(momoPhone||selected.phone).replace(/[^0-9+]/g,""):momoPhone },
      });
      if (res.next === "paid") {
        useShop.getState().removePurchasedLines(submittedLines.current);
        toast.success("Order paid with Kivora Store Credit!");
        await router.navigate({ to: "/orders/$id", params: { id: res.order_id }, search: { placed: true }, replace: true });
        return;
      }
      setMomoOrder(res.order_id);
      setMomoAmountDue(Number(res.amount_due ?? amountDue));
      setMomoOtp("");
      setMomoMsg(res.message ?? "");
      if (res.next === "error") {
        router.navigate({ to: "/payment/callback", search: { ref: "", provider: "moolre", order: res.order_id } });
        return;
      }
      setMomoStage(res.next === "otp" ? "otp" : "prompt");
      setPaying(false);
    } catch (e: any) {
      setPaying(false);
      const denial=paymentMethod==="cod"?classifyCodDenial(String(e?.message??"")):null;
      if(denial){setCodNotice(denial);return;}
      if (/verify your phone number/i.test(String(e?.message ?? ""))) {
        await requestOtp(selected.phone);
        return;
      }
      toast.error(e.message ?? "Checkout failed. Check your orders before trying again.");
      if(!e?.message)toast.info("If you received a payment request, check your orders before retrying.");
    } finally {payLock.current=false;setPaying(false);}
  };

  useEffect(() => {
    if (momoStage !== "prompt" || !momoOrder) return;
    let stop = false;
    const started = Date.now();
    const tick = async () => {
      if (stop) return;
      try {
        const r = await checkMomo({ data: { order_id: momoOrder } });
        if(stop)return;
        if (r.status === "paid" || r.status === "failed" || r.status === "review") {
          if (r.status === "paid") {
            await router.navigate({ to: "/orders/$id", params: { id: momoOrder }, search: { placed: true }, replace: true });
            useShop.getState().removePurchasedLines(submittedLines.current);
          } else await router.navigate({ to: "/payment/callback", search: { ref: "", provider: "moolre", order: momoOrder }, replace: true });
          return;
        }
      } catch { /* keep waiting; the result page will perform its own verification too */ }
      if(stop)return;
      if (Date.now() - started > 180000) {
        router.navigate({ to: "/payment/callback", search: { ref: "", provider: "moolre", order: momoOrder } });
        return;
      }
      setTimeout(tick, 4000);
    };
    const t = setTimeout(tick, 5000);
    return () => { stop = true; clearTimeout(t); };
  }, [momoStage, momoOrder]);

  const submitOtp = async () => {
    if (!momoOrder||payLock.current||otpBusy) return;
    payLock.current=true;
    setOtpBusy(true);
    try {
      await sendMomoOtp({ data: { order_id: momoOrder, channel: momoNet, payer: momoPhone, otp: momoOtp } });
      setMomoStage("prompt");
    } catch (e: any) {
      toast.error(e.message ?? "Code not accepted");
    } finally { payLock.current=false;setOtpBusy(false); }
  };

  // ---------- Order Summary (shared between desktop sticky + mobile) ----------
  const goStep=(step:typeof mobileStep)=>{setMobileStep(step);window.scrollTo({top:0,behavior:"auto"});};
  const selectDelivery=()=>{if(legacyBlocksCheckout){toast.info("Check your previous payment before continuing.");return;}if(deliveryType==="pickup"&&!pickupValid){toast.info("Select a seller shop first");return;}goStep("details");};
  const continueToPayment=()=>{if(deliveryBlocker){toast.info(deliveryBlocker);if(!selected||showForm)document.getElementById("address-section")?.scrollIntoView({block:"start"});return;}setMobileStep("review");window.scrollTo({top:0,behavior:"auto"});};
  const advanceToPayment=()=>{if(!feesConfirmed){toast.info("Confirm your delivery charges first.");return;}if(deliveryBlocker){toast.info(deliveryBlocker);return;}setPaymentMethod("online");if(!momoPhone&&selected?.phone){setMomoPhone(selected.phone);setMomoNet(guessNet(selected.phone));}setMobileStep("payment");window.scrollTo({top:0,behavior:"auto"});};
  const renderOrderSummary = () => (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold tracking-normal">Order Summary</h2>
        <Link
          to="/cart" search={{mode}}
          className="inline-flex min-h-11 items-center text-xs font-semibold text-primary hover:underline underline-offset-2"
        >
          Edit cart
        </Link>
      </div>

      {/* Group the display by seller, without changing the current checkout contract. */}
      <div className="space-y-3">
        {Array.from(new Set(cart.map(c => c.product.sellerId || ""))).map((sellerId, index) => {
          const products = cart.filter(c => (c.product.sellerId || "") === sellerId);
          const seller = sellerDelivery.find(s => s.user_id === sellerId);
          const subtotal = products.reduce((sum, c) => sum + Number(c.product.price) * c.qty, 0);
          const count = products.reduce((sum, c) => sum + c.qty, 0);
          const deliveryCharge = feesConfirmed ? shippingBreakdown.find(row => row.sellerId === sellerId) : undefined;
          return (
            <section key={sellerId || "unknown"} className="overflow-hidden rounded-xl border border-border" aria-label={seller?.shop_name || `Shop ${index + 1}`}>
              <div className="flex items-start gap-2.5 bg-muted/40 px-3 py-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Store size={18}/></span>
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold">{seller?.shop_name || (sellerId ? `Shop ${index + 1}` : "Unassigned shop")}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{count} {count === 1 ? "item" : "items"}</p>
                </div>
                <span className="shrink-0 text-xs font-semibold">{formatGHC(subtotal)}</span>
              </div>
              <div className="divide-y divide-border/60 px-3">
                {products.map(c => (
                  <div key={c.product.id} className="flex items-center gap-3 py-3">
                    <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-muted">
                      {c.product.image ? <img src={c.product.image} alt="" loading="lazy" className="h-full w-full object-contain"/> : <Package size={18} className="text-muted-foreground"/>}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 break-words text-sm font-medium">{c.product.name}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{formatGHC(Number(c.product.price))} × {c.qty} = {formatGHC(Number(c.product.price) * c.qty)}</p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex items-start gap-2 border-t border-border px-3 py-2.5 text-xs">
                {deliveryType === "pickup" ? <MapPin size={15} className="shrink-0 text-primary"/> : <Truck size={15} className="shrink-0 text-primary"/>}
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{deliveryType === "pickup" ? "Pickup" : "Door delivery"}</p>
                  <p className="break-words text-muted-foreground">{deliveryType === "pickup" ? (pickupStation || "Choose a pickup station") : selected ? `${selected.city}, ${selected.region}` : "Select a delivery address"}</p>
                </div>
              </div>
              <div className="space-y-1.5 border-t border-border bg-muted/20 px-3 py-3 text-xs">
                <div className="flex justify-between gap-2"><span className="text-muted-foreground">Products subtotal</span><span className="font-medium">{formatGHC(subtotal)}</span></div>
                <div className="flex justify-between gap-2"><span className="text-muted-foreground">Delivery charge</span><span className="font-medium">{deliveryCharge ? formatGHC(deliveryCharge.fee) : "Pending confirmation"}</span></div>
                {deliveryCharge && <p className="text-[11px] text-muted-foreground">{deliveryCharge.reason}</p>}
                {deliveryCharge && <div className="flex justify-between gap-2 border-t border-border pt-2"><span className="font-semibold">Shop total before discounts</span><span className="font-bold">{formatGHC(subtotal + deliveryCharge.fee)}</span></div>}
              </div>
            </section>
          );
        })}
      </div>
      {cartSellerIds.length > 1 && <p className="text-xs leading-relaxed text-muted-foreground">Each shop ships separately. The delivery charges above are included in the combined delivery total below, not added a second time.</p>}

      <div className="h-px bg-border" />

      <div className="space-y-2 text-sm">
        <div className="flex flex-wrap justify-between gap-x-2 gap-y-1">
          <span className="text-muted-foreground">Subtotal ({itemCount} items)</span>
          <span className="font-medium">{formatGHC(itemsTotal)}</span>
        </div>
        <div className="flex flex-wrap justify-between gap-x-2 gap-y-1">
          <span className="text-muted-foreground">Combined delivery fees</span>
          <span className={cn("font-medium", shipping === 0 && "text-success")}>
            {!feesConfirmed ? formatGHC(shipping) + " (est.)" : shipping === 0 ? "FREE" : formatGHC(shipping)}
          </span>
        </div>
        {feesConfirmed ? <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
          {shippingBreakdown.map(row => <div key={row.sellerId} className="flex items-start justify-between gap-3 text-xs"><div className="min-w-0"><p className="break-words font-medium">{row.name}</p><p className="mt-0.5 text-[11px] text-muted-foreground">{row.reason}</p></div><span className="shrink-0 font-semibold">{formatGHC(row.fee)}</span></div>)}
          {deliveryType === "door" && <p className="border-t border-border pt-2 text-[11px] leading-relaxed text-muted-foreground">Estimated delivery: {deliveryDateLabel}. Delivery charges are confirmed for your selected address.</p>}
        </div> : <p className="text-xs text-muted-foreground">Delivery fees are estimates until the address, shop rates and delivery option are confirmed.</p>}
        <div className="flex justify-between gap-2 text-xs text-muted-foreground"><span>Additional checkout / payment fees</span><span>{formatGHC(0)}</span></div>
        <p className="text-[11px] text-muted-foreground">Kivora does not add a separate payment fee to this checkout total.</p>
        {discount > 0 && (
          <div className="flex flex-wrap justify-between gap-2 text-success">
            <span>Coupon ({appliedCoupon?.code})</span>
            <span className="font-semibold">−{formatGHC(discount)}</span>
          </div>
        )}
        {storeCreditBalance > 0 && (
          <div className="rounded-lg border border-primary/20 bg-primary/5 p-3">
            <label className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" checked={useStoreCredit} onChange={(e) => setUseStoreCredit(e.target.checked)} className="mt-1 h-4 w-4 accent-primary" />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 break-words text-sm font-semibold"><Wallet size={16} className="text-primary" /> Use Kivora Store Credit</span>
                <span className="mt-1 block text-xs text-muted-foreground">Available balance: {formatGHC(storeCreditBalance)} · Cannot be withdrawn or transferred.</span>
            {useStoreCredit && (
              <span className="mt-3 block min-w-0 space-y-1.5">
                <span className="block text-xs font-semibold text-foreground">Amount to use (GH₵)</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max={maxStoreCredit}
                  step="0.01"
                  value={Math.min(Number(storeCreditAmount) || 0, maxStoreCredit)}
                  onChange={(e) => setStoreCreditAmount(Math.max(0, Number(e.target.value) || 0))}
                  className="min-h-12 w-full rounded-lg border border-input bg-background px-3 text-base font-semibold outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                  aria-label="Store Credit amount to use in Ghana cedis"
                />
                <span className="block text-[11px] text-muted-foreground">You can use any amount up to {formatGHC(maxStoreCredit)}.</span>
              </span>
            )}
              </span>
            </label>
            {appliedStoreCredit > 0 && <div className="mt-2 flex justify-between border-t border-primary/10 pt-2 text-sm"><span className="text-muted-foreground">Credit applied</span><span className="font-semibold text-success">−{formatGHC(appliedStoreCredit)}</span></div>}
          </div>
        )}
      </div>

      <div className="h-px bg-border" />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-base font-semibold">{feesConfirmed ? "Order total" : "Estimated order total"}</span>
        <span className="text-xl font-bold tracking-normal">{formatGHC(grand)}</span>
      </div>
      <div className="space-y-2 rounded-xl border border-primary/20 bg-primary/5 p-3">
        {appliedStoreCredit > 0 && <div className="flex justify-between gap-2 text-sm"><span className="text-muted-foreground">Less store credit</span><span className="font-semibold text-success">−{formatGHC(appliedStoreCredit)}</span></div>}
        <div className="flex items-center justify-between gap-2"><span className="text-sm font-semibold">{amountDue <= 0 ? "Remaining to pay" : paymentMethod === "cod" ? cashLabel : "Pay with Mobile Money"}</span><span className="text-lg font-bold text-primary">{formatGHC(amountDue)}</span></div>
        <p className="text-xs text-muted-foreground">{paymentMethod === "cod" ? collectionMode?"Due now: GH₵0.00. Pay the seller at collection.":"Due now by cash or MoMo: GH₵ 0.00. The remaining amount is due on delivery." : "Review this amount before confirming your payment."}</p>
      </div>

      <div className="flex items-start gap-2 rounded-lg bg-muted/60 px-3 py-2.5">
        <ShieldCheck size={16} className="mt-0.5 shrink-0 text-success" />
        <p className="text-xs leading-relaxed text-muted-foreground">
          {paymentMethod === "cod"
            ? (appliedStoreCredit > 0 ? `Your Store Credit is applied. Pay ${formatGHC(amountDue)} to the courier on delivery.` : collectionMode?"No payment now. Pay directly at the seller shop.":"No payment now. Pay the courier in cash or MoMo when your order arrives.")
            : (amountDue <= 0 ? "Your order is fully covered by Kivora Store Credit." : "You approve the remaining payment with your MoMo PIN on your own phone. Secured by Moolre.")}
        </p>
      </div>
    </div>
  );

  if(pickupAccount&&focusedGroup&&!momoOrder&&!momoStage&&!paying)return <main className="mx-auto max-w-lg min-w-0 space-y-4 px-4 py-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]"><div className="flex items-center gap-3"><button type="button" onClick={()=>setFocusedInstant(null)} className="grid h-11 w-11 place-items-center rounded-lg border border-border" aria-label="Back to checkout"><ArrowLeft size={20}/></button><div><h1 className="text-2xl font-bold">Payment</h1><p className="text-sm text-muted-foreground">Secure checkout</p></div><ShieldCheck className="ml-auto text-primary" size={24}/></div><InstantMasterPayment key={pickupAccount+":"+focusedGroup} accountId={pickupAccount} groupId={focusedGroup}/><Button asChild variant="outline" className="w-full"><Link to="/cart" search={{mode}}>Return to cart</Link></Button></main>;
  return (
    <div className={cn("reference-checkout min-w-0 min-h-screen bg-muted/40",mobileStep==="payment"&&"reference-checkout-payment",partnerMode?"pb-8":"pb-[calc(220px+env(safe-area-inset-bottom))]")}>
      {codNotice && <div role="alertdialog" aria-modal="true" aria-labelledby="cod-notice-title" className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-background p-4 sm:bg-black/60">
        <section className="my-auto w-full max-w-md space-y-5 rounded-2xl bg-card p-5 sm:border sm:border-border sm:p-7 sm:shadow-xl">
          <div className="flex justify-end"><button type="button" aria-label="Close notice" onClick={()=>setCodNotice(null)} className="grid h-11 w-11 place-items-center rounded-full border border-border"><X size={20}/></button></div>
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-primary/10 text-primary"><ShieldCheck size={34}/></div>
          <div className="space-y-2 text-center">
            <h2 id="cod-notice-title" className="text-2xl font-bold">{codNotice.kind==="amount"||codNotice.kind==="active"?"Pay on Delivery limit reached":"Pay on Delivery unavailable"}</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">{codNotice.kind==="minimum"?"Your order is below the minimum value for Pay on Delivery.":codNotice.kind==="amount"?"This purchase would exceed your current Pay on Delivery allowance.":codNotice.kind==="active"?"You have reached the number of unpaid delivery orders allowed for your account.":codNotice.kind==="issue"?"An outstanding order issue needs to be resolved before you can use Pay on Delivery.":codNotice.kind==="support"?"Your phone verification needs a support review before Pay on Delivery can be used.":"Pay on Delivery is not currently available for your account."}</p>
          </div>
          <div className="space-y-2 rounded-xl border border-border bg-muted/40 p-4 text-sm">
            <div className="flex justify-between gap-3"><span>Current order total</span><strong>{formatGHC(grand)}</strong></div>
            {codNotice.limit!==undefined&&<div className="flex justify-between gap-3"><span>{codNotice.kind==="minimum"?"Minimum COD order":"Your COD allowance"}</span><strong>{formatGHC(codNotice.limit)}</strong></div>}
            <p className="border-t border-border pt-2 text-xs text-muted-foreground">This COD request was not accepted. Your cart is still available.</p>
          </div>
          <div className="space-y-2"><h3 className="font-semibold">What you can do</h3>
            <p className="text-sm text-muted-foreground">Pay securely with Mobile Money instead. {codNotice.kind==="amount"?"You can also review your cart or complete outstanding COD orders.":codNotice.kind==="active"?"Receive and settle your existing orders before placing another COD order.":codNotice.kind==="issue"||codNotice.kind==="support"?"Contact Kivora support for help resolving the restriction.": "Contact support if you need help."}</p>
          </div>
          <Button type="button" autoFocus className="h-12 w-full" onClick={()=>{setPaymentMethod("online");setCodNotice(null);setMobileStep("payment");window.scrollTo({top:0,behavior:"auto"});}}><Smartphone size={18}/> Pay with Mobile Money</Button>
          <div className="grid grid-cols-2 gap-2"><Button asChild variant="outline"><Link to="/orders">My orders</Link></Button><Button asChild variant="outline"><Link to="/cart" search={{mode}}>Review cart</Link></Button></div>
          <Button asChild variant="ghost" className="w-full"><Link to="/help">Contact support</Link></Button>
        </section>
      </div>}
      {paying&&!momoStage&&<div role="status" aria-live="polite" className="reference-payment-processing fixed inset-0 z-[60] flex flex-col bg-background p-4"><header className="mb-5 text-xl font-bold">Checkout</header><div className="mx-auto w-full max-w-xs rounded bg-card p-5 text-center"><div className="mb-4 flex items-center justify-center gap-2"><img src={kivoraIcon} alt="" className="h-7 w-7 object-contain"/><strong>Kivora</strong><Loader2 size={20} className="animate-spin text-primary"/></div><p className="text-base font-medium">Checking your order</p><p className="mt-2 text-sm text-muted-foreground">Please keep this page open while we confirm your request.</p></div><p className="mt-auto pb-5 text-center text-sm text-muted-foreground">Kivora will never ask you to share your MoMo PIN or password. <Link to="/help" target="_blank" rel="noopener noreferrer" className="reference-checkout-link">Contact support</Link></p></div>}
      {momoStage && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-background p-4" role="dialog" aria-modal="true" aria-label="Mobile Money payment">
          <div className="max-h-[95dvh] w-full max-w-md overflow-y-auto overscroll-contain bg-card p-5 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {momoStage === "otp" && (
              <div className="space-y-4">
                <div className="flex items-center gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-lg bg-primary/15 text-primary"><Smartphone size={22} /></div><div><p className="text-base font-bold">Verify your MoMo number</p><p className="text-xs text-muted-foreground">One-time step for {momoPhone}</p></div></div>
                <p className="text-sm text-muted-foreground">{momoMsg || "Enter the code sent to your phone by SMS."}</p>
                <Input inputMode="numeric" autoFocus maxLength={10} placeholder="Enter code here" value={momoOtp} onChange={(e) => setMomoOtp(e.target.value.replace(/\D/g, ""))} autoComplete="one-time-code" aria-label="Mobile Money verification code" className="h-12 text-center text-lg tracking-[0.25em]" />
                <Button onClick={submitOtp} disabled={otpBusy || momoOtp.length < 4} className="h-12 w-full rounded-lg bg-primary text-base font-bold text-primary-foreground">{otpBusy ? <Loader2 size={18} className="animate-spin" /> : "Verify & continue"}</Button>
                <Button variant="ghost" disabled={otpBusy} onClick={() => {if(momoOrder)void router.navigate({to:"/payment/callback",search:{ref:"",provider:"moolre",order:momoOrder}});}} className="w-full">Check order status instead</Button>
              </div>
            )}
            {momoStage === "prompt" && (
              <div className="space-y-5 text-center">
                <div className="mx-auto flex items-center justify-center gap-2 text-xs font-bold uppercase  text-primary"><ShieldCheck size={15} /> Kivora payment request</div>
                <div className="relative mx-auto flex h-24 w-24 items-center justify-center"><div className="relative flex h-20 w-20 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Smartphone size={34} /></div></div>
                <div><p className="text-xl font-extrabold">Approve on your phone</p><p className="mt-1 text-sm text-muted-foreground">{momoMsg || "A payment request will appear on your phone. Check the amount before approving."}</p></div>
                <div className="rounded-lg border border-border bg-muted/50 p-4">
                  <p className="text-xs font-medium text-muted-foreground">Amount to approve</p>
                  <p className="mt-1 text-3xl font-black tracking-tight">{formatGHC(momoAmountDue ?? amountDue)}</p>
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-2 break-words text-sm font-semibold"><NetworkLogo network={momoNet} /><span>{momoNet === "MTN" ? "MTN MoMo" : momoNet === "TELECEL" ? "Telecel Cash" : "AT Money"}</span><span className="text-muted-foreground">·</span><span>{momoPhone}</span></div>
                </div>
                <div className="flex items-center justify-center gap-2 rounded-lg bg-primary/5 px-3 py-3 text-xs font-semibold text-primary"><Loader2 size={15} className="animate-spin" /> Waiting for your approval</div>
                <Button variant="outline" className="h-12 w-full" onClick={()=>{if(momoOrder)void router.navigate({to:"/payment/callback",search:{ref:"",provider:"moolre",order:momoOrder}});}}>Check payment status</Button><Link to="/orders" className="block text-sm font-semibold text-primary">Leave and view my orders</Link>
                <div className="rounded-lg border border-border bg-background px-3.5 py-3 text-left"><p className="text-xs font-semibold">Payment processed by Moolre</p><p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">Approve the request on your mobile money phone, then keep this page open while Kivora confirms the result.</p></div><p className="text-xs leading-5 text-muted-foreground">Your MoMo PIN is entered only on your phone. Kivora staff will never ask you to share it in a call, chat or message.</p>
              </div>
            )}
            {momoStage === "failed" && (
              <div className="space-y-4 text-center">
                <p className="text-lg font-bold">Payment not completed</p>
                <p className="text-sm text-muted-foreground">{momoMsg}</p>
                <Button onClick={() => {if(momoOrder)void router.navigate({to:"/payment/callback",search:{ref:"",provider:"moolre",order:momoOrder}});}} className="h-12 w-full rounded-lg text-base font-bold">Check payment status</Button>
                <Link to="/orders" className="flex min-h-11 items-center justify-center text-sm font-semibold text-primary">View orders</Link>
              </div>
            )}
          </div>
        </div>
      )}

      <header className="reference-checkout-header sticky top-0 z-30 border-b border-border bg-card pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-xl items-center gap-3 px-4 py-4">
          <button type="button" aria-label="Go back" className="grid h-12 w-10 shrink-0 place-items-center" onClick={()=>{if(mobileStep==="payment"){setLeavePayment(true);return;}if(mobileStep==="review")goStep("details");else if(mobileStep==="details")goStep("delivery");else void router.navigate({to:"/cart",search:{mode}});}}><ArrowLeft size={25}/></button>
          <div className="min-w-0 flex-1"><h1 className="text-xl font-bold leading-tight sm:text-2xl">{mobileStep==="delivery"?"Select delivery method":mobileStep==="details"?(deliveryType==="pickup"?"Collection details":"Delivery details"):mobileStep==="review"?"Place your order":"Checkout"}</h1><p className="mt-1 hidden text-sm text-muted-foreground md:block">Step {["delivery","details","review","payment"].indexOf(mobileStep)+1} of 4</p></div>
          <ShieldCheck size={24} className="hidden shrink-0 text-primary md:block"/>
        </div>
        <div className="mx-auto hidden max-w-xl gap-1 px-4 pb-3 md:flex" aria-label="Checkout progress">{["delivery","details","review","payment"].map((step,i)=><div key={step} className={cn("h-1 flex-1 rounded-full",i<=["delivery","details","review","payment"].indexOf(mobileStep)?"bg-primary":"bg-muted")}/>)}</div>
      </header>
      {leavePayment&&<div role="dialog" aria-modal="true" aria-labelledby="leave-payment-title" className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-5"><section className="reference-payment-leave w-full max-w-sm space-y-5 rounded bg-card p-6"><h2 id="leave-payment-title" className="text-xl font-medium">Are you sure you want to leave this payment page?</h2><p className="text-base">Your cart will be kept. You can review your order and choose a payment method again.</p><div className="flex justify-end gap-3"><Button variant="ghost" className="text-muted-foreground" onClick={()=>setLeavePayment(false)}>CANCEL</Button><Button variant="ghost" className="text-primary" onClick={()=>{setLeavePayment(false);goStep("review");}}>CONTINUE</Button></div></section></div>}

      <div className="reference-checkout-content mx-auto min-w-0 max-w-5xl px-3 py-3 sm:px-6 md:py-4">
        {mobileStep==="delivery"&&pickupAccount&&activeInstantGroup&&<section className="mb-3 space-y-2 rounded-xl border border-primary/30 bg-card p-4"><div className="flex items-center justify-between gap-2"><h2 className="font-bold">You have an unfinished order</h2>{instantStatus.data?.total!=null&&<strong>{formatGHC(instantStatus.data.total)}</strong>}</div><p className="text-sm text-muted-foreground">{legacyBlocksCheckout?"Your earlier payment needs confirmation. Do not pay again. You can leave checkout and return later.":"Your previous pickup payment is awaiting review. Do not pay for the same purchase again. You may check its status separately."}</p><Button type="button" className="w-full" onClick={()=>setFocusedInstant({account:pickupAccount,group:activeInstantGroup})}>Manage existing order</Button></section>}
        {ownProduct&&<div role="alert" className="mb-3 rounded-lg border border-border bg-card p-3 text-sm font-semibold">You cannot purchase products from your own shop. <Link to="/cart" search={{mode}} className="text-primary underline">Review cart</Link></div>}
        {(cartIssue||deliveryIssue||addressError)&&<div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3 text-sm"><span>{cartIssue??deliveryIssue??"Could not load delivery addresses"}</span>{cartIssue?<Link to="/cart" search={{mode}} className="min-h-11 inline-flex items-center text-primary font-semibold">Review cart</Link>:addressError?<button type="button" onClick={()=>void retryAddresses()} className="min-h-11 font-semibold text-primary">Retry addresses</button>:<button type="button" onClick={()=>window.location.reload()} className="min-h-11 font-semibold text-primary">Refresh</button>}</div>}
        <div className={cn("grid min-w-0 grid-cols-1 gap-4 md:items-start",!partnerMode&&"mx-auto max-w-xl")}>
          {/* ============ LEFT COLUMN – Form ============ */}
          <div className="min-w-0 space-y-4">
            {/* Delivery methods remain available before an address is saved. */}
            <section id="delivery-section" className={cn("reference-delivery-choice min-w-0 overflow-hidden rounded-lg bg-card", mobileStep !== "delivery" && "hidden")}>
              <div className="flex min-w-0 flex-wrap items-center gap-2 border-b border-border px-3 py-3 sm:px-4 md:px-5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10"><Truck size={18} className="text-primary" /></div>
                <div><h2 className="text-sm font-semibold">How would you like to receive it?</h2><p className="text-xs text-muted-foreground">Choose delivery or pickup</p></div>
              </div>
              <div className="reference-delivery-tabs grid min-w-0 grid-cols-2 gap-0 border-b border-border">
                {([
                  { v: "pickup", icon: Store, title: "Shop Pickup", sub: stations.length ? `${stations.length} available` : cartSellerIds.length>1?"One seller per direct pickup":"Not available", fee: null },
                  { v: "door", icon: Truck, title: "Door Delivery", sub: selected ? deliveryDateLabel : "Choose your address", fee: shipping },
                ] as const).map((o) => {
                  const on = !partnerMode && deliveryType === o.v;
                  return (
                    <button key={o.v} type="button" aria-pressed={on} disabled={o.v==="pickup"&&!stations.length} onClick={() => {if(paying||momoOrder||momoStage)return;setPartnerMode(false);setDeliveryType(o.v);if(o.v==="door")setPickupStation("");else if(stations.length===1)setPickupStation(stations[0].label);}}
                      className={cn("relative flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 border-b-4 p-3 text-center transition disabled:opacity-50", on ? "border-primary text-primary" : "border-transparent text-muted-foreground")}>
                      <o.icon size={20} className={on ? "text-primary" : "text-muted-foreground"} />
                      <span className="text-base font-semibold">{o.title}</span>
                      <span className="text-xs text-muted-foreground">{o.sub}</span>
                      {on && <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-primary"><Check size={12} className="text-primary-foreground" /></span>}
                    </button>
                  );
                })}
                {instantStatus.data?.enabled===true&&!isFoodOrder&&!foodPending&&!foodError&&cartSellerIds.length>0&&cart.every(c=>!!c.product.sellerId)&&<button type="button" aria-pressed={partnerMode} disabled={paying||!!momoOrder||!!momoStage} onClick={()=>{setPartnerMode(true);setPickupStation("");setMobileStep("delivery");}} className={cn("relative col-span-full flex min-h-20 flex-col items-start gap-1 rounded-lg border-2 p-3 text-left",partnerMode?"border-primary bg-primary-soft":"border-border hover:border-primary/40")}><MapPin size={20} className="text-primary"/><span className="text-sm font-semibold">Kivora Pickup Station</span><span className="text-[11px] text-muted-foreground">Collect at an approved partner station · choose by shop below</span>{partnerMode&&<Check size={16} className="absolute right-3 top-3 text-primary"/>}</button>}
              </div>
              <div className="reference-delivery-options p-4">
                {partnerMode ? <div className="space-y-2 text-sm">{partnerLocation?<p>Partnered pickup stations in <strong>{partnerLocation.region}</strong>. Choose your preferred collection point. Charges are confirmed by quotation.</p>:<><p>Select or save your delivery address first to find pickup stations in your location.</p><Button type="button" variant="outline" onClick={()=>document.getElementById("address-section")?.scrollIntoView({block:"start"})}>Choose delivery address</Button></>}</div> : deliveryType === "door" ? (
                  <div className="flex gap-3 text-sm"><Truck className="shrink-0 text-primary" size={22} /><div><p className="font-semibold">Delivered to your address</p><p className="mt-1 text-xs text-muted-foreground">{selected ? zone.label+" · "+deliveryDateLabel : "Choose your address to confirm delivery"}</p></div></div>
                ) : stations.length === 0 ? (
                  <div className="py-5 text-center"><Store size={48} strokeWidth={1.2} className="mx-auto text-muted-foreground" /><p className="mt-3 text-sm font-semibold">Shop pickup unavailable</p><p className="mx-auto mt-2 max-w-xs text-xs text-muted-foreground">This seller does not currently offer shop pickup.</p><Button variant="outline" className="mt-4" onClick={() => setDeliveryType("door")}><Truck size={16} />Use Door Delivery</Button></div>
                ) : (
                  <div className="space-y-2">{stations.map((station) => <div key={station.id}><Button key={station.id} variant="outline" aria-pressed={pickupStation === station.label} onClick={() => setPickupStation(station.label)} className={cn("reference-pickup-option h-auto w-full justify-between whitespace-normal px-3 py-3 text-left", pickupStation === station.label && "border-primary bg-primary-soft")}><span className="reference-radio shrink-0" aria-hidden="true"/><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{station.label}</span><span className="block text-xs text-muted-foreground">{station.shop} · {station.region}</span></span><span className="shrink-0 text-sm">{formatGHC(station.fee)}</span></Button>{station.point?<Dialog><DialogTrigger asChild><button type="button" className="reference-checkout-link min-h-11 px-3 text-sm font-medium">View shop on map <ChevronRight size={15} className="inline"/></button></DialogTrigger><DialogContent className="reference-pickup-map max-h-[100dvh] w-full max-w-lg overflow-y-auto rounded-none p-0 sm:rounded-lg" aria-describedby={undefined}><DialogTitle className="border-b border-border p-4 text-xl">Shop Pickup</DialogTitle><div className="p-3"><PickupMap key={station.point.lat+","+station.point.lng} point={station.point}/></div><div className="space-y-1 border-t border-border bg-card p-4"><p className="text-sm font-medium text-muted-foreground">{station.region}</p><div className="flex justify-between gap-3"><p className="font-semibold">{station.label}</p><span className="reference-shopping-discount">{formatGHC(station.fee)}</span></div><p className="text-sm text-muted-foreground">{station.shop}</p><DialogClose asChild><Button type="button" className="mt-3 min-h-12 w-full rounded text-base" onClick={()=>setPickupStation(station.label)}>CONFIRM SHOP</Button></DialogClose></div></DialogContent></Dialog>:<p className="mt-1 text-xs text-muted-foreground">Map pin not provided by this seller.</p>}</div>)}</div>
                )}
              </div>
            </section>

            {partnerMode && partnerLocation && !isFoodOrder && !foodPending && !foodError && mobileStep === "delivery" && (
              <section key={partnerLocationKey} className="rounded-xl border border-border bg-card p-4">
                <h2 className="flex items-center gap-2 text-sm font-semibold"><Store size={18} className="text-primary"/> Delivery by shop</h2>
                <p className="mt-1 text-xs text-muted-foreground">Choose an approved station for each shop. Quotation requests and payment availability are checked separately.</p>
                <div className="mt-3 space-y-2">
                  {cartSellerIds.map((sellerId, index) => {
                    const seller = sellerDelivery.find(s => s.user_id === sellerId);
                    return <div key={sellerId} className="rounded-lg border border-border p-3">
                      <p className="break-words text-sm font-semibold">{seller?.shop_name || `Shop ${index + 1}`}</p>
                      <PartnerPickupQuotes location={partnerLocation} onDoorDelivery={()=>{setPartnerMode(false);setDeliveryType("door");setPickupStation("");setMasterQuoteSelections({});}} sellerId={sellerId} selectedQuoteId={masterQuoteSelections[partnerLocationKey+":"+sellerId+":"+JSON.stringify(cart.filter(c=>c.product.sellerId===sellerId).map(c=>[c.product.id,c.qty]).sort())]} onSelectQuote={id=>setMasterQuoteSelections(prev=>({...prev,[partnerLocationKey+":"+sellerId+":"+JSON.stringify(cart.filter(c=>c.product.sellerId===sellerId).map(c=>[c.product.id,c.qty]).sort())]:id}))} allowStandalonePayment={cartSellerIds.length===1}  key={JSON.stringify(cart.filter(c => c.product.sellerId === sellerId).map(c => [c.product.id,c.qty]).sort())} accountId={pickupAccount??null} items={cart.filter(c => c.product.sellerId === sellerId).map(c => ({product_id:c.product.id,qty:c.qty}))}/>

                    </div>;
                  })}
                </div>
                {cartSellerIds.length>=1&&pickupAccount&&<GroupedPickupReview location={partnerLocation} accountId={pickupAccount} contact={selected?{name:selected.full_name,phone:selected.phone}:undefined} shops={cartSellerIds.map(sellerId=>{const items=cart.filter(c=>c.product.sellerId===sellerId).map(c=>({product_id:c.product.id,qty:c.qty}));return {seller_id:sellerId,name:sellerDelivery.find(s=>s.user_id===sellerId)?.shop_name||"Shop",items,quote_id:masterQuoteSelections[partnerLocationKey+":"+sellerId+":"+JSON.stringify(items.map(i=>[i.product_id,i.qty]).sort())]||""};})}/>}
              </section>
            )}

            {mobileStep==="delivery"&&instantStatus.data?.enabled===true&&pickupAccount&&!activeInstantGroup&&<InstantCheckoutRecovery key={pickupAccount} accountId={pickupAccount}/>}
            {mobileStep==="details" && isFoodOrder && foodSeller && (
              <section className="overflow-hidden rounded-lg border border-primary/20 bg-card">
                <div className="flex min-w-0 flex-wrap items-center gap-2 border-b border-border px-3 py-3 sm:px-4 md:px-5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10"><Clock3 size={18} className="text-primary" /></div>
                  <div><h2 className="text-sm font-semibold">Food order timing</h2><p className="text-xs text-muted-foreground">{foodSeller.shop_name} · {foodSeller.default_preparation_minutes} min preparation</p></div>
                </div>
                <div className="grid min-w-0 grid-cols-1 min-[360px]:grid-cols-2 gap-2 p-3 sm:p-4">
                  <button type="button" aria-pressed={foodTiming === "now"} onClick={() => setFoodTiming("now")} className={cn("rounded-lg border-2 p-3 text-left", foodTiming === "now" ? "border-primary bg-primary/5" : "border-border")}>
                    <span className="block text-sm font-semibold">Order now</span><span className="mt-1 block text-xs text-muted-foreground">{foodSeller.is_open_now ? "Prepare as soon as possible" : "Currently outside opening hours"}</span>
                  </button>
                  <button type="button" disabled={!foodSeller.scheduled_orders_enabled} aria-pressed={foodTiming === "scheduled"} onClick={() => { setFoodTiming("scheduled"); if (!foodScheduleLocal) setFoodScheduleLocal(toLocalDateTimeInput(new Date(Date.now() + (foodSeller.default_preparation_minutes + 30) * 60_000))); }} className={cn("rounded-lg border-2 p-3 text-left disabled:opacity-50", foodTiming === "scheduled" ? "border-primary bg-primary/5" : "border-border")}>
                    <span className="block text-sm font-semibold">Schedule for later</span><span className="mt-1 block text-xs text-muted-foreground">{foodSeller.scheduled_orders_enabled ? "Choose a collection or delivery time" : "Not available from this seller"}</span>
                  </button>
                </div>
                {foodTiming === "scheduled" && (
                  <div className="px-4 pb-4">
                    <Label htmlFor="food-schedule" className="text-xs">Preferred date and time</Label>
                    <Input id="food-schedule" type="datetime-local" value={foodScheduleLocal} min={toLocalDateTimeInput(new Date(Date.now() + foodSeller.default_preparation_minutes * 60_000))} onChange={(event) => setFoodScheduleLocal(event.target.value)} className="mt-1 min-h-12 min-w-0 w-full text-base" />
                    <p className="mt-1 text-[11px] text-muted-foreground">Choose a time during the seller's opening hours. The seller will confirm and prepare your order.</p>
                  </div>
                )}
                {foodCartMixedSeller && <p className="px-4 pb-4 text-xs font-semibold text-destructive">Food orders must be placed with one food seller at a time. Remove items from other shops.</p>}
              </section>
            )}

            {/* ---- Delivery Address ---- */}
            <section
              id="address-section"
              className={cn("reference-address-section min-w-0 overflow-hidden rounded-lg bg-card", mobileStep !== "details" && "hidden")}
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2 border-b border-border px-3 py-3 sm:px-4 md:px-5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                  <MapPin size={18} className="text-primary" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-semibold tracking-normal">{deliveryType==="pickup"?"Collection contact":"Delivery address"}</h2>
                  <p className="text-xs text-muted-foreground">{deliveryType==="pickup"?"Choose your saved contact details":"Where should we send your order?"}</p>
                </div>
                {addresses.length > 0 && (
                  <Button variant="ghost"
                    type="button"
                    onClick={() => setShowForm((s) => !s)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-primary transition hover:bg-primary/5"
                  >
                    {showForm ? (
                      <>
                        <X size={14} /> Cancel
                      </>
                    ) : (
                      <>
                        <Plus size={14} /> Add new
                      </>
                    )}
                  </Button>
                )}
              </div>

              <div className="p-3 sm:p-4 md:p-5">
                {loadingAddrs && (
                  <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                    <Loader2 size={16} className="animate-spin" />
                    Loading saved addresses…
                  </div>
                )}

                {!loadingAddrs && addresses.length > 0 && (
                  <div className="space-y-2.5">
                    {addresses.map((a) => (
                      <AddressCard
                        key={a.id}
                        a={a}
                        selected={selectedId === a.id}
                        onSelect={() => {
                          setSelectedId(a.id);
                          setShowForm(false);
                        }}
                        onDelete={() => {
                          if (confirm("Delete this address?")) {
                            deleteAddress.mutate(a.id, {
                              onSuccess: () => {
                                if (selectedId === a.id) setSelectedId(null);
                                toast.success("Address removed");
                              },
                            });
                          }
                        }}
                      />
                    ))}
                  </div>
                )}

                {(showForm || addresses.length === 0) && (
                  <div
                    className={cn(
                      "space-y-3.5",
                      addresses.length > 0 && "mt-4 border-t border-border pt-4",
                    )}
                  >
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {addresses.length === 0 ? "Add your first address" : "New address"}
                    </p>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field
                        label="Label"
                        value={form.label}
                        onChange={(v) => set("label", v)}
                        error={errors.label}
                        placeholder="Home, Work…"
                      />
                      <Field
                        label="Full name"
                        value={form.full_name}
                        onChange={(v) => set("full_name", v)}
                        error={errors.full_name}
                        placeholder="Kwame Mensah"
                      />
                    </div>

                    <Field
                      label="Ghana phone number (+233)"
                      value={form.phone}
                      onChange={(v) => set("phone", v)}
                      error={errors.phone}
                      placeholder="024 XXX XXXX or +233 24 XXX XXXX"
                      type="tel"
                      inputMode="tel"
                    />

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                          Region
                        </label>
                        <select
                          value={form.region}
                          onChange={(e) => set("region", e.target.value)}
                          className={cn(
                            "w-full min-h-12 rounded-lg border bg-background px-3.5 py-2.5 text-base outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20",
                            errors.region ? "border-destructive" : "border-border",
                          )}
                        >
                          {GH_REGIONS.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                        {errors.region && (
                          <p className="mt-1 text-xs text-destructive">{errors.region}</p>
                        )}
                      </div>
                      <Field
                        label="City / Town"
                        value={form.city}
                        onChange={(v) => set("city", v)}
                        error={errors.city}
                        placeholder="Accra, Kumasi…"
                      />
                    </div>

                    <Field
                      label="Street address / Landmark"
                      value={form.address}
                      onChange={(v) => set("address", v)}
                      error={errors.address}
                      placeholder="House no., street, landmark or GhanaPost GPS (e.g. GA-183-9022)"
                      textarea
                    />

                    <details className="rounded-lg border border-border px-3.5 py-3">
                      <summary className="cursor-pointer text-xs font-semibold text-muted-foreground">Add delivery instructions (optional)</summary>
                      <div className="pt-3">
                        <Field
                          label="Delivery notes"
                          value={form.notes}
                          onChange={(v) => set("notes", v)}
                          error={errors.notes}
                          placeholder="Landmark, gate code or directions…"
                          textarea
                        />
                      </div>
                    </details>

                    <LocationPicker key={JSON.stringify([form.region,form.city,form.address])} value={addressPoint} onChange={setAddressPoint} disabled={saveAddress.isPending}/>
                    <label className="flex cursor-pointer items-center gap-2.5 text-sm">
                      <input
                        type="checkbox"
                        checked={saveAsDefault}
                        onChange={(e) => setSaveAsDefault(e.target.checked)}
                        className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
                      />
                      <span>Set as default address</span>
                    </label>

                    <Button variant="ghost"
                      type="button"
                      onClick={submitNewAddress}
                      disabled={saveAddress.isPending}
                      className="flex w-full items-center justify-center gap-2 rounded bg-primary py-3 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-60"
                    >
                      {saveAddress.isPending ? (
                        <>
                          <Loader2 size={16} className="animate-spin" /> Saving…
                        </>
                      ) : (
                        "Save address"
                      )}
                    </Button>
                  </div>
                )}
              </div>
            </section>

            {/* ---- Payment Method ---- */}
            {mobileStep==="review"&&<div className="reference-review-top">
              <div className="reference-checkout-terms bg-card px-4 py-3 text-sm">If you proceed, you are accepting our <Link to="/terms" target="_blank" rel="noopener noreferrer" className="reference-checkout-link">Terms &amp; Conditions</Link>.</div>
              <section className="reference-review-summary bg-card">
                <h2 className="border-b border-border px-4 py-2 text-sm font-medium text-muted-foreground">Order summary</h2>
                <div className="space-y-2 px-4 py-3 text-base">
                  <div className="flex justify-between gap-2"><span>Item's total ({itemCount})</span><strong className="font-medium">{formatGHC(itemsTotal)}</strong></div>
                  <div className="flex justify-between gap-2"><span>Shipping fees{!feesConfirmed?" (est.)":""}</span><strong className="font-medium">{formatGHC(shipping)}</strong></div>
                  {discount>0&&<div className="flex justify-between gap-2 text-success-ink"><span>Coupon</span><span>−{formatGHC(discount)}</span></div>}
                  {appliedStoreCredit>0&&<div className="flex justify-between gap-2 text-success-ink"><span>Store credit</span><span>−{formatGHC(appliedStoreCredit)}</span></div>}
                  <div className="flex justify-between gap-2 border-t border-border pt-2 font-semibold"><span>{feesConfirmed?"Total":"Estimated total"}</span><span className="text-lg">{formatGHC(amountDue)}</span></div>
                </div>
              </section>
            </div>}
            {mobileStep==="payment"&&<div className="reference-payment-intro">
              <div className="flex items-center gap-2 bg-card px-5 py-4"><img src={kivoraIcon} alt="" className="h-8 w-8 object-contain"/><strong className="text-xl">Kivora</strong><span className="ml-auto text-xs text-muted-foreground">Secure payment · Moolre</span></div>
              <div className="flex items-center justify-between px-4 py-3 text-sm font-medium text-muted-foreground"><span>ORDER SUMMARY</span><button type="button" onClick={()=>document.getElementById("reference-payment-breakdown")?.toggleAttribute("open")} className="reference-checkout-link">SEE DETAILS &gt;</button></div>
              <section className="reference-payment-total mx-3 flex items-center justify-between gap-2 rounded bg-card px-4 py-5"><span className="text-sm font-medium">{paymentMethod==="cod"?(collectionMode?"DUE AT COLLECTION":"DUE ON DELIVERY"):"TOTAL TO PAY"}</span><strong className="reference-checkout-link text-lg">{formatGHC(amountDue)}</strong></section><details id="reference-payment-breakdown" className="mx-3 mt-2 rounded bg-card px-4 py-2 text-sm"><summary className="cursor-pointer text-muted-foreground">Charge breakdown</summary><div className="space-y-2 py-2"><div className="flex justify-between gap-2"><span>Items</span><span>{formatGHC(itemsTotal)}</span></div><div className="flex justify-between gap-2"><span>Shipping</span><span>{formatGHC(shipping)}</span></div>{discount>0&&<div className="flex justify-between gap-2"><span>Coupon</span><span>−{formatGHC(discount)}</span></div>}{appliedStoreCredit>0&&<div className="flex justify-between gap-2"><span>Store credit</span><span>−{formatGHC(appliedStoreCredit)}</span></div>}<div className="flex justify-between gap-2 border-t border-border pt-2 font-semibold"><span>Remaining amount</span><span>{formatGHC(amountDue)}</span></div></div></details>
            </div>}
            <section className={cn("reference-payment-methods min-w-0 overflow-hidden rounded-lg border border-border bg-card", mobileStep !== "payment" && "hidden")}>
              <div className="flex min-w-0 flex-wrap items-center gap-2 border-b border-border px-3 py-3 sm:px-4 md:px-5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                  <CreditCard size={18} className="text-primary" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold tracking-normal">Choose a payment method</h2>
                  <p className="text-xs text-muted-foreground">Choose a trusted way to complete your order</p>
                </div>
              </div>

              <div className="min-w-0 space-y-4 p-4 sm:p-5">
                <div className="hidden"><div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-white"><ShieldCheck size={23} className="text-success" /></div><div className="min-w-0"><p className="text-sm font-semibold">Protected payment process</p><p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Your payment request is handled by Moolre. You approve it securely on your own phone.</p></div></div>
                {/* Mobile Money (Moolre) */}
                <div className={cn("reference-payment-option rounded-lg border-2 transition", paymentMethod === "online" ? "border-primary bg-primary/5" : "border-border")}>
                  <button type="button" aria-pressed={paymentMethod === "online"} onClick={() => { setPaymentMethod("online"); if (!momoPhone && selected?.phone) { setMomoPhone(selected.phone); setMomoNet(guessNet(selected.phone)); } }} className="reference-payment-radio flex w-full items-start gap-3.5 px-4 py-3.5 text-left">
                    <div className={cn("mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg", paymentMethod === "online" ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground")}><Smartphone size={20} /></div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-base font-semibold">Mobile Money <span className="font-normal text-muted-foreground">· Moolre</span></p>
                        {paymentMethod === "online" && <span className="inline-flex items-center gap-1 rounded-md bg-success/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-success"><Check size={10} /> Selected</span>}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">Choose your network and approve the payment prompt on your phone.</p>
                    </div>
                  </button>
                  {paymentMethod === "online" && (
                    <div className="space-y-3 border-t border-border px-4 pb-4 pt-3">
                      <div className="grid min-w-0 grid-cols-1 gap-2">
                        {MOMO_NETS.map((n) => (
                          <button key={n.id} type="button" aria-pressed={momoNet === n.id} onClick={() => setMomoNet(n.id)} className={cn("reference-network-choice flex min-h-14 min-w-0 flex-row items-center justify-start gap-2 rounded-lg border-2 px-2 py-2 text-base font-semibold transition", momoNet === n.id ? "border-primary bg-primary/5" : "border-border bg-background hover:border-primary/40")}>
                            <NetworkLogo network={n.id} />
                            <span className="min-w-0 break-words text-foreground">{n.label}</span>
                            {momoNet === n.id && <span className="text-[9px] font-bold uppercase tracking-wide text-primary">Selected</span>}
                          </button>
                        ))}
                      </div>
                      <div>
                        <Label htmlFor="momo-phone" className="text-sm">Mobile Money number</Label>
                        <Input id="momo-phone" type="tel" autoComplete="tel" inputMode="tel" placeholder="024 000 0000" value={momoPhone} maxLength={16} onChange={(e) => setMomoPhone(e.target.value)} className="mt-1 h-12 text-base" />
                        <div className="mt-2 flex items-start gap-2 rounded-lg bg-muted/60 px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground"><ShieldCheck size={14} className="mt-0.5 shrink-0 text-success" /><span>A payment request for {formatGHC(amountDue)} will be sent to this number. Confirm the amount on your phone before entering your PIN. Kivora will never ask you for your PIN.</span></div>
                      </div>
                    </div>
                  )}
                </div>

                {/* COD */}
                <Button variant="ghost"
                  type="button"
                  onClick={() => {
                    if (!codAllowed) {
                      toast.error(
                        codReason??"Pay on Delivery is unavailable.",
                      );
                      return;
                    }
                    setPaymentMethod("cod");
                  }}
                  disabled={!codAllowed}
                  aria-pressed={paymentMethod === "cod"}
                  className={cn(
                    "reference-payment-radio reference-payment-option relative flex h-auto w-full justify-start items-start gap-3.5 whitespace-normal rounded-lg border-2 px-4 py-3.5 text-left transition",
                    !codAllowed
                      ? "cursor-not-allowed border-border opacity-50"
                      : paymentMethod === "cod"
                        ? "border-primary bg-primary/5"
                        : "border-border hover:border-primary/40",
                  )}
                >
                  <div
                    className={cn(
                      "mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
                      paymentMethod === "cod" && codAllowed
                        ? "bg-primary/15 text-primary"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    <Banknote size={20} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-base font-semibold">{cashLabel}</p>
                      {paymentMethod === "cod" && codAllowed && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-success/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-success">
                          <Check size={10} /> Selected
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {collectionMode?"Pay the seller directly when collecting your products.":"Pay the seller in cash or MoMo when your product arrives."}
                    </p>
                    {selected &&
                      (codAllowed ? (
                        <p className="mt-1.5 text-[11px] font-medium text-success">
                          {collectionMode?"Available for all signed-in customers":"Available for shops in "+selectedRegion}
                        </p>
                      ) : (
                        <p className="mt-1.5 text-sm font-medium text-destructive">
                          {codReason??"Pay on Delivery unavailable for this delivery option."}
                        </p>
                      ))}
                  </div>
                  {paymentMethod === "cod" && codAllowed && (
                    <div className="absolute right-3.5 top-3.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary">
                      <Check size={12} className="text-primary-foreground" />
                    </div>
                  )}
                </Button>
                <div className="flex items-start gap-3 p-2">
                  <ShieldCheck size={20} className="mt-0.5 shrink-0 text-success" />
                  <div>
                    <p className="text-sm font-semibold">Kivora Buyer Protection</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Review the order before confirming. Contact Kivora support if you have an issue with your delivery.</p>
                  </div>
                </div>
              </div>
            </section>

            {/* ---- Coupon ---- */}
            <section className={cn("reference-checkout-coupon min-w-0 overflow-hidden rounded-lg border border-border bg-card", mobileStep !== "review" && "hidden")}>
              <div className="flex min-w-0 flex-wrap items-center gap-2 border-b border-border px-3 py-3 sm:px-4 md:px-5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                  <TicketPercent size={18} className="text-primary" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold tracking-normal">Coupon Code</h2>
                  <p className="text-xs text-muted-foreground">Have a promo code? Apply it here</p>
                </div>
              </div>

              <div className="p-4 md:p-5">
                {appliedCoupon ? (
                  <div className="flex items-center justify-between gap-3 rounded-lg bg-success/10 px-4 py-3">
                    <div>
                      <p className="text-sm font-bold text-success">{appliedCoupon.code}</p>
                      <p className="text-xs text-success/90">
                        You save {formatGHC(appliedCoupon.discount)}
                      </p>
                    </div>
                    <Button variant="ghost"
                      type="button"
                      onClick={() => {
                        setAppliedCoupon(null);
                        setCouponInput("");
                      }}
                      className="rounded-lg px-3 py-1.5 text-xs font-semibold text-success hover:bg-success/10"
                    >
                      Remove
                    </Button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <input
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      placeholder="Enter code"
                      aria-label="Coupon code"
                      className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3.5 py-2.5 text-base uppercase tracking-wide outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                    />
                    <Button variant="ghost"
                      type="button"
                      onClick={applyCoupon}
                      disabled={checkingCoupon || !couponInput.trim()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2.5 text-base font-semibold text-primary transition disabled:opacity-50"
                    >
                      {checkingCoupon && <Loader2 size={14} className="animate-spin" />}
                      Apply
                    </Button>
                  </div>
                )}
              </div>
            </section>

            {/* Mobile-only order summary (appears above sticky bar) */}
            {!partnerMode&&mobileStep==="review"&&<>
              <section className="reference-review-method bg-card"><div className="flex items-center justify-between border-b border-border px-4 py-2"><h2 className="text-sm font-medium text-muted-foreground">Payment Method</h2><button type="button" className="text-base font-medium text-primary" onClick={advanceToPayment}>Change</button></div><div className="flex items-center gap-2 px-4 py-3"><Smartphone size={22} className="text-primary"/><span className="font-medium">Choose payment method on next screen</span></div></section>
              {selected&&<section className="reference-review-method bg-card"><div className="flex items-center justify-between border-b border-border px-4 py-2"><h2 className="text-sm font-medium text-muted-foreground">Delivery</h2><button type="button" onClick={()=>goStep("delivery")} className="text-base font-medium text-primary">Change</button></div><div className="space-y-2 px-4 py-3"><div className="flex items-start gap-2">{deliveryType==="pickup"?<Store size={22} className="shrink-0 text-primary"/>:<Truck size={22} className="shrink-0 text-primary"/>}<div><p className="font-medium">{deliveryType==="pickup"?"Seller Shop Pickup":"Door Delivery"} <span className="reference-shopping-discount">{formatGHC(shipping)}</span></p>{deliveryType==="door"&&<p className="text-sm">Estimated delivery: <strong>{deliveryDateLabel}</strong></p>}</div></div><div className="flex gap-2 rounded border border-border p-2"><MapPin size={20} className="shrink-0 text-muted-foreground"/><div className="min-w-0 break-words text-sm"><p className="font-medium">{deliveryType==="pickup"?pickupStation:selected.full_name}</p><p className="text-muted-foreground">{deliveryType==="pickup"?selected.full_name:selected.address}</p><p className="text-muted-foreground">{deliveryType==="pickup"?stations.find(s=>s.label===pickupStation)?.region:selected.city+", "+selected.region}</p><p className="text-muted-foreground">{selected.phone}</p><button type="button" onClick={()=>goStep("details")} className="reference-checkout-link mt-1">Edit contact details</button></div></div></div></section>}
              <details className="reference-shipment-summary bg-card" open={storeCreditBalance>0||undefined}><summary className="cursor-pointer px-4 py-3 text-sm font-medium">Shipment details · {itemCount} item{itemCount===1?"":"s"}{storeCreditBalance>0?" · Store credit":""}</summary><div className="border-t border-border p-4">{renderOrderSummary()}</div></details>
            </>}
          </div>

        </div>
      </div>

      {!partnerMode&&<div className="reference-checkout-footer fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto max-w-xl px-4 py-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><span className="text-sm text-muted-foreground">{(mobileStep === "delivery" || mobileStep==="details") ? "Estimated amount" : "Amount due"} ({itemCount} items)</span><span className="text-lg font-bold">{formatGHC(amountDue)}</span></div>
          {mobileStep === "delivery" ? <Button className="min-h-14 h-auto w-full whitespace-normal rounded-lg px-3 py-3 text-base font-bold" disabled={partnerMode || paying || saveAddress.isPending} onClick={selectDelivery}>{deliveryType==="pickup"?"Select Shop Pickup":"Select Door Delivery"}</Button> : mobileStep==="details" ? <Button className="h-14 w-full text-base font-bold" disabled={saveAddress.isPending} onClick={continueToPayment}>Review order</Button> : mobileStep==="review" ? <Button className="h-12 w-full text-base font-bold" disabled={!!deliveryBlocker||checkingCoupon} onClick={advanceToPayment}>Continue to Payment</Button> : <>
            {blocker && <p className="mb-2 text-xs text-danger-ink">{blocker}</p>}
            <Button onClick={pay} disabled={paying || !!blocker || !!momoOrder || !!momoStage} className="min-h-14 h-auto w-full whitespace-normal rounded-lg px-3 py-3 text-base font-bold">{paying ? <><Loader2 size={18} className="animate-spin" />Processing…</> : <><Lock size={16} />{paymentMethod === "cod" ? (amountDue <= 0 ? "Confirm Order · Store Credit" : "Confirm order · "+cashLabel) : amountDue <= 0 ? "Confirm order · Store credit" : `PAY NOW: ${formatGHC(amountDue)}`}</>}</Button>
          </>}
        </div>
      </div>}

      {/* OTP modal (kept from original) */}
      {otpPhone && (
        <div role="dialog" aria-modal="true" aria-label="Verify phone number" className="fixed inset-0 z-50 flex items-end justify-center bg-foreground/40 p-4 sm:items-center">
          <div className="max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-lg border border-border bg-card p-4 ">
            <h3 className="text-base font-semibold">Verify your phone</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Enter the code sent to <span className="font-medium text-foreground">{otpPhone}</span>
            </p>
            <input
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="6-digit code"
              aria-label="Phone verification code"
              autoComplete="one-time-code"
              inputMode="numeric"
              className="mt-4 w-full rounded-lg border border-border bg-background px-3.5 py-3 text-center text-lg font-semibold tracking-normal outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <div className="mt-4 flex gap-2">
              <Button variant="ghost"
                type="button"
                onClick={() => {
                  setOtpPhone(null);
                  setOtpCode("");
                }}
                className="flex-1 rounded-lg border border-border py-2.5 text-sm font-semibold"
              >
                Cancel
              </Button>
              <Button variant="ghost"
                type="button"
                disabled={otpBusy || otpCode.length < 4}
                onClick={async () => {
                  setOtpBusy(true);
                  try {
                    await verifyOtp({ data: { phone: otpPhone, code: otpCode } });
                    toast.success("Phone verified");
                    setOtpPhone(null);
                    setOtpCode("");
                    toast.success("Phone verified. Review your order and confirm again.");
                  } catch (e: any) {
                    toast.error(e.message ?? "Invalid code");
                  } finally {
                    setOtpBusy(false);
                  }
                }}
                className="flex flex-1 items-center justify-center gap-1.5 btn-hot py-2.5 text-sm disabled:opacity-60"
              >
                {otpBusy ? <Loader2 size={16} className="animate-spin" /> : "Verify"}
              </Button>
            </div>
            <Button variant="ghost"
              type="button"
              disabled={resendIn > 0 || otpSending}
              onClick={() => requestOtp(otpPhone)}
              className="mt-3 w-full text-center text-xs font-medium text-primary disabled:text-muted-foreground"
            >
              {otpSending
                ? "Sending…"
                : resendIn > 0
                  ? `Resend code in ${resendIn}s`
                  : "Resend code"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Small presentational helpers                                              */
/* -------------------------------------------------------------------------- */

function AddressCard({
  a,
  selected,
  onSelect,
  onDelete,
}: {
  a: Address;
  selected: boolean;
  onSelect: () => void;
  onDelete: () => void;
}) {
  const LabelIcon = a.label?.toLowerCase().includes("work") ? Building2 : Home;

  return (
    <div
      className={cn(
        "reference-address-card rounded-lg border-2 transition",
        selected ? "border-primary bg-primary/5" : "border-border hover:border-primary/30",
      )}
    >
      <Button variant="ghost" type="button" onClick={onSelect} aria-pressed={selected} className="flex h-auto min-h-12 w-full justify-start gap-3 whitespace-normal p-3.5 text-left">
        <div className="mt-0.5 shrink-0">
          <div
            className={cn(
              "flex h-5 w-5 items-center justify-center rounded-full border-2",
              selected ? "border-primary bg-primary" : "border-border",
            )}
          >
            {selected && <Check size={11} className="text-primary-foreground" />}
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="break-words text-base font-semibold">{a.full_name}</p>
            {a.label && (
              <span className="inline-flex items-center gap-1 rounded-md bg-secondary px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-secondary-foreground">
                <LabelIcon size={10} />
                {a.label}
              </span>
            )}
            {a.is_default && (
              <span className="rounded-md bg-primary px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary-foreground">
                Default
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{a.phone}</p>
          <p className="mt-1 break-words text-base leading-relaxed">{a.address}</p>{coordinates(a.latitude,a.longitude)&&<p className="text-xs text-primary">GPS/map pin saved</p>}
          <p className="text-xs text-muted-foreground">
            {a.city}, {a.region}
          </p>
        </div>
      </Button>
      <div className="flex justify-end border-t border-border/60 px-3 py-1.5">
        <Button variant="ghost"
          type="button"
          onClick={onDelete}
          className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-destructive hover:bg-destructive/10"
        >
          <Trash2 size={12} /> Remove
        </Button>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  error,
  placeholder,
  type = "text",
  inputMode,
  textarea,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  placeholder?: string;
  type?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  textarea?: boolean;
}) {
  const id = useId();
  const cls = cn(
    "w-full min-w-0 min-h-12 rounded-lg border bg-background px-3.5 py-2.5 text-base outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20",
    error ? "border-destructive" : "border-border",
  );
  return (
    <div className="reference-address-field">
      <label htmlFor={id} className="mb-2 block text-sm font-medium text-foreground">{label}</label>
      {textarea ? (
        <textarea
          id={id}
          aria-invalid={!!error}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          rows={2}
          className={cls}
        />
      ) : (
        <input
          id={id}
          aria-invalid={!!error}
          type={type}
          inputMode={inputMode}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={cls}
        />
      )}
      {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
    </div>
  );
}
