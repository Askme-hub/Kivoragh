import {SellerPickupBundles} from "@/components/SellerPickupBundles";
import {useState,useRef} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {Truck,Package,RefreshCw} from "lucide-react";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";

type Rates={partnership_id:string;small_fee:number;medium_fee:number;large_fee:number;enabled:boolean};
type Partner={id:string;station_name?:string;station_code?:string;rates?:Rates};
type Product={id:string;name:string;parcel_size:string|null};
const sizes=["small","medium","large"] as const;
async function rpc(name:string,args:Record<string,unknown>){const {data,error}=await(supabase as any).rpc(name,args);if(error)throw error;return data;}
function RateEditor({partner,refresh}:{partner:Partner;refresh:()=>Promise<unknown>}){
 const [fees,setFees]=useState(()=>[partner.rates?.small_fee,partner.rates?.medium_fee,partner.rates?.large_fee].map(v=>v==null?"":String(v)));
 const [enabled,setEnabled]=useState(partner.rates?.enabled??false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const lock=useRef(false);
 const valid=fees.every(v=>/^\d+(\.\d{1,2})?$/.test(v)&&Number(v)<=10000);
 async function save(){if(lock.current||!valid)return;if(!confirm("Save these seller-configured transport charges for this station? These settings do not activate customer payments."))return;lock.current=true;setBusy(true);setMessage("");try{await rpc("pickup_save_instant_rates",{_partnership_id:partner.id,_small_fee:Number(fees[0]),_medium_fee:Number(fees[1]),_large_fee:Number(fees[2]),_enabled:enabled});setMessage("Rates saved.");await refresh();}catch{setMessage("Unable to confirm save. Refresh and check the station agreement before retrying.");}finally{lock.current=false;setBusy(false);}}
 return <article className="space-y-3 rounded-xl border border-border bg-card p-4"><h3 className="font-bold">{partner.station_name??"Partner station"}</h3><p className="text-xs text-muted-foreground">{partner.station_code} · {partner.rates?"Saved configuration":"Not configured"}</p><div className="grid gap-3 sm:grid-cols-3">{sizes.map((size,i)=><label key={size} className="block text-sm font-semibold capitalize">{size} transport (GH₵)<Input className="mt-1 min-h-11" inputMode="decimal" placeholder="0.00" value={fees[i]} disabled={busy} onChange={e=>setFees(v=>v.map((x,j)=>i===j?e.target.value:x))}/></label>)}</div><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={enabled} disabled={busy} onChange={e=>setEnabled(e.target.checked)}/> Opt in to instant pricing when the feature is activated</label><Button type="button" disabled={busy||!valid} onClick={save}>{busy?"Saving…":"Save transportation rates"}</Button>{message&&<p role="status" className="text-sm">{message}</p>}</article>;
}
function ProductEditor({product,refresh}:{product:Product;refresh:()=>Promise<unknown>}){
 const [size,setSize]=useState(product.parcel_size??"manual"),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const lock=useRef(false);
 async function save(){if(lock.current)return;lock.current=true;setBusy(true);setMessage("");try{await rpc("pickup_save_instant_product_size",{_product_id:product.id,_parcel_size:size==="manual"?null:size});setMessage("Saved.");await refresh();}catch{setMessage("Unable to save classification. Refresh before retrying.");}finally{lock.current=false;setBusy(false);}}
 return <article className="space-y-2 rounded-xl border border-border p-3"><p className="break-words font-semibold">{product.name}</p><label className="block text-xs">Packed size for one unit<select className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm" value={size} disabled={busy} onChange={e=>setSize(e.target.value)}><option value="manual">Manual quotation</option>{sizes.map(s=><option key={s} value={s}>{s[0].toUpperCase()+s.slice(1)}</option>)}</select></label><Button type="button" variant="outline" disabled={busy||size===(product.parcel_size??"manual")} onClick={save}>{busy?"Saving…":"Save size"}</Button>{message&&<p role="status" className="text-xs">{message}</p>}</article>;
}
export function SellerPickupInstantRates({userId}:{userId:string}){
 const qc=useQueryClient();
 const [page,setPage]=useState(0),[partnerPage,setPartnerPage]=useState(0);
 const partners=useQuery({queryKey:["instant-pickup-rates",userId,partnerPage],retry:false,queryFn:async()=>{
 const r=await(supabase as any).from("seller_pickup_partnerships").select("id").eq("seller_id",userId).eq("status","active").order("id").range(partnerPage*25,partnerPage*25+24);
 if(r.error)throw r.error;const ids=(r.data??[]).map((p:{id:string})=>p.id);if(!ids.length)return [] as Partner[];
 const [names,rates]=await Promise.all([rpc("pickup_partnership_identities",{_partnership_ids:ids}),(supabase as any).from("pickup_instant_transport_rates").select("partnership_id,small_fee,medium_fee,large_fee,enabled").in("partnership_id",ids)]);
 if(rates.error)throw rates.error;
 return ids.map((id:string)=>({id,...(names??[]).find((p:{partnership_id:string})=>p.partnership_id===id),rates:(rates.data??[]).find((p:Rates)=>p.partnership_id===id)})) as Partner[];
 }});
 const products=useQuery({queryKey:["instant-pickup-products",userId,page],retry:false,queryFn:async()=>{
 const r=await supabase.from("products").select("id,name").eq("seller_id",userId).eq("approval_status","approved").order("id").range(page*25,page*25+24);if(r.error)throw r.error;
 const rows=r.data??[];if(!rows.length)return [] as Product[];
 const p=await(supabase as any).from("pickup_instant_product_profiles").select("product_id,parcel_size").in("product_id",rows.map(x=>x.id));if(p.error)throw p.error;
 return rows.map(x=>({...x,parcel_size:(p.data??[]).find((v:{product_id:string})=>v.product_id===x.id)?.parcel_size??null})) as Product[];
 }});
 return <section className="space-y-4"><header className="rounded-xl border border-border bg-card p-4"><h2 className="flex items-center gap-2 text-xl font-bold"><Truck size={22} className="text-primary"/> Instant pickup pricing setup</h2><p className="mt-2 text-sm text-muted-foreground">Configure actual transport charges separately from the agreed station handling fee. Instant quotations can use one classified unit or an exact seller-certified packing combination. Payments remain separate.</p></header>
 <section className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Partner transportation rates</h3><Button variant="outline" disabled={partners.isFetching} onClick={()=>partners.refetch()}><RefreshCw size={16}/>Refresh</Button></div>{partners.isPending?<p>Loading partners…</p>:partners.isError?<p role="alert" className="text-sm text-destructive">Unable to load rate setup. Ensure the database migration has been applied.</p>:<>{!partners.data.length&&<p className="text-sm text-muted-foreground">No active partnerships on this page.</p>}{partners.data.map(p=><RateEditor key={p.id+":"+JSON.stringify(p.rates)} partner={p} refresh={()=>qc.invalidateQueries({queryKey:["instant-pickup-rates",userId]})}/>)}<div className="flex justify-between"><Button variant="outline" disabled={!partnerPage||partners.isFetching} onClick={()=>setPartnerPage(p=>p-1)}>Previous</Button><Button variant="outline" disabled={partners.data.length<25||partners.isFetching} onClick={()=>setPartnerPage(p=>p+1)}>Next</Button></div></>}</section>
 <section className="space-y-3 rounded-xl border border-border bg-card p-4"><h3 className="flex items-center gap-2 font-bold"><Package size={20} className="text-primary"/> Product packing classification</h3><p className="text-sm text-muted-foreground">Select the actual sealed package size for a single unit, not the product category. Leave uncertain or oversized products on manual quotation.</p>{products.isPending?<p>Loading products…</p>:products.isError?<p role="alert" className="text-sm">Unable to load product setup. Refresh after applying the migration.</p>:<><div className="grid gap-2 sm:grid-cols-2">{products.data.map(p=><ProductEditor key={p.id+":"+p.parcel_size} product={p} refresh={()=>qc.invalidateQueries({queryKey:["instant-pickup-products",userId]})}/>)}</div>{!products.data.length&&<p className="text-sm">No approved products on this page.</p>}<div className="flex justify-between"><Button variant="outline" disabled={!page||products.isFetching} onClick={()=>setPage(p=>p-1)}>Previous</Button><Button variant="outline" disabled={products.data.length<25||products.isFetching} onClick={()=>setPage(p=>p+1)}>Next</Button></div></>}</section><SellerPickupBundles key={userId} userId={userId}/></section>;
}
