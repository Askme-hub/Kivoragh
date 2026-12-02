import { useState, useRef, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, RefreshCw, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { formatGHC } from "@/lib/store";

export type Shift = {
  id:string; seller_id:string; membership_id:string; cashier_name:string;
  status:"open"|"closed"; opening_cash:number; opened_at:string; closed_at:string|null;
  cash_sales:number; momo_sales:number; card_sales:number; sales_count:number;
  expected_cash:number; closing_cash:number|null; cash_variance:number|null;
  closing_note:string|null; reviewed_at:string|null; review_note:string|null;
};
const btn="min-h-11 rounded-xl border border-border px-3 text-sm font-semibold disabled:opacity-40";
const field="min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base";
const validMoney=(s:string)=>/^\d+(\.\d{1,2})?$/.test(s.trim())&&Number(s)>=0&&Number(s)<=100000000;
const message=(e:unknown)=>typeof e==="object"&&e!==null&&"message" in e?String(e.message):"Request could not be confirmed";

export function useStaffShifts(userId?:string,sellerId?:string) {
  return useQuery({
    queryKey:["staff-shifts",userId,sellerId,0],
    enabled:!!userId&&!!sellerId,
    retry:false,
    refetchInterval:10000,
    refetchOnWindowFocus:"always",
    queryFn:async()=>{
      const {data,error}=await supabase.rpc("get_my_staff_pos_shifts",{_seller_id:sellerId!,_page:0});
      if(error)throw error;
      if(!Array.isArray(data))throw new Error("Invalid shift response");
      return data as unknown as Shift[];
    },
  });
}

function Totals({shift}:{shift:Shift}) {
  const rows:[string,number][]=[
    ["Opening cash",shift.opening_cash],["Cash sales",shift.cash_sales],
    ["MoMo sales",shift.momo_sales],["Card sales",shift.card_sales],
    ["Expected drawer cash",shift.expected_cash],
  ];
  if(shift.status==="closed")rows.push(["Counted cash",Number(shift.closing_cash)],["Cash variance",Number(shift.cash_variance)]);
  return <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{rows.map(([label,value])=><div key={label} className="rounded-xl bg-muted/50 p-2"><p className="text-xs text-muted-foreground">{label}</p><p className={"break-words text-sm font-bold "+(label==="Cash variance"&&value<0?"text-destructive":"")}>{formatGHC(Number(value))}</p></div>)}</div>;
}
function ShiftRecord({shift}:{shift:Shift}) {
  return <article className="space-y-2 rounded-xl border border-border p-3">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-bold">{shift.cashier_name}</p><p className="text-xs text-muted-foreground">Opened {new Date(shift.opened_at).toLocaleString("en-GH",{timeZone:"Africa/Accra"})}</p></div><span className="rounded-full bg-muted px-2 py-1 text-xs font-bold">{shift.status==="open"?"Open":shift.reviewed_at?"Reviewed":"Closed"}</span></div>
    <Totals shift={shift}/>
    <p className="text-xs text-muted-foreground">{shift.sales_count} transactions{shift.closed_at?" · Closed "+new Date(shift.closed_at).toLocaleString("en-GH",{timeZone:"Africa/Accra"}):""}</p>
    {shift.closing_note&&<p className="text-sm break-words">Closing note: {shift.closing_note}</p>}
    {shift.review_note&&<p className="text-sm break-words">Owner review: {shift.review_note}</p>}
  </article>;
}

export function ShiftCloseForm({shift,onDone,disabled=false,owner=false}:{shift:Shift;onDone:()=>void;disabled?:boolean;owner?:boolean}) {
  const [amount,setAmount]=useState("");
  const [note,setNote]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const lock=useRef(false);
  const close=async()=>{
    if(lock.current||disabled||!validMoney(amount))return;
    if(!window.confirm("Confirm that all sales are finished and the cash drawer has been counted. Closing is permanent."))return;
    lock.current=true;setBusy(true);setError("");
    try{
      const {error}=await supabase.rpc("close_staff_pos_shift",{_shift_id:shift.id,_closing_cash:Number(amount),_note:note.trim()||undefined});
      if(error)throw error;
      toast.success("Shift closed");onDone();
    }catch(e){setError(message(e)+" — refresh shift status before retrying.");onDone();}
    finally{lock.current=false;setBusy(false);}
  };
  return <form onSubmit={e=>{e.preventDefault();void close();}} className="space-y-2">
    <label className="block text-xs font-semibold">Actual cash counted (GH₵)<input className={field} inputMode="decimal" value={amount} disabled={disabled||busy} onChange={e=>setAmount(e.target.value)} placeholder="0.00" required/></label>
    <label className="block text-xs font-semibold">Closing note (optional)<textarea className="w-full rounded-xl border border-border bg-background p-2 text-sm" value={note} maxLength={500} disabled={disabled||busy} onChange={e=>setNote(e.target.value)}/></label>
    {validMoney(amount)&&<p className="text-sm">Estimated variance: <b>{formatGHC(Number(amount)-Number(shift.expected_cash))}</b> · server recalculates on close.</p>}
    {error&&<p role="alert" className="text-xs text-destructive">{error}</p>}
    <button disabled={disabled||busy||!validMoney(amount)} className="min-h-12 w-full rounded-xl bg-primary font-bold text-primary-foreground disabled:opacity-40">{busy?"Closing…":owner?"Close cashier shift":"Close shift"}</button>
  </form>;
}

export function CashierShiftPanel({userId,sellerId,shifts,busySale,onChanged,onClosingChange}:{userId:string;sellerId:string;shifts:Shift[];busySale:boolean;onChanged:()=>void;onClosingChange:(value:boolean)=>void}) {
  const active=shifts.find(s=>s.status==="open");
  const [opening,setOpening]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [closing,setClosing]=useState(false);
  useEffect(()=>()=>onClosingChange(false),[onClosingChange]);
  useEffect(()=>{setClosing(false);onClosingChange(false);},[active?.id,onClosingChange]);
  const [history,setHistory]=useState(false);
  const request=useRef<{id:string;cash:number}|null>(null);
  const lock=useRef(false);
  const qc=useQueryClient();
  const open=async()=>{
    if(lock.current||active||busySale||!validMoney(opening))return;
    lock.current=true;setBusy(true);setError("");
    try{
      const cash=Number(opening);
      if(request.current&&request.current.cash!==cash)throw new Error("Refresh to check your previous opening request first.");
      const saved=request.current??{id:crypto.randomUUID(),cash};request.current=saved;
      const {error}=await supabase.rpc("open_staff_pos_shift",{_seller_id:sellerId,_shift_id:saved.id,_opening_cash:saved.cash});
      if(error)throw error;
      request.current=null;setOpening("");toast.success("Shift opened");onChanged();
    }catch(e){setError(message(e));onChanged();}
    finally{lock.current=false;setBusy(false);}
  };
  const [page,setPage]=useState(0);
  const past=useQuery({
    queryKey:["staff-shifts-history",userId,sellerId,page],
    enabled:history,
    queryFn:async()=>{
      const {data,error}=await supabase.rpc("get_my_staff_pos_shifts",{_seller_id:sellerId,_page:page});
      if(error)throw error;
      if(!Array.isArray(data))throw new Error("Invalid shift response");
      return data as unknown as Shift[];
    },
  });
  const changed=()=>{setClosing(false);onClosingChange(false);request.current=null;void qc.invalidateQueries({queryKey:["staff-shifts-history",userId,sellerId]});onChanged();};
  return <section className="space-y-3 rounded-2xl border border-border bg-card p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-bold"><Clock size={20} className="text-primary"/> Cashier shift</h2><button type="button" className={btn} onClick={onChanged}><RefreshCw size={15} className="mr-1 inline"/>Refresh</button></div>
    {active?<><div className="flex items-center justify-between gap-2"><p className="text-xs text-muted-foreground">Open · {new Date(active.opened_at).toLocaleString("en-GH",{timeZone:"Africa/Accra"})}</p><span className="text-xs font-bold text-primary">{active.sales_count} sales</span></div><Totals shift={active}/><button type="button" className={btn} disabled={busySale} onClick={()=>{setClosing(!closing);onClosingChange(!closing);}}>{closing?"Cancel closing":"Count and close shift"}</button>{busySale&&<p className="text-xs text-muted-foreground">Finish the cart, held sales and pending checkout before closing.</p>}{closing&&<ShiftCloseForm key={active.id} shift={active} disabled={busySale} onDone={changed}/>}</>:<form onSubmit={e=>{e.preventDefault();void open();}} className="space-y-2"><p className="text-sm text-muted-foreground">Count the starting cash before you begin selling.</p><label className="block text-xs font-semibold">Opening cash (GH₵)<input value={opening} disabled={busy||busySale} onChange={e=>setOpening(e.target.value)} inputMode="decimal" className={field} placeholder="0.00" required/></label><button disabled={busy||busySale||!validMoney(opening)} className="min-h-12 w-full rounded-xl bg-primary font-bold text-primary-foreground disabled:opacity-40">{busy?"Opening…":"Open shift"}</button></form>}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    <p className="text-xs text-muted-foreground">Drawer cash = opening cash + recorded cash sales. MoMo and card are recorded tender only. Cash movements and refunds are not included.</p>
    <button type="button" onClick={()=>setHistory(v=>!v)} className="min-h-11 text-sm font-bold text-primary">{history?"Hide shift history":"My shift history"}</button>
    {history&&<div className="space-y-2">{past.isError?<p className="text-sm text-destructive">Shift history unavailable.</p>:past.isPending?<p className="text-sm">Loading…</p>:past.data?.length?past.data.map(s=><ShiftRecord key={s.id} shift={s}/>):<p className="text-sm text-muted-foreground">No shifts on this page.</p>}<div className="flex gap-2"><button type="button" className={btn} disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</button><button type="button" className={btn} disabled={(past.data?.length??0)<20} onClick={()=>setPage(p=>p+1)}>Next</button></div></div>}
  </section>;
}

export function OwnerShiftPanel({userId}:{userId:string}) {
  const [page,setPage]=useState(0);
  const [selected,setSelected]=useState<string|null>(null);
  const [note,setNote]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const lock=useRef(false);
  const q=useQuery({
    queryKey:["owner-staff-shifts",userId,page],
    enabled:!!userId,
    refetchInterval:15000,
    queryFn:async()=>{
      const {data,error}=await supabase.rpc("get_store_pos_shifts",{_page:page});
      if(error)throw error;
      if(!Array.isArray(data))throw new Error("Invalid shift response");
      return data as unknown as Shift[];
    },
  });
  const review=async(id:string)=>{
    if(lock.current||!window.confirm("Acknowledge this closing report? Review cannot change the cash count or variance."))return;
    lock.current=true;setBusy(true);setError("");
    try{
      const {error}=await supabase.rpc("review_staff_pos_shift",{_shift_id:id,_note:note.trim()||undefined});
      if(error)throw error;
      toast.success("Shift reviewed");setSelected(null);setNote("");await q.refetch();
    }catch(e){setError(message(e));}
    finally{lock.current=false;setBusy(false);}
  };
  return <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-bold"><ShieldCheck size={20} className="text-primary"/> Shift & cash reconciliation</h2><button type="button" className={btn} onClick={()=>void q.refetch()}>Refresh</button></div>
    <p className="text-xs text-muted-foreground">Review employee shifts, recorded payment methods and drawer differences. Count the physical drawer before closing a suspended cashier's shift.</p>
    {q.isError?<p className="text-sm text-destructive">Unable to load shifts.</p>:q.isPending?<p className="text-sm">Loading shifts…</p>:!q.data?.length?<p className="text-sm text-muted-foreground">No shifts on this page.</p>:q.data.map(s=><div key={s.id} className="space-y-2"><ShiftRecord shift={s}/>{s.status==="open"||!s.reviewed_at?<button className={btn} type="button" onClick={()=>{setSelected(selected===s.id?null:s.id);setNote("");setError("");}}>{selected===s.id?"Cancel":s.status==="open"?"Close shift as owner":"Review closing report"}</button>:null}
      {selected===s.id&&(s.status==="open"?<ShiftCloseForm shift={s} owner onDone={()=>{setSelected(null);void q.refetch();}}/>:!s.reviewed_at?<div className="space-y-2"><textarea aria-label="Owner review note" className="w-full rounded-xl border border-border bg-background p-2 text-sm" maxLength={500} value={note} onChange={e=>setNote(e.target.value)} placeholder="Review note (optional)"/><button type="button" className={btn+" bg-primary text-primary-foreground"} disabled={busy} onClick={()=>void review(s.id)}>{busy?"Saving…":"Acknowledge report"}</button></div>:null)}</div>)}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex items-center gap-2"><span className="text-xs">Page {page+1}</span><button type="button" className={btn} disabled={page===0} onClick={()=>{setSelected(null);setPage(p=>p-1);}}>Previous</button><button type="button" className={btn} disabled={(q.data?.length??0)<30} onClick={()=>{setSelected(null);setPage(p=>p+1);}}>Next</button></div>
  </section>;
}
