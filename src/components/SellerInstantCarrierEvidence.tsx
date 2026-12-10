import {useState,useRef} from "react";
import {useQuery} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
type Order={order_id:string;order_number:string;station_name:string;transport_fee:number;carrier_name:string|null;carrier_reference:string|null;can_record:boolean};
function Evidence({order,refresh}:{order:Order;refresh:()=>Promise<unknown>}){
 const [name,setName]=useState(""),[ref,setRef]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const lock=useRef(false);
 async function save(){
 if(lock.current||!order.can_record||name.trim().length<2||!ref.trim()||name.trim().length>100||ref.trim().length>100)return;
 if(!confirm("Record this actual carrier booking? The information cannot be edited after saving. It does not authorize reimbursement."))return;
 lock.current=true;setBusy(true);setMessage("");
 try{const r=await(supabase as any).rpc("pickup_record_instant_carrier",{_order_id:order.order_id,_carrier_name:name.trim(),_carrier_reference:ref.trim()});if(r.error||!["recorded","already_recorded"].includes(r.data))throw Error("Not confirmed");setMessage("Carrier details recorded.");await refresh();}
 catch{setMessage("Unable to confirm the save. Refresh the order before retrying. Contact support if a correction is required.");}
 finally{lock.current=false;setBusy(false);}
 }
 return <article className="space-y-2 rounded-xl border border-border p-3"><p className="font-bold">{order.order_number} · {order.station_name}</p><p className="text-xs">Agreed transportation charge: GH₵ {Number(order.transport_fee).toFixed(2)}</p>{order.can_record?<><label className="block text-xs">Actual carrier name<Input value={name} onChange={e=>setName(e.target.value)} disabled={busy} maxLength={100} placeholder="Transport company"/></label><label className="block text-xs">Actual booking reference<Input value={ref} onChange={e=>setRef(e.target.value)} disabled={busy} maxLength={100} placeholder="Verified booking reference"/></label><Button type="button" disabled={busy||name.trim().length<2||!ref.trim()} onClick={save}>{busy?"Saving…":"Record carrier details"}</Button></>:<><p className="text-xs break-words">{order.carrier_name} · {order.carrier_reference}</p><p className="text-xs text-muted-foreground">Recorded; reimbursement remains subject to receipt, collection and approval.</p></>}{message&&<p role="status" className="text-xs">{message}</p>}</article>;
}
export function SellerInstantCarrierEvidence({userId}:{userId:string}){
 const [page,setPage]=useState(0);
 const q=useQuery({queryKey:["seller-instant-carrier",userId,page],retry:false,refetchInterval:30000,queryFn:async()=>{const r=await(supabase as any).rpc("pickup_instant_carrier_workspace",{_offset:page*25});if(r.error||!Array.isArray(r.data?.orders))throw Error("Unavailable");return r.data.orders as Order[];}});
 return <section className="space-y-3 rounded-xl border border-border bg-card p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">Instant order carrier evidence</h2><Button type="button" variant="outline" size="sm" disabled={q.isFetching} onClick={()=>q.refetch()}>Refresh</Button></div><p className="text-xs text-muted-foreground">After confirmed payment, book transport and record the actual carrier reference. Do not enter a quotation ID or fabricated booking. This is not a payout request.</p>{q.isPending?<p className="text-sm">Loading paid orders…</p>:q.isError?<p className="text-sm">Carrier evidence unavailable. Check the database migration or retry.</p>:<>{q.data.map(o=><Evidence key={o.order_id+":"+String(o.can_record)} order={o} refresh={()=>q.refetch()}/>)}{!q.data.length&&<p className="text-sm text-muted-foreground">No paid instant orders on this page.</p>}<div className="flex justify-between"><Button type="button" variant="outline" disabled={page===0||q.isFetching} onClick={()=>setPage(p=>p-1)}>Previous</Button><Button type="button" variant="outline" disabled={q.data.length<25||q.isFetching||page>=400} onClick={()=>setPage(p=>p+1)}>Next</Button></div></>}</section>;
}
