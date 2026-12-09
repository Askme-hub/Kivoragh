import {createFileRoute,Link} from "@tanstack/react-router";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {useState,useRef} from "react";
import {Pencil,Trash2,Plus,Package,Search,RefreshCw,AlertTriangle,CheckCircle2,Clock,ChevronLeft,ChevronRight} from "lucide-react";
import {toast} from "sonner";
import {supabase} from "@/integrations/supabase/client";
import {useAuth} from "@/hooks/use-auth";
import {formatGHC} from "@/lib/store";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
export const Route=createFileRoute("/seller/products/")({component:SellerProducts,head:()=>({meta:[{title:"Products & inventory — Kivora Seller Centre"}]})});
const STATUS:Record<string,string>={approved:"bg-success-soft text-success-ink",pending:"bg-warning-soft text-warning-ink",rejected:"bg-danger-soft text-danger-ink"};
const PAGE=24;
const filters=[{id:"all",label:"All products"},{id:"approved",label:"Approved"},{id:"pending",label:"Pending review"},{id:"rejected",label:"Rejected"},{id:"low",label:"Low stock"},{id:"out",label:"Out of stock"}] as const;
type Filter=(typeof filters)[number]["id"];
function SellerProducts(){
 const {user}=useAuth(),qc=useQueryClient();
 const [search,setSearch]=useState(""),[filter,setFilter]=useState<Filter>("all"),[page,setPage]=useState(0),[deleting,setDeleting]=useState<string|null>(null);
 const lock=useRef(false);
 // Bounded server queries; summaries are separate exact counts, not page counts.
 const base=()=>supabase.from("products").select("id,name,price,image_url,approval_status,stock,created_at",{count:"exact"}).eq("seller_id",user!.id);
 const summary=useQuery({queryKey:["seller-inventory-counts",user?.id],enabled:!!user,queryFn:async()=>{
 const count=()=>supabase.from("products").select("id",{count:"exact",head:true}).eq("seller_id",user!.id);
 const rs=await Promise.all([count(),count().eq("approval_status","approved"),count().eq("approval_status","pending"),count().gt("stock",0).lte("stock",3),count().lte("stock",0)]);
 if(rs.some(r=>r.error||r.count==null))throw Error("Inventory totals unavailable");
 return rs.map(r=>r.count!);
 }});
 const q=useQuery({queryKey:["seller-products",user?.id,filter,search.trim(),page],enabled:!!user,queryFn:async()=>{
 let query=base();
 if(filter==="approved"||filter==="pending"||filter==="rejected")query=query.eq("approval_status",filter);
 if(filter==="low")query=query.gt("stock",0).lte("stock",3);
 if(filter==="out")query=query.lte("stock",0);
 const term=search.trim().replace(/[\\%_]/g," ");
 if(term)query=query.ilike("name","%"+term+"%");
 const r=await query.order("created_at",{ascending:false}).order("id",{ascending:false}).range(page*PAGE,page*PAGE+PAGE-1);
 if(r.error||r.count==null)throw Error("Products unavailable");
 return {rows:r.data??[],total:r.count};
 }});
 async function refresh(){await Promise.all([qc.invalidateQueries({queryKey:["seller-products",user?.id]}),qc.invalidateQueries({queryKey:["seller-inventory-counts",user?.id]}),qc.invalidateQueries({queryKey:["seller-products-summary",user?.id]})]);}
 async function remove(id:string,name:string){
 if(!user||lock.current||!confirm('Delete "'+name+'"? This cannot be undone.'))return;
 lock.current=true;setDeleting(id);
 try{const r=await supabase.from("products").delete().eq("id",id).eq("seller_id",user.id).select("id");if(r.error||r.data?.length!==1)throw Error("Could not confirm deletion");toast.success("Product deleted");setPage(0);await refresh();}catch{toast.error("Unable to delete product. Refresh and check before retrying.");}finally{lock.current=false;setDeleting(null);}
 }
 const totals=summary.data;const total=q.data?.total??0;const rows=q.data?.rows??[];
 return <main className="dashboard-canvas mx-auto w-full min-w-0 max-w-7xl space-y-4 px-3 py-4 sm:px-5 lg:px-6">
 <header className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold text-muted-foreground">Operations / Inventory</p><h1 className="mt-1 text-2xl font-bold tracking-tight">Products &amp; inventory</h1><p className="mt-1 text-sm text-muted-foreground">Manage listings, stock levels and product approvals.</p></div><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" className="min-h-11" disabled={q.isFetching||summary.isFetching} onClick={refresh}><RefreshCw size={16}/> Refresh</Button><Button asChild className="min-h-11"><Link to="/seller/products/new"><Plus size={18}/> Add product</Link></Button></div></header>
 <section className="grid grid-cols-2 gap-2 xl:grid-cols-5">{[{label:"All products",icon:Package,id:"all"},{label:"Approved",icon:CheckCircle2,id:"approved"},{label:"Pending review",icon:Clock,id:"pending"},{label:"Low stock",icon:AlertTriangle,id:"low"},{label:"Out of stock",icon:Package,id:"out"}].map((m,i)=><button type="button" key={m.id} onClick={()=>{setFilter(m.id as Filter);setPage(0);}} aria-pressed={filter===m.id} className={"min-w-0 rounded-xl border p-3 text-left "+(filter===m.id?"border-primary bg-primary-soft":"border-border bg-card")}><m.icon size={20} className="text-primary"/><p className="mt-2 text-xl font-bold tabular-nums">{summary.isPending?"…":summary.isError?"—":totals?.[i]??"—"}</p><p className="text-xs text-muted-foreground">{m.label}</p></button>)}</section>
 <section className="space-y-3 rounded-2xl border border-border bg-card p-3 sm:p-4"><div className="flex flex-wrap gap-2"><label className="relative min-w-0 flex-1"><Search size={18} className="pointer-events-none absolute left-3 top-3 text-muted-foreground"/><Input aria-label="Search product names" value={search} maxLength={100} onChange={e=>{setSearch(e.target.value);setPage(0);}} placeholder="Search product names…" className="min-h-11 pl-10"/></label><select aria-label="Filter products" value={filter} onChange={e=>{setFilter(e.target.value as Filter);setPage(0);}} className="min-h-11 max-w-full rounded-lg border border-border bg-background px-3 text-sm">{filters.map(f=><option key={f.id} value={f.id}>{f.label}</option>)}</select></div>
 <p className="text-xs text-muted-foreground">{q.isSuccess?total+" matching products":"Checking inventory…"}</p>
 {q.isPending?<div aria-label="Loading products" className="grid gap-2 sm:grid-cols-2">{Array.from({length:6},(_,i)=><div key={i} className="h-32 animate-pulse rounded-xl bg-muted"/>)}</div>:q.isError?<div role="alert" className="p-6 text-center"><p>Unable to load your products.</p><Button type="button" variant="outline" onClick={()=>q.refetch()}>Retry</Button></div>:rows.length===0?<div className="p-8 text-center"><Package className="mx-auto text-muted-foreground" size={36}/><p className="mt-3 font-bold">{search||filter!=="all"?"No matching products":"No products yet"}</p><Button type="button" variant="outline" className="mt-3" onClick={()=>{setSearch("");setFilter("all");setPage(0);}}>Clear filters</Button></div>:<div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">{rows.map(p=><article key={p.id} className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-3"><div className="flex min-w-0 gap-3"><div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted">{p.image_url?<img loading="lazy" src={p.image_url} alt="" className="h-full w-full object-contain"/>:<Package className="text-muted-foreground"/>}</div><div className="min-w-0 flex-1"><h2 className="line-clamp-2 break-words text-sm font-semibold">{p.name}</h2><p className="mt-1 break-words font-bold">{formatGHC(Number(p.price))}</p><span className={"mt-1 inline-block rounded-md px-2 py-1 text-[10px] font-semibold capitalize "+(STATUS[p.approval_status??""]??"bg-muted text-muted-foreground")}>{p.approval_status??"Unknown"}</span><p className={"mt-1 text-xs "+(p.stock!=null&&p.stock<=3?"text-warning-ink":"text-muted-foreground")}>{p.stock==null?"Stock unavailable":p.stock<=0?"Out of stock":p.stock<=3?"Low stock · "+p.stock+" left":p.stock+" in stock"}</p></div></div><div className="flex gap-2 border-t border-border pt-2"><Button asChild variant="outline" className="min-h-11 flex-1"><Link to="/seller/products/$id" params={{id:p.id}}><Pencil size={15}/> Edit product</Link></Button><Button type="button" variant="ghost" aria-label={"Delete "+p.name} disabled={!!deleting} onClick={()=>remove(p.id,p.name)} className="min-h-11 text-destructive"><Trash2 size={17}/></Button></div></article>)}</div>}
 {q.isSuccess&&total>0&&<div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3"><p className="text-xs text-muted-foreground">{page*PAGE+1}–{Math.min((page+1)*PAGE,total)} of {total}</p><div className="flex gap-2"><Button type="button" variant="outline" disabled={page===0||q.isFetching} onClick={()=>setPage(p=>p-1)}><ChevronLeft size={16}/>Previous</Button><Button type="button" variant="outline" disabled={(page+1)*PAGE>=total||q.isFetching} onClick={()=>setPage(p=>p+1)}>Next<ChevronRight size={16}/></Button></div></div>}
 </section></main>;
}
