import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Download, RefreshCw, Receipt } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatGHC } from "@/lib/store";

type Totals = { transactions:number; revenue:number; units_sold:number; cash_sales:number; momo_sales:number; card_sales:number; average_sale:number; unassigned_shift_sales:number; closed_shifts:number; reviewed_shifts:number; shortage_shifts:number; excess_shifts:number; cash_shortage:number; cash_excess:number };
type Employee = Totals & { membership_id:string; employee_name:string; membership_status:string };
type Report = { from:string; to:string; summary:Totals & {employees:number}; employees:Employee[]; top_products:{product_id:string;product_name:string;units_sold:number;gross_sales:number}[] };
type Sale = { id:string; receipt_number:string; staff_membership_id:string; staff_shift_id:string|null; cashier_name:string|null; total:number; payment_method:string; items:{product_id:string;name:string;qty:number;price:number}[]; created_at:string };
type Member = { id:string; employee_name:string; employee_user_id:string|null; status:string };
const button="min-h-11 rounded-xl border border-border px-3 text-sm font-semibold disabled:opacity-40";
const field="min-h-12 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-base";
const money=(v:number)=>formatGHC(Number(v));
const count=(v:number)=>Number(v).toLocaleString("en-GH");
const ghDate=(d:Date)=>new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Accra",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d).reduce((a,p)=>({...a,[p.type]:p.value}),{} as Record<string,string>);
function dateOffset(days:number){const d=new Date(Date.now()+days*86400000);const p=ghDate(d);return p.year+"-"+p.month+"-"+p.day;}
const validRange=(a:string,b:string)=>/^\d{4}-\d{2}-\d{2}$/.test(a)&&/^\d{4}-\d{2}-\d{2}$/.test(b)&&a<=b&&(Date.parse(b)-Date.parse(a))/86400000<=365;
const payment:Record<string,string>={cash:"Cash",momo:"MoMo",card:"Card"};
const csvCell=(value:unknown)=>{
  let s=String(value??"");
  // Escape spreadsheet formula injection in employee names and product labels.
  if(typeof value==="string"&&/^[\s\u0000-\u001f]*[=+\-@]/.test(s))s="'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
};
function exportCsv(filename:string,rows:unknown[][]){
  const csv="\ufeff"+rows.map(row=>row.map(csvCell).join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
  const a=document.createElement("a");a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function StaffPerformance({userId,members}:{userId:string;members:Member[]}) {
  const [from,setFrom]=useState(()=>dateOffset(-6));
  const [to,setTo]=useState(()=>dateOffset(0));
  const [employee,setEmployee]=useState("");
  const [applied,setApplied]=useState(()=>({from:dateOffset(-6),to:dateOffset(0),employee:""}));
  const [page,setPage]=useState(0);
  const [showSales,setShowSales]=useState(false);
  const [expanded,setExpanded]=useState<string|null>(null);
  const [known,setKnown]=useState<Employee[]>([]);
  const [exporting,setExporting]=useState(false);
  const [exportError,setExportError]=useState("");
  const args={_from:applied.from,_to:applied.to,_membership_id:applied.employee||undefined};
  const report=useQuery({
    queryKey:["staff-performance",userId,applied.from,applied.to,applied.employee],
    enabled:!!userId,
    staleTime:15000,
    retry:false,
    queryFn:async()=>{
      const {data,error}=await supabase.rpc("get_store_staff_performance",args);
      if(error)throw error;
      const r=data as unknown as Report;
      if(!r?.summary||!Array.isArray(r.employees)||!Array.isArray(r.top_products))throw new Error("Invalid report response");
      return r;
    },
  });
  const sales=useQuery({
    queryKey:["staff-sales-report",userId,applied.from,applied.to,applied.employee,page],
    enabled:!!userId&&showSales,
    retry:false,
    queryFn:async()=>{
      const {data,error}=await supabase.rpc("get_store_staff_sales_report",{...args,_page:page});
      if(error)throw error;
      if(!Array.isArray(data))throw new Error("Invalid transaction response");
      return data as unknown as Sale[];
    },
  });
  const result=report.isError?undefined:report.data;
  const summary=result?.summary;
  const options=new Map<string,string>();
  members.filter(m=>m.employee_user_id).forEach(m=>options.set(m.id,m.employee_name+" · "+m.status));
  [...known,...(result?.employees??[])].forEach(m=>{if(!options.has(m.membership_id))options.set(m.membership_id,m.employee_name+" · "+m.membership_status);});
  const apply=(a:string,b:string,e:string)=>{
    if(!validRange(a,b))return;
    if(result)setKnown(old=>Array.from(new Map([...old,...result.employees].map(m=>[m.membership_id,m])).values()));
    setApplied({from:a,to:b,employee:e});setPage(0);setExpanded(null);setExportError("");
  };
  const preset=(days:number,offset=0)=>{
    const a=dateOffset(-days+1+offset),b=dateOffset(offset);
    setFrom(a);setTo(b);apply(a,b,employee);
  };
  const exportSummary=()=>{
    if(!result)return;
    exportCsv("kivora-staff-performance-"+applied.from+"-"+applied.to+".csv",[
      ["From",applied.from,"To",applied.to,"Timezone","Africa/Accra","Currency","GHS"],
      ["Employee","Membership ID","Status","Recorded sales GHS","Transactions","Units sold","Average sale GHS","Cash GHS","MoMo GHS","Card GHS","Unassigned sales","Closed shifts","Reviewed shifts","Shortage shifts","Excess shifts","Shortage GHS","Excess GHS"],
      ...result.employees.map(m=>[m.employee_name,m.membership_id,m.membership_status,m.revenue,m.transactions,m.units_sold,m.average_sale,m.cash_sales,m.momo_sales,m.card_sales,m.unassigned_shift_sales,m.closed_shifts,m.reviewed_shifts,m.shortage_shifts,m.excess_shifts,m.cash_shortage,m.cash_excess]),
      ["TOTAL","","",summary!.revenue,summary!.transactions,summary!.units_sold,summary!.average_sale,summary!.cash_sales,summary!.momo_sales,summary!.card_sales,summary!.unassigned_shift_sales,summary!.closed_shifts,summary!.reviewed_shifts,summary!.shortage_shifts,summary!.excess_shifts,summary!.cash_shortage,summary!.cash_excess],
    ]);
  };
  const exportTransactions=async()=>{
    if(exporting||!result)return;
    const expected=Number(result.summary.transactions);
    if(expected>5000){setExportError("Select a shorter reporting period or one employee to export up to 5,000 transactions.");return;}
    setExporting(true);setExportError("");
    try{
      const all:Sale[]=[];const ids=new Set<string>();
      for(let p=0;p<=100;p++){
        const {data,error}=await supabase.rpc("get_store_staff_sales_report",{...args,_page:p});
        if(error)throw error;
        if(!Array.isArray(data))throw new Error("Invalid transaction response");
        const batch=data as unknown as Sale[];
        for(const s of batch){if(ids.has(s.id))throw new Error("Sales changed during export. Refresh and retry.");ids.add(s.id);all.push(s);}
        if(all.length>5000)throw new Error("Export exceeds 5,000 transactions. Narrow the date range.");
        if(batch.length<50)break;
      }
      if(all.length!==expected)throw new Error("Sales changed since the report was loaded. Refresh and retry.");
      exportCsv("kivora-staff-sales-"+applied.from+"-"+applied.to+".csv",[
        ["Receipt","Employee","Membership ID","Shift ID","Recorded date UTC","Payment method","Total GHS","Units sold","Items"],
        ...all.map(s=>[s.receipt_number,s.cashier_name,s.staff_membership_id,s.staff_shift_id??"",s.created_at,s.payment_method,s.total,(s.items??[]).reduce((n,i)=>n+Number(i.qty),0),(s.items??[]).map(i=>i.name+" × "+i.qty).join("; ")]),
      ]);
    }catch(e){setExportError(typeof e==="object"&&e!==null&&"message" in e?String(e.message):"Could not export transactions");}
    finally{setExporting(false);}
  };
  const dirty=from!==applied.from||to!==applied.to||employee!==applied.employee;
  return <section className="space-y-4 rounded-2xl border border-border bg-card p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-bold"><BarChart3 size={21} className="text-primary"/> Staff performance</h2><button type="button" className={button} disabled={report.isFetching||exporting} onClick={()=>{void report.refetch();if(showSales)void sales.refetch();}}><RefreshCw size={15} className="mr-1 inline"/>Refresh</button></div>
    <div className="flex flex-wrap gap-2">{[[1,0,"Today"],[1,-1,"Yesterday"],[7,0,"7 days"],[30,0,"30 days"]].map(([days,offset,label])=><button type="button" key={String(label)} disabled={exporting} className={button} onClick={()=>preset(Number(days),Number(offset))}>{label}</button>)}</div>
    <form onSubmit={e=>{e.preventDefault();apply(from,to,employee);}} className="grid gap-2 sm:grid-cols-2">
      <label className="text-xs font-semibold">From<input type="date" className={field} value={from} onChange={e=>setFrom(e.target.value)} disabled={exporting} required/></label>
      <label className="text-xs font-semibold">To<input type="date" className={field} value={to} onChange={e=>setTo(e.target.value)} disabled={exporting} required/></label>
      <label className="text-xs font-semibold">Employee<select className={field} value={employee} onChange={e=>setEmployee(e.target.value)} disabled={exporting}><option value="">All employees</option>{Array.from(options).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
      <button disabled={!validRange(from,to)||exporting} className="self-end min-h-12 rounded-xl bg-primary font-bold text-primary-foreground disabled:opacity-40">Apply filters</button>
    </form>
    {!validRange(from,to)&&<p role="alert" className="text-xs text-destructive">Select valid dates spanning no more than 366 days.</p>}
    <p className="text-xs text-muted-foreground">Showing {applied.from} to {applied.to} · Ghana time · {applied.employee?options.get(applied.employee)??"Selected employee":"All employees"}.{dirty?" Apply filters to update the report.":""}</p>
    {report.isError?<p role="alert" className="text-sm text-destructive">Report unavailable. Refresh to retry.</p>:report.isPending?<p className="text-sm">Loading performance…</p>:summary&&result&&<>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[["Recorded sales",money(summary.revenue)],["Transactions",count(summary.transactions)],["Units sold",count(summary.units_sold)],["Average sale",money(summary.average_sale)]].map(([label,value])=><div key={label} className="rounded-xl border border-border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 break-words font-bold">{value}</p></div>)}</div>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-border p-3 space-y-2"><h3 className="text-sm font-bold">Recorded payment methods</h3>{([["Cash",summary.cash_sales],["MoMo",summary.momo_sales],["Card",summary.card_sales]] as [string,number][]).map(([label,value])=><div key={label} className="space-y-1"><div className="flex justify-between gap-2 text-sm"><span>{label}</span><b>{money(value)}</b></div><div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{width:Math.min(100,Math.max(0,summary.revenue?100*Number(value)/Number(summary.revenue):0))+"%"}}/></div></div>)}</div>
        <div className="rounded-xl border border-border p-3 space-y-2"><h3 className="text-sm font-bold">Closed shift reconciliation</h3><div className="grid grid-cols-2 gap-2"><div className="rounded-lg bg-muted/50 p-2"><p className="text-xs">Cash shortages</p><p className="font-bold text-destructive">{money(summary.cash_shortage)}</p><p className="text-xs">{summary.shortage_shifts} shifts</p></div><div className="rounded-lg bg-muted/50 p-2"><p className="text-xs">Cash excesses</p><p className="font-bold">{money(summary.cash_excess)}</p><p className="text-xs">{summary.excess_shifts} shifts</p></div></div><p className="text-xs text-muted-foreground">{summary.reviewed_shifts} of {summary.closed_shifts} closed shifts reviewed. {summary.unassigned_shift_sales} sales without shift attribution.</p></div>
      </div>
      <h3 className="font-bold text-sm">Employee performance</h3>
      {!result.employees.length?<p className="text-sm text-muted-foreground">No matching employees or historical records.</p>:result.employees.map(m=><article key={m.membership_id} className="rounded-xl border border-border p-3 space-y-2"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-bold break-words">{m.employee_name}</p><p className="text-xs capitalize text-muted-foreground">{m.membership_status}</p></div><p className="font-bold text-primary">{money(m.revenue)}</p></div><div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{width:Math.min(100,Math.max(0,summary.revenue?100*Number(m.revenue)/Number(summary.revenue):0))+"%"}}/></div><div className="grid grid-cols-2 gap-2 text-xs"><span>{count(m.transactions)} transactions</span><span>{count(m.units_sold)} units</span><span>Shortages: {money(m.cash_shortage)}</span><span>Excesses: {money(m.cash_excess)}</span></div><button type="button" className="min-h-11 text-sm font-semibold text-primary" disabled={exporting} onClick={()=>{setEmployee(m.membership_id);setFrom(applied.from);setTo(applied.to);apply(applied.from,applied.to,m.membership_id);}}>View employee report</button></article>)}
      <h3 className="font-bold text-sm">Top 10 products by units sold</h3>
      {!result.top_products.length?<p className="text-sm text-muted-foreground">No products sold in this period.</p>:<div className="divide-y divide-border rounded-xl border border-border px-3">{result.top_products.map(p=><div key={p.product_id} className="flex items-center justify-between gap-2 py-3 text-sm"><div className="min-w-0"><p className="break-words font-semibold">{p.product_name}</p><p className="text-xs text-muted-foreground">{count(p.units_sold)} units</p></div><b className="shrink-0">{money(p.gross_sales)}</b></div>)}</div>}
      <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={exporting||report.isFetching} onClick={exportSummary}><Download size={16} className="mr-1 inline"/>Export summary CSV</button><button type="button" className={button} disabled={exporting||report.isFetching} onClick={()=>void exportTransactions()}><Download size={16} className="mr-1 inline"/>{exporting?"Exporting…":"Export transactions CSV"}</button></div>
      {exportError&&<p role="alert" className="text-sm text-destructive">{exportError}</p>}
      <p className="text-xs text-muted-foreground">Sales are recorded POS transactions, not verified provider settlements. Shift differences use the shift closing date; sales use transaction date. Owner sales are excluded.</p>
    </>}
    <button type="button" className={button+" w-full"} onClick={()=>setShowSales(v=>!v)}><Receipt size={16} className="mr-1 inline"/>{showSales?"Hide transactions":"View transaction history"}</button>
    {showSales&&<div className="space-y-2">{sales.isError?<p role="alert" className="text-sm text-destructive">Transactions unavailable.</p>:sales.isPending?<p className="text-sm">Loading transactions…</p>:!sales.data?.length?<p className="text-sm text-muted-foreground">No transactions on this page.</p>:sales.data.map(s=><article key={s.id} className="rounded-xl border border-border p-3"><button type="button" className="flex w-full flex-wrap items-start justify-between gap-2 text-left" onClick={()=>setExpanded(expanded===s.id?null:s.id)} aria-expanded={expanded===s.id}><div className="min-w-0"><p className="font-semibold break-all">{s.receipt_number}</p><p className="text-xs text-muted-foreground">{s.cashier_name??"Former employee"} · {payment[s.payment_method]??s.payment_method}</p><p className="text-xs text-muted-foreground">{new Date(s.created_at).toLocaleString("en-GH",{timeZone:"Africa/Accra"})}{!s.staff_shift_id?" · Unassigned shift":""}</p></div><b>{money(s.total)}</b></button>{expanded===s.id&&<div className="mt-2 space-y-1 border-t border-border pt-2">{(s.items??[]).map((i,n)=><div key={n} className="flex justify-between gap-2 text-xs"><span>{i.name} × {i.qty}</span><span>{money(Number(i.price)*Number(i.qty))}</span></div>)}</div>}</article>)}<div className="flex items-center justify-between gap-2"><button type="button" className={button} disabled={page===0||sales.isFetching} onClick={()=>{setPage(p=>p-1);setExpanded(null);}}>Previous</button><span className="text-xs">Page {page+1}</span><button type="button" className={button} disabled={(sales.data?.length??0)<50||sales.isFetching} onClick={()=>{setPage(p=>p+1);setExpanded(null);}}>Next</button></div></div>}
  </section>;
}
