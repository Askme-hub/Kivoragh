import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { GHANA_REGIONS, type RegionalDelivery, validRegionalRate, formatDeliveryDate } from "@/lib/regional-delivery";
import { toast } from "sonner";
type Draft={region:string;delivery_enabled:boolean;delivery_fee:string;delivery_days:string;cod_enabled:boolean};
export function RegionalDeliverySettings({sellerId}:{sellerId:string}){
  const db=supabase as any;
  const qc=useQueryClient();
  const [rows,setRows]=useState<Draft[]>([]);
  const [saving,setSaving]=useState(false);
  const q=useQuery({queryKey:["regional-delivery-owner",sellerId],queryFn:async()=>{
    const {data,error}=await db.from("seller_regional_delivery").select("seller_id,region,delivery_enabled,delivery_fee,delivery_days,cod_enabled").eq("seller_id",sellerId);
    if(error)throw error;return data as RegionalDelivery[];
  }});
  useEffect(()=>{if(q.data)setRows(GHANA_REGIONS.map(region=>{const r=q.data.find(v=>v.region===region);return {region,delivery_enabled:r?.delivery_enabled??false,delivery_fee:String(r?.delivery_fee??0),delivery_days:String(r?.delivery_days??1),cod_enabled:r?.cod_enabled??false};}));},[q.data]);
  const patch=(region:string,p:Partial<Draft>)=>setRows(old=>old.map(r=>r.region===region?{...r,...p}:r));
  const save=async()=>{
    if(saving||rows.length!==16)return;
    const payload=rows.map(r=>({seller_id:sellerId,region:r.region,delivery_enabled:r.delivery_enabled,delivery_fee:Number(r.delivery_fee),delivery_days:Number(r.delivery_days),cod_enabled:r.delivery_enabled&&r.cod_enabled,updated_at:new Date().toISOString()}));
    if(rows.some(r=>!r.delivery_fee.trim()||!r.delivery_days.trim())||payload.some(r=>!validRegionalRate(r))){toast.error("Enter valid prices and delivery days (1–60).");return;}
    setSaving(true);
    try{const {data:auth,error:authError}=await supabase.auth.getUser();if(authError||auth.user?.id!==sellerId)throw Error("Sign in again");
    const {data,error}=await db.from("seller_regional_delivery").upsert(payload,{onConflict:"seller_id,region"}).select("region");
    if(error||data?.length!==16)throw Error(error?.message??"Save not confirmed");
    await qc.invalidateQueries({queryKey:["regional-delivery-owner",sellerId]});
    await qc.invalidateQueries({queryKey:["seller-delivery"]});
    toast.success("Regional delivery settings saved");
    }catch(e){toast.error(e instanceof Error?e.message:"Could not save rates");}finally{setSaving(false);}
  };
  if(q.isPending)return <p className="p-3 text-sm">Loading regional delivery settings…</p>;
  if(q.isError)return <button type="button" onClick={()=>void q.refetch()} className="text-primary">Retry regional delivery settings</button>;
  return <section className="space-y-4 rounded-xl border border-border bg-card p-4">
    <div><h2 className="text-lg font-bold">Regional delivery prices</h2><p className="mt-1 text-sm text-muted-foreground">Set your fee and delivery duration for each region. Dates use Ghana calendar days. COD preferences remain subject to platform approval. Rates will apply after checkout integration is released.</p></div>
    <div className="grid gap-3 md:grid-cols-2">{rows.map(r=><div key={r.region} className="space-y-3 rounded-lg border border-border p-3">
      <label className="flex items-center justify-between gap-2 font-semibold">{r.region}<input type="checkbox" checked={r.delivery_enabled} disabled={saving} onChange={e=>patch(r.region,{delivery_enabled:e.target.checked,...(!e.target.checked?{cod_enabled:false}:{})})}/></label>
      {r.delivery_enabled&&<><div className="grid grid-cols-2 gap-2"><label className="text-sm">Fee (GH₵)<input type="number" min="0" max="10000" step="0.01" value={r.delivery_fee} disabled={saving} onChange={e=>patch(r.region,{delivery_fee:e.target.value})} className="mt-1 min-h-11 w-full rounded border border-border bg-background px-2"/></label><label className="text-sm">Calendar days<input type="number" min="1" max="60" step="1" value={r.delivery_days} disabled={saving} onChange={e=>patch(r.region,{delivery_days:e.target.value})} className="mt-1 min-h-11 w-full rounded border border-border bg-background px-2"/></label></div>
      {Number.isInteger(Number(r.delivery_days))&&Number(r.delivery_days)>=1&&Number(r.delivery_days)<=60&&<p className="text-sm text-muted-foreground">Estimated date: {formatDeliveryDate(Number(r.delivery_days))}</p>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={r.cod_enabled} disabled={saving} onChange={e=>patch(r.region,{cod_enabled:e.target.checked})}/> Accept COD in this region</label></>}
    </div>)}</div>
    <button type="button" onClick={()=>void save()} disabled={saving||rows.length!==16} className="min-h-12 w-full rounded-lg bg-primary font-semibold text-primary-foreground disabled:opacity-50">{saving?"Saving…":"Save regional rates"}</button>
  </section>;
}
