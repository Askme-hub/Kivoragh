import React,{useEffect,useRef,useState} from "react";
import {MessageCircle,RefreshCw,Send,ArrowLeft} from "lucide-react";
import {listChats,startChat,loadChat,markRead,send,block,report,watchChat} from "./chat-data";
import {parseProductTag,looksRisky} from "../../src/lib/chat-product";
import {useChatActivity} from "./chat-activity";
function useLive(load,key,ms){
 const [data,setData]=useState(null),[error,setError]=useState(false),[rev,retry]=useState(0);
 useEffect(()=>{let alive=true,running=false,controller;
 async function run(){if(running||document.visibilityState==="hidden")return;running=true;controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),20000);
 try{const v=await load(controller.signal);if(alive){setData(v);setError(false)}}catch{if(alive)setError(true)}finally{clearTimeout(timeout);running=false}}
 void run();const timer=setInterval(run,ms);document.addEventListener("visibilitychange",run);
 return()=>{alive=false;controller?.abort();clearInterval(timer);document.removeEventListener("visibilitychange",run)}},[key,rev]);
 return {data,error,refresh:()=>retry(n=>n+1)};
}
function Thread({user,id,product,onBack}){
 const {data,error,refresh}=useLive(s=>loadChat(user,id,s),id,5000);
 const activity=useChatActivity(id,user,data?.peer,!!data&&!data.blocked&&!error);
 const [text,setText]=useState(""),[tag,setTag]=useState(product),[busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[reason,setReason]=useState("");
 const lock=useRef(false),lastRead=useRef(""),lastId=useRef(null),bottom=useRef(null);
 useEffect(()=>watchChat(id,refresh),[id]);
 useEffect(()=>{if(!data||document.visibilityState!=="visible")return;
 const ids=data.messages.filter(m=>m.sender_id!==user&&!m.read).map(m=>m.id),sig=ids.join(",");
 if(sig&&sig!==lastRead.current){lastRead.current=sig;void markRead(user,id,ids).catch(()=>{lastRead.current=""})}
 const latest=data.messages.at(-1)?.id;if(latest!==lastId.current){lastId.current=latest;bottom.current?.scrollIntoView({block:"nearest"})}},[data,user,id]);
 async function act(fn,success){if(lock.current)return;lock.current=true;setBusy(true);setNotice("");try{await fn();setNotice(success);refresh()}catch(e){setNotice(e.message)}finally{lock.current=false;setBusy(false)}}
 return <section className="detail-panel chat-panel">
 <div className="chat-header"><button className="plain-icon" onClick={onBack} aria-label="Back to messages"><ArrowLeft size={20}/></button><div className="chat-heading"><h2>Conversation</h2><small>{activity.connected?(activity.online?"Online":"Not online in this chat"):"Live status unavailable"}</small></div><button className="plain-icon" onClick={refresh} aria-label="Refresh chat"><RefreshCw size={18}/></button></div>
 <p className="chat-warning">Use Kivora checkout only. Never share MoMo PINs or verification codes.</p>
 {error&&<button className="retry-button" onClick={refresh}>Connection issue · Refresh</button>}
 {!data&&!error&&<span className="spinner" role="status" aria-label="Loading messages"/>}
 <div className="chat-thread">{data?.messages.length===100&&<p className="auth-footnote">Latest 100 messages. Older messages are on the website.</p>}
 {data?.messages.map(m=>{const mine=m.sender_id===user,parsed=parseProductTag(m.body),order=m.body.startsWith("[[order:");return <article className={"chat-bubble "+(mine?"mine":"theirs")} key={m.id}>{parsed.productId&&<a href={"https://kivoragh.shop/products/"+encodeURIComponent(parsed.productId)} target="_blank" rel="noopener noreferrer">Tagged product ↗</a>}<p>{order?"Order card — view in website messages.":parsed.text}</p>{!order&&looksRisky(parsed.text)&&<small>Use official checkout only.</small>}<small>{new Date(m.created_at).toLocaleTimeString("en-GH",{hour:"2-digit",minute:"2-digit"})}{mine?" · "+(m.read?"Read":m.delivered?"Delivered":"Sent"):""}</small></article>})}<div ref={bottom}/></div>
 {activity.typing&&!data?.blocked&&<div className="typing-status" role="status" aria-live="polite"><span className="typing-dots" aria-hidden="true"><i/><i/><i/></span>Typing…</div>}
 {tag&&<p className="auth-footnote">Product attached <button className="text-button" onClick={()=>setTag(null)}>Remove</button></p>}
 {data?.blocked?<p className="chat-warning">Messaging is blocked in this conversation.</p>:<form className="chat-composer" onSubmit={e=>{e.preventDefault();if(!data||error)return;void act(async()=>{activity.stop();await send(user,id,text,tag);setText("");setTag(null)},"Message sent")}}><textarea aria-label="Message" placeholder="Type a message" maxLength={2000} value={text} onChange={e=>{const v=e.target.value;setText(v);if(v.trim())activity.type();else activity.stop()}} onBlur={activity.stop} disabled={busy||!data||error}/><button className="primary" aria-label="Send message" disabled={busy||!data||error||!text.trim()}><Send size={19}/></button></form>}
 {data&&<div className="chat-actions"><button className="text-button" disabled={busy} onClick={()=>{if(window.confirm(data.ownBlock?"Unblock user?":"Block user?")){activity.stop();void act(()=>block(user,id,!data.ownBlock),data.ownBlock?"Unblocked":"Blocked")}}}>{data.ownBlock?"Unblock":"Block user"}</button><button className="text-button" onClick={()=>setReason(reason?"":"Spam")}>Report chat</button></div>}
 {reason&&<form className="auth-form" onSubmit={e=>{e.preventDefault();if(window.confirm("Submit report to Kivora?"))void act(async()=>{await report(user,id,reason);setReason("")},"Report submitted")}}><label>Reason<select value={reason} onChange={e=>setReason(e.target.value)}>{["Spam","Harassment","Suspected fraud","Other"].map(x=><option key={x}>{x}</option>)}</select></label><button className="primary" disabled={busy}>Submit report</button></form>}
 {notice&&<p className="auth-message" role="status">{notice}</p>}
 </section>;
}
export default function MessagesPanel({user,initialProduct}){
 const [id,setId]=useState(null),[tag,setTag]=useState(null),[starting,setStarting]=useState(false),[message,setMessage]=useState("");
 const rows=useLive(s=>listChats(user.id,s),user.id,10000);
 useEffect(()=>{if(!initialProduct)return;let alive=true;setStarting(true);startChat(user.id,initialProduct).then(x=>{if(alive){setId(x);setTag(initialProduct)}}).catch(e=>{if(alive)setMessage(e.message)}).finally(()=>{if(alive)setStarting(false)});return()=>{alive=false}},[initialProduct,user.id]);
 if(id)return <Thread key={id} user={user.id} id={id} product={tag} onBack={()=>{setId(null);setTag(null);rows.refresh()}}/>;
 return <section className="detail-panel"><div className="chat-header"><h2><MessageCircle size={20}/> Messages</h2><button className="plain-icon" onClick={rows.refresh} aria-label="Refresh"><RefreshCw size={18}/></button></div>{starting&&<p>Opening seller conversation…</p>}{message&&<p role="alert" className="auth-error">{message}</p>}{rows.error&&<button className="retry-button" onClick={rows.refresh}>Couldn't load messages · Retry</button>}{!rows.data&&!rows.error&&<span className="spinner" role="status" aria-label="Loading conversations"/>}{rows.data?.length===0&&<p>No conversations yet. Open a product and choose Chat with seller.</p>}{rows.data?.map(r=><button className="account-row" key={r.id} onClick={()=>{setId(r.id);setTag(null)}}><MessageCircle size={20}/><span>{r.name}</span><small>{new Date(r.last_message_at).toLocaleDateString("en-GH")}</small></button>)}</section>;
}
