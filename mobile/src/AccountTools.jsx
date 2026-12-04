import React,{useEffect,useRef,useState} from "react";
import {ArrowLeft,Package,MapPin,Pencil,Gift,HelpCircle,ChevronRight,RefreshCw,Bell} from "lucide-react";
import {loadOrders,loadAddresses,addAddress,deleteAddress,saveName,loadNotifications,markNotificationRead} from "./account-data";
import {enablePush,disablePush,pushAvailable} from "./push";
import OrderDetail from "./OrderDetail";
const regions=["Greater Accra","Ashanti","Western","Central","Eastern","Volta","Northern","Upper East","Upper West","Bono","Bono East","Ahafo","Western North","Oti","Savannah","North East"];
const empty={label:"Home",full_name:"",phone:"",region:"",city:"",address:"",notes:""};
function Loader(){return <div className="refresh-status"><span className="spinner small" role="status" aria-label="Loading"/> Checking…</div>}
function useRows(fn,id){
 const [state,setState]=useState({rows:null,error:false}),[rev,refresh]=useState(0);
 useEffect(()=>{const c=new AbortController();setState({rows:null,error:false});const timer=setTimeout(()=>{c.abort();setState({rows:null,error:true})},20000);fn(id,c.signal).then(rows=>{if(!c.signal.aborted)setState({rows,error:false})}).catch(()=>{if(!c.signal.aborted)setState({rows:null,error:true})}).finally(()=>clearTimeout(timer));return()=>{clearTimeout(timer);c.abort()}},[id,rev]);
 return {...state,retry:()=>refresh(n=>n+1)};
}
function Orders({id}){
 const {rows,error,retry}=useRows(loadOrders,id),[filter,setFilter]=useState("all"),[selected,setSelected]=useState(null);
 if(selected)return <OrderDetail key={selected} user={id} id={selected} onBack={()=>{setSelected(null);retry()}}/>;
 const filtered=rows?.filter(o=>filter==="all"||(filter==="completed"?["completed","delivered"].includes(o.display_status):filter==="cancelled"?o.status==="cancelled":!["completed","delivered","cancelled"].includes(o.display_status)));
 return <section className="detail-panel"><h2>Order history <button className="plain-icon" onClick={retry} aria-label="Refresh orders"><RefreshCw size={17}/></button></h2><div className="order-filters">{["all","ongoing","completed","cancelled"].map(f=><button key={f} className={filter===f?"chosen":""} onClick={()=>setFilter(f)}>{f}</button>)}</div>
 {error?<button className="retry-button" onClick={retry}>Unable to load orders · Retry</button>:!rows?<Loader/>:filtered.length===0?<p>No orders in this view.</p>:filtered.map(o=><article className="order-record" key={o.id}><div><strong>#{o.order_number}</strong><span>{String(o.display_status).replaceAll("_"," ")}</span></div><p>{o.order_items?.[0]?.name||"Order"} · {o.item_count} items</p><p>{new Date(o.created_at).toLocaleDateString("en-GH")} · Payment: {String(o.payment_status||"unknown").replaceAll("_"," ")}</p><div><strong>GH₵ {Number(o.total).toFixed(2)}</strong><button className="text-button" onClick={()=>setSelected(o.id)}>View details <ChevronRight size={14}/></button></div></article>)}
 {rows?.length===100&&<p>Showing 100 recent orders. See all orders on the website.</p>}</section>;
}
function Addresses({id}){
 const {rows,error,retry}=useRows(loadAddresses,id),[form,setForm]=useState(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState(""),[confirm,setConfirm]=useState(null);
 const lock=useRef(false);
 async function mutate(fn){if(lock.current)return;lock.current=true;setBusy(true);setMsg("");try{await fn();setForm(null);setConfirm(null);retry()}catch(e){setMsg(e.message)}finally{lock.current=false;setBusy(false)}}
 return <section className="detail-panel"><h2>Delivery addresses</h2>{error?<button className="retry-button" onClick={retry}>Unable to load addresses · Retry</button>:!rows?<Loader/>:rows.length===0?<p>No saved addresses.</p>:rows.map(a=><article key={a.id} className="order-record"><strong>{a.label||"Address"} {a.is_default?"· Default":""}</strong><p>{a.full_name} · {a.phone}</p><p>{a.address}, {a.city}, {a.region}</p>{a.pickup_station&&<p>Pickup: {a.pickup_station}</p>}{confirm===a.id?<div className="list-actions"><button disabled={busy} className="text-button" onClick={()=>setConfirm(null)}>Keep</button><button disabled={busy} className="primary" onClick={()=>mutate(()=>deleteAddress(id,a.id))}>Confirm removal</button></div>:<button disabled={busy} className="text-button" onClick={()=>setConfirm(a.id)}>Remove</button>}</article>)}
 {!form?<button disabled={busy} className="primary auth-submit" onClick={()=>setForm({...empty})}>Add delivery address</button>:<form className="auth-form" onSubmit={e=>{e.preventDefault();void mutate(()=>addAddress(id,form))}}>
 {[[ "label","Label",40],["full_name","Full name",100],["phone","Phone",20],["city","Town / city",80],["address","Street address / landmark",500],["notes","Delivery notes (optional)",500]].map(([key,label,max])=><label key={key}>{label}<input required={key!=="notes"} type={key==="phone"?"tel":"text"} maxLength={max} value={form[key]} onChange={e=>setForm(f=>({...f,[key]:e.target.value}))}/></label>)}
 <label>Region<select required value={form.region} onChange={e=>setForm(f=>({...f,region:e.target.value}))}><option value="">Choose region</option>{regions.map(r=><option key={r}>{r}</option>)}</select></label>
 <button disabled={busy} className="primary auth-submit">{busy?"Saving…":"Save address"}</button><button type="button" disabled={busy} className="text-button" onClick={()=>setForm(null)}>Cancel</button></form>}
 {msg&&<p className="auth-error" role="alert">{msg}</p>}<p className="auth-footnote">Pickup station, map selection and default-address changes are available in website checkout/settings.</p></section>;
}
function Profile({user}){
 const [name,setName]=useState(user.user_metadata?.display_name||""),[msg,setMsg]=useState(""),[busy,setBusy]=useState(false);
 return <section className="detail-panel"><h2>Edit profile</h2><form className="auth-form" onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setMsg("");try{await saveName(user.id,name);setMsg("Profile saved. Return to your account to refresh.")}catch(e){setMsg(e.message)}finally{setBusy(false)}}}><label>Display name<input required minLength={2} maxLength={80} value={name} onChange={e=>setName(e.target.value)}/></label><button disabled={busy} className="primary auth-submit">{busy?"Saving…":"Save name"}</button>{msg&&<p role="status">{msg}</p>}</form><p className="auth-footnote">Other profile changes are available in website settings.</p></section>;
}
function Notifications({id}){
 const {rows,error,retry}=useRows(loadNotifications,id),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const lock=useRef(false);
 useEffect(()=>{const timer=setInterval(()=>{if(document.visibilityState==="visible"&&!lock.current)retry()},30000);return()=>clearInterval(timer)},[id]);
 async function action(fn,success){if(lock.current)return;lock.current=true;setBusy(true);setMessage("");try{await fn();setMessage(success);retry()}catch(e){setMessage(e.message)}finally{lock.current=false;setBusy(false)}}
 return <section className="detail-panel"><h2>Notifications</h2><p className="auth-footnote">Account alerts are loaded from Kivora. Device alerts contain no private message content.</p>
 <button className="primary auth-submit" disabled={busy||!pushAvailable()} onClick={()=>void action(()=>enablePush(id),"Device registration accepted. Delivery still requires the configured FCM worker.")}>Enable device notifications</button>
 <button className="text-button" disabled={busy||!pushAvailable()} onClick={()=>void action(disablePush,"Device notifications disabled.")}>Disable device notifications</button>
 {!pushAvailable()&&<p className="auth-footnote">Android push plugin is not included in this build.</p>}
 <button className="text-button" disabled={busy} onClick={retry}>Refresh inbox</button>
 {error?<button className="retry-button" onClick={retry}>Unable to load notifications · Retry</button>:!rows?<Loader/>:!rows.length?<p>No notifications yet.</p>:rows.map(n=><article className="order-record" key={n.id}><div><strong>{n.title}</strong>{!n.read&&<span>New</span>}</div><p>{n.body}</p><p>{new Date(n.created_at).toLocaleString("en-GH")}</p>{!n.read&&<button className="text-button" disabled={busy} onClick={()=>void action(()=>markNotificationRead(id,n.id),"Marked as read")}>Mark as read</button>}</article>)}
 {message&&<p className="auth-message" role="status">{message}</p>}<p className="auth-footnote">Latest 30 notifications. Device registration expires after seven days; enable again to renew.</p></section>;
}

export default function AccountTools({user}){
 const [screen,setScreen]=useState("");
 const options=[["orders","My orders",Package],["addresses","Delivery addresses",MapPin],["profile","Edit profile",Pencil],["notifications","Notifications",Bell]];
 return <>{screen?<><button className="text-button" onClick={()=>setScreen("")}><ArrowLeft size={18}/> Back to account tools</button>{screen==="orders"?<Orders id={user.id}/>:screen==="addresses"?<Addresses id={user.id}/>:screen==="notifications"?<Notifications id={user.id}/>:<Profile user={user}/>}</>:<>{options.map(([id,label,Icon])=><button className="account-row" key={id} onClick={()=>setScreen(id)}><Icon size={20}/>{label}<ChevronRight size={18}/></button>)}<a className="account-row external-account" href="https://kivoragh.shop/referrals" target="_blank" rel="noopener noreferrer"><Gift size={20}/> Invite & earn <small>Website ↗</small></a><a className="account-row external-account" href="https://kivoragh.shop/settings" target="_blank" rel="noopener noreferrer"><Pencil size={20}/> Account settings <small>Website ↗</small></a></>}<a className="account-row external-account" href="https://kivoragh.shop/help" target="_blank" rel="noopener noreferrer"><HelpCircle size={20}/> Help & support <small>Website ↗</small></a></>;
}
