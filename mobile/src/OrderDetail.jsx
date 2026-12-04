import React,{useEffect,useRef,useState} from "react";
import {ArrowLeft,RefreshCw} from "lucide-react";
import {loadOrderDetail} from "./account-data";
import {verifyPayment} from "./payment-recovery";
const label=v=>String(v??"Unknown").replaceAll("_"," ");
const money=v=>Number.isFinite(Number(v))?"GH₵ "+Number(v).toFixed(2):"Unavailable";
const date=v=>v?new Date(v).toLocaleString("en-GH"):"";
export default function OrderDetail({user,id,onBack}){
 const [data,setData]=useState(null),[error,setError]=useState(false),[busy,setBusy]=useState(true),[revision,retry]=useState(0);
 useEffect(()=>{let active=true,running=false,controller;
  async function load(){if(running||document.visibilityState==="hidden")return;running=true;setBusy(true);controller=new AbortController();const t=setTimeout(()=>controller.abort(),20000);
   try{const v=await loadOrderDetail(user,id,controller.signal);if(active){setData(v);setError(false)}}catch{if(active)setError(true)}finally{clearTimeout(t);running=false;if(active)setBusy(false)}
  }
  void load();const interval=setInterval(load,15000);document.addEventListener("visibilitychange",load);
  return()=>{active=false;controller?.abort();clearInterval(interval);document.removeEventListener("visibilitychange",load)};
 },[user,id,revision]);
 const [checking,setChecking]=useState(false),[paymentMessage,setPaymentMessage]=useState("");
 const checkLock=useRef(false),checkController=useRef(null),mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;checkController.current?.abort()}},[user,id]);
 async function checkPayment(){
  if(checkLock.current)return;checkLock.current=true;setChecking(true);setPaymentMessage("");const c=new AbortController();checkController.current=c;const t=setTimeout(()=>c.abort(),25000);
  try{const result=await verifyPayment(user,id,c.signal);if(mounted.current){setPaymentMessage(result.message);retry(n=>n+1)}}catch(e){if(mounted.current)setPaymentMessage(e.name==="AbortError"?"Verification timed out. Do not pay again; check your existing order.":e.message)}finally{clearTimeout(t);checkLock.current=false;if(mounted.current)setChecking(false)}
 }
 const o=data?.order,f=data?.food;
 return <section className="detail-panel order-detail"><div className="chat-header"><button className="plain-icon" aria-label="Back to orders" onClick={onBack}><ArrowLeft size={20}/></button><h2>Order details</h2><button className="plain-icon" aria-label="Refresh order" disabled={busy} onClick={()=>retry(n=>n+1)}>{busy?<span className="spinner small"/>:<RefreshCw size={18}/>}</button></div>
 {error&&<p className="auth-error" role="alert">Could not refresh order. Displayed information may be outdated.</p>}
 {!o&&!error&&<span className="spinner" role="status" aria-label="Loading order"/>}
 {o&&<><h3>#{o.order_number}</h3><p className="auth-footnote">{date(o.created_at)}</p><div className="quote-line"><span>Order status</span><strong>{label(["cancelled","pending_payment"].includes(o.status)?o.status:f?.status??o.status)}</strong></div><div className="quote-line"><span>Payment status</span><strong>{label(o.payment_status)}</strong></div><div className="quote-line"><span>Payment method</span><strong>{label(o.payment_method)}</strong></div>
 {o.payment_method==="online"&&["pending","failed"].includes(o.payment_status)&&<><p className="chat-warning">Check the existing payment before attempting another payment.</p><button className="primary auth-submit" disabled={checking} onClick={()=>void checkPayment()}>{checking?<span className="spinner small" role="status" aria-label="Verifying payment"/>:null}{checking?"Verifying payment…":"Verify existing payment"}</button></>}{paymentMessage&&<p role="status" className="auth-message">{paymentMessage}</p>}
 {o.refund_status&&o.refund_status!=="none"&&<p>Refund status: {label(o.refund_status)}</p>}
 <h3>Items</h3>{o.order_items?.map(i=><article key={i.id} className="order-record"><strong>{i.name} × {i.qty}</strong><p>{money(i.price*i.qty)} · {label(i.fulfillment_status)}</p>{i.tracking_note&&<p>{i.tracking_note}</p>}{i.rider_name&&<p>Rider: {i.rider_name}</p>}{i.rider_phone&&<p>Contact: {i.rider_phone}</p>}</article>)}
 <h3>Delivery</h3><p>{label(o.delivery_type)}</p><p>{o.delivery_type==="pickup"?o.pickup_station:[o.delivery_address,o.delivery_city,o.delivery_region].filter(Boolean).join(", ")}</p>{f?.requested_for&&<p>Scheduled for {date(f.requested_for)}</p>}
 <h3>Payment breakdown</h3>{[["Delivery fee",o.shipping_fee],["Discount",o.discount],["Order total",o.total],["Store credit applied",o.store_credit_applied],["Amount paid",o.amount_paid]].map(([k,v])=><div key={k} className="quote-line"><span>{k}</span><strong>{v==null?"Not recorded":money(v)}</strong></div>)}
 <h3>Tracking history</h3>{data.timeline.length?data.timeline.map((h,i)=><div className="tracking-entry" key={h.status+":"+h.created_at+":"+i}><strong>{label(h.status)}</strong><small>{date(h.created_at)}</small></div>):<p>No tracking updates recorded yet.</p>}
 <a className="primary checkout-link" href={"https://kivoragh.shop/orders/"+encodeURIComponent(o.id)} target="_blank" rel="noopener noreferrer">Payment recovery, returns and full order services ↗</a>
 </>}
 </section>;
}
