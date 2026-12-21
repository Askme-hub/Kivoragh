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
 const [code,setCode]=useState<string|null>(null);
 const [busy,setBusy]=useState(false);
 const lock=useRef(false);
 useEffect(()=>{if(!active||row?.state==="checked_in")setCode(null);},[active,row?.state]);
 useEffect(()=>{if(!code)return;const t=setTimeout(()=>setCode(null),600000);return()=>clearTimeout(t);},[code]);
 async function act(end:boolean){
  if(lock.current)return;lock.current=true;setBusy(true);setCode(null);
  try{
   const {data,error}=await db().rpc(end?"dine_in_end_checkin":"dine_in_issue_checkin",{_id:tableId});
   if(error||(end?data!==true:typeof data!=="string"||!/^[A-F0-9]{12}$/.test(data)))throw Error("Check-in unavailable. Refresh and try again.");
   if(!end)setCode(data);
   await refresh();if(end)toast.success("Check-in ended");
  }catch(e){toast.error(e instanceof Error?e.message:"Check-in unavailable");}
  finally{lock.current=false;setBusy(false);}
 }
 if(!active)return null;
 if(!available)return <p className="text-xs text-muted-foreground">Guest check-in service unavailable.</p>;
 return <div className="space-y-2 border-t border-border pt-3">
  <p className="text-sm font-semibold">{row?.state==="checked_in"?"Guest checked in":row?.state==="waiting"?"Waiting for guest":"No active guest"}</p>
  {row?.state!=="checked_in"?<button type="button" className={btn} disabled={busy} onClick={()=>{if(window.confirm("Confirm the guest is physically at this table before issuing a code."))void act(false);}}>{row?.state==="waiting"?"Replace check-in code":"Start guest check-in"}</button>:null}
  {code&&row?.state!=="checked_in"?<div className="rounded-lg bg-primary-soft p-3"><p className="text-xs">Show only to the guest at this table. Valid for 10 minutes.</p><p className="select-all break-all font-mono text-lg font-bold tracking-wider">{code}</p></div>:null}
  {row||code?<button type="button" className={btn} disabled={busy} onClick={()=>{if(window.confirm("End this table's check-in?"))void act(true);}}>End check-in</button>:null}
 </div>;
}
export function DiningGuestCheckin({slug,token,products,recoveryOnly=false}:{slug:string;token:string;products:Product[];recoveryOnly?:boolean}){
 const key="kivora-dining-v2:"+slug+":"+token;
 const [secret,setSecret]=useState<string|null>(null);
 const [ready,setReady]=useState(false);
 const [code,setCode]=useState("");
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
  if(recoveryOnly||lock.current||!ready||!/^[A-F0-9]{12}$/.test(code))return;
  lock.current=true;setBusy(true);setMessage("");
  try{
   const value=secret??crypto.randomUUID();
   try{sessionStorage.setItem(key,value);}catch{}
   setSecret(value);
   const {data,error}=await db().rpc("dine_in_join_checkin",{_token:token,_slug:slug,_code:code,_secret:value});
   if(error)throw Error("Check-in unavailable. Try again.");
   if(data!==true)throw Error("Code unavailable or expired. Ask staff for a new code.");
   setCode("");setMessage("Checking your session…");
  }catch(e){setMessage(e instanceof Error?e.message:"Check-in unavailable");}
  finally{lock.current=false;setBusy(false);}
 }
 useEffect(()=>{if(secret&&ready&&!busy)void status.refetch();},[secret,ready,busy]);
 if(recoveryOnly&&!checked)return <p className="text-sm text-muted-foreground">{!ready||status.isFetching?"Checking previous visit…":"No active visit on this device."}</p>;
 return <section className="space-y-2 rounded-xl border border-border bg-card p-4">
  <h2 className="font-bold">{checked?"You're checked in":"Check in at this table"}</h2>
  {checked?<><p className="text-sm text-muted-foreground">Your table is confirmed.</p><button type="button" className={btn} onClick={()=>{try{sessionStorage.removeItem(key);}catch{}setSecret(null);setMessage("Ask staff to end your session before a new guest checks in.");}}>Forget this device</button></>:<>
   <p className="text-sm text-muted-foreground">Ask restaurant staff for a one-time code. No account or phone number needed. You can browse without checking in.</p>
   <label className="block text-xs font-semibold">Check-in code<input autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={12} value={code} onChange={e=>setCode(e.target.value.toUpperCase().replace(/[^A-F0-9]/g,"").slice(0,12))} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 font-mono" placeholder="12-character code"/></label>
   <button type="button" disabled={!ready||busy||code.length!==12} className={primary} onClick={()=>void join()}>{busy?"Checking in…":"Check in"}</button>
   {status.isError?<p role="status" className="text-xs text-muted-foreground">Could not verify session. Try again or ask staff.</p>:null}
   {message?<p role="status" className="text-sm">{message}</p>:null}
  </>}
  {checked&&secret?<><DiningGuestOrdering key={secret} slug={slug} token={token} secret={secret} products={products}/><DiningMomoControls key={secret+':momo'} token={token} slug={slug} secret={secret}/></>:null}
 </section>;
}
