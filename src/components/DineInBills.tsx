import {useId,useRef,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";
import {ReceiptText} from "lucide-react";
import {toast} from "sonner";
const db=()=>supabase as any;
const money=(n:number)=>"GH₵ "+Number(n).toFixed(2);
const btn="min-h-11 rounded-lg border border-border px-3 text-sm font-bold disabled:opacity-50";
const primary="min-h-11 rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50";
export type BillArgs={_token:string;_slug:string;_secret:string};
type Bill={visit_id:string;table_label?:string;state:"requested"|"closed_test";amount:number;requested_at:string;closed_at:string|null};
type Summary={enabled:boolean;payments_enabled:false;running_total:number;served_total:number;pending_count:number;bill:Bill|null};
export function useDiningBill(args:BillArgs){
 const uid=useId();
 return useQuery({queryKey:["dine-in-bill",args._slug,args._token,uid],queryFn:async()=>{
  const {data,error}=await db().rpc("dine_in_guest_bill",args);
  if(error)throw Error("Test bill unavailable");
  return data as Summary|null;
 },retry:false,refetchInterval:10000});
}
export function DiningGuestBill({args,query,cartBusy,onChanged}:{args:BillArgs;query:ReturnType<typeof useDiningBill>;cartBusy:boolean;onChanged:()=>Promise<unknown>}){
 const [busy,setBusy]=useState(false);const lock=useRef(false);
 const s=query.data;
 async function request(){
  if(lock.current||cartBusy)return;
  if(!window.confirm("Request the TEST bill and stop adding items? No payment will be collected."))return;
  lock.current=true;setBusy(true);
  try{const {data,error}=await db().rpc("dine_in_request_test_bill",args);
   if(error||!data?.bill)throw Error("Could not confirm request. Refresh before trying again.");
   toast.success("Test bill requested"); 
  }catch(e){toast.error(e instanceof Error?e.message:"Unable to confirm request");}
  finally{await query.refetch();await onChanged();lock.current=false;setBusy(false);}
 }
 if(query.isError)return <p className="text-xs text-muted-foreground">Test checkout unavailable. <button className="underline" onClick={()=>void query.refetch()}>Retry</button></p>;
 if(!s)return null;
 if(!s.enabled&&!s.bill)return <p className="text-xs text-muted-foreground">Test checkout is not enabled.</p>;
 return <section className="space-y-3 rounded-xl border border-border bg-background p-3"><div className="flex items-center gap-2"><ReceiptText size={20} className="text-primary"/><h4 className="font-bold">Table test bill</h4></div>
  <div className="flex justify-between text-sm"><span>Running total (excluding cancelled)</span><strong>{money(s.running_total)}</strong></div>
  {s.bill?<><div className="flex justify-between font-bold"><span>Frozen test total</span><span>{money(s.bill.amount)}</span></div><p className="font-semibold text-primary">{s.bill.state==="closed_test"?"Test closed — no payment recorded":"Test bill requested — waiting for staff"}</p></>:<><p className="text-xs text-muted-foreground">{s.pending_count>0?"Wait for remaining test tickets to be served or cancelled.":cartBusy?"Resolve your cart or pending ticket before requesting a bill.":"Requesting the bill stops new tickets for this visit."}</p><button type="button" className={primary+" w-full"} disabled={busy||cartBusy||!s.enabled||s.pending_count>0||Number(s.served_total)<=0} onClick={()=>void request()}>{busy?"Requesting…":"Request test bill"}</button></>}
  <p className="text-xs font-semibold text-muted-foreground">Test only. No MoMo request, payment due, receipt or payment confirmation.</p>
 </section>;
}
export function DiningOwnerBills({sellerId}:{sellerId:string}){
 const query=useQuery({queryKey:["dine-in-owner-test-bills",sellerId],queryFn:async()=>{
  const {data,error}=await db().rpc("dine_in_owner_test_bills");
  if(error)throw Error("Test bills unavailable");
  return data as {enabled:boolean;payments_enabled:false;bills:Bill[]};
 },retry:false,refetchInterval:10000});
 const [busy,setBusy]=useState(false);const lock=useRef(false);
 async function close(id:string){
  if(lock.current||!window.confirm("Close this TEST bill? This does not record money received."))return;
  lock.current=true;setBusy(true);
  try{const {data,error}=await db().rpc("dine_in_owner_close_test_bill",{_visit:id});if(error||data!==true)throw Error("Could not close test bill");toast.success("Test closed — no payment recorded");}catch(e){toast.error(e instanceof Error?e.message:"Unable to close test");}finally{await query.refetch();lock.current=false;setBusy(false);}
 }
 return <section className="space-y-3 rounded-xl border border-border bg-card p-4"><h3 className="font-bold">Table test bills</h3><p className="text-xs text-muted-foreground">Test checkout only. Closing a test does not record or collect payment.</p>
  {query.isLoading?<p className="text-sm">Loading test bills…</p>:query.isError?<p className="text-sm">Test bills unavailable. <button className="underline" onClick={()=>void query.refetch()}>Retry</button></p>:<><p className="text-xs font-semibold">{query.data?.enabled?"Test checkout enabled":"Test checkout disabled"}</p>{query.data?.bills.length?query.data.bills.map(b=><article key={b.visit_id} className="space-y-2 rounded-lg border border-border p-3"><div className="flex justify-between gap-2 font-bold"><span>{b.table_label}</span><span>{money(b.amount)}</span></div><p className="text-sm">{b.state==="closed_test"?"Test closed — no payment recorded":"Test checkout requested"}</p>{b.state==="requested"?<button type="button" className={btn} disabled={busy} onClick={()=>void close(b.visit_id)}>Close test bill</button>:null}</article>):<p className="text-sm text-muted-foreground">No test bills.</p>}</>}
 </section>;
}
