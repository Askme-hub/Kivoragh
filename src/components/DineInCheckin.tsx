import {DiningMomoControls} from "@/components/DiningMomoControls";
import {useEffect,useRef,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {toast} from "sonner";
import {supabase} from "@/integrations/supabase/client";
import {DiningGuestOrdering} from "@/components/DiningLive";
import type {Product} from "@/lib/store";
import {validTableToken} from "@/lib/dine-in";
const db=()=>supabase as any;
const btn="min-h-11 rounded-lg border border-border px-3 text-sm font-semibold disabled:opacity-50";
const primary="min-h-11 rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50";
type Checkin={table_id:string;state:"waiting"|"checked_in";expires_at:string};
export function useDiningCheckins(sellerId:string){
 return useQuery({queryKey:["dine-in-checkins",sellerId],queryFn:async()=>{
  const {data,error}=await db().rpc("dine_in_owner_checkins");
  if(error)throw Error("Check-in service unavailable");
  return (data??[]) as Checkin[];
 },refetchInterval:15000,retry:false});
}
export function DiningStaffCheckin({tableId,active,row,available,refresh}:{tableId:string;active:boolean;row?:Checkin;available:boolean;refresh:()=>Promise<unknown>}){
 const [busy,setBusy]=useState(false);const lock=useRef(false);
 async function act(end:boolean){
  if(lock.current)return;lock.current=true;setBusy(true);
  try{
   const {data,error}=await db().rpc(end?"dine_in_end_checkin":"dine_in_open_scan",{_id:tableId});
   if(error||data!==true)throw Error(error?.message==="Previous table bill unresolved"?"Settle the previous table bill first.":"Table action unavailable. Refresh and try again.");
   await refresh();toast.success(end?"Table closed":"Table open for scanning");
  }catch(e){toast.error(e instanceof Error?e.message:"Table action unavailable");}
  finally{lock.current=false;setBusy(false);}
 }
 if(!active)return null;
 if(!available)return <p className="text-xs text-muted-foreground">Table service unavailable.</p>;
 const seated=row?.state==="checked_in",waiting=row?.state==="waiting";
 return <div className="space-y-2 border-t border-border pt-3">
  <div className="flex items-center gap-2"><span className={"h-2.5 w-2.5 rounded-full "+(seated?"bg-green-500":waiting?"bg-amber-500":"bg-muted-foreground")}/><p className="text-sm font-bold">{seated?"Occupied":waiting?"Ready to scan":"Available"}</p></div>
  {!seated?<button type="button" className={primary+" w-full"} disabled={busy} onClick={()=>void act(false)}>{busy?"Opening…":waiting?"Reopen scan window":"Open table"}</button>:null}
  {waiting?<p className="text-xs text-muted-foreground">Customer scans the printed QR within 3 minutes.</p>:null}
  {row?<button type="button" className={btn+" w-full"} disabled={busy} onClick={()=>{if(!seated||window.confirm("End this guest’s visit? Make sure their bill is settled."))void act(true);}}>Close table</button>:null}
 </div>;
}
export function DiningGuestCheckin({slug,token,products}:{slug:string;token:string;products:Product[]}){
 const key="kivora-dining-v2:"+slug+":"+token;
 const [secret,setSecret]=useState<string|null>(null);
 const [ready,setReady]=useState(false);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 const lock=useRef(false);
 useEffect(()=>{try{const saved=sessionStorage.getItem(key);if(validTableToken(saved))setSecret(saved);}catch{}setReady(true);},[key]);
 const status=useQuery({queryKey:["dine-in-guest",slug,token],enabled:ready&&!!secret,staleTime:0,refetchInterval:15000,retry:false,queryFn:async()=>{
  const {data,error}=await db().rpc("dine_in_guest_checkin",{_token:token,_slug:slug,_secret:secret});
  if(error)throw Error("Could not verify session");
  return {credential:secret,expires:typeof data==="string"?data:null};
 }});
 const checked=!!secret&&!status.isError&&status.data?.credential===secret&&!!status.data.expires&&Date.parse(status.data.expires)>Date.now();
 async function join(){
  if(lock.current||!ready)return;
  lock.current=true;setBusy(true);setMessage("");
  try{
   const value=secret??crypto.randomUUID();
   sessionStorage.setItem(key,value);
   setSecret(value);
   const {data,error}=await db().rpc("dine_in_join_scan",{_token:token,_slug:slug,_secret:value});
   if(error)throw Error("Check-in unavailable. Try again.");
   if(data!==true)throw Error("This table is not open for a new order yet. You can browse the menu while staff opens it.");
   setMessage("");
  }catch(e){setMessage(e instanceof Error?e.message:"Check-in unavailable");}
  finally{lock.current=false;setBusy(false);}
 }
 useEffect(()=>{if(secret&&ready&&!busy)void status.refetch();},[secret,ready,busy]);
 return <section className="space-y-3 rounded-xl border border-border bg-card p-4">
  {checked?<><div className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-green-500"/><h2 className="font-bold">Your table is ready</h2></div><p className="text-sm text-muted-foreground">Order your food and drinks below.</p></>:<>
   <h2 className="text-lg font-bold">Ready to order?</h2>
   <p className="text-sm text-muted-foreground">No account needed. Once your table is open, you can order right here.</p>
   <button type="button" disabled={!ready||busy} className={primary+" w-full"} onClick={()=>void join()}>{busy?"Opening your menu…":"Start order"}</button>
   {status.isError?<p role="status" className="text-xs text-muted-foreground">Could not verify the table. Try again.</p>:null}
   {message?<p role="status" className="text-sm">{message}</p>:null}
  </>}
  {checked&&secret?<><DiningGuestOrdering key={secret} slug={slug} token={token} secret={secret} products={products}/><DiningMomoControls key={secret+':momo'} token={token} slug={slug} secret={secret}/></>:null}
 </section>;
}
