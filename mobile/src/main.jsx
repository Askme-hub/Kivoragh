import React,{useEffect,useState,useRef} from "react";
import {createRoot} from "react-dom/client";
import {Capacitor} from "@capacitor/core";
import {App as NativeApp} from "@capacitor/app";
import {ArrowLeft,Search,House,RefreshCw,PackageOpen,WifiOff,LayoutGrid,Zap} from "lucide-react";
import {catalogue,productDetail,configured,categories,banners} from "./catalogue";
import "./styles.css";

const money=n=>typeof n==="number"&&Number.isFinite(n)?"GH₵ "+n.toFixed(2):"Price unavailable";
function Photo({src,name,fallback}){
  const [failed,setFailed]=useState([]);
  const current=[src,fallback].find(url=>url&&!failed.includes(url));
  return current?<img src={current} alt={name} loading="lazy" decoding="async" onError={()=>setFailed(old=>[...old,current])}/>:<div className="photo-empty"><PackageOpen size={32}/><span>Photo unavailable</span></div>;
}
function Kivora(){
  const [tab,setTab]=useState("home");
  const [text,setText]=useState("");
  const [search,setSearch]=useState("");
  const [category,setCategory]=useState("");
  const [promotion,setPromotion]=useState(false);
  const [categoryList,setCategoryList]=useState([]);
  const [bannerList,setBannerList]=useState([]);
  const [categoryError,setCategoryError]=useState(false);
  const [bannerError,setBannerError]=useState(false);
  const [items,setItems]=useState([]);
  const [hasMore,setHasMore]=useState(false);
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
  backState.current={selected,tab,category,promotion,search};
  useEffect(()=>{
    const update=()=>{setOnline(navigator.onLine);if(navigator.onLine){setOffset(0);refresh(n=>n+1);}};
    window.addEventListener("online",update);window.addEventListener("offline",update);
    return()=>{window.removeEventListener("online",update);window.removeEventListener("offline",update);};
  },[]);
  useEffect(()=>{
    if(!Capacitor.isNativePlatform())return;
    const listener=NativeApp.addListener("backButton",()=>{
      if(backState.current.selected)setSelected(null);
      else if(backState.current.tab!=="home"||backState.current.category||backState.current.promotion||backState.current.search){goHome();}
      else void NativeApp.minimizeApp();
    });
    const resume=NativeApp.addListener("appStateChange",({isActive})=>{if(isActive){setOffset(0);refresh(n=>n+1);}});
    return()=>{void listener.then(h=>h.remove());void resume.then(h=>h.remove());};
  },[]);
  useEffect(()=>{
    if(!configured||!online)return;
    const controller=new AbortController();
    setLoading(true);setError(false);
    catalogue({search,category,promotion,offset,signal:controller.signal}).then(result=>{
      if(controller.signal.aborted)return;
      setItems(prev=>offset===0?result.items:[...new Map([...prev,...result.items].map(p=>[p.id,p])).values()]);
      setHasMore(result.hasMore);setNext(result.next);
    }).catch(()=>{if(!controller.signal.aborted)setError(true);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[search,category,promotion,offset,revision,online]);
  useEffect(()=>{
    if(!configured||!online)return;
    const controller=new AbortController();
    setCategoryError(false);setBannerError(false);
    categories(controller.signal).then(rows=>{if(!controller.signal.aborted)setCategoryList(rows);}).catch(()=>{if(!controller.signal.aborted)setCategoryError(true);});
    banners(controller.signal).then(rows=>{if(!controller.signal.aborted)setBannerList(rows);}).catch(()=>{if(!controller.signal.aborted)setBannerError(true);});
    return()=>controller.abort();
  },[revision,online]);
  useEffect(()=>{
    if(!selected||!configured||!online)return;
    const controller=new AbortController();
    setDetail(null);setDetailError(false);
    productDetail(selected,controller.signal).then(p=>{if(!controller.signal.aborted){setDetail(p);if(!p)setDetailError(true);}}).catch(()=>{if(!controller.signal.aborted)setDetailError(true);});
    return()=>controller.abort();
  },[selected,revision,online]);
  useEffect(()=>{
    if(!configured||!online)return;
    const timer=window.setInterval(()=>{
      if(document.visibilityState==="visible"&&!loading&&(offset===0||selected)){
        setOffset(0);refresh(n=>n+1);
      }
    },60_000);
    return()=>window.clearInterval(timer);
  },[online,offset,selected,loading]);
  function goHome(){setSelected(null);setTab("home");setText("");setSearch("");setCategory("");setPromotion(false);setOffset(0);setItems([]);refresh(n=>n+1);}
  function chooseCategory(name){setSelected(null);setTab("categories");setCategory(name);setSearch("");setText("");setPromotion(false);setOffset(0);setItems([]);refresh(n=>n+1);}
  function showDeals(){setSelected(null);setTab("home");setCategory("");setSearch("");setText("");setPromotion(true);setOffset(0);setItems([]);refresh(n=>n+1);}
  function submit(e){e.preventDefault();setSelected(null);setTab("search");setCategory("");setPromotion(false);setOffset(0);setItems([]);setSearch(text.trim());refresh(n=>n+1);}
  function retry(){setOffset(0);refresh(n=>n+1);}
  return <div className="app">
    <header><div className="brand">{selected?<button aria-label="Back" className="icon" onClick={()=>setSelected(null)}><ArrowLeft/></button>:<img className="brand-logo" src="./kivora-icon.png" alt=""/>}<strong>kivora</strong><span className="header-label">Ghana</span></div>
      {!selected&&<form className="search" onSubmit={submit}><Search size={18}/><input aria-label="Search products" value={text} onChange={e=>setText(e.target.value)} placeholder="Search Kivora"/><button type="submit">Search</button></form>}
    </header>
    <main>
      <div className="preview">Development preview · Browse-only · Not a public release</div>
      {!online?<section className="empty"><WifiOff size={32}/><h2>No internet connection</h2><p>Reconnect to see current products and prices.</p><button onClick={retry}>Retry</button></section>:!configured?<section className="empty"><PackageOpen size={36}/><h2>Connect Kivora</h2><p>The mobile build needs the existing public database URL and publishable key. No products are simulated.</p></section>:selected?<section className="detail">
        {detailError?<div className="empty"><h2>Product unavailable</h2><button onClick={retry}>Retry</button></div>:!detail?<p role="status">Loading product…</p>:<><div className="detail-photo"><Photo key={detail.image_url} src={detail.image_url} name={detail.name}/></div><p className="category">{detail.category||"Kivora marketplace"}</p><h1>{detail.name}</h1><strong className="price">{money(detail.price)}</strong>{detail.old_price>detail.price&&detail.price!==null&&<del>{money(detail.old_price)}</del>}<p>{detail.stock>0&&detail.price!==null?"In stock":"Unavailable"}</p><p className="description">{detail.description||"No description provided."}</p><div className="notice">Ordering and account features are not enabled in this development build.</div></>}
      </section>:<>
        {tab==="home"&&!search&&!promotion&&!category&&<>{bannerList.length>0&&<section className="banner-rail" aria-label="Current marketplace banners">{bannerList.map(b=><div className="banner" key={b.id}><Photo key={b.image_url} src={b.image_url} name={b.title||"Kivora promotion"}/></div>)}</section>}{bannerError&&<p className="status">Banners unavailable. <button onClick={retry}>Retry</button></p>}<button className="deals" onClick={showDeals}><Zap size={22}/><span>Flash sales & offers</span><span>Explore ›</span></button></>}
        {(tab==="home"&&!promotion&&!search||tab==="categories")&&<section className="category-section"><div className="section-head"><h2>Shop by category</h2>{tab==="home"&&<button onClick={()=>chooseCategory("")}>See all</button>}</div>{categoryError?<p className="status">Categories unavailable. <button onClick={retry}>Retry</button></p>:<div className={tab==="home"?"category-rail":"category-grid"}>{(tab==="home"?categoryList.slice(0,12):categoryList).map(c=><button key={c.id} className={category===c.name?"category-tile chosen":"category-tile"} onClick={()=>chooseCategory(c.name)}><div className="category-photo">{c.image_url||c.fallback_image?<Photo key={String(c.image_url)+String(c.fallback_image)} src={c.image_url} fallback={c.fallback_image} name=""/>:<LayoutGrid size={24}/>}</div><span>{c.name}</span></button>)}</div>}{category&&<button className="clear-filter" onClick={()=>chooseCategory("")}>Clear category ×</button>}</section>}
        <section className="intro"><div><small>SHOP KIVORA</small><h1>{promotion?"Flash sales":category|| (search?"Results for “"+search+"”":"Discover something new")}</h1><p>Available products</p></div><button className="icon" onClick={retry} aria-label="Refresh products"><RefreshCw size={20}/></button></section>
        {error?<section className="empty"><h2>Products could not load</h2><p>The catalogue request failed or timed out. Check your connection and try again.</p><button onClick={retry}>Retry</button></section>:<><div className="grid">{items.map(p=><button type="button" className="product" key={p.id} onClick={()=>setSelected(p.id)}><div className="photo"><Photo key={p.image_url} src={p.image_url} name={p.name}/></div><div className="product-info"><span>{p.name}</span><strong>{money(p.price)}</strong>{p.old_price>p.price&&<del>{money(p.old_price)}</del>}</div></button>)}</div>
        {loading&&<p className="status" role="status">Loading products…</p>}{!loading&&!items.length&&<section className="empty"><PackageOpen size={32}/><h2>No available products</h2><p>Try another keyword or check again soon.</p></section>}{!loading&&hasMore&&<button className="load" onClick={()=>setOffset(next)}>Load more</button>}</>}
      </>}
    </main>
    <nav aria-label="Main navigation"><button className={tab==="home"?"active":""} onClick={goHome}><House size={22}/>Home</button><button className={tab==="categories"?"active":""} onClick={()=>chooseCategory("")}><LayoutGrid size={22}/>Categories</button><button className={tab==="search"?"active":""} onClick={()=>{setSelected(null);setTab("search");setCategory("");setPromotion(false);setOffset(0);refresh(n=>n+1);requestAnimationFrame(()=>document.querySelector("input")?.focus());}}><Search size={22}/>Search</button></nav>
  </div>;
}
createRoot(document.getElementById("root")).render(<Kivora/>);
