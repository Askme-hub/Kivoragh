import {useRef,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {toast} from "sonner";
import {supabase} from "@/integrations/supabase/client";
import {useStoreProducts} from "@/lib/stores";
const db=()=>supabase as any;
const field="min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm";
const btn="min-h-11 rounded-lg border border-border px-3 text-sm font-semibold disabled:opacity-50";
const primary="min-h-11 rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50";
export const BASE_DINING_CATEGORY="Regular (base menu)";
export type PriceCategory={id:string;name:string;adjustment_percent:number};
type Override={category_id:string;product_id:string;base_price:number};
type CategoryState={categories:PriceCategory[];assignments:Record<string,string>;overrides:Override[]};
export const diningCategoryLabel=(data:CategoryState|undefined,tableId:string)=>data?.categories.find(c=>c.id===data.assignments[tableId])?.name??BASE_DINING_CATEGORY;
export function useDiningPriceCategories(sellerId:string){
 return useQuery({queryKey:["dine-in-price-management",sellerId],retry:false,queryFn:async()=>{
  const {data,error}=await db().rpc("dine_in_category_owner_state");
  if(error||!data)throw Error("Dining prices unavailable");
  return data as CategoryState;
 }});
}
export function DiningPriceCategoryEditor({sellerId,state,refresh,refreshTables}:{sellerId:string;state:CategoryState;refresh:()=>Promise<unknown>;refreshTables:()=>Promise<unknown>}){
 const products=useStoreProducts(sellerId);
 const meals=(products.data??[]).filter(p=>p.productType==="food");
 const [draft,setDraft]=useState<{id:string|null;name:string;percent:string}|null>(null);
 const [category,setCategory]=useState("");const [meal,setMeal]=useState("");const [price,setPrice]=useState("");
 const [busy,setBusy]=useState(false);const lock=useRef(false);
 const percent=draft?Number(draft.percent):NaN;
 const valid=!!draft&&draft.name.trim().length>0&&draft.name.trim().length<=40&&/^-?\d+(\.\d{1,2})?$/.test(draft.percent)&&percent>=-50&&percent<=200;
 const validPrice=/^\d+(\.\d{1,2})?$/.test(price)&&Number(price)>0&&Number(price)<=1000000;
 async function run(work:()=>Promise<void>){
  if(lock.current)return;lock.current=true;setBusy(true);
  try{await work();await refresh();await refreshTables();toast.success("Dining pricing saved");}
  catch(e){toast.error(e instanceof Error?e.message:"Dining pricing unavailable");}
  finally{lock.current=false;setBusy(false);}
 }
 async function saveCategory(){
  if(!valid||!draft)return;
  const old=state.categories.find(c=>c.id===draft.id);
  if(old&&old.name!==draft.name.trim()&&!window.confirm("Renaming this category replaces its table QR codes and ends current visits. Reprint the cards. Continue?"))return;
  await run(async()=>{const {data,error}=await db().rpc("dine_in_save_price_category",{_id:draft.id,_name:draft.name.trim(),_percent:percent});if(error||!data)throw Error("Could not save category. Check name and adjustment.");setDraft(null);});
 }
 async function saveOverride(remove:boolean){
  if(!category||!meal||(!remove&&!validPrice))return;
  await run(async()=>{const {data,error}=await db().rpc("dine_in_save_price_override",{_category:category,_product:meal,_price:remove?null:Number(price)});if(error||data!==true)throw Error("Could not save product price");setPrice("");setMeal("");});
 }
 const existing=state.overrides.find(o=>o.category_id===category&&o.product_id===meal);
 return <section className="space-y-3 rounded-xl border border-border bg-card p-4">
  <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">Dining price categories</h2><button type="button" className={primary} disabled={busy||!!draft||state.categories.length>=20} onClick={()=>setDraft({id:null,name:"",percent:"0"})}>Add category</button></div>
  <p className="text-sm text-muted-foreground">Each table uses its assigned category. Regular (base menu) keeps normal menu prices. Create a custom Regular, VIP, Executive or any other category. Percentage applies to effective base prices; individual overrides replace the base before extras. Delivery prices are unchanged.</p>
  {draft?<div className="space-y-2 rounded-lg border border-border p-3"><label className="block text-xs font-semibold">Name<input className={field} maxLength={40} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})} disabled={busy}/></label><label className="block text-xs font-semibold">Base price adjustment (%)<input className={field} inputMode="decimal" value={draft.percent} onChange={e=>setDraft({...draft,percent:e.target.value})} disabled={busy}/></label><p className="text-xs text-muted-foreground">−50% to +200%. Enter 0 for no adjustment.</p><div className="flex gap-2"><button type="button" className={primary} disabled={!valid||busy} onClick={()=>void saveCategory()}>Save category</button><button type="button" className={btn} disabled={busy} onClick={()=>setDraft(null)}>Cancel</button></div></div>:null}
  <div className="grid gap-2 sm:grid-cols-2">{state.categories.map(c=><article className="rounded-lg border border-border p-3 space-y-2" key={c.id}><p className="font-bold">{c.name}</p><p className="text-xs text-muted-foreground">{Number(c.adjustment_percent)>0?"+":""}{Number(c.adjustment_percent)}% base adjustment · {Object.values(state.assignments).filter(x=>x===c.id).length} tables</p><div className="flex gap-2"><button type="button" className={btn} disabled={busy||!!draft} onClick={()=>setDraft({id:c.id,name:c.name,percent:String(c.adjustment_percent)})}>Edit</button><button type="button" className={btn} disabled={busy||!!draft||Object.values(state.assignments).includes(c.id)} onClick={()=>{if(window.confirm("Remove this unused category and its custom prices?"))void run(async()=>{const {data,error}=await db().rpc("dine_in_remove_price_category",{_id:c.id});if(error||data!==true)throw Error("Reassign tables before removing the category");if(category===c.id){setCategory("");setMeal("");}});}}>Remove</button></div></article>)}</div>
  {state.categories.length>0?<div className="space-y-2 rounded-lg border border-border p-3"><h3 className="font-semibold">Individual meal price</h3><label className="block text-xs font-semibold">Dining category<select className={field} value={category} onChange={e=>{setCategory(e.target.value);setMeal("");setPrice("");}} disabled={busy}><option value="">Select category</option>{state.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
   <label className="block text-xs font-semibold">Meal or drink<select className={field} value={meal} onChange={e=>{setMeal(e.target.value);const o=state.overrides.find(o=>o.category_id===category&&o.product_id===e.target.value);setPrice(o?String(o.base_price):"");}} disabled={busy||!category||products.isLoading}><option value="">Select available meal</option>{meals.map(p=><option key={p.id} value={p.id}>{p.name} · GH₵ {p.price.toFixed(2)}</option>)}</select></label>
   <label className="block text-xs font-semibold">Custom base price (GH₵)<input className={field} value={price} inputMode="decimal" onChange={e=>setPrice(e.target.value)} disabled={busy||!meal}/></label>
   <div className="flex flex-wrap gap-2"><button type="button" className={primary} disabled={busy||!category||!meal||!validPrice} onClick={()=>void saveOverride(false)}>Save custom price</button>{existing?<button type="button" className={btn} disabled={busy} onClick={()=>void saveOverride(true)}>Use category percentage</button>:null}</div>
   <p className="text-xs text-muted-foreground">Custom base price overrides the category percentage and normal promotions for this meal. Extras retain their own prices.</p>
  </div>:null}
 </section>;
}
