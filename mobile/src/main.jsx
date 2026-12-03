import React,{useEffect,useState,useRef} from "react";
import {createRoot} from "react-dom/client";
import {Capacitor} from "@capacitor/core";
import {App as NativeApp} from "@capacitor/app";
import {ArrowLeft,Search,House,RefreshCw,PackageOpen,WifiOff} from "lucide-react";
import {catalogue,productDetail,configured} from "./catalogue";
import "./styles.css";

const money=n=>typeof n==="number"&&Number.isFinite(n)?"GH₵ "+n.toFixed(2):"Price unavailable";
function Photo({src,name}){
  const [failed,setFailed]=useState(false);
  return src&&!failed?<img src={src} alt={name} loading="lazy" decoding="async" onError={()=>setFailed(true)}/>:<div className="photo-empty"><PackageOpen size={32}/><span>Photo unavailable</span></div>;
}
function Kivora(){
  const [tab,setTab]=useState("home");
  const [text,setText]=useState("");
  const [search,setSearch]=useState("");
  const [items,setItems]=useState([]);
  const [total,setTotal]=useState(null);
  const [offset,setOffset]=useState(0);
  const [next,setNext]=useState(0);
  const [selected,setSelected]=useState(null);
  const [detail,setDetail]=useState(null);
  const [detailError,setDetailError]=useState(false);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState(false);
  const [revision,refresh]=useState(0);
  const [online,setOnline]=useState(navigator.onLine);
  const backState=useRef({});
  backState.current={selected,tab};
  useEffect(()=>{
    const update=()=>{setOnline(navigator.onLine);if(navigator.onLine)refresh(n=>n+1);};
    window.addEventListener("online",update);window.addEventListener("offline",update);
    return()=>{window.removeEventListener("online",update);window.removeEventListener("offline",update);};
  },[]);
  useEffect(()=>{
    if(!Capacitor.isNativePlatform())return;
    const listener=NativeApp.addListener("backButton",()=>{
      if(backState.current.selected)setSelected(null);
      else if(backState.current.tab!=="home"){setTab("home");setSearch("");setText("");setOffset(0);setItems([]);}
      else void NativeApp.minimizeApp();
    });
    const resume=NativeApp.addListener("appStateChange",({isActive})=>{if(isActive){setOffset(0);refresh(n=>n+1);}});
    return()=>{void listener.then(h=>h.remove());void resume.then(h=>h.remove());};
  },[]);
  useEffect(()=>{
    if(!configured||!online)return;
    const controller=new AbortController();
    setLoading(true);setError(false);
    catalogue({search,offset,signal:controller.signal}).then(result=>{
      if(controller.signal.aborted)return;
      setItems(prev=>offset===0?result.items:[...new Map([...prev,...result.items].map(p=>[p.id,p])).values()]);
      setTotal(result.total);setNext(result.next);
    }).catch(()=>{if(!controller.signal.aborted)setError(true);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[search,offset,revision,online]);
  useEffect(()=>{
    if(!selected||!configured||!online)return;
    const controller=new AbortController();
    setDetail(null);setDetailError(false);
    productDetail(selected,controller.signal).then(p=>{if(!controller.signal.aborted){setDetail(p);if(!p)setDetailError(true);}}).catch(()=>{if(!controller.signal.aborted)setDetailError(true);});
    return()=>controller.abort();
  },[selected,revision,online]);
  function goHome(){setSelected(null);setTab("home");setText("");setSearch("");setOffset(0);refresh(n=>n+1);}
  function submit(e){e.preventDefault();setSelected(null);setOffset(0);setItems([]);setSearch(text.trim());refresh(n=>n+1);}
  function retry(){setOffset(0);refresh(n=>n+1);}
  return <div className="app">
    <header><div className="brand">{selected?<button aria-label="Back" className="icon" onClick={()=>setSelected(null)}><ArrowLeft/></button>:<span className="brand-mark">k</span>}<strong>kivora</strong><span className="header-label">Ghana</span></div>
      {!selected&&<form className="search" onSubmit={submit}><Search size={18}/><input aria-label="Search products" value={text} onChange={e=>setText(e.target.value)} placeholder="Search Kivora"/><button type="submit">Search</button></form>}
    </header>
    <main>
      <div className="preview">Development preview · Browse-only · Not a public release</div>
      {!online?<section className="empty"><WifiOff size={32}/><h2>No internet connection</h2><p>Reconnect to see current products and prices.</p><button onClick={retry}>Retry</button></section>:!configured?<section className="empty"><PackageOpen size={36}/><h2>Connect Kivora</h2><p>The mobile build needs the existing public database URL and publishable key. No products are simulated.</p></section>:selected?<section className="detail">
        {detailError?<div className="empty"><h2>Product unavailable</h2><button onClick={retry}>Retry</button></div>:!detail?<p role="status">Loading product…</p>:<><div className="detail-photo"><Photo key={detail.image_url} src={detail.image_url} name={detail.name}/></div><p className="category">{detail.category||"Kivora marketplace"}</p><h1>{detail.name}</h1><strong className="price">{money(detail.price)}</strong>{detail.old_price>detail.price&&detail.price!==null&&<del>{money(detail.old_price)}</del>}<p>{detail.stock>0&&detail.price!==null?"In stock":"Unavailable"}</p><p className="description">{detail.description||"No description provided."}</p><div className="notice">Ordering and account features are not enabled in this development build.</div></>}
      </section>:<>
        <section className="intro"><div><small>SHOP KIVORA</small><h1>{search?"Results for “"+search+"”":"Discover something new"}</h1><p>{search?"Available products":"Explore available products from our marketplace."}</p></div><button className="icon" onClick={retry} aria-label="Refresh products"><RefreshCw size={20}/></button></section>
        {error?<section className="empty"><h2>Products could not load</h2><p>Check your connection and try again.</p><button onClick={retry}>Retry</button></section>:<><div className="grid">{items.map(p=><button type="button" className="product" key={p.id} onClick={()=>setSelected(p.id)}><div className="photo"><Photo key={p.image_url} src={p.image_url} name={p.name}/></div><div className="product-info"><span>{p.name}</span><strong>{money(p.price)}</strong>{p.old_price>p.price&&<del>{money(p.old_price)}</del>}</div></button>)}</div>
        {loading&&<p className="status" role="status">Loading products…</p>}{!loading&&!items.length&&<section className="empty"><PackageOpen size={32}/><h2>No available products</h2><p>Try another keyword or check again soon.</p></section>}{!loading&&total!==null&&next<total&&<button className="load" onClick={()=>setOffset(next)}>Load more</button>}</>}
      </>}
    </main>
    <nav aria-label="Main navigation"><button className={tab==="home"?"active":""} onClick={goHome}><House size={22}/>Home</button><button className={tab==="search"?"active":""} onClick={()=>{setSelected(null);setTab("search");document.querySelector("input")?.focus();}}><Search size={22}/>Search</button></nav>
  </div>;
}
createRoot(document.getElementById("root")).render(<Kivora/>);
