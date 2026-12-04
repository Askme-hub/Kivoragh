import React,{useEffect,useState,useRef} from "react";
import {createRoot} from "react-dom/client";
import {Capacitor} from "@capacitor/core";
import {App as NativeApp} from "@capacitor/app";
import {ArrowLeft,ArrowRight,ArrowUp,Search,House,RefreshCw,PackageOpen,WifiOff,LayoutGrid,Zap,ShoppingCart,Heart,UserRound,Plus,Minus,ChevronRight,Truck,ShieldCheck,ShoppingBag,Clock,Info,Smartphone,Headphones,Shirt,BookOpen,Monitor,Car,Baby,Dumbbell,Gamepad2,Apple,Home,HeartPulse} from "lucide-react";
import {catalogue,productDetail,configured,categories,banners,subcategories,savedProducts} from "./catalogue";
import "./styles.css";
import AccountPanel from "./AccountPanel";
import AccountTools from "./AccountTools";
import {checkoutUrl} from "./cart-transfer";
import {useMobileAuth} from "./auth";

const money=n=>typeof n==="number"&&Number.isFinite(n)?"GH₵ "+n.toLocaleString("en-GH",{minimumFractionDigits:2,maximumFractionDigits:2}):"Price unavailable";
const available=p=>p&&Number.isFinite(p.price)&&p.price>=0&&p.stock>0;
const discount=p=>p.old_price>p.price&&Number.isFinite(p.price)?Math.round((1-p.price/p.old_price)*100):0;
const icons={groceries:Apple,"phones-tablets":Smartphone,"health-beauty":HeartPulse,"home-office":Home,electronics:Headphones,computing:Monitor,fashion:Shirt,"sporting-goods":Dumbbell,"baby-products":Baby,books:BookOpen,automobile:Car,gaming:Gamepad2};
function readLocal(key,def){try{return JSON.parse(localStorage.getItem(key))??def}catch{return def}}
function useLocal(key,initial){const [value,setValue]=useState(()=>readLocal(key,initial));useEffect(()=>{try{localStorage.setItem(key,JSON.stringify(value))}catch{}},[key,value]);return [value,setValue]}
function Spinner({label="Loading",small=false}){return <span className={"spinner "+(small?"small":"")} role="status" aria-label={label}/>}
function Photo({src,fallback,name="",eager=false,Icon=PackageOpen}){
 const [failed,setFailed]=useState([]),[loaded,setLoaded]=useState(null);const current=[src,fallback].find(u=>u&&!failed.includes(u));
 return current?<div className={"image-frame "+(loaded===current?"loaded":"pending")}>{loaded!==current&&<div className="image-placeholder" aria-hidden="true"/>}<img key={current} src={current} alt={name} loading={eager?"eager":"lazy"} decoding="async" onLoad={()=>setLoaded(current)} onError={()=>setFailed(a=>[...a,current])}/></div>:<div className="photo-empty"><Icon size={28}/></div>;
}
// Cache only successful responses for the current scope, never across different IDs or filters.
// Always revalidate when a screen opens; cached rows remain visible during refresh.
function useRequest(fn,deps,enabled=true,scope=deps){
 const key=JSON.stringify(deps),cacheKey=JSON.stringify(scope);
 const cache=useRef(new Map());
 const [result,setResult]=useState({key:null,data:null,loading:true,error:false});
 useEffect(()=>{
  if(!enabled)return;
  const c=new AbortController(),previous=cache.current.get(cacheKey)??null;
  setResult({key,data:previous,loading:true,error:false});
  fn(c.signal).then(data=>{
   if(c.signal.aborted)return;
   cache.current.delete(cacheKey);cache.current.set(cacheKey,data);
   if(cache.current.size>12)cache.current.delete(cache.current.keys().next().value);
   setResult({key,data,loading:false,error:false});
  }).catch(()=>{if(!c.signal.aborted)setResult({key,data:previous,loading:false,error:true})});
  return()=>c.abort();
 },[key,enabled,cacheKey]);
 return !enabled?{data:null,loading:false,error:false}:result.key===key?result:{data:cache.current.get(cacheKey)??null,loading:true,error:false};
}
function Skeleton({kind="products",count=2}){
 if(kind==="banner")return <div className="banner-skeleton shimmer" role="status" aria-label="Loading banners"/>;
 if(kind==="detail")return <div className="detail-skeleton" role="status" aria-label="Loading product"><div className="shimmer detail-skeleton-photo"/><div className="skeleton-line shimmer"/><div className="skeleton-line short shimmer"/><div className="skeleton-line price-line shimmer"/></div>;
 if(kind==="categories"||kind==="subcategories")return <div className={"category-skeleton "+(kind==="subcategories"?"sub":"")} role="status" aria-label="Loading categories">{Array.from({length:kind==="subcategories"?6:4},(_,i)=><div key={i}><div className="shimmer skeleton-square"/><div className="shimmer skeleton-line"/></div>)}</div>;
 if(kind==="list")return <div className="list-skeleton" role="status" aria-label="Checking saved products">{Array.from({length:count},(_,i)=><div className="list-skeleton-row" key={i}><div className="shimmer skeleton-square"/><div><div className="shimmer skeleton-line"/><div className="shimmer skeleton-line short"/><div className="shimmer skeleton-line price-line"/></div></div>)}</div>;
 return <div className="product-grid skeleton-products" role="status" aria-label="Loading products">{Array.from({length:count},(_,i)=><div className="skeleton-card" key={i}><div className="shimmer skeleton-square"/><div className="skeleton-body"><div className="shimmer skeleton-line"/><div className="shimmer skeleton-line short"/><div className="shimmer skeleton-line price-line"/></div></div>)}</div>;
}
function State({loading,error,empty,retry,kind="products",message="No items available."}){
 return loading?<Skeleton kind={kind}/>:error?<div className="state compact-state"><WifiOff size={23}/><p>Couldn't load this section.</p><button className="retry-button" onClick={retry}><RefreshCw size={15}/> Retry</button></div>:empty?<div className="state compact-state"><PackageOpen size={24}/><p>{message}</p></div>:null;
}
function RefreshStatus({loading,error,retry}){return loading?<div className="refresh-status"><Spinner small label="Refreshing"/><span>Updating…</span></div>:error?<button className="retry-button refresh-status" onClick={retry}><RefreshCw size={14}/> Couldn't refresh · Retry</button>:null}
function BannerRail({rows}){
 const ref=useRef(null);const [index,setIndex]=useState(0);
 useEffect(()=>{setIndex(0);ref.current?.scrollTo({left:0});},[rows]);
 if(!rows?.length)return null;
 return <><div className="banners" ref={ref} onScroll={e=>{const el=e.currentTarget;const w=el.firstElementChild?.offsetWidth+8;if(w>0)setIndex(Math.max(0,Math.min(rows.length-1,Math.round(el.scrollLeft/w))))}}>{rows.map((b,i)=><div className="banner" key={b.id}><Photo key={b.image_url} src={b.image_url} name={b.title||"Kivora promotion"} eager={i===0}/></div>)}</div><div className="dots" aria-label="Banner position">{rows.map((b,i)=><button key={b.id} className={i===index?"active":""} aria-label={"Banner "+(i+1)} onClick={()=>ref.current?.children[i]?.scrollIntoView({behavior:"smooth",block:"nearest",inline:"start"})}/>)}</div></>;
}
function ProductCard({p,open,add,save,saved}){
 return <article className="product"><button className="product-link" onClick={()=>open(p.id)}><div className="product-photo"><Photo key={p.image_url} src={p.image_url} name={p.name}/></div><div className="product-info"><span className="product-name">{p.name}</span><strong>{money(p.price)}</strong>{discount(p)>0&&<div className="old-line"><del>{money(p.old_price)}</del><b className="discount">-{discount(p)}%</b></div>}</div></button><button className="quick-add" aria-label={"Add "+p.name+" to cart"} disabled={!available(p)} onClick={()=>add(p)}><Plus size={19}/></button><button className={"save "+(saved?"saved":"")} aria-label={(saved?"Remove from":"Add to")+" wishlist"} onClick={()=>save(p.id)}><Heart size={17} fill={saved?"currentColor":"none"}/></button></article>;
}
function Section({title,subtitle,tone="",action,children}){return <section className={"section "+tone}><div className="section-title"><div><h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div>{action&&<button className="section-arrow" onClick={action} aria-label={"See all "+title}><ArrowRight size={19}/></button>}</div>{children}</section>}
function Kivora(){
 const auth=useMobileAuth();
 const [tab,setTab]=useState("home"),[text,setText]=useState(""),[query,setQuery]=useState(""),[filter,setFilter]=useState({}),[categoryId,setCategoryId]=useState(""),[selected,setSelected]=useState(null),[revision,setRevision]=useState(0),[online,setOnline]=useState(navigator.onLine);
 const [cart,setCart]=useLocal("kivora-mobile-cart-v2",{}),[wish,setWish]=useLocal("kivora-mobile-wishlist-v2",[]);
 const [notice,setNotice]=useState(""),[scrolled,setScrolled]=useState(false),[rows,setRows]=useState([]),[next,setNext]=useState(0),[more,setMore]=useState(false),[page,setPage]=useState(0),[galleryIndex,setGalleryIndex]=useState(0);
 const ready=online&&configured, browse=tab==="browse", home=tab==="home", detailOpen=!!selected;
 const cats=useRequest(s=>categories(s),[ready,revision],ready,["categories"]);
 const bannersData=useRequest(s=>banners(s),[ready,revision,home],ready&&home,["banners"]);
 const latest=useRequest(s=>catalogue({signal:s}),[ready,revision,home],ready&&home,["latest"]);
 const deals=useRequest(s=>catalogue({promotion:true,signal:s}),[ready,revision,home],ready&&home,["deals"]);
 const activeCat=cats.data?.find(c=>c.id===categoryId)||cats.data?.[0];
 const sub=useRequest(s=>subcategories(activeCat.id,s),[ready,activeCat?.id,tab,revision],ready&&tab==="categories"&&!!activeCat,["sub",activeCat?.id]);
 const categoryPreview=useRequest(s=>catalogue({category:activeCat.name,signal:s}),[ready,activeCat?.id,tab,revision,sub.data?.length],ready&&tab==="categories"&&!!activeCat&&Array.isArray(sub.data)&&sub.data.length===0,["category-preview",activeCat?.id]);
 const detail=useRequest(s=>productDetail(selected,s),[ready,selected,revision],ready&&detailOpen,["detail",selected]);
 const ids=[...new Set([...Object.keys(cart),...wish])].sort();
 const idKey=ids.join(",");
 const saved=useRequest(s=>savedProducts(ids,s),[ready,idKey,revision,tab],ready&&["cart","wishlist"].includes(tab)&&ids.length>0,["saved",idKey]);
 const products=useRequest(s=>catalogue({...filter,offset:page,signal:s}),[ready,browse,filter,page,revision],ready&&browse,["products",filter,page]);
 const back=useRef(null);
 function scrollTop(){window.scrollTo(0,0)}
 function switchTab(t){setSelected(null);setTab(t);setNotice("");scrollTop()}
 function goBrowse(f){setSelected(null);setFilter(f);setRows([]);setPage(0);setMore(false);setRevision(n=>n+1);setTab("browse");scrollTop()}
 function open(id){setSelected(id);setGalleryIndex(0);setNotice("");scrollTop()}
 function toggleWish(id){const exists=wish.includes(id);if(!exists&&wish.length>=200){setNotice("Wishlist limit reached");return}setWish(a=>a.includes(id)?a.filter(x=>x!==id):[...a,id]);setNotice(exists?"Removed from wishlist":"Saved to wishlist")}
 function add(p){if(!available(p))return;if((cart[p.id]||0)>=Math.min(p.stock,99)){setNotice("Maximum available quantity reached");return}setCart(a=>{const qty=Math.min(p.stock,99,(a[p.id]||0)+1);return {...a,[p.id]:qty}});setNotice("Added to your cart")}
 function changeQty(p,delta){if(delta>0&&!available(p))return;setCart(a=>{const qty=Math.max(0,delta>0?Math.min(p.stock,99,(a[p.id]||0)+delta):(a[p.id]||0)+delta);const b={...a};if(qty)b[p.id]=qty;else delete b[p.id];return b})}
 function remove(id){setCart(a=>{const b={...a};delete b[id];return b})}
 function retry(){setPage(0);setRevision(n=>n+1)}
 function goBack(){if(selected){setSelected(null);scrollTop()}else if(tab==="browse"&&filter.category){switchTab("categories")}else if(tab!=="home"){switchTab("home")}else if(Capacitor.isNativePlatform()){void NativeApp.minimizeApp()}}
 back.current=goBack;
 useEffect(()=>{const update=()=>{setOnline(navigator.onLine);if(navigator.onLine)setRevision(n=>n+1)};const scroll=()=>setScrolled(window.scrollY>600);window.addEventListener("online",update);window.addEventListener("offline",update);window.addEventListener("scroll",scroll,{passive:true});return()=>{window.removeEventListener("online",update);window.removeEventListener("offline",update);window.removeEventListener("scroll",scroll)}},[]);
 useEffect(()=>{if(!Capacitor.isNativePlatform())return;const b=NativeApp.addListener("backButton",()=>back.current?.());const r=NativeApp.addListener("appStateChange",({isActive})=>{if(isActive){setPage(0);setRevision(n=>n+1)}});return()=>{void b.then(x=>x.remove());void r.then(x=>x.remove())}},[]);
 useEffect(()=>{if(!ready||!home||detailOpen||latest.loading||deals.loading||bannersData.loading)return;const t=setTimeout(()=>{if(document.visibilityState==="visible")setRevision(n=>n+1)},60_000);return()=>clearTimeout(t)},[ready,home,detailOpen,latest.loading,deals.loading,bannersData.loading,revision]);
 useEffect(()=>{if(!notice)return;const t=setTimeout(()=>setNotice(""),1800);return()=>clearTimeout(t)},[notice]);
 useEffect(()=>{if(!products.data||!browse)return;const p=products.data;setRows(old=>page===0?p.items:[...new Map([...old,...p.items].map(x=>[x.id,x])).values()]);setNext(p.next);setMore(p.hasMore)},[products.data,browse,page]);
 const grouped=Object.entries((sub.data||[]).reduce((a,c)=>{const g=c.group_name||"Shop by type";(a[g]??=[]).push(c);return a},Object.create(null)));
 const cartCount=Object.values(cart).reduce((a,b)=>a+b,0),savedMap=new Map((saved.data||[]).map(p=>[p.id,p]));
 const transferUrl=checkoutUrl(cart);
 const cartValid=!!saved.data&&!saved.loading&&!saved.error&&Object.entries(cart).every(([id,qty])=>available(savedMap.get(id))&&qty<=savedMap.get(id).stock);
 const subtotal=Object.entries(cart).reduce((n,[id,q])=>{const p=savedMap.get(id);return n+(available(p)&&q<=p.stock?p.price*q:0)},0);
 const card=p=><ProductCard key={p.id} p={p} open={open} add={add} save={toggleWish} saved={wish.includes(p.id)}/>;
 const grid=items=><div className="product-grid">{items.map(card)}</div>;
 const rail=items=><div className="product-rail">{items.map(card)}</div>;
 const categoryTile=c=><button className="category-tile" key={c.id} onClick={()=>{setCategoryId(c.id);switchTab("categories")}}><div className="category-image"><Photo key={String(c.image_url)+String(c.fallback_image)} src={c.image_url} fallback={c.fallback_image} Icon={icons[c.slug]||LayoutGrid}/></div><span>{c.name}</span></button>;
 const p=detail.data;const gallery=p?[...new Set([p.image_url,...(Array.isArray(p.image_urls)?p.image_urls:[])].filter(Boolean))]:[];
 return <div className="app">
 <header className="topbar">{(detailOpen||tab!=="home")&&<button className="plain-icon" aria-label="Back" onClick={goBack}><ArrowLeft/></button>}{!detailOpen&&["cart","wishlist","account"].includes(tab)?<h1>{tab==="cart"?"Cart":tab==="wishlist"?"Wishlist":"My account"}</h1>:<form className="searchbar" onSubmit={e=>{e.preventDefault();setQuery(text.trim());goBrowse({search:text.trim()});document.activeElement?.blur()}}><Search size={21}/><input value={text} onChange={e=>setText(e.target.value)} placeholder="Search on Kivora" aria-label="Search on Kivora"/>{text&&<button type="submit" aria-label="Submit search"><ArrowRight size={19}/></button>}</form>}{(detailOpen||home)&&<button className="plain-icon" aria-label="Open cart" onClick={()=>switchTab("cart")}><ShoppingCart/>{cartCount>0&&<span className="count">{cartCount}</span>}</button>}</header>
 <main className={tab==="categories"&&!detailOpen?"category-main":""}>
 {!ready&&!(configured&&tab==="account"&&!detailOpen)?<div className="state"><WifiOff/><h2>{online?"Connect Kivora":"No internet connection"}</h2><p>{online?"Public catalogue configuration is missing.":"Reconnect to browse current products."}</p><button className="primary" onClick={retry}>Retry</button></div>:detailOpen?<>{!p?<State kind="detail" loading={detail.loading} error={detail.error} empty={!p} retry={retry}/>:<><RefreshStatus loading={detail.loading} error={detail.error} retry={retry}/>
 <div className="gallery"><Photo key={gallery[galleryIndex%Math.max(1,gallery.length)]} src={gallery[galleryIndex%Math.max(1,gallery.length)]} name={p.name} eager/>{gallery.length>1&&<div className="gallery-controls"><button aria-label="Previous image" onClick={()=>setGalleryIndex(i=>(i+gallery.length-1)%gallery.length)}><ArrowLeft size={18}/></button><span>{galleryIndex+1}/{gallery.length}</span><button aria-label="Next image" onClick={()=>setGalleryIndex(i=>(i+1)%gallery.length)}><ArrowRight size={18}/></button></div>}</div>
 <section className="detail-panel"><h1>{p.name}</h1><div className="detail-price"><strong>{money(p.price)}</strong>{discount(p)>0&&<><del>{money(p.old_price)}</del><b className="discount">-{discount(p)}%</b></>}<button className="plain-icon" aria-label="Toggle wishlist" onClick={()=>toggleWish(p.id)}><Heart color="#e87916" fill={wish.includes(p.id)?"#e87916":"none"}/></button></div><p className={available(p)?"in-stock":"muted"}>{available(p)?"In stock":"Unavailable"}</p></section>
 <section className="detail-panel"><h2><Truck size={19}/> Delivery & returns</h2><p>Delivery options and fees will be confirmed when Kivora checkout is connected.</p></section><section className="detail-panel"><h2>Product details</h2><p className="description">{p.description||"No description provided."}</p><a className="text-button" href={"https://kivoragh.shop/products/"+encodeURIComponent(p.id)} target="_blank" rel="noopener noreferrer">Full product information and reviews ↗</a></section><section className="detail-panel"><h2>Browse similar products</h2><button className="text-button" onClick={()=>goBrowse({category:p.category||""})}>More from {p.category||"Kivora"} <ChevronRight size={16}/></button></section>
 </>}</>:home?<><div className="home-brand"><img src="./kivora-icon.png" alt=""/><strong>kivora</strong><span>Shop Ghana</span><button className="plain-icon home-refresh" aria-label="Refresh marketplace" disabled={latest.loading||bannersData.loading||deals.loading} onClick={retry}>{latest.loading||bannersData.loading||deals.loading?<Spinner small label="Refreshing marketplace"/>:<RefreshCw size={17}/>}</button></div>
 {bannersData.loading&&!bannersData.data?<Skeleton kind="banner"/>:<BannerRail rows={bannersData.data}/>}<RefreshStatus loading={false} error={bannersData.error} retry={retry}/>
 <Section title="Shop by category" tone="warm" action={()=>switchTab("categories")}><div className="category-rail">{(cats.data||[]).slice(0,12).map(categoryTile)}</div>{!cats.data?<State kind="categories" loading={cats.loading} error={cats.error} retry={retry}/>:<RefreshStatus loading={cats.loading} error={cats.error} retry={retry}/>}</Section>
 {(deals.data?.items.length>0||deals.loading||deals.error)&&<Section title="Flash sales" subtitle="Live promotions" tone="red" action={()=>goBrowse({promotion:true})}>{deals.data?.items.length?<>{rail(deals.data.items)}<RefreshStatus loading={deals.loading} error={deals.error} retry={retry}/></>:<State loading={deals.loading} error={deals.error} retry={retry}/>}</Section>}
 <Section title="Just arrived" subtitle="Explore the latest products" action={()=>goBrowse({})}>{latest.data?.items.length?<>{grid(latest.data.items.slice(0,12))}<RefreshStatus loading={latest.loading} error={latest.error} retry={retry}/></>:<State loading={latest.loading} error={latest.error} empty retry={retry}/>}</Section>
 <div className="dev-note">Internal development build · Secure website checkout</div></>:tab==="categories"?<>{!cats.data?<State kind="categories" loading={cats.loading} error={cats.error} retry={retry}/>:<div className="category-layout"><aside>{(cats.data||[]).map(c=><button key={c.id} className={c.id===activeCat?.id?"active":""} onClick={()=>{setCategoryId(c.id);document.querySelector(".category-content")?.scrollTo(0,0)}}>{c.name}</button>)}</aside><div className="category-content">{activeCat?<><div className="category-heading"><div className="category-heading-photo"><Photo src={activeCat.image_url} fallback={activeCat.fallback_image} Icon={icons[activeCat.slug]||LayoutGrid}/></div><div><h2>{activeCat.name}</h2><span>Explore Kivora</span></div></div><button className="all-products" onClick={()=>goBrowse({category:activeCat.name})}>All products <ChevronRight size={20}/></button>{!sub.data?<State kind="subcategories" loading={sub.loading} error={sub.error} retry={retry}/>:grouped.length?grouped.map(([name,items])=><section className="sub-group" key={name}><h2>{name}</h2><div className="sub-grid">{items.map(c=><button className="category-tile" key={c.id} onClick={()=>goBrowse({category:activeCat.name,subcategory:c.id,label:c.name})}><div className="category-image"><Photo src={c.image_url} Icon={icons[activeCat.slug]||LayoutGrid}/></div><span>{c.name}</span></button>)}</div></section>):<section className="sub-group category-preview"><h2>Shop {activeCat.name}</h2>{categoryPreview.data?.items.length?<>{grid(categoryPreview.data.items.slice(0,6))}<button className="text-button" onClick={()=>goBrowse({category:activeCat.name})}>See all products <ChevronRight size={16}/></button></>:<State loading={categoryPreview.loading} error={categoryPreview.error} empty retry={retry} message="No products available in this category yet."/>}</section>}</>:<div className="state">No categories available.</div>}</div></div>}</>:browse?<><div className="results-title"><h1>{filter.promotion?"Flash sales":filter.label||filter.category||(query&&filter.search?"Results for “"+filter.search+"”":"All products")}</h1><button className="plain-icon" aria-label="Refresh" disabled={products.loading} onClick={retry}>{products.loading?<Spinner label="Refreshing products"/>:<RefreshCw size={20}/>}</button></div>{grid(rows)}{rows.length?<RefreshStatus loading={products.loading} error={products.error} retry={retry}/>:<State loading={products.loading} error={products.error} empty retry={retry} message="No matching products. Try another search."/>}{more&&!products.loading&&!products.error&&<button className="load" onClick={()=>setPage(next)}>Load more</button>}</>:["cart","wishlist"].includes(tab)?<>
 {tab==="cart"&&<div className="summary"><div><span>Subtotal</span><small>Estimated · delivery excluded</small></div><strong>{saved.loading||saved.error?"—":money(subtotal)}</strong></div>}
 <h2 className="list-title">{tab==="cart"?"Cart ("+cartCount+")":"Wishlist ("+wish.length+")"}</h2>{ids.length>0&&!saved.data?<State kind="list" loading={saved.loading} error={saved.error} retry={retry}/>:<RefreshStatus loading={saved.loading} error={saved.error} retry={retry}/>}
 {(saved.data||(!saved.loading&&!saved.error)?(tab==="cart"?Object.keys(cart):wish):[]).map(id=>{const item=savedMap.get(id);const usable=available(item)&&!saved.loading&&!saved.error;return <article className="list-item" key={id}><div className="list-info"><button className="list-photo" disabled={!item} onClick={()=>open(id)}><Photo src={item?.image_url}/></button><div><button className="list-name" disabled={!item} onClick={()=>open(id)}>{item?.name||(saved.loading||saved.error?"Checking item…":"Product unavailable")}</button>{item&&<strong>{money(item.price)}</strong>}{item&&discount(item)>0&&<div className="old-line"><del>{money(item.old_price)}</del><b className="discount">-{discount(item)}%</b></div>}{!available(item)&&!saved.loading&&!saved.error&&<p className="muted">Unavailable</p>}{tab==="cart"&&item&&cart[id]>item.stock&&<p className="muted">Quantity exceeds current stock</p>}</div></div><div className="list-actions"><button className="text-button" onClick={()=>tab==="cart"?remove(id):toggleWish(id)}>Remove</button>{tab==="cart"?<div className="qty"><button aria-label="Decrease quantity" onClick={()=>changeQty({id},-1)}><Minus size={18}/></button><span>{cart[id]}</span><button disabled={!usable||cart[id]>=item.stock||cart[id]>=99} aria-label="Increase quantity" onClick={()=>changeQty(item,1)}><Plus size={18}/></button></div>:<button className="primary" disabled={!usable} onClick={()=>add(item)}>{usable?"Add to cart":"Unavailable"}</button>}</div></article>})}
 {!(tab==="cart"?Object.keys(cart).length:wish.length)&&<div className="state">{tab==="cart"?<ShoppingCart size={36}/>:<Heart size={36}/>}<h2>{tab==="cart"?"Your cart is empty":"Your wishlist is empty"}</h2><button className="primary" onClick={()=>switchTab("home")}>Start shopping</button></div>}
 {tab==="cart"&&<div className="checkout">{cartValid&&transferUrl?<a className="primary checkout-link" href={transferUrl} target="_blank" rel="noopener noreferrer">Continue to secure checkout ↗</a>:<button className="primary" disabled>{!Object.keys(cart).length?"Cart is empty":!transferUrl?"Transfer up to 40 product lines":saved.loading?"Checking availability…":"Review unavailable items"}</button>}<p>Opens Kivora’s official website. Confirm the cart import, sign in there if needed, then choose delivery and pay. Your app cart is retained; check order history before repeating a purchase.</p></div>}</>:<><AccountPanel auth={auth}/><h2 className="list-title">Your shopping</h2><button className="account-row" onClick={()=>switchTab("cart")}><ShoppingCart/>Cart<ChevronRight/></button><button className="account-row" onClick={()=>switchTab("wishlist")}><Heart/>Wishlist<ChevronRight/></button><h2 className="list-title">Account services</h2>{auth.user?<AccountTools key={auth.user.id} user={auth.user}/>:<a className="account-row external-account" href="https://kivoragh.shop/help" target="_blank" rel="noopener noreferrer"><Info size={19}/> Help & support <small>Website ↗</small></a>}</>}
 </main>
 {notice&&<div className="toast" role="status"><ShoppingBag size={17}/>{notice}</div>}
 {scrolled&&!detailOpen&&tab!=="categories"&&<button className="scroll-top" aria-label="Back to top" onClick={()=>window.scrollTo({top:0,behavior:"smooth"})}><ArrowUp/></button>}
 {detailOpen&&p?<div className="detail-bottom"><button className="outline" onClick={()=>toggleWish(p.id)} aria-label="Save product"><Heart fill={wish.includes(p.id)?"currentColor":"none"}/></button><button className="primary" disabled={!available(p)||detail.loading||detail.error} onClick={()=>add(p)}>{detail.loading?"Checking availability…":detail.error?"Retry product to continue":available(p)?"Add to cart":"Unavailable"}</button></div>:<nav aria-label="Main navigation">{[["home","Home",House],["categories","Categories",LayoutGrid],["cart","Cart",ShoppingCart],["wishlist","Wishlist",Heart],["account","Account",UserRound]].map(([t,label,Icon])=><button key={t} className={tab===t?"active":""} aria-current={tab===t?"page":undefined} onClick={()=>switchTab(t)}><span><Icon size={23} strokeWidth={2}/>{t==="cart"&&cartCount>0&&<i className="count">{cartCount}</i>}</span>{label}</button>)}</nav>}
 </div>;
}
createRoot(document.getElementById("root")).render(<Kivora/>);
