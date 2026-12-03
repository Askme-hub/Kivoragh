import { useState } from "react";
import { LocationPicker,coordinates,type Coordinates } from "@/components/LocationPicker";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { MapPin,Pencil,Plus,Trash2,X } from "lucide-react";
import { useAddresses,type Address } from "@/lib/addresses";
import { DELIVERY_ZONES } from "@/lib/delivery-zones";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

const field="min-h-11 w-full rounded border border-border bg-background px-3 py-2 text-base";
type Draft={id?:string;label:string;full_name:string;phone:string;region:string;city:string;address:string;notes:string;point:Coordinates|null};
const blank=():Draft=>({label:"",full_name:"",phone:"",region:"",city:"",address:"",notes:"",point:null});
export function SavedAddresses({userId}:{userId:string}){
  const query=useAddresses();
  const qc=useQueryClient();
  const [draft,setDraft]=useState<Draft|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const update=(p:Partial<Draft>)=>setDraft(d=>d?{...d,...(("region" in p||"city" in p||"address" in p)?{point:null}:{}),...p}:d);
  const start=(a?:Address)=>{setError("");setDraft(a?{id:a.id,label:a.label??"",full_name:a.full_name,phone:a.phone,region:a.region,city:a.city,address:a.address,notes:a.notes??"",point:coordinates(a.latitude,a.longitude)}:blank());};
  const save=async(e:React.FormEvent)=>{
    e.preventDefault();if(!draft||busy)return;
    const value={label:draft.label.trim()||null,full_name:draft.full_name.trim(),phone:draft.phone.trim(),region:draft.region,city:draft.city.trim(),address:draft.address.trim(),notes:draft.notes.trim()||null,latitude:draft.point?.lat??null,longitude:draft.point?.lng??null};
    if(value.full_name.length<2||value.city.length<2||value.address.length<3||!DELIVERY_ZONES.some(z=>z.regions.includes(value.region))||!/^\+?[0-9 ()-]{7,20}$/.test(value.phone)||value.phone.replace(/\D/g,"").length<7){setError("Enter a recipient, valid phone, region, town and delivery address.");return;}
    setBusy(true);setError("");
    try{
      const {data:{user},error:authError}=await supabase.auth.getUser();
      if(authError||user?.id!==userId)throw Error("Sign in again to manage your addresses.");
      const result=draft.id?await supabase.from("addresses").update(value).eq("id",draft.id).eq("user_id",userId).eq("delivery_type","door").select("id").single():await supabase.from("addresses").insert({...value,user_id:userId,delivery_type:"door",pickup_station:null,is_default:false}).select("id").single();
      if(result.error)throw result.error;
      await qc.invalidateQueries({queryKey:["addresses",userId]});setDraft(null);toast.success("Address saved");
    }catch(e){setError((e as {message?:string})?.message??"Unable to save address");}
    finally{setBusy(false);}
  };
  const remove=async(id:string)=>{
    if(busy||draft||!confirm("Delete this saved address?"))return;
    setBusy(true);
    try{
      const {error}=await supabase.from("addresses").delete().eq("id",id).eq("user_id",userId).select("id").single();
      if(error)throw error;
      await qc.invalidateQueries({queryKey:["addresses",userId]});toast.success("Address removed");
    }catch(e){toast.error((e as {message?:string})?.message??"Unable to delete address");}
    finally{setBusy(false);}
  };
  return <section id="delivery-addresses" className="scroll-mt-24 rounded-lg border border-border bg-card p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">Delivery addresses</h2><button type="button" disabled={busy||!!draft} onClick={()=>start()} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary disabled:opacity-50"><Plus size={17}/> Add address</button></div>
    <p className="text-xs text-muted-foreground">Saved addresses are available at checkout.</p>
    {draft&&<form onSubmit={save} className="mt-3 space-y-3 border-y border-border py-3">
      <div className="flex items-center justify-between"><h3 className="text-sm font-bold">{draft.id?"Edit delivery address":"New delivery address"}</h3><button type="button" disabled={busy} onClick={()=>setDraft(null)} aria-label="Cancel address edit" className="grid h-11 w-11 place-items-center"><X size={20}/></button></div>
      <label className="block text-xs font-semibold">Address label (optional)<input value={draft.label} onChange={e=>update({label:e.target.value})} placeholder="Home or work" maxLength={60} className={field} disabled={busy}/></label>
      <label className="block text-xs font-semibold">Recipient name<input required autoComplete="name" value={draft.full_name} onChange={e=>update({full_name:e.target.value})} maxLength={100} className={field} disabled={busy}/></label>
      <label className="block text-xs font-semibold">Phone number<input required type="tel" autoComplete="tel" value={draft.phone} onChange={e=>update({phone:e.target.value})} maxLength={20} placeholder="025 123 4567" className={field} disabled={busy}/></label>
      <label className="block text-xs font-semibold">Region<select required value={draft.region} onChange={e=>update({region:e.target.value})} className={field} disabled={busy}><option value="">Select region</option>{DELIVERY_ZONES.flatMap(z=>z.regions).map(r=><option key={r} value={r}>{r}</option>)}</select></label>
      <label className="block text-xs font-semibold">Town / city<input required value={draft.city} onChange={e=>update({city:e.target.value})} maxLength={100} autoComplete="address-level2" className={field} disabled={busy}/></label>
      <label className="block text-xs font-semibold">Street / house / GhanaPost GPS address<textarea required rows={2} value={draft.address} onChange={e=>update({address:e.target.value})} maxLength={300} autoComplete="street-address" className={field} disabled={busy}/></label>
      <label className="block text-xs font-semibold">Landmark or delivery notes (optional)<textarea rows={2} value={draft.notes} onChange={e=>update({notes:e.target.value})} maxLength={500} className={field} disabled={busy}/></label>
      <LocationPicker key={JSON.stringify([draft.id,draft.region,draft.city,draft.address])} value={draft.point} onChange={point=>update({point})} disabled={busy}/>
      {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
      <button type="submit" disabled={busy} className="min-h-12 w-full rounded bg-primary text-sm font-bold text-primary-foreground disabled:opacity-50">{busy?"Saving…":"Save address"}</button>
    </form>}
    {query.isLoading?<p className="py-4 text-sm text-muted-foreground">Loading addresses…</p>:query.isError?<button type="button" onClick={()=>void query.refetch()} className="min-h-11 text-sm font-semibold text-primary">Could not load addresses. Retry</button>:!query.data?.length?<p className="py-4 text-sm text-muted-foreground">No saved addresses yet.</p>:<div className="mt-2 divide-y divide-border">{query.data.map(a=><article key={a.id} className="py-3"><div className="flex items-start gap-2"><MapPin size={18} className="mt-1 shrink-0 text-primary"/><div className="min-w-0 flex-1"><p className="break-words text-sm font-bold">{a.label||a.full_name}{a.is_default&&<span className="ml-2 text-xs text-primary">Default</span>}</p>{a.label&&<p className="text-xs">{a.full_name}</p>}<p className="break-words text-sm text-muted-foreground">{a.address}, {a.city}, {a.region}</p><p className="text-xs text-muted-foreground">{a.phone}</p>{coordinates(a.latitude,a.longitude)&&<p className="text-xs text-primary">GPS/map pin saved</p>}{a.delivery_type==="pickup"&&<p className="text-xs text-muted-foreground">Pickup: {a.pickup_station||"Selected at checkout"}</p>}</div></div><div className="mt-1 flex justify-end gap-3">{a.delivery_type==="door"?<button type="button" disabled={busy||!!draft} onClick={()=>start(a)} className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-primary disabled:opacity-50"><Pencil size={15}/> Edit</button>:<Link to="/cart" className="inline-flex min-h-11 items-center text-xs text-primary">Choose pickup at checkout</Link>}<button type="button" disabled={busy||!!draft} onClick={()=>void remove(a.id)} className="inline-flex min-h-11 items-center gap-1 text-xs text-destructive disabled:opacity-50"><Trash2 size={15}/> Delete</button></div></article>)}</div>}
  </section>;
}
