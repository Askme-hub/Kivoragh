import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, Trash2, X, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { type Category, type Subcategory, useSubcategories, groupSubcategories, SUBCATEGORIES_KEY } from "@/lib/categories";

const field="min-h-11 w-full rounded border border-input bg-background px-3 py-2 text-sm";
type Draft={id?:string;categoryId:string;group:string;name:string;image:string;sort:string};
export function AdminSubcategories({categories}:{categories:Category[]}){
  const qc=useQueryClient();
  const {user}=useAuth();
  const [parent,setParent]=useState("");
  const category=categories.find(c=>c.id===parent)??categories[0];
  const query=useSubcategories(category?.id);
  const [draft,setDraft]=useState<Draft|null>(null);
  const [busy,setBusy]=useState(false);
  const [uploading,setUploading]=useState(false);
  const [error,setError]=useState("");
  const locked=busy||uploading;
  const refresh=()=>qc.invalidateQueries({queryKey:SUBCATEGORIES_KEY});
  const update=(value:Partial<Draft>)=>setDraft(d=>d?{...d,...value}:d);
  const edit=(item?:Subcategory)=>{
    if(!category)return;
    setError("");
    setDraft({id:item?.id,categoryId:category.id,group:item?.group_name??"",name:item?.name??"",image:item?.image_url??"",sort:String(item?.sort_order??0)});
  };
  const upload=async(file:File)=>{
    if(!user||!draft||locked)return;
    const types:Record<string,string>={"image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/avif":"avif"};
    if(!types[file.type]||file.size>5*1024*1024){setError("Choose a JPG, PNG, WebP or AVIF image under 5 MB.");return;}
    setUploading(true);setError("");
    try{
      const path=user.id+"/subcategories/"+crypto.randomUUID()+"."+types[file.type];
      const {error}=await supabase.storage.from("product-images").upload(path,file,{upsert:false,contentType:file.type});
      if(error)throw error;
      update({image:supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl});
    }catch(e){setError(e instanceof Error?e.message:(e as {message?:string})?.message||"Upload failed");}
    finally{setUploading(false);}
  };
  const save=async(e:React.FormEvent)=>{
    e.preventDefault();
    if(!draft||locked)return;
    const main=categories.find(c=>c.id===draft.categoryId);
    const name=draft.name.trim(),group=draft.group.trim(),image=draft.image.trim(),sort=Number(draft.sort);
    if(!main||name.length<2||name.length>100||group.length<2||group.length>100||!Number.isInteger(sort)||sort<0||sort>2147483647){setError("Choose a category and enter valid group, name and sort order.");return;}
    if(image&&!/^https:\/\/[^\s]+$/i.test(image)&&!/^\/(?!\/)[^\\\s]+$/.test(image)){setError("Use an HTTPS image link or upload a photo.");return;}
    setBusy(true);setError("");
    try{
      const payload={category_id:main.id,category_name:main.name,group_name:group,name,image_url:image||null,sort_order:sort};
      const {error}=draft.id?await supabase.from("category_subcategories").update(payload).eq("id",draft.id).eq("category_id",main.id).select("id").single():await supabase.from("category_subcategories").insert(payload).select("id").single();
      if(error)throw error;
      await refresh();setDraft(null);toast.success("Subcategory saved");
    }catch(e){const err=e as {code?:string;message?:string};setError(err.code==="23505"?"A subcategory with this name already exists in the group.":err.message||"Could not save subcategory");}
    finally{setBusy(false);}
  };
  const remove=async(item:Subcategory)=>{
    if(locked||!confirm("Delete "+item.name+"? Products assigned to it must be reclassified first."))return;
    setBusy(true);
    try{
      const {error}=await supabase.from("category_subcategories").delete().eq("id",item.id).eq("category_id",item.category_id).select("id").single();
      if(error)throw error;
      await refresh();toast.success("Subcategory deleted");
    }catch(e){const err=e as {code?:string;message?:string};toast.error(err.code==="23503"?"This subcategory is assigned to products. Reclassify them before deleting.":err.message||"Delete failed");}
    finally{setBusy(false);}
  };
  return <section className="space-y-3 border-t border-border p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-lg font-bold">Subcategories</h2><p className="text-xs text-muted-foreground">Create named groups and upload real product photographs.</p></div><button type="button" disabled={!category||locked||!!draft} onClick={()=>edit()} className="flex min-h-11 items-center gap-2 rounded bg-primary px-3 text-sm font-bold text-primary-foreground disabled:opacity-50"><Plus size={17}/> Add subcategory</button></div>
    <label className="block text-xs font-semibold">Main category<select value={category?.id??""} disabled={locked||!!draft} onChange={e=>setParent(e.target.value)} className={field}><option value="" disabled>Select category</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    {draft&&<form onSubmit={save} className="space-y-3 rounded-lg border border-border bg-card p-3">
      <div className="flex items-center justify-between"><h3 className="font-bold">{draft.id?"Edit subcategory":"New subcategory"}</h3><button type="button" disabled={locked} aria-label="Cancel edit" onClick={()=>setDraft(null)} className="grid h-11 w-11 place-items-center"><X size={20}/></button></div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-xs font-semibold">Group name<input value={draft.group} onChange={e=>update({group:e.target.value})} list="subcategory-group-names" required minLength={2} maxLength={100} placeholder="e.g. Food cupboard" className={field} disabled={locked}/><datalist id="subcategory-group-names">{groupSubcategories(query.data??[]).map(g=><option key={g.name} value={g.name}/>)}</datalist></label>
        <label className="text-xs font-semibold">Subcategory name<input value={draft.name} onChange={e=>update({name:e.target.value})} required minLength={2} maxLength={100} placeholder="e.g. Rice & grains" className={field} disabled={locked}/></label>
        <label className="text-xs font-semibold">Display order<input value={draft.sort} onChange={e=>update({sort:e.target.value})} type="number" min={0} max={2147483647} step={1} required className={field} disabled={locked}/></label>
      </div>
      <div className="flex items-center gap-3">
        <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded bg-muted">{draft.image?<img src={draft.image} alt="Subcategory preview" className="h-full w-full object-contain"/>:<span className="text-xs text-muted-foreground">No photo</span>}</div>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded border border-border px-3 text-sm font-semibold"><Upload size={16}/>{uploading?"Uploading…":"Upload photo"}<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={locked} className="sr-only" onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void upload(f);}}/></label>
      </div>
      <label className="block text-xs font-semibold">Image URL (optional)<input value={draft.image} onChange={e=>update({image:e.target.value})} className={field} disabled={locked} placeholder="https://…"/></label>
      {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
      <button type="submit" disabled={locked} className="min-h-11 w-full rounded bg-primary text-sm font-bold text-primary-foreground disabled:opacity-50">{busy?"Saving…":"Save subcategory"}</button>
    </form>}
    {!category?<p className="text-sm text-muted-foreground">Create a main category first.</p>:query.isPending?<p className="text-sm">Loading subcategories…</p>:query.isError?<button type="button" onClick={()=>void query.refetch()} className="min-h-11 text-sm font-semibold text-primary">Unable to load. Retry</button>:!query.data?.length?<p className="text-sm text-muted-foreground">No subcategories yet. Add the first one.</p>:groupSubcategories(query.data).map(g=><div key={g.name} className="rounded-lg border border-border bg-card"><h3 className="border-b border-border px-3 py-2 text-sm font-bold">{g.name}</h3>{g.items.map(item=><div key={item.id} className="flex items-center gap-2 border-b border-border p-2 last:border-b-0"><div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded bg-muted">{item.image_url?<img src={item.image_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-contain"/>:<span className="text-[10px]">No photo</span>}</div><div className="min-w-0 flex-1"><p className="break-words text-sm font-semibold">{item.name}</p><p className="text-xs text-muted-foreground">Order {item.sort_order}</p></div><button type="button" aria-label={"Edit "+item.name} disabled={locked||!!draft} onClick={()=>edit(item)} className="grid h-11 w-10 place-items-center text-primary disabled:opacity-40"><Pencil size={17}/></button><button type="button" aria-label={"Delete "+item.name} disabled={locked||!!draft} onClick={()=>void remove(item)} className="grid h-11 w-10 place-items-center text-destructive disabled:opacity-40"><Trash2 size={17}/></button></div>)}</div>)}
  </section>;
}
