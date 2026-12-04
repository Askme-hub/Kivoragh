import React,{useEffect,useRef,useState} from "react";
import {accountClient} from "./catalogue";
import {loadAddresses} from "./account-data";
import {checkoutUrl} from "./cart-transfer";
const money=n=>"GH₵ "+Number(n).toFixed(2);
async function request(user,body,signal){
 const {data,error}=await accountClient.auth.getSession();
 if(error||data.session?.user.id!==user)throw Error("Sign in again.");
 const r=await fetch("https://kivoragh.shop/api/public/mobile-checkout-quote",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+data.session.access_token},body:JSON.stringify(body),credentials:"omit",cache:"no-store",signal});
 const v=await r.json().catch(()=>null);if(!r.ok||!v)throw Error(typeof v?.error==="string"?v.error:"Checkout preview unavailable.");return v;
}
export default function CheckoutPreview({user,cart,onBack,onAccount}){
 const items=Object.entries(cart).map(([product_id,qty])=>({product_id,qty}));
 const [addresses,setAddresses]=useState(null),[pickup,setPickup]=useState([]),[address,setAddress]=useState(""),[delivery,setDelivery]=useState("door"),[station,setStation]=useState(""),[coupon,setCoupon]=useState(""),[credit,setCredit]=useState(""),[schedule,setSchedule]=useState(""),[quote,setQuote]=useState(null),[error,setError]=useState(""),[busy,setBusy]=useState(true),[rev,retry]=useState(0);
 const lock=useRef(false),current=useRef(null),alive=useRef(true);
 const fingerprint=JSON.stringify({items,address,delivery,station,coupon,credit,schedule});
 current.current=fingerprint;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useEffect(()=>{
  const c=new AbortController(),timer=setTimeout(()=>c.abort(),25000);let active=true;setBusy(true);setError("");setQuote(null);setAddresses(null);
  Promise.all([loadAddresses(user,c.signal),request(user,{action:"options",items},c.signal)]).then(([a,v])=>{if(!active)return;setAddresses(a);setAddress(a.find(x=>x.is_default)?.id??a[0]?.id??"");setPickup(Array.isArray(v.pickup)?v.pickup:[]);setDelivery("door");setStation("")}).catch(e=>{if(active)setError(e.message||"Unable to check checkout options.")}).finally(()=>{clearTimeout(timer);if(active)setBusy(false)});
  return()=>{active=false;clearTimeout(timer);c.abort()};
 },[user,JSON.stringify(items),rev]);
 async function calculate(e){
  e.preventDefault();if(lock.current||busy||!address)return;lock.current=true;setBusy(true);setQuote(null);setError("");
  const c=new AbortController(),timer=setTimeout(()=>c.abort(),25000),key=fingerprint;
  try{
   const amount=credit===""?0:Number(credit);if(!Number.isFinite(amount)||amount<0)throw Error("Enter a valid credit amount.");
   const scheduled=schedule?new Date(schedule):null;
   if(scheduled&&(!Number.isFinite(scheduled.getTime())||scheduled.getTime()<=Date.now()))throw Error("Choose a future food-order time.");
   const q=await request(user,{action:"quote",items,address_id:address,delivery_type:delivery,pickup_station:delivery==="pickup"?station:undefined,coupon_code:coupon.trim()||undefined,credit_amount:amount,scheduled_for:scheduled?.toISOString()},c.signal);
   if(alive.current&&current.current===key)setQuote({data:q,key});
  }catch(e){if(alive.current)setError(e.message||"Could not verify checkout.")}
  finally{clearTimeout(timer);lock.current=false;if(alive.current)setBusy(false)}
 }
 const result=quote?.key===fingerprint?quote.data:null,url=checkoutUrl(cart);
 return <section className="detail-panel checkout-preview">
 <button className="text-button" onClick={onBack}>← Back to cart</button><h2>Delivery and payment preview</h2>
 <p className="auth-footnote">Review current delivery costs and discounts. This preview does not create an order or charge you.</p>
 {error&&<p className="auth-error" role="alert">{error}</p>}
 {!addresses?(busy?<div className="refresh-status"><span className="spinner" role="status" aria-label="Loading checkout"/> Checking options…</div>:<button className="retry-button" onClick={()=>retry(n=>n+1)}>Retry checkout</button>):addresses.length===0?<><p>Add a delivery address to continue.</p><button className="primary auth-submit" onClick={onAccount}>Open account addresses</button></>:<form className="auth-form" onSubmit={calculate}>
 <label>Delivery address<select value={address} required disabled={busy} onChange={e=>setAddress(e.target.value)}>{addresses.map(a=><option key={a.id} value={a.id}>{a.label||"Address"} · {a.city}, {a.region}</option>)}</select></label>
 <label>Delivery method<select value={delivery} disabled={busy} onChange={e=>{setDelivery(e.target.value);setStation(e.target.value==="pickup"?pickup[0]?.station||"":"")}}><option value="door">Door delivery</option>{pickup.length>0&&<option value="pickup">Pickup station</option>}</select></label>
 {delivery==="pickup"&&<label>Pickup station<select value={station} required disabled={busy} onChange={e=>setStation(e.target.value)}>{pickup.map(s=><option value={s.station} key={s.station}>{s.shop} · {s.station} ({money(s.fee)})</option>)}</select></label>}
 <label>Coupon code (optional)<input maxLength={50} value={coupon} disabled={busy} onChange={e=>setCoupon(e.target.value)}/></label>
 <label>Store credit to use (GH₵)<input type="number" min="0" step="0.01" value={credit} disabled={busy} onChange={e=>setCredit(e.target.value)} placeholder="0.00"/></label>
 <label>Scheduled food order (optional)<input type="datetime-local" value={schedule} disabled={busy} onChange={e=>setSchedule(e.target.value)}/></label>
 <button className="primary auth-submit" disabled={busy||!address}>{busy?<span className="spinner small" aria-label="Checking total"/>:null}{busy?"Checking total…":"Calculate order total"}</button>
 </form>}
 {result&&<div className="quote-summary"><h2>Order summary</h2>{result.items.map(i=><div className="quote-line" key={i.id}><span>{i.name} × {i.qty}</span><strong>{money(i.price*i.qty)}</strong></div>)}{[["Subtotal",result.subtotal],["Delivery",result.shipping],["Coupon savings",-result.discount],["Estimated store credit",-result.estimatedCredit],["Estimated amount due",result.estimatedDue]].map(([label,n])=><div className="quote-line" key={label}><span>{label}</span><strong>{money(n)}</strong></div>)}<p className="auth-footnote">Available credit: {money(result.creditBalance)}. {result.codRegionEligible?"Pay on Delivery may be available after phone verification.":"Online payment may be required."} Final eligibility and charges are checked again at payment.</p></div>}
 {url&&<a className="primary checkout-link" href={url} target="_blank" rel="noopener noreferrer">Continue to official website checkout ↗</a>}
 <p className="auth-footnote">The website receives product IDs and quantities only. Sign in with the same account there and reselect delivery, coupon and credit before confirming. No payment is made in this preview.</p>
 </section>;
}
