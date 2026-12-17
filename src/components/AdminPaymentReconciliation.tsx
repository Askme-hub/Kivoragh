import {useState} from "react";
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {getAdminPaymentReviews,recordAdminPaymentEvidence,verifyAdminOrdinaryPayment} from "@/lib/admin-payment-review.functions";
import {ordinaryMoolreReference,type PaymentReview,type ReviewEventKind} from "@/lib/ordinary-payment-review-model";

const money=(n:number)=>"GH₵ "+Number(n).toFixed(2);
const kindLabels:Record<ReviewEventKind,string>={provider_failed:"Provider confirmed failed",provider_paid:"Verified collection — refund review",provider_unresolved:"Unresolved provider status",support_evidence:"Provider evidence recorded",provider_support_closed:"Owner-approved noncollection closure"};
const control="rounded-md border bg-background px-3 py-2 text-sm";
function ReviewCard({order}:{order:PaymentReview}){
  const qc=useQueryClient(),verify=useServerFn(verifyAdminOrdinaryPayment),save=useServerFn(recordAdminPaymentEvidence);
  const [evidence,setEvidence]=useState(""),[note,setNote]=useState("");
  const [message,setMessage]=useState("");
  const refresh=()=>qc.invalidateQueries({queryKey:["admin-payment-reviews"]});
  const onError=(e:unknown)=>{setMessage(e instanceof Error?e.message:"Could not complete the review.");void refresh();};
  const check=useMutation({mutationFn:()=>verify({data:{orderId:order.order_id}}),onSuccess:r=>{setMessage(r.message);void refresh();},onError});
  const record=useMutation({mutationFn:()=>save({data:{orderId:order.order_id,evidenceReference:evidence,note}}),onSuccess:r=>{setMessage(r.message);setEvidence("");setNote("");void refresh();},onError});
  const busy=check.isPending||record.isPending;
  const moolre=ordinaryMoolreReference(order.order_id,order.reference);
  return <article className="space-y-3 rounded-xl border bg-card p-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h3 className="font-semibold">{order.order_number}</h3><p className="text-xs text-muted-foreground">{new Date(order.created_at).toLocaleDateString("en-GH")} · Cancelled order</p></div>
      <div className="text-right"><p className="font-bold">{money(order.amount)}</p><p className="text-xs font-medium">{order.support_closed?"Owner closed — original status retained":order.payment_status==="paid"?"Paid — refund review":order.payment_status==="failed"?"Failed":"Pending review"}</p></div>
    </div>
    <div className="rounded-md bg-muted/50 p-2 text-xs"><span className="text-muted-foreground">Original reference</span><p className="select-text break-all font-mono">{order.reference}</p></div>
    {moolre?<button type="button" disabled={busy} onClick={()=>{setMessage("");check.mutate();}} className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">{check.isPending?"Checking…":"Verify with Moolre"}</button>:<p className="text-sm text-muted-foreground">Legacy reference — check the original provider manually.</p>}
    <details>
      <summary className="cursor-pointer text-sm font-semibold">Record provider support evidence</summary>
      <form className="mt-3 space-y-2" onSubmit={e=>{e.preventDefault();if(!busy){setMessage("");record.mutate();}}}>
        <label className="block space-y-1 text-sm"><span>Provider case or evidence reference</span><input required minLength={3} maxLength={240} value={evidence} onChange={e=>setEvidence(e.target.value)} className={control+" w-full"} placeholder="Provider ticket number"/></label>
        <label className="block space-y-1 text-sm"><span>Evidence notes</span><textarea required minLength={3} maxLength={1000} rows={3} value={note} onChange={e=>setNote(e.target.value)} className={control+" w-full"} placeholder="Provider findings for the original reference and amount. Do not include passwords, PINs or API keys."/></label>
        <p className="text-xs text-muted-foreground">Saving evidence does not close the payment. Only definitive provider confirmation can be reviewed for owner closure.</p>
        <button type="submit" disabled={busy||evidence.trim().length<3||note.trim().length<3} className="rounded-md border px-4 py-2 text-sm font-semibold disabled:opacity-50">{record.isPending?"Saving…":"Save evidence"}</button>
      </form>
    </details>
    {message&&<p role="status" className="rounded-md bg-muted/50 p-2 text-sm">{message}</p>}
    {order.events.length>0&&<details>
      <summary className="cursor-pointer text-sm font-semibold">Review history ({order.events.length})</summary>
      <ul className="mt-2 space-y-3 border-l pl-3 text-sm">{order.events.map(e=><li key={e.id}>
        <p className="font-medium">{kindLabels[e.kind]}</p>
        <p className="text-xs text-muted-foreground">{new Date(e.created_at).toLocaleString("en-GH")}</p>
        {e.evidence_reference&&<p className="break-words">Evidence: {e.evidence_reference}</p>}
        <p className="break-words">{e.note}</p>
        {e.kind==="support_evidence"&&<p className="select-text break-all text-xs text-muted-foreground">Owner review ID: {e.id}</p>}
      </li>)}</ul>
    </details>}
  </article>;
}
export function AdminPaymentReconciliation(){
  const [open,setOpen]=useState(false),[search,setSearch]=useState(""),[orderNumber,setOrderNumber]=useState("");
  const fetchReviews=useServerFn(getAdminPaymentReviews);
  const {data,isLoading,error,refetch,isFetching}=useQuery({queryKey:["admin-payment-reviews",orderNumber],queryFn:()=>fetchReviews({data:{orderNumber}}),enabled:open,retry:false});
  const rows=data?.ok?data.reviews:[];
  const diagnostic=data&&!data.ok?data:null;
  return <section className="dashboard-panel space-y-4 rounded-2xl border bg-card p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 className="font-display font-semibold">Cancelled payment reconciliation</h2><p className="text-sm text-muted-foreground">Review original online payments without requesting new collections.</p></div>
      <button type="button" onClick={()=>setOpen(v=>!v)} className="rounded-md border px-3 py-2 text-sm font-semibold">{open?"Hide reviews":"Review payments"}</button>
    </div>
    {open&&<>
      <p className="text-sm text-muted-foreground">Only ordinary cancelled online orders are included. Pending or unrecognized results are never marked as failed. Late verified collections require refund review.</p>
      <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();setOrderNumber(search.trim());if(search.trim()===orderNumber)void refetch();}}>
        <input className={control+" min-w-0 flex-1"} aria-label="Search by exact order number" placeholder="Search by order number" value={search} maxLength={60} onChange={e=>setSearch(e.target.value)}/>
        <button type="submit" className="rounded-md border px-3 py-2 text-sm">Search</button>
        <button type="button" disabled={isFetching} onClick={()=>void refetch()} className="rounded-md border px-3 py-2 text-sm disabled:opacity-50">Refresh</button>
      </form>
      {isLoading?<p className="text-sm text-muted-foreground">Loading reviews…</p>:error?<p role="alert" className="text-sm text-destructive">Unable to reach the payment review service (REVIEW_REQUEST). Refresh the published dashboard or sign in again.</p>:diagnostic?<p role="alert" className="text-sm text-destructive">{diagnostic.message} ({diagnostic.code})</p>:rows.length?<div className="grid gap-3 lg:grid-cols-2">{rows.map(o=><ReviewCard key={o.order_id} order={o}/>)}</div>:<p className="text-sm text-muted-foreground">No matching cancelled payments to review.</p>}
      {rows.length===50&&<p className="text-xs text-muted-foreground">Showing 50 latest records. Search an exact order number for older records.</p>}
    </>}
  </section>;
}
