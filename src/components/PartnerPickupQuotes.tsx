import { PickupQuoteReview } from "@/components/PickupQuotePayment";
import { Link } from "@tanstack/react-router";
import { useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { MapPin, RefreshCw, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

type Item = { product_id: string; qty: number };
type Station = { station_id: string; station_name: string; station_code: string; town: string; region: string; address: string; small_fee: number; medium_fee: number; large_fee: number };
type Quote = { id: string; items: Item[]; station_code: string; station_name: string; status: string; quote_expires_at?: string; handling_fee?: number; transport_fee?: number; delivery_total?: number; order_id?: string };
const money = (n: number | null | undefined) => n==null||!Number.isFinite(Number(n))?"Not confirmed":"GH₵ " + Number(n).toFixed(2);
const signature = (items: Item[]) => JSON.stringify(items.map(i => [i.product_id, i.qty]).sort((a,b) => String(a[0]).localeCompare(String(b[0]))));
async function rpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await (supabase as any).rpc(name, args);
  if (error) throw new Error(error.message || "Pickup service unavailable");
  return data;
}

export function PartnerPickupQuotes({ items, accountId }: { items: Item[]; accountId: string }) {
  const [stationId, setStationId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const lock = useRef(false);
  const key = signature(items);
  const options = useQuery({
    queryKey: ["partner-pickup-options", accountId, key],
    queryFn: async () => await rpc("pickup_quote_options", { _items: items }) as { enabled: boolean; stations: Station[] },
    retry: false, staleTime: 15000,
    enabled: items.length > 0 && items.length <= 30,
  });
  const enabled = options.data?.enabled === true;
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
  const stations = options.data?.stations ?? [];
  const station = stations.find(x => x.station_id === stationId);
  const matching = (workspace.data ?? []).filter(q => signature(q.items) === key);
  const active = matching.find(q => q.station_code === station?.station_code && ["requested","quoted"].includes(q.status));
  async function request() {
    if (lock.current || !station || !enabled || active || !workspace.isSuccess) return;
    lock.current = true; setBusy(true); setMessage("");
    try {
      await rpc("pickup_request_transport_quote", { _station_id: station.station_id, _items: items });
      await workspace.refetch();
      setMessage("Quote requested. The seller must confirm actual transport cost.");
    } catch (e) { setMessage(e instanceof Error ? e.message : "Unable to request quote"); }
    finally { lock.current = false; setBusy(false); }
  }
  async function cancel(id: string) {
    if (lock.current || !confirm("Cancel this unused quotation?")) return;
    lock.current = true; setBusy(true); setMessage("");
    try { await rpc("pickup_cancel_transport_quote", { _quote_id: id }); await workspace.refetch(); }
    catch (e) { setMessage(e instanceof Error ? e.message : "Unable to cancel quote"); }
    finally { lock.current = false; setBusy(false); }
  }
  if (items.length > 30) return <p className="mt-2 text-xs text-muted-foreground">Partner pickup quotes support up to 30 products per shop.</p>;
  if (options.isPending) return <p className="mt-2 text-xs text-muted-foreground">Checking partner pickup options…</p>;
  if (options.isError) return <Button type="button" variant="ghost" size="sm" onClick={() => options.refetch()}>Retry pickup options</Button>;
  if (!enabled) return <p className="mt-2 text-xs text-muted-foreground">Partner pickup quotations are not open yet.</p>;
  return <div className="mt-3 space-y-3 border-t border-border pt-3">
    <p className="flex items-center gap-2 text-sm font-semibold"><MapPin size={16} className="text-primary"/> Partner pickup quotations</p>
    <p className="text-xs text-muted-foreground">Select your seller’s partner station and request an exact delivery quotation. This is separate from the ordinary checkout: do not place or pay for the ordinary order expecting it to use this partner station.</p>
    {stations.length === 0 ? <p className="text-xs text-muted-foreground">No approved partner stations available.</p> : <>
      <label className="block text-xs font-medium">Choose a partner station
        <select value={stationId} onChange={e => setStationId(e.target.value)} disabled={busy} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background p-2 text-sm">
          <option value="">Select station</option>
          {stations.map(st => <option key={st.station_id} value={st.station_id}>{st.station_name} · {st.town}, {st.region}</option>)}
        </select>
      </label>
      {station && <div className="rounded-lg bg-muted/50 p-3 text-xs"><p>{station.address}</p><p className="mt-1">Handling: small {money(station.small_fee)}, medium {money(station.medium_fee)}, large {money(station.large_fee)}. Transport is quoted separately.</p></div>}
      <Button type="button" variant="outline" className="w-full" disabled={!station || busy || !!active || !workspace.isSuccess} onClick={request}>{busy ? <Loader2 className="animate-spin" size={16}/> : null}{active ? "Active quote exists" : "Request transport quote"}</Button>
    </>}
    <div className="flex items-center justify-between"><span className="text-xs font-semibold">Your quotations</span><Button type="button" variant="ghost" size="sm" disabled={workspace.isFetching || busy} onClick={() => workspace.refetch()}><RefreshCw size={14}/> Refresh</Button></div>
    {workspace.isError && <p className="text-xs text-destructive">Unable to load quotations. Refresh to retry.</p>}
    {matching.map(q => <div key={q.id} className="space-y-1 rounded-lg border border-border p-3 text-xs">
      <p className="font-semibold">{q.station_name}</p><p className="capitalize">{q.status === "requested" ? "Awaiting seller quotation" : q.status}</p>
      {q.status === "quoted" && <><p>Handling: {money(q.handling_fee)} · Transport: {money(q.transport_fee)}</p><p className="font-semibold">Delivery total: {money(q.delivery_total)}</p>{q.quote_expires_at && <p>Expires {new Date(q.quote_expires_at).toLocaleString()}</p>}<PickupQuoteReview quoteId={q.id} accountId={accountId} onPrepared={async()=>{await workspace.refetch();}}/></>}
      {q.order_id&&<Link to="/orders/$id" params={{id:q.order_id}} className="block font-semibold text-primary">Open existing order</Link>}
      {["requested","quoted"].includes(q.status) && !q.order_id && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => cancel(q.id)}>Cancel quotation</Button>}
    </div>)}
    {message && <p role="status" className="text-xs text-muted-foreground">{message}</p>}
  </div>;
}
