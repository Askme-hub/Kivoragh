import { useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChefHat, Plus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { formatGHC } from "@/lib/store";

type Group={id:string;name:string;min_choices:number;max_choices:number;sort_order:number;is_active:boolean};
type Choice={id:string;group_id:string;name:string;price_adjustment:number;sort_order:number;is_active:boolean};
const db=supabase as any;
const field="min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm";
const btn="min-h-11 rounded-lg border border-border px-3 text-sm font-semibold disabled:opacity-50";

export function MealOptionsEditor({productId,userId}:{productId:string;userId:string}){
  const query=useQuery({queryKey:["seller-meal-options",userId,productId],queryFn:async()=>{
    const {data,error}=await db.from("food_option_groups").select("id,name,min_choices,max_choices,sort_order,is_active").eq("product_id",productId).order("sort_order").order("id");
    if(error)throw error;
    const groups=(data??[]) as Group[];
    if(!groups.length)return {groups,choices:[] as Choice[]};
    const result=await db.from("food_option_choices").select("id,group_id,name,price_adjustment,sort_order,is_active").in("group_id",groups.map(g=>g.id)).order("sort_order").order("id");
    if(result.error)throw result.error;
    return {groups,choices:(result.data??[]) as Choice[]};
  }});
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const run=async(action:()=>Promise<any>)=>{
    if(lock.current)return;
    lock.current=true;setBusy(true);
    try{
      const {data,error}=await action();
      if(error)throw error;
      if(data?.length!==1)throw Error("Unable to confirm change. Refresh and check your meal options.");
      const refreshed=await query.refetch();
      if(refreshed.isError){toast.info("Change saved. Refresh to see your options.");return;}
      toast.success("Meal option saved");
    }catch(e){toast.error(e instanceof Error?e.message:typeof (e as any)?.message==="string"?(e as any).message:"Unable to save meal option");}
    finally{lock.current=false;setBusy(false);}
  };
  const groups=query.data?.groups??[],choices=query.data?.choices??[];
  return <section className="space-y-4 rounded-2xl border border-border bg-card p-4">
    <div className="flex items-center gap-2"><ChefHat className="text-primary" size={23}/><h2 className="font-bold">Meal customization</h2></div>
    <p className="text-xs text-muted-foreground">Prepare portions, proteins and extras. Options are saved separately from product changes. Customers cannot select them yet; checkout integration is pending.</p>
    {query.isPending?<div role="status" className="flex items-center gap-2 text-sm"><Loader2 size={18} className="animate-spin"/> Loading options…</div>:query.isError?<div role="alert"><p className="text-sm">Unable to load meal options.</p><button type="button" className={btn} onClick={()=>void query.refetch()}>Retry</button></div>:<>
      {!groups.length&&<p className="text-sm text-muted-foreground">No option groups yet. Add one below.</p>}
      {groups.map(g=><div key={g.id} className="space-y-3 rounded-xl border border-border p-3">
        <GroupFields key={JSON.stringify(g)} initial={g} busy={busy} save={v=>run(()=>db.from("food_option_groups").update(v).eq("id",g.id).eq("product_id",productId).select("id"))}/>
        <p className="text-xs font-semibold text-muted-foreground">Choices</p>
        {choices.filter(c=>c.group_id===g.id).map(c=><ChoiceFields key={JSON.stringify(c)} initial={c} busy={busy} save={v=>run(()=>db.from("food_option_choices").update(v).eq("id",c.id).eq("group_id",g.id).select("id"))}/>)}
        <ChoiceFields busy={busy} save={v=>run(()=>db.from("food_option_choices").insert({...v,group_id:g.id,is_active:false}).select("id"))}/>
      </div>)}
      <div className="rounded-xl border border-dashed border-border p-3"><GroupFields busy={busy} save={v=>run(()=>db.from("food_option_groups").insert({...v,product_id:productId,is_active:false}).select("id"))}/></div>
    </>}
  </section>;
}

function GroupFields({initial,busy,save}:{initial?:Group;busy:boolean;save:(v:{name:string;min_choices:number;max_choices:number;sort_order:number;is_active:boolean})=>Promise<void>}){
  const [name,setName]=useState(initial?.name??"");
  const [min,setMin]=useState(String(initial?.min_choices??0));
  const [max,setMax]=useState(String(initial?.max_choices??1));
  const [sort,setSort]=useState(String(initial?.sort_order??0));
  const [active,setActive]=useState(initial?.is_active??false);
  const submit=()=>{const a=Number(min),b=Number(max),s=Number(sort);
    if(!name.trim()||name.trim().length>80||!min.trim()||!max.trim()||!sort.trim()||!Number.isInteger(a)||!Number.isInteger(b)||!Number.isInteger(s)||s<0||s>10000||a<0||b<1||b>20||a>b){toast.error("Enter a name, valid selection limits (0–20), and display order.");return;}
    void save({name:name.trim(),min_choices:a,max_choices:b,sort_order:s,is_active:active});
  };
  return <div className="space-y-2"><h3 className="text-sm font-bold">{initial?"Edit option group":"Add option group"}</h3>
    <label className="block text-xs">Group name<input className={field} maxLength={80} value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Portion size"/></label>
    <div className="grid grid-cols-3 gap-2"><label className="text-xs">Minimum<input className={field} type="number" min={0} max={20} value={min} onChange={e=>setMin(e.target.value)}/></label><label className="text-xs">Maximum<input className={field} type="number" min={1} max={20} value={max} onChange={e=>setMax(e.target.value)}/></label><label className="text-xs">Display order<input className={field} type="number" min={0} max={10000} value={sort} onChange={e=>setSort(e.target.value)}/></label></div>
    {initial&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={active} onChange={e=>setActive(e.target.checked)}/> Enabled for future customer release</label>}
    <button type="button" disabled={busy} className={btn} onClick={submit}>{initial?"Save group":"Add group"}</button>
  </div>;
}
function ChoiceFields({initial,busy,save}:{initial?:Choice;busy:boolean;save:(v:{name:string;price_adjustment:number;sort_order:number;is_active:boolean})=>Promise<void>}){
  const [name,setName]=useState(initial?.name??"");
  const [price,setPrice]=useState(String(initial?.price_adjustment??0));
  const [sort,setSort]=useState(String(initial?.sort_order??0));
  const [active,setActive]=useState(initial?.is_active??false);
  const submit=()=>{const p=Number(price),s=Number(sort);
    if(!name.trim()||name.trim().length>80||!price.trim()||!sort.trim()||!Number.isFinite(p)||Math.abs(p)>100000||Math.abs(p*100-Math.round(p*100))>0.000001||!Number.isInteger(s)||s<0||s>10000){toast.error("Enter a valid choice name, price adjustment and display order.");return;}
    void save({name:name.trim(),price_adjustment:p,sort_order:s,is_active:active});
  };
  return <div className="space-y-2 rounded-lg bg-muted/40 p-3">
    {initial&&<p className="text-xs font-semibold">{initial.name} · {formatGHC(Number(initial.price_adjustment))}</p>}
    <label className="block text-xs">Choice name<input className={field} maxLength={80} value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Extra chicken"/></label>
    <div className="grid grid-cols-2 gap-2"><label className="text-xs">Price adjustment (GH₵)<input className={field} type="number" step="0.01" min={-100000} max={100000} value={price} onChange={e=>setPrice(e.target.value)}/></label><label className="text-xs">Display order<input className={field} type="number" min={0} max={10000} value={sort} onChange={e=>setSort(e.target.value)}/></label></div>
    {initial&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={active} onChange={e=>setActive(e.target.checked)}/> Enabled for future customer release</label>}
    <button type="button" disabled={busy} onClick={submit} className={btn}>{initial?"Save choice":<span className="flex items-center gap-1"><Plus size={15}/> Add choice</span>}</button>
  </div>;
}
