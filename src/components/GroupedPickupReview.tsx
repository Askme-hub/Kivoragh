import {useState} from "react";
import {GroupedInstantPickupReview} from "@/components/GroupedInstantPickupReview";
import {useServerFn} from "@tanstack/react-start";
import {useQuery} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {reviewGroupedPickupQuotes} from "@/lib/grouped-checkout.functions";
type Shop={seller_id:string;name:string;items:{product_id:string;qty:number}[];quote_id:string};
const money=(n:number)=>"GH₵ "+n.toFixed(2);
type Props={shops:Shop[];accountId:string;location:{addressId:string;region:string;town:string};contact?:{name:string;phone:string}};
export function GroupedPickupReview(props:Props){
 if(props.shops.some(s=>s.quote_id.startsWith("instant:")))return <GroupedInstantPickupReview {...props}/>;
 if(props.shops.length<2)return null;
 return <ManualGroupedPickupReview {...props}/>;
}
function ManualGroupedPickupReview({shops,accountId,location}:Props){
 const review=useServerFn(reviewGroupedPickupQuotes);
 const [opened,setOpened]=useState(false);
 const ready=shops.length>=2&&shops.length<=30&&shops.every(s=>s.quote_id&&s.items.length>0);
 const signature=JSON.stringify(shops.map(s=>[s.seller_id,s.quote_id,s.items.map(i=>[i.product_id,i.qty]).sort()]));
 const q=useQuery({queryKey:["grouped-pickup-review",accountId,signature,location.addressId,location.region,location.town],enabled:opened&&ready,retry:false,refetchInterval:30000,queryFn:()=>review({data:{location,shops:shops.map(({seller_id,quote_id,items})=>({seller_id,quote_id,items}))}})});
 const r=q.data;
 return <section className="mt-3 space-y-3 rounded-xl border border-primary/30 bg-card p-4"><h2 className="font-bold">Master pickup checkout</h2><p className="text-xs text-muted-foreground">Choose one confirmed quotation for every shop. All products and fees will be combined into one payment. No individual seller payments are needed.</p><p className="text-sm font-semibold">{shops.filter(s=>s.quote_id).length} of {shops.length} shops selected</p><Button type="button" disabled={!ready||q.isFetching} onClick={()=>{if(opened)void q.refetch();else setOpened(true);}}>{q.isFetching?"Checking totals…":"Review combined checkout"}</Button>{opened&&q.isError&&<p role="alert" className="text-xs text-destructive">Unable to verify all quotations. Check expiry, current prices and selected stations, then retry.</p>}{opened&&ready&&q.isSuccess&&r&&<><div className="space-y-2">{r.reviews.map(v=><article key={v.quote_id} className="rounded-lg border border-border p-3 text-xs space-y-1"><p className="font-bold">{shops.find(s=>s.seller_id===v.seller_id)?.name}</p><p>{v.station_name} · {v.station_code}</p><p>{v.station_address}</p>{v.items.map(i=><div key={i.product_id} className="flex justify-between gap-2"><span>{i.name} × {i.qty}</span><span>{money(i.price*i.qty)}</span></div>)}<p>Handling {money(v.handling_fee)} · Transport {money(v.transport_fee)}</p><p className="font-semibold">Shop total: {money(v.total)}</p><p>Expires {new Date(v.quote_expires_at).toLocaleString("en-GH")}</p></article>)}</div>{[["Products",r.product_subtotal],["Station handling",r.handling_fee],["Transport",r.transport_fee],["Master total",r.total]].map(([label,value])=><div className="flex justify-between gap-2 text-sm font-semibold" key={String(label)}><span>{label}</span><span>{money(Number(value))}</span></div>)}<p className="rounded-lg bg-muted p-3 text-xs">Master payment is not open yet. This review does not create orders or charge your account.</p></>}</section>;
}
