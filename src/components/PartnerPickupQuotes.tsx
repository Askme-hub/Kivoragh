import {PickupInstantConfirmation} from "@/components/PickupInstantConfirmation";
import { PickupQuoteReview } from "@/components/PickupQuotePayment";
import { Link } from "@tanstack/react-router";
import { useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { MapPin, RefreshCw, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

type Item = { product_id: string; qty: number };
type Station = { distance_km?:number|null; station_id: string; station_name: string; station_code: string; town: string; region: string; address: string; small_fee: number; medium_fee: number; large_fee: number };
type Quote = { id: string; items: Item[]; station_code: string; station_name: string; status: string; quote_expires_at?: string; handling_fee?: number; transport_fee?: number; delivery_total?: number; order_id?: string };
const money = (n: number | null | undefined) => n==null||!Number.isFinite(Number(n))?"Not confirmed":"GH₵ " + Number(n).toFixed(2);
const signature = (items: Item[]) => JSON.stringify(items.map(i => [i.product_id, i.qty]).sort((a,b) => String(a[0]).localeCompare(String(b[0]))));
async function rpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await (supabase as any).rpc(name, args);
  if (error) { console.warn("Pickup RPC failed", name, error.code, error.message); throw new Error(error.message || "Pickup service unavailable"); }
  return data;
}

function eligibilityMessage(error:unknown){
 const message=error instanceof Error?error.message:"";
 const known:Record<string,string>={
 "Independent customer account required":"Use a customer account that is independent of this seller and pickup station.",
 "Quote product is unavailable":"One or more cart products are unavailable or have insufficient stock. Update your cart.",
 "Invalid quote item":"A cart item has invalid product or quantity information. Remove it and add it again.",
 "Invalid or duplicate quote item":"Check for duplicate products or quantities outside 1–99.",
 "Invalid quote cart":"The quotation cart is invalid. Update your cart and retry.",
 "Quote cart must contain 1 to 30 products":"Select between 1 and 30 products per shop.",
 "Partner pickup requires one seller per quote":"The quotation contains products from different sellers.",
 "Seller unavailable":"This seller is not currently eligible for pickup quotations.",
 "Food orders are not supported by partner pickup quotes":"Food orders cannot use partner pickup quotations.",
 "Sign in required":"Sign in again to request quotations."
 };
 return known[message]??"Unable to confirm quotation eligibility. Contact support if retrying fails.";
}
export function PartnerPickupQuotes({ items, accountId, sellerId, allowStandalonePayment, selectedQuoteId, onSelectQuote, location, onDoorDelivery }: { items: Item[]; accountId: string|null; sellerId:string; allowStandalonePayment:boolean; selectedQuoteId?:string; onSelectQuote?:(id:string)=>void; location:{addressId:string;region:string;town:string};onDoorDelivery:()=>void }) {
  const [stationId, setStationId] = useState("");
  const [busy, setBusy] = useState(false);
  const [instantBusy,setInstantBusy]=useState(false);
  const [message, setMessage] = useState("");
  const lock = useRef(false);
  const key = signature(items);
  const directory=useQuery({queryKey:["nearby-seller-pickup",accountId,sellerId,location.addressId],retry:false,refetchInterval:30000,queryFn:async()=>{const d=await rpc("pickup_nearby_seller_locations",{_seller_id:sellerId,_address_id:location.addressId});if(!Array.isArray(d?.stations)||typeof d?.quote_requests_enabled!=="boolean")throw Error("Invalid pickup directory");return d as {stations:Omit<Station,"small_fee"|"medium_fee"|"large_fee">[];quote_requests_enabled:boolean;radius_km:number|null;discovery_mode?:string};},enabled:!!accountId});
  const options = useQuery({
    queryKey: ["partner-pickup-options", accountId, key,location.addressId],
    queryFn: async () => await rpc("pickup_quote_options", { _items: items }) as { enabled: boolean; stations: Station[] },
    retry: false, staleTime: 15000,
    enabled: !!accountId && directory.data?.quote_requests_enabled===true && items.length > 0 && items.length <= 30,
  });
  const enabled = !!accountId && directory.isSuccess && directory.data.quote_requests_enabled===true && options.isSuccess && options.data?.enabled === true;
  const workspace = useQuery({
    queryKey: ["partner-pickup-quotes", accountId],
    enabled,
    queryFn: async () => {
      const quotes: Quote[] = [];
      for (let offset = 0; offset <= 100; offset += 25) {
        const page = await rpc("pickup_transport_quote_workspace", { _side: "customer", _offset: offset }) as { enabled: boolean; quotes: Quote[] };
        if (!page.enabled) return [];
        quotes.push(...page.quotes);
        if (page.quotes.length < 25) break;
      }
      return quotes;
    },
    retry: false, refetchInterval: 20000,
  });
  const localDirectory=directory.data?.stations??[];
  const localCodes=new Set(localDirectory.map(s=>s.station_code));
  const stations = localDirectory.flatMap(s=>{const match=options.data?.stations.find(o=>o.station_id===s.station_id&&o.station_code===s.station_code);return match?[{...match,distance_km:s.distance_km}]:[];});
  const station = stations.find(x => x.station_id === stationId);
  const matching = (workspace.data ?? []).filter(q => signature(q.items) === key && localCodes.has(q.station_code) && stations.some(s=>s.station_code===q.station_code));
  const active = matching.find(q => q.station_code === station?.station_code && ["requested","quoted"].includes(q.status));
  const instant = useQuery({
    queryKey:["pickup-instant-preview",accountId,sellerId,location.addressId,stationId,key],
    enabled:enabled&&!!station&&!active&&items.length>0&&items.length<=30,
    retry:false,refetchInterval:30000,
    queryFn:async()=>{
      const d=await rpc("pickup_preview_instant_price_v2",{_station_id:stationId,_address_id:location.addressId,_items:items});
      if(d?.available!==true)return null;
      if(!["small","medium","large"].includes(d.parcel_size)||!["product_subtotal","handling_fee","transport_fee","delivery_total","total"].every(k=>typeof d[k]==="number"&&Number.isFinite(d[k])&&d[k]>=0))throw Error("Invalid instant price");
      if(!Array.isArray(d.item_prices)||d.item_prices.length!==items.length)throw Error("Invalid item prices");
      const {available,...price}=d; return price as {parcel_size:string;product_subtotal:number;handling_fee:number;transport_fee:number;delivery_total:number;total:number;item_prices:{product_id:string;qty:number;price:number}[];bundle_id:string|null};
    }
  });
  async function request() {
    if (lock.current || instantBusy || !station || !enabled || active || !workspace.isSuccess) return;
    lock.current = true; setBusy(true); setMessage("");
    try {
      const fresh=await rpc("pickup_nearby_seller_locations",{_seller_id:sellerId,_address_id:location.addressId});
      if(!fresh?.stations?.some((s:Station)=>s.station_id===station.station_id))throw Error("Station is no longer eligible for this address.");
      await rpc("pickup_request_transport_quote", { _station_id: station.station_id, _items: items });
      await workspace.refetch();
      setMessage("Quote requested. The seller must confirm actual transport cost.");
    } catch (e) { setMessage(e instanceof Error ? e.message : "Unable to request quote"); }
    finally { lock.current = false; setBusy(false); }
  }
  async function cancel(id: string) {
    if (lock.current || instantBusy || !confirm("Cancel this unused quotation?")) return;
    lock.current = true; setBusy(true); setMessage("");
    try { await rpc("pickup_cancel_transport_quote", { _quote_id: id }); await workspace.refetch(); }
    catch (e) { setMessage(e instanceof Error ? e.message : "Unable to cancel quote"); }
    finally { lock.current = false; setBusy(false); }
  }
  if (items.length > 30) return <p className="mt-2 text-xs text-muted-foreground">Partner pickup quotes support up to 30 products per shop.</p>;
  if(!accountId)return <p className="text-xs">Sign in to find pickup stations in your region.</p>;
  if(directory.isPending)return <p className="mt-2 text-xs">Checking partnered stations…</p>;
  if(directory.isError)return <div className="mt-2 text-xs">Unable to load partnered stations. <Button type="button" size="sm" variant="outline" onClick={()=>directory.refetch()}>Retry</Button></div>;
  if(!localDirectory.length)return <div className="mt-3 space-y-2 rounded-lg border border-border p-3"><p className="text-sm font-semibold">No eligible pickup station in {location.region} for this shop.</p><p className="text-xs text-muted-foreground">Choose Door Delivery or select a delivery address in another region.</p><Button type="button" variant="outline" onClick={onDoorDelivery}>Choose Door Delivery</Button></div>;
  if(!enabled)return <div className="mt-3 space-y-2"><p className="text-xs font-semibold">Partner pickup locations</p>{localDirectory.map(s=><div key={s.station_id} className="rounded-lg border border-border p-3 text-xs"><p className="font-bold">{s.station_name} · {s.station_code}</p><p>{s.town}, {s.region}</p><p>{s.address}</p>{s.distance_km!=null&&<p className="text-primary">Approx. {s.distance_km} km away</p>}</div>)}<p className="text-xs text-muted-foreground">{!accountId?"Sign in to request a quotation.":!directory.data.quote_requests_enabled?"Quotation requests are not enabled yet.":options.isError?eligibilityMessage(options.error):options.isPending?"Checking quotation eligibility…":"Quotation requests are unavailable."}</p>{options.isError&&<Button type="button" variant="outline" size="sm" onClick={()=>options.refetch()}>Retry eligibility</Button>}</div>;
  return <div className="mt-3 space-y-3 border-t border-border pt-3">
    <p className="flex items-center gap-2 text-sm font-semibold"><MapPin size={16} className="text-primary"/> Partner pickup quotations</p>
    <p className="text-xs text-muted-foreground">Choose any eligible seller partner station within your delivery region and request an exact delivery quotation. This is separate from the ordinary checkout: do not place or pay for the ordinary order expecting it to use this partner station.</p>
    {stations.length === 0 ? <div className="space-y-3 rounded-lg border border-border p-3"><p className="text-sm font-semibold">Partner stations found, but unavailable for this checkout</p><p className="text-xs text-muted-foreground">There {localDirectory.length===1?"is":"are"} {localDirectory.length} partnered {localDirectory.length===1?"station":"stations"} in {location.region}. None passed the separate quotation eligibility check for this cart and account. If you own or work at a station, use an independent customer account to test it. You can also retry eligibility.</p><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={directory.isFetching||options.isFetching||busy||instantBusy} onClick={async()=>{await directory.refetch();await options.refetch();}}>Retry station eligibility</Button><Button type="button" variant="outline" onClick={onDoorDelivery}>Choose Door Delivery</Button></div></div> : <>
      <label className="block text-xs font-medium">Choose a partner station
        <select value={stationId} onChange={e => setStationId(e.target.value)} disabled={busy||instantBusy} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background p-2 text-sm">
          <option value="">Select station</option>
          {stations.map(st => <option key={st.station_id} value={st.station_id}>{st.station_name} · {st.town}, {st.region}{st.distance_km!=null?" · "+st.distance_km+" km":""}</option>)}
        </select>
      </label>
      {station && <div className="rounded-lg bg-muted/50 p-3 text-xs"><p>{station.address}</p>{station.distance_km!=null&&<p>Approx. {station.distance_km} km straight-line distance</p>}<p className="mt-1">Handling: small {money(station.small_fee)}, medium {money(station.medium_fee)}, large {money(station.large_fee)}. Transport is quoted separately.</p></div>}
      {station&&!active&&items.length>0&&items.length<=30&&<>{instant.isSuccess&&instant.data?<div className="space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm"><p className="font-bold text-primary">Instant delivery price preview</p><p className="text-xs capitalize text-muted-foreground">Packed size: {instant.data.parcel_size}</p><div className="flex justify-between gap-2"><span>Products</span><span>{money(instant.data.product_subtotal)}</span></div><div className="flex justify-between gap-2"><span>Transport</span><span>{money(instant.data.transport_fee)}</span></div><div className="flex justify-between gap-2"><span>Station handling</span><span>{money(instant.data.handling_fee)}</span></div><div className="flex justify-between gap-2 border-t border-border pt-2 font-bold"><span>Estimated total</span><span>{money(instant.data.total)}</span></div>{accountId&&<PickupInstantConfirmation key={accountId+":"+stationId+":"+location.addressId+":"+key} accountId={accountId} stationId={stationId} addressId={location.addressId} items={items} price={instant.data} disabled={busy||instant.isFetching||!workspace.isSuccess} onBusyChange={setInstantBusy} selectedQuoteId={selectedQuoteId} onSelectQuote={allowStandalonePayment?undefined:onSelectQuote}/>}<p className="text-xs text-muted-foreground">No order or payment is created. Manual quotation remains available.</p></div>:<p className="text-xs text-muted-foreground">{instant.isFetching?"Checking instant pricing…":"Instant pricing is not available for this exact packing combination. Manual quotation remains available."}</p>}</>}
      <Button type="button" variant="outline" className="w-full" disabled={!station || busy || instantBusy || !!active || !workspace.isSuccess} onClick={request}>{busy ? <Loader2 className="animate-spin" size={16}/> : null}{active ? "Active quote exists" : "Request transport quote"}</Button>
    </>}
    <div className="flex items-center justify-between"><span className="text-xs font-semibold">Your quotations</span><Button type="button" variant="ghost" size="sm" disabled={workspace.isFetching || busy} onClick={() => workspace.refetch()}><RefreshCw size={14}/> Refresh</Button></div>
    {workspace.isError && <p className="text-xs text-destructive">Unable to load quotations. Refresh to retry.</p>}
    {matching.map(q => <div key={q.id} className="space-y-1 rounded-lg border border-border p-3 text-xs">
      <p className="font-semibold">{q.station_name}</p><p className="capitalize">{q.status === "requested" ? "Awaiting seller quotation" : q.status}</p>
      {q.status === "quoted" && <><p>Handling: {money(q.handling_fee)} · Transport: {money(q.transport_fee)}</p><p className="font-semibold">Delivery total: {money(q.delivery_total)}</p>{q.quote_expires_at && <p>Expires {new Date(q.quote_expires_at).toLocaleString()}</p>}{allowStandalonePayment&&accountId?<PickupQuoteReview location={location} quoteId={q.id} accountId={accountId} onPrepared={async()=>{await workspace.refetch();}}/>:<Button type="button" size="sm" variant={selectedQuoteId===q.id?"default":"outline"} disabled={busy||!!q.order_id||!q.quote_expires_at||Date.parse(q.quote_expires_at)<=Date.now()} onClick={()=>onSelectQuote?.(selectedQuoteId===q.id?"":q.id)}>{selectedQuoteId===q.id?"Selected for master checkout":"Use this quotation"}</Button>}</>}
      {q.order_id&&<Link to="/orders/$id" params={{id:q.order_id}} className="block font-semibold text-primary">Open existing order</Link>}
      {["requested","quoted"].includes(q.status) && !q.order_id && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => cancel(q.id)}>Cancel quotation</Button>}
    </div>)}
    {message && <p role="status" className="text-xs text-muted-foreground">{message}</p>}
  </div>;
}
