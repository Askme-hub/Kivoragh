import { useRef,useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download,MapPin,Plus,QrCode,RefreshCw,Utensils } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { areaEnabled,areaLabel,dineInMenuUrl,validTableDetails,type DiningArea,type DiningServices,type DiningTable } from "@/lib/dine-in";
import { renderDiningCard } from "@/lib/dine-in-card";
import {DiningPriceCategoryEditor,useDiningPriceCategories,diningCategoryLabel,BASE_DINING_CATEGORY} from "@/components/DineInPriceCategories";
import {DiningLiveOwner} from "@/components/DiningLive";
import { DiningOwnerKitchen } from "@/components/DineInKitchen";
import { DiningStaffCheckin,useDiningCheckins } from "@/components/DineInCheckin";
import { downloadBlob } from "@/lib/shop-card";

const field="min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground";
const btn="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border bg-background px-3 text-sm font-semibold disabled:opacity-50";
const primary="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50";
const OFF:DiningServices={indoor_enabled:false,outdoor_enabled:false};
type Draft={id:string|null;label:string;area:DiningArea;section:string;active:boolean};
const db=()=>supabase as any; // Regenerated types will include phase 1 after the SQL is applied.

export function DineInSettings({sellerId,shopName,slug,logo}:{sellerId:string;shopName:string;slug:string;logo?:string|null}){
 const query=useQuery({
  queryKey:["dine-in-management",sellerId],
  queryFn:async()=>{
   const [services,tables]=await Promise.all([
    db().from("dine_in_settings").select("indoor_enabled,outdoor_enabled").eq("seller_id",sellerId).maybeSingle(),
    db().from("dine_in_tables").select("id,label,area,section,active,qr_token").eq("seller_id",sellerId).order("area").order("label"),
   ]);
   if(services.error||tables.error)throw Error("Dining settings unavailable");
   return {services:(services.data??OFF) as DiningServices,tables:(tables.data??[]) as DiningTable[]};
  }
 });
 const checkins=useDiningCheckins(sellerId);
 const priceCategories=useDiningPriceCategories(sellerId);
 const [draft,setDraft]=useState<Draft|null>(null);
 const [serviceDraft,setServiceDraft]=useState<DiningServices|null>(null);
 const [busy,setBusy]=useState(false);
 const lock=useRef(false);
 const saved=query.data?.services??OFF;
 const services=serviceDraft??saved;
 const tables=query.data?.tables??[];
 const run=async(work:()=>Promise<void>)=>{
  if(lock.current)return;lock.current=true;setBusy(true);
  try{await work();}catch(e){toast.error(e instanceof Error?e.message:"Unable to complete the request.");}
  finally{lock.current=false;setBusy(false);}
 };
 const refresh=async()=>{const result=await query.refetch();if(result.isError)throw Error("Saved, but could not refresh. Retry before changing anything else.");};
 const saveServices=()=>run(async()=>{
  const {data,error}=await db().rpc("dine_in_save_services",{_indoor:services.indoor_enabled,_outdoor:services.outdoor_enabled});
  if(error||data!==true)throw Error("Dining services could not be saved. Check food-seller approval.");
  await refresh();setServiceDraft(null);toast.success("Dining services saved");
 });
 const saveTable=()=>run(async()=>{
  if(!draft||!validTableDetails(draft.label,draft.area,draft.section))throw Error("Enter a valid table label and location");
  if(draft.active&&!areaEnabled(saved,draft.area))throw Error("Enable and save this dining area first");
  const {data,error}=await db().rpc("dine_in_save_table",{_id:draft.id,_label:draft.label.trim(),_area:draft.area,_section:draft.section.trim(),_active:draft.active});
  if(error||!data)throw Error(error?.code==="23505"?"This table label already exists.":"Table could not be saved. Check dining services.");
  // Close the draft as soon as the server confirms the write; a failed refresh
  // must not encourage a second create.
  setDraft(null);await refresh();toast.success("Table saved");
 });
 if(query.isPending)return <div className="rounded-xl border border-border bg-card p-4 text-sm">Loading dining settings…</div>;
 if(query.isError&&!query.data)return <section className="space-y-3 rounded-xl border border-border bg-card p-4"><h2 className="font-bold">Kivora Dine-In</h2><p className="text-sm text-muted-foreground">Dining settings are unavailable. The owner may need to install the Dine-In database update.</p><button type="button" className={btn} onClick={()=>void query.refetch()}>Retry</button></section>;
 return <div className="space-y-4">
  <header className="flex items-center gap-3 rounded-xl border border-border bg-card p-4"><div className="grid h-11 w-11 place-items-center rounded-xl bg-primary-soft text-primary"><Utensils size={22}/></div><div><h2 className="font-bold">Restaurant service</h2><p className="text-xs text-muted-foreground">Open a table when guests arrive, then manage their orders in the kitchen.</p></div></header>
  <details className="space-y-3 rounded-xl border border-border bg-card p-4" open={!saved.indoor_enabled&&!saved.outdoor_enabled}>
   <summary className="cursor-pointer font-semibold">Dining area setup</summary>
   <div className="grid gap-2 sm:grid-cols-2">
    <label className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm"><input type="checkbox" className="mt-1 accent-primary" checked={services.indoor_enabled} disabled={busy} onChange={e=>setServiceDraft({...services,indoor_enabled:e.target.checked})}/><span><strong>Indoor dining</strong><span className="block text-xs text-muted-foreground">Main restaurant, floors or VIP rooms.</span></span></label>
    <label className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm"><input type="checkbox" className="mt-1 accent-primary" checked={services.outdoor_enabled} disabled={busy} onChange={e=>setServiceDraft({...services,outdoor_enabled:e.target.checked})}/><span><strong>Outdoor dining</strong><span className="block text-xs text-muted-foreground">Patio, terrace or garden.</span></span></label>
   </div>
   <button type="button" className={primary} onClick={()=>void saveServices()} disabled={busy||!serviceDraft}>Save dining services</button>
   <p className="text-xs text-muted-foreground">Enable your dining areas once. Live ordering and payments require pilot approval.</p>
  </details>
  <section className="space-y-3 rounded-xl border border-border bg-card p-4">
   <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-bold">Dining tables</h2><p className="text-xs text-muted-foreground">{tables.length} tables · {tables.filter(t=>t.active&&areaEnabled(saved,t.area)).length} active menus</p></div><button type="button" className={primary} disabled={busy||!!draft||(!saved.indoor_enabled&&!saved.outdoor_enabled)||tables.length>=200} onClick={()=>setDraft({id:null,label:"",area:saved.indoor_enabled?"indoor":"outdoor",section:"",active:true})}><Plus size={17}/> Add table</button></div>
   {!saved.indoor_enabled&&!saved.outdoor_enabled?<p className="text-sm text-muted-foreground">Enable and save at least one dining area to activate tables.</p>:null}
   {draft?<div className="space-y-3 rounded-lg border border-primary/30 bg-muted/30 p-3">
    <h3 className="font-semibold">{draft.id?"Edit table":"New table"}</h3>
    <div className="grid gap-3 sm:grid-cols-2">
     <label className="text-xs font-semibold">Table number or label<input className={field} maxLength={40} disabled={busy} placeholder="Table 01" value={draft.label} onChange={e=>setDraft({...draft,label:e.target.value})}/></label>
     <label className="text-xs font-semibold">Dining area<select className={field} disabled={busy} value={draft.area} onChange={e=>setDraft({...draft,area:e.target.value as DiningArea})}><option value="indoor">Indoor</option><option value="outdoor">Outdoor</option></select></label>
     <label className="text-xs font-semibold sm:col-span-2">Location or section (optional)<input className={field} maxLength={60} disabled={busy} placeholder="Main hall, upstairs, garden…" value={draft.section} onChange={e=>setDraft({...draft,section:e.target.value})}/></label>
    </div>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.active} disabled={busy} onChange={e=>setDraft({...draft,active:e.target.checked})}/> Enable this table's public menu</label>
    <div className="flex gap-2"><button type="button" className={primary} onClick={()=>void saveTable()} disabled={busy||!validTableDetails(draft.label,draft.area,draft.section)}>Save table</button><button type="button" className={btn} onClick={()=>setDraft(null)} disabled={busy}>Cancel</button></div>
   </div>:null}
   {!tables.length?<div className="rounded-lg bg-muted/40 p-4 text-sm text-muted-foreground">Add your first table after enabling a dining area.</div>:null}
   <div className="grid gap-3 sm:grid-cols-2">
    {tables.map(table=>{
     const active=table.active&&areaEnabled(saved,table.area);
     return <article className="space-y-3 rounded-lg border border-border p-3" key={table.id}>
      <div className="flex items-start justify-between gap-2"><div><h3 className="break-words font-bold">{table.label}</h3><p className="text-xs font-semibold text-primary">{priceCategories.isSuccess?diningCategoryLabel(priceCategories.data,table.id):"Pricing unverified"}</p><p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground"><MapPin size={14}/>{[areaLabel(table.area),table.section].filter(Boolean).join(" · ")}</p></div><span className={"shrink-0 rounded-full px-2 py-1 text-xs font-semibold "+(active?"bg-success/10 text-success-ink":"bg-muted text-muted-foreground")}>{active?"Menu active":"Disabled"}</span></div>
      <DiningStaffCheckin tableId={table.id} active={active} row={checkins.data?.find(c=>c.table_id===table.id)} available={checkins.isSuccess} refresh={()=>checkins.refetch()}/>
      <details className="space-y-2 border-t border-border pt-2"><summary className="cursor-pointer text-sm font-semibold">Table settings & QR</summary>
      {priceCategories.isSuccess?<label className="block text-xs font-semibold">Dining category<select className={field} value={priceCategories.data.assignments[table.id]??""} disabled={busy||!!draft} onChange={e=>{const selected=e.target.value;if(window.confirm("Changing category replaces this table QR and ends its current check-in. Reprint the card. Continue?"))void run(async()=>{const {data,error}=await db().rpc("dine_in_assign_price_category",{_table:table.id,_category:selected||null});if(error||data!==true)throw Error("Category assignment failed");await priceCategories.refetch();await refresh();await checkins.refetch();toast.success("Category assigned. Reprint QR card.");});}}><option value="">{BASE_DINING_CATEGORY}</option>{priceCategories.data.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>:null}
      <div className="flex flex-wrap gap-2">
       <button type="button" className={btn} disabled={busy||!!draft} onClick={()=>setDraft({id:table.id,label:table.label,area:table.area,section:table.section,active:table.active})}>Edit</button>
       <a href={dineInMenuUrl(slug,table.qr_token)} target="_blank" rel="noopener noreferrer" className={btn}><QrCode size={16}/> Scan preview</a>
       <button type="button" className={btn} disabled={busy||!active||!priceCategories.isSuccess} onClick={()=>void run(async()=>{const blob=await renderDiningCard({name:shopName,slug,logo},table,diningCategoryLabel(priceCategories.data,table.id));downloadBlob(blob,"kivora-menu-"+table.id+".png");})}><Download size={16}/> Print card</button>
       <button type="button" className={btn} disabled={busy||!!draft} onClick={()=>{if(window.confirm("Replace this QR code? Previously printed cards for this table will stop working."))void run(async()=>{const {data,error}=await db().rpc("dine_in_rotate_table_code",{_id:table.id});if(error||data!==true)throw Error("Code could not be replaced");await refresh();toast.success("New code ready. Reprint this table card.");});}}><RefreshCw size={15}/> Replace QR</button>
      </div>
      </details>
     </article>;
    })}
   </div>

  </section>
  <DiningLiveOwner sellerId={sellerId}/>
  <details className="space-y-3 rounded-xl border border-border bg-card p-4"><summary className="cursor-pointer font-semibold">Dining prices & categories</summary>
  {priceCategories.isSuccess?<DiningPriceCategoryEditor sellerId={sellerId} state={priceCategories.data} refresh={()=>priceCategories.refetch()} refreshTables={async()=>{await refresh();await checkins.refetch();}}/>:<section className="rounded-xl border border-border bg-card p-4 text-sm">Dining category pricing unavailable. <button type="button" className="min-h-11 font-semibold text-primary" onClick={()=>void priceCategories.refetch()}>Retry</button></section>}
  </details>
  <details className="space-y-3 rounded-xl border border-border bg-card p-4"><summary className="cursor-pointer font-semibold">Test kitchen (setup only)</summary><DiningOwnerKitchen sellerId={sellerId}/></details>
 </div>;
}
