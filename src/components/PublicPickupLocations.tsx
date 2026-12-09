import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {MapPin,Navigation,PackageCheck} from "lucide-react";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {PickupMap} from "@/components/LocationPicker";
import {stationPoint,stationDirections} from "@/lib/pickup-location";
type Station={station_id:string;station_name:string;station_code:string;town:string;region:string;address:string;latitude:number|null;longitude:number|null};
export function PublicPickupLocations({sellerId,productId}:{sellerId:string;productId?:string}){
 const [open,setOpen]=useState(false);
 const q=useQuery({queryKey:["public-seller-pickup",sellerId,productId??null],retry:false,staleTime:30000,refetchInterval:60000,queryFn:async()=>{
 const {data,error}=await(supabase as any).rpc("pickup_public_seller_locations",{_seller_id:sellerId,_product_id:productId??null});
 if(error)throw error;if(!Array.isArray(data?.stations)||typeof data?.quote_requests_enabled!=="boolean")throw Error("Invalid pickup directory");
 return data as {stations:Station[];quote_requests_enabled:boolean};
 }});
 if(q.isPending||q.isError||!q.data?.stations.length)return null;
 return <section className="my-3 space-y-3 rounded-xl border border-border bg-card p-3"><div className="flex items-start gap-2"><PackageCheck size={20} className="shrink-0 text-primary"/><div className="min-w-0 flex-1"><h2 className="font-semibold text-sm">Partner pickup locations</h2><p className="text-xs text-muted-foreground">{q.data.stations.length===50?"50+ completed listings":q.data.stations.length+" active pickup location"+(q.data.stations.length===1?"":"s")}. {q.data.quote_requests_enabled?"Request a delivery quotation at checkout for eligible products.":"Pickup ordering is not open yet."}</p></div></div><Button type="button" variant="outline" size="sm" onClick={()=>setOpen(v=>!v)}>{open?"Hide locations":"View pickup locations"}</Button>{open&&<><div className="grid gap-2 sm:grid-cols-2">{q.data.stations.map(s=>{const p=stationPoint(s.latitude,s.longitude);return <article key={s.station_id} className="space-y-2 rounded-lg border border-border p-3"><div className="flex gap-2"><MapPin size={18} className="shrink-0 text-primary"/><div><p className="break-words text-sm font-semibold">{s.station_name}</p><p className="text-xs">{s.station_code} · {s.town}, {s.region}</p><p className="text-xs break-words">{s.address}</p></div></div>{p&&<><PickupMap point={p}/><a href={stationDirections(p)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1 text-xs font-semibold text-primary"><Navigation size={14}/>Directions</a></>}</article>})}</div><p className="text-xs text-muted-foreground">Availability is confirmed at checkout. Handling and transport charges depend on the seller's quotation; no payment is initiated here.</p></>}</section>;
}
