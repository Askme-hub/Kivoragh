import {useState,useRef,useEffect} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {ShieldCheck,MapPin,Clock,LockKeyhole} from "lucide-react";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {useAuth} from "@/hooks/use-auth";
type Parcel={parcel_id:string;barcode:string;status:string;station_name:string;station_code:string;station_address:string;station_town:string;station_region:string;received_at:string|null;collected_at:string|null;code_available:boolean};
function CollectionCode({parcel,enabled,refresh}:{parcel:Parcel;enabled:boolean;refresh:()=>Promise<unknown>}){
 const [secret,setSecret]=useState<{code:string;expires_at:string}|null>(null),[now,setNow]=useState(()=>Date.now()),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const lock=useRef(false);
 const [nextIssue,setNextIssue]=useState(0);
 const available=enabled&&parcel.code_available&&parcel.status==="received";
 useEffect(()=>{if(!available)setSecret(null);},[available]);
 useEffect(()=>{if(!secret&&nextIssue<=Date.now())return;const timer=window.setInterval(()=>setNow(Date.now()),1000);return()=>window.clearInterval(timer);},[secret,nextIssue]);
 const remaining=secret?Math.max(0,Math.ceil((Date.parse(secret.expires_at)-now)/1000)):0;
 useEffect(()=>{if(secret&&remaining===0)setSecret(null);},[secret,remaining]);
 async function issue(){
 if(!available||lock.current||busy||Date.now()<nextIssue)return;
 if(!confirm("Generate a collection code only when you are at the station and ready to receive your sealed parcel. Any previous code becomes invalid."))return;
 lock.current=true;setBusy(true);setMessage("");setSecret(null);setNow(Date.now());setNextIssue(Date.now()+60000);
 try{const {data,error}=await(supabase as any).rpc("pickup_issue_collection_code",{_parcel_id:parcel.parcel_id});if(error)throw error;
 if(typeof data?.code!=="string"||!/^\d{8}$/.test(data.code)||!Number.isFinite(Date.parse(data.expires_at))||Date.parse(data.expires_at)<=Date.now())throw Error("Could not verify collection code. Do not request again immediately.");
 setNow(Date.now());setSecret({code:data.code,expires_at:data.expires_at});await refresh();
 }catch(e:any){setMessage(e?.message||"Unable to generate code. Try later.");}finally{lock.current=false;setBusy(false);}
 }
 return <article className="space-y-3 rounded-xl border border-border p-3"><div className="flex items-start gap-2"><MapPin size={20} className="shrink-0 text-primary"/><div className="min-w-0 flex-1"><p className="font-bold break-words">{parcel.station_name} · {parcel.station_code}</p><p className="text-xs">{parcel.station_address}, {parcel.station_town}, {parcel.station_region}</p></div><span className="text-xs capitalize">{parcel.status}</span></div>
 <p className="break-all font-mono text-xs text-muted-foreground">{parcel.barcode}</p>
 {parcel.status==="collected"?<p role="status" className="text-sm font-semibold text-success">Collection verified{parcel.collected_at?" · "+new Date(parcel.collected_at).toLocaleString("en-GH"):""}</p>:available?<><p className="text-xs text-muted-foreground">Check the outside of your parcel before sharing the code. Never share it by phone or message. If the seal is damaged, do not share the code; contact Kivora support.</p>{secret&&remaining>0?<div className="space-y-3 rounded-xl border border-border bg-muted p-4 text-center"><p className="flex items-center justify-center gap-2 text-sm font-semibold"><LockKeyhole size={16}/> Private collection code</p><p className="break-all font-mono text-2xl font-bold tracking-widest tabular-nums sm:text-3xl">{secret.code}</p><p className="flex items-center justify-center gap-2 text-xs"><Clock size={14}/> Expires in {Math.floor(remaining/60)}:{String(remaining%60).padStart(2,"0")}</p><Button variant="outline" size="sm" onClick={()=>setSecret(null)}>Hide code</Button><p className="text-xs">Hiding the code does not revoke it. A new code invalidates the old one.</p></div>:<Button className="min-h-12 w-full" disabled={busy||now<nextIssue} onClick={issue}>{busy?"Generating…":now<nextIssue?"Try again in "+Math.ceil((nextIssue-now)/1000)+"s":"Get collection code"}</Button>}</>:<p className="text-xs text-muted-foreground">{parcel.status==="received"?"Collection code unavailable. Check with support.":"Code available once the eligible prepaid parcel reaches the station and verification is enabled."}</p>}
 {message&&<p role="alert" className="text-xs">{message}</p>}</article>;
}
export function PickupCustomerCollection({orderId,ownerId}:{orderId:string;ownerId:string}){
 const {user}=useAuth();const qc=useQueryClient();
 const q=useQuery({queryKey:["pickup-customer-collection",user?.id,orderId],enabled:!!user&&user.id===ownerId,retry:false,refetchInterval:10000,queryFn:async()=>{const {data,error}=await(supabase as any).rpc("pickup_customer_collection",{_order_id:orderId});if(error)throw error;if(typeof data?.enabled!=="boolean"||!Array.isArray(data?.parcels))throw Error("Collection status unavailable");return data as {enabled:boolean;parcels:Parcel[]};}});
 if(!user||user.id!==ownerId)return null;
 if(q.isPending)return <p className="mt-4 text-xs text-muted-foreground">Checking pickup collection status…</p>;
 if(q.isError)return <section className="mt-4 rounded-xl border border-border p-3 text-sm">Unable to verify pickup collection status. <Button variant="outline" size="sm" onClick={()=>q.refetch()}>Retry</Button></section>;
 if(!q.data?.parcels.length)return null;
 return <section className="mt-4 space-y-3 rounded-2xl border border-border bg-card p-4"><h2 className="flex items-center gap-2 font-bold"><ShieldCheck size={20} className="text-primary"/> Secure pickup collection</h2>{q.data.parcels.map(p=><CollectionCode key={user.id+":"+p.parcel_id} parcel={p} enabled={q.data.enabled} refresh={async()=>{await q.refetch();await qc.invalidateQueries({queryKey:["order",orderId]});}}/>)}</section>;
}
