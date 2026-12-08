import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Clock3, Wallet, CheckCircle2, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PickupStationWithdrawals } from "./PickupStationWithdrawals";
import { pickupDb, pickupError, feeText } from "./ApprovedStationTools";

type Earning={order_id:string;barcode:string;amount:number;earned_at:string;eligible_at:string;released_at:string|null;status:"no_fee"|"released"|"disputed"|"eligible"|"held";can_release:boolean};
type Workspace={release_enabled:boolean;total_earned:number;held_balance:number;released_balance:number;count:number;earnings:Earning[];withdrawals_enabled:boolean};
const labels={no_fee:"No fee",released:"Released",disputed:"Dispute hold",eligible:"Ready for review",held:"Held"};
export function PickupStationWallet({stationId,userId,admin=false}:{stationId:string;userId:string;admin?:boolean}){
  const [page,setPage]=useState(0);const [busy,setBusy]=useState("");const [error,setError]=useState("");const [notice,setNotice]=useState("");
  const lock=useRef(false);
  const q=useQuery({queryKey:["pickup-station-wallet",userId,stationId,admin,page],queryFn:async()=>{
    const r=await pickupDb.rpc("pickup_station_wallet_workspace",{_station_id:stationId,_offset:page*25});
    if(r.error)throw r.error;
    if(!Array.isArray(r.data?.earnings)||typeof r.data.release_enabled!=="boolean")throw Error("Invalid wallet response");
    return r.data as Workspace;
  },refetchInterval:20000,refetchOnWindowFocus:"always",retry:false});
  async function release(row:Earning){
    if(!admin||!q.isSuccess||!q.data.release_enabled||!row.can_release||lock.current)return;
    if(!window.confirm("Release "+feeText(row.amount)+" to the station's internal balance? This does not send a payout."))return;
    lock.current=true;setBusy(row.order_id);setError("");setNotice("");
    try{const r=await pickupDb.rpc("pickup_admin_release_station_earning",{_order_id:row.order_id});if(r.error)throw r.error;
      if(r.data!=="released"&&r.data!=="already_released")throw Error("Release not confirmed");
      setNotice("Internal release recorded. No external payout made.");await q.refetch();
    }catch(e){setError(pickupError(e));}finally{setBusy("");lock.current=false;}
  }
  return <section className="min-w-0 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-display text-lg font-bold">Station earnings</h3><p className="text-xs text-muted-foreground">Agreed handling fees from verified collections.</p></div><Button type="button" variant="outline" size="icon" aria-label="Refresh earnings" onClick={()=>void q.refetch()}><RefreshCw size={16} className={q.isFetching?"animate-spin":""}/></Button></div>
    {q.isPending?<div className="h-40 animate-pulse rounded-2xl bg-muted" role="status" aria-label="Loading station earnings"/>:q.isError?<div role="alert" className="rounded-xl border border-border p-4 text-sm">Could not load station earnings. <Button type="button" variant="outline" onClick={()=>void q.refetch()}>Retry</Button></div>:<>
      <div className="grid min-w-0 gap-2 sm:grid-cols-3">
        {[{label:"Lifetime released fees",value:q.data.released_balance,Icon:Wallet},{label:"Held earnings",value:q.data.held_balance,Icon:Clock3},{label:"Lifetime fees earned",value:q.data.total_earned,Icon:CheckCircle2}].map(({label,value,Icon},i)=><div key={label} className={i===0?"min-w-0 rounded-2xl bg-[#123f2c] p-4 text-white":"min-w-0 rounded-2xl border border-border bg-card p-4"}><Icon size={20}/><p className="mt-3 break-words text-xl font-bold tabular-nums">{feeText(value)}</p><p className="mt-1 text-xs">{label}</p></div>)}
      </div>
      <p className="flex items-start gap-2 rounded-xl bg-muted/60 p-3 text-xs text-muted-foreground"><ShieldCheck size={16} className="shrink-0"/> Fees are held for at least 48 hours after verified collection. Unresolved disputes block release. Admin approval is required. Released fees are not a completed payout. See the withdrawal balances below.</p>
      {!q.data.release_enabled&&<p className="text-xs font-semibold text-muted-foreground">Internal earnings release is currently disabled.</p>}
      <div className="space-y-2">{q.data.earnings.length===0?<div className="rounded-xl border border-border p-5 text-center text-sm text-muted-foreground">No completed collection earnings yet.</div>:q.data.earnings.map(row=><article key={row.order_id} className="min-w-0 space-y-2 rounded-xl border border-border bg-card p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-bold">{feeText(row.amount)}</p><span className="rounded-lg bg-muted px-2 py-1 text-xs font-semibold">{labels[row.status]??"Review"}</span></div><p className="break-all text-xs text-muted-foreground">{row.barcode}</p><p className="text-xs text-muted-foreground">Collected {new Date(row.earned_at).toLocaleString("en-GH")}</p><p className="text-xs text-muted-foreground">{row.released_at?"Released "+new Date(row.released_at).toLocaleString("en-GH"):"Earliest release "+new Date(row.eligible_at).toLocaleString("en-GH")}</p>{admin&&row.can_release&&<Button type="button" disabled={!!busy||q.isFetching} onClick={()=>void release(row)}>{busy===row.order_id?"Releasing…":"Approve internal release"}</Button>}</article>)}</div>
      <div className="flex items-center justify-between gap-2"><Button type="button" variant="outline" disabled={page===0||!!busy} onClick={()=>setPage(v=>v-1)}>Previous</Button><span className="text-xs">Page {page+1}</span><Button type="button" variant="outline" disabled={(page+1)*25>=q.data.count||page*25>=10000||!!busy} onClick={()=>setPage(v=>v+1)}>Next</Button></div>
      {notice&&<p role="status" className="text-sm text-success">{notice}</p>}{error&&<p role="alert" className="break-words text-sm text-destructive">{error}</p>}
    </>}
    {q.isSuccess&&<PickupStationWithdrawals key={userId+":"+stationId+":"+admin} stationId={stationId} userId={userId} admin={admin}/>}
  </section>;
}
