import React,{useEffect,useState,useRef} from "react";
import {createRoot} from "react-dom/client";
import {Capacitor} from "@capacitor/core";
import {App as NativeApp} from "@capacitor/app";
import {ArrowLeft,ArrowRight,ArrowUp,Search,House,RefreshCw,PackageOpen,WifiOff,LayoutGrid,Zap,ShoppingCart,Heart,UserRound,Plus,Minus,ChevronRight,Truck,ShieldCheck,ShoppingBag,Clock,Info,Smartphone,Headphones,Shirt,BookOpen,Monitor,Car,Baby,Dumbbell,Gamepad2,Apple,Home,HeartPulse} from "lucide-react";
import {catalogue,productDetail,configured,categories,banners,subcategories,savedProducts} from "./catalogue";
import "./styles.css";

const money=n=>typeof n==="number"&&Number.isFinite(n)?"GH₵ "+n.toLocaleString("en-GH",{minimumFractionDigits:2,maximumFractionDigits:2}):"Price unavailable";
const available=p=>p&&Number.isFinite(p.price)&&p.price>=0&&p.stock>0;
const discount=p=>p.old_price>p.price&&Number.isFinite(p.price)?Math.round((1-p.price/p.old_price)*100):0;
const icons={groceries:Apple,"phones-tablets":Smartphone,"health-beauty":HeartPulse,"home-office":Home,electronics:Headphones,computing:Monitor,fashion:Shirt,"sporting-goods":Dumbbell,"baby-products":Baby,books:BookOpen,automobile:Car,gaming:Gamepad2};
function readLocal(key,def){try{return JSON.parse(localStorage.getItem(key))??def}catch{return def}}
function useLocal(key,initial){const [value,setValue]=useState(()=>readLocal(key,initial));useEffect(()=>{try{localStorage.setItem(key,JSON.stringify(value))}catch{}},[key,value]);return [value,setValue]}
function Photo({src,fallback,name="",eager=false,Icon=PackageOpen}){
 const [failed,setFailed]=useState([]);const current=[src,fallback].find(u=>u&&!failed.includes(u));
 return current?<img src={current} alt={name} loading={eager?"eager":"lazy"} decoding="async" onError={()=>setFailed(a=>[...a,current])}/>:<div className="photo-empty"><Icon size={28}/></div>;
}
function useRequest(fn,deps,enabled=true){
 const key=JSON.stringify(deps);
 const [result,setResult]=useState({key:null,data:null,loading:true,error:false});
 useEffect(()=>{if(!enabled)return;const c=new AbortController();setResult({key,data:null,loading:true,error:false});fn(c.signal).then(data=>{if(!c.signal.aborted)setResult({key,data,loading:false,error:false})}).catch(()=>{if(!c.signal.aborted)setResult({key,data:null,loading:false,error:true})});return()=>c.abort()},[key,enabled]);
 return !enabled?{data:null,loading:false,error:false}:result.key===key?result:{data:null,loading:true,error:false};
}
function State({loading,error,empty,retry}){return loading?<div className="skeleton-grid" role="status" aria-label="Loading"><i/><i/></div>:error?<div className="state"><p>Unable to load. Please try again.</p><button className="primary" onClick={retry}>Retry</button></div>:empty?<div className="state"><PackageOpen/><p>No items available.</p></div>:null}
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
 const [tab,setTab]=useState("home"),[text,setText]=useState(""),[query,setQuery]=useState(""),[filter,setFilter]=useState({}),[categoryId,setCategoryId]=useState(""),[selected,setSelected]=useState(null),[revision,setRevision]=useState(0),[online,setOnline]=useState(navigator.onLine);
 const [cart,setCart]=useLocal("kivora-mobile-cart-v2",{}),[wish,setWish]=useLocal("kivora-mobile-wishlist-v2",[]);
 const [notice,setNotice]=useState(""),[scrolled,setScrolled]=useState(false),[rows,setRows]=useState([]),[next,setNext]=useState(0),[more,setMore]=useState(false),[page,setPage]=useState(0),[galleryIndex,setGalleryIndex]=useState(0);
 const ready=online&&configured, browse=tab==="browse", home=tab==="home", detailOpen=!!selected;
 const cats=useRequest(s=>categories(s),[ready,revision],ready);
 const bannersData=useRequest(s=>banners(s),[ready,revision],ready&&home);
 const latest=useRequest(s=>catalogue({signal:s}),[ready,revision,home],ready&&home);
 const deals=useRequest(s=>catalogue({promotion:true,signal:s}),[ready,revision,home],ready&&home);
 const activeCat=cats.data?.find(c=>c.id===categoryId)||cats.data?.[0];
 const sub=useRequest(s=>subcategories(activeCat.id,s),[ready,activeCat?.id,tab,revision],ready&&tab==="categories"&&!!activeCat);
 const detail=useRequest(s=>productDetail(selected,s),[ready,selected,revision],ready&&detailOpen);
 const ids=[...new Set([...Object.keys(cart),...wish])].sort();
 const idKey=ids.join(",");
 const saved=useRequest(s=>savedProducts(ids,s),[ready,idKey,revision,tab],ready&&["cart","wishlist"].includes(tab)&&ids.length>0);
 const products=useRequest(s=>catalogue({...filter,offset:page,signal:s}),[ready,browse,filter,page,revision],ready&&browse);
 const back=useRef(null);
 function scrollTop(){window.scrollTo(0,0)}
 function switchTab(t){setSelected(null);setTab(t);setNotice("");scrollTop()}
 function goBrowse(f){setSelected(null);setFilter(f);setRows([]);setPage(0);setMore(false);setTab("browse");scrollTop()}
 function open(id){setSelected(id);setGalleryIndex(0);setNotice("");scrollTop()}
 function toggleWish(id){setWish(a=>a.includes(id)?a.filter(x=>x!==id):a.length<200?[...a,id]:a)}
 function add(p){if(!available(p))return;setCart(a=>{const qty=Math.min(p.stock,99,(a[p.id]||0)+1);return {...a,[p.id]:qty}});setNotice("Added to your cart")}
 function changeQty(p,delta){if(delta>0&&!available(p))return;setCart(a=>{const qty=Math.max(0,delta>0?Math.min(p.stock,99,(a[p.id]||0)+delta):(a[p.id]||0)+delta);const b={...a};if(qty)b[p.id]=qty;else delete b[p.id];return b})}
 function remove(id){setCart(a=>{const b={...a};delete b[id];return b})}
 function retry(){setPage(0);setRevision(n=>n+1)}
 function goBack(){if(selected){setSelected(null);scrollTop()}else if(tab==="browse"&&filter.category){switchTab("categories")}else if(tab!=="home"){switchTab("home")}else if(Capacitor.isNativePlatform()){void NativeApp.minimizeApp()}}
 back.current=goBack;
 useEffect(()=>{const update=()=>{setOnline(navigator.onLine);if(navigator.onLine)setRevision(n=>n+1)};const scroll=()=>setScrolled(window.scrollY>600);window.addEventListener("online",update);window.addEventListener("offline",update);window.addEventListener("scroll",scroll,{passive:true});return()=>{window.removeEventListener("online",update);window.removeEventListener("offline",update);window.removeEventListener("scroll",scroll)}},[]);
 useEffect(()=>{if(!Capacitor.isNativePlatform())return;const b=NativeApp.addListener("backButton",()=>back.current?.());const r=NativeApp.addListener("appStateChange",({isActive})=>{if(isActive){setPage(0);setRevision(n=>n+1)}});return()=>{void b.then(x=>x.remove());void r.then(x=>x.remove())}},[]);
 useEffect(()=>{if(!notice)return;const t=setTimeout(()=>setNotice(""),1800);return()=>clearTimeout(t)},[notice]);
 useEffect(()=>{if(!products.data||!browse)return;const p=products.data;setRows(old=>page===0?p.items:[...new Map([...old,...p.items].map(x=>[x.id,x])).values()]);setNext(p.next);setMore(p.hasMore)},[products.data,browse,page]);
 const grouped=Object.entries((sub.data||[]).reduce((a,c)=>{const g=c.group_name||"Shop by type";(a[g]??=[]).push(c);return a},Object.create(null)));
 const cartCount=Object.values(cart).reduce((a,b)=>a+b,0),savedMap=new Map((saved.data||[]).map(p=>[p.id,p]));
 const subtotal=Object.entries(cart).reduce((n,[id,q])=>{const p=savedMap.get(id);return n+(available(p)&&q<=p.stock?p.price*q:0)},0);
 const card=p=><ProductCard key={p.id} p={p} open={open} add={add} save={toggleWish} saved={wish.includes(p.id)}/>;
 const grid=items=><div className="product-grid">{items.map(card)}</div>;
 const rail=items=><div className="product-rail">{items.map(card)}</div>;
 const categoryTile=c=><button className="category-tile" key={c.id} onClick={()=>{setCategoryId(c.id);switchTab("categories")}}><div className="category-image"><Photo key={String(c.image_url)+String(c.fallback_image)} src={c.image_url} fallback={c.fallback_image} Icon={icons[c.slug]||LayoutGrid}/></div><span>{c.name}</span></button>;
 const p=detail.data;const gallery=p?[...new Set([p.image_url,...(Array.isArray(p.image_urls)?p.image_urls:[])].filter(Boolean))]:[];
 return <div className="app">
 <header className="topbar">{(detailOpen||tab!=="home")&&<button className="plain-icon" aria-label="Back" onClick={goBack}><ArrowLeft/></button>}{!detailOpen&&["cart","wishlist"].includes(tab)?<h1>{tab==="cart"?"Cart":"Wishlist"}</h1>:<form className="searchbar" onSubmit={e=>{e.preventDefault();setQuery(text.trim());goBrowse({search:text.trim()});document.activeElement?.blur()}}><Search size={21}/><input value={text} onChange={e=>setText(e.target.value)} placeholder="Search on Kivora" aria-label="Search on Kivora"/>{text&&<button type="submit" aria-label="Submit search"><ArrowRight size={19}/></button>}</form>}{detailOpen&&<button className="plain-icon" aria-label="Open cart" onClick={()=>switchTab("cart")}><ShoppingCart/>{cartCount>0&&<span className="count">{cartCount}</span>}</button>}</header>
 <main className={tab==="categories"&&!detailOpen?"category-main":""}>
 {!ready?<div className="state"><WifiOff/><h2>{online?"Connect Kivora":"No internet connection"}</h2><p>{online?"Public catalogue configuration is missing.":"Reconnect to browse current products."}</p><button className="primary" onClick={retry}>Retry</button></div>:detailOpen?<>{detail.loading||detail.error||!p?<State loading={detail.loading} error={detail.error} empty={!p} retry={retry}/>:<>
 <div className="gallery"><Photo key={gallery[galleryIndex%Math.max(1,gallery.length)]} src={gallery[galleryIndex%Math.max(1,gallery.length)]} name={p.name} eager/>{gallery.length>1&&<div className="gallery-controls"><button aria-label="Previous image" onClick={()=>setGalleryIndex(i=>(i+gallery.length-1)%gallery.length)}><ArrowLeft size={18}/></button><span>{galleryIndex+1}/{gallery.length}</span><button aria-label="Next image" onClick={()=>setGalleryIndex(i=>(i+1)%gallery.length)}><ArrowRight size={18}/></button></div>}</div>
 <section className="detail-panel"><h1>{p.name}</h1><div className="detail-price"><strong>{money(p.price)}</strong>{discount(p)>0&&<><del>{money(p.old_price)}</del><b className="discount">-{discount(p)}%</b></>}<button className="plain-icon" aria-label="Toggle wishlist" onClick={()=>toggleWish(p.id)}><Heart color="#e87916" fill={wish.includes(p.id)?"#e87916":"none"}/></button></div><p className={available(p)?"in-stock":"muted"}>{available(p)?"In stock":"Unavailable"}</p></section>
 <section className="detail-panel"><h2><Truck size={19}/> Delivery & returns</h2><p>Delivery options and fees will be confirmed when Kivora checkout is connected.</p></section><section className="detail-panel"><h2>Product details</h2><p className="description">{p.description||"No description provided."}</p></section><section className="detail-panel"><h2>Browse similar products</h2><button className="text-button" onClick={()=>goBrowse({category:p.category||""})}>More from {p.category||"Kivora"} <ChevronRight size={16}/></button></section>
 </>}</>:home?<><div className="home-brand"><img src="./kivora-icon.png" alt=""/><strong>kivora</strong><span>Shop Ghana</span></div>
 <BannerRail rows={bannersData.data}/>{bannersData.error&&<button className="text-button" onClick={retry}>Retry banners</button>}
 <Section title="Your essentials in one place" tone="warm" action={()=>switchTab("categories")}><div className="category-rail">{(cats.data||[]).slice(0,12).map(categoryTile)}</div>{(cats.loading||cats.error)&&<State loading={cats.loading} error={cats.error} retry={retry}/>}</Section>
 <Section title="Flash sales" subtitle="Live promotions" tone="red" action={()=>goBrowse({promotion:true})}>{deals.data?.items.length?rail(deals.data.items):<State loading={deals.loading} error={deals.error} empty retry={retry}/>}</Section>
 <Section title="Discover something new" tone="warm" action={()=>goBrowse({})}>{latest.data?.items.length?grid(latest.data.items.slice(0,8)):<State loading={latest.loading} error={latest.error} empty retry={retry}/>}</Section>
 <div className="dev-note">Internal development build · Checkout not enabled</div></>:tab==="categories"?<>{cats.loading||cats.error?<State loading={cats.loading} error={cats.error} retry={retry}/>:<div className="category-layout"><aside>{(cats.data||[]).map(c=><button key={c.id} className={c.id===activeCat?.id?"active":""} onClick={()=>{setCategoryId(c.id);document.querySelector(".category-content")?.scrollTo(0,0)}}>{c.name}</button>)}</aside><div className="category-content">{activeCat?<><button className="all-products" onClick={()=>goBrowse({category:activeCat.name})}>All products <ChevronRight size={20}/></button>{sub.loading||sub.error?<State loading={sub.loading} error={sub.error} retry={retry}/>:grouped.length?grouped.map(([name,items])=><section className="sub-group" key={name}><h2>{name}</h2><div className="sub-grid">{items.map(c=><button className="category-tile" key={c.id} onClick={()=>goBrowse({category:activeCat.name,subcategory:c.id,label:c.name})}><div className="category-image"><Photo src={c.image_url} Icon={icons[activeCat.slug]||LayoutGrid}/></div><span>{c.name}</span></button>)}</div></section>):<div className="state">Explore all products in {activeCat.name}.</div>}</>:<div className="state">No categories available.</div>}</div></div>}</>:browse?<><div className="results-title"><h1>{filter.promotion?"Flash sales":filter.label||filter.category||(query&&filter.search?"Results for “"+filter.search+"”":"All products")}</h1><button className="plain-icon" aria-label="Refresh" onClick={retry}><RefreshCw size={20}/></button></div>{grid(rows)}<State loading={products.loading} error={products.error} empty={!rows.length} retry={retry}/>{more&&!products.loading&&!products.error&&<button className="load" onClick={()=>setPage(next)}>Load more</button>}</>:["cart","wishlist"].includes(tab)?<>
 {tab==="cart"&&<div className="summary"><span>Cart subtotal (estimated)</span><strong>{saved.loading||saved.error?"—":money(subtotal)}</strong></div>}
 <h2 className="list-title">{tab==="cart"?"Cart ("+cartCount+")":"Wishlist ("+wish.length+")"}</h2>{ids.length>0&&saved.loading?<State loading/>:saved.error?<State error retry={retry}/>:null}
 {(tab==="cart"?Object.keys(cart):wish).map(id=>{const item=savedMap.get(id);const usable=available(item);return <article className="list-item" key={id}><div className="list-info"><button className="list-photo" disabled={!item} onClick={()=>open(id)}><Photo src={item?.image_url}/></button><div><button className="list-name" disabled={!item} onClick={()=>open(id)}>{item?.name||(saved.loading||saved.error?"Checking item…":"Product unavailable")}</button>{item&&<strong>{money(item.price)}</strong>}{item&&discount(item)>0&&<del>{money(item.old_price)}</del>}{!usable&&!saved.loading&&!saved.error&&<p className="muted">Unavailable</p>}{tab==="cart"&&item&&cart[id]>item.stock&&<p className="muted">Quantity exceeds current stock</p>}</div></div><div className="list-actions"><button className="text-button" onClick={()=>tab==="cart"?remove(id):toggleWish(id)}>Remove</button>{tab==="cart"?<div className="qty"><button aria-label="Decrease quantity" onClick={()=>changeQty({id},-1)}><Minus size={18}/></button><span>{cart[id]}</span><button disabled={!usable||cart[id]>=item.stock||cart[id]>=99} aria-label="Increase quantity" onClick={()=>changeQty(item,1)}><Plus size={18}/></button></div>:<button className="primary" disabled={!usable} onClick={()=>add(item)}>{usable?"Add to cart":"Unavailable"}</button>}</div></article>})}
 {!(tab==="cart"?Object.keys(cart).length:wish.length)&&<div className="state">{tab==="cart"?<ShoppingCart size={36}/>:<Heart size={36}/>}<h2>{tab==="cart"?"Your cart is empty":"Your wishlist is empty"}</h2><button className="primary" onClick={()=>switchTab("home")}>Start shopping</button></div>}
 {tab==="cart"&&<div className="checkout"><button className="primary" disabled>Checkout not yet available</button><p>Items are saved on this device. Final prices, stock and delivery will be validated by Kivora checkout.</p></div>}</>:<><section className="detail-panel account"><UserRound size={34}/><h1>Welcome to Kivora</h1><p>Customer sign-in is not enabled in this test build.</p></section><h2 className="list-title">Your shopping</h2><button className="account-row" onClick={()=>switchTab("cart")}><ShoppingCart/>Cart<ChevronRight/></button><button className="account-row" onClick={()=>switchTab("wishlist")}><Heart/>Wishlist<ChevronRight/></button><h2 className="list-title">Account features in development</h2>{["Orders","Wallet & rewards","Delivery addresses","Help & support"].map(n=><div className="account-row muted" key={n}><Info size={19}/>{n}<small>Not enabled</small></div>)}</>}
 </main>
 {notice&&<div className="toast" role="status">{notice}</div>}
 {scrolled&&!detailOpen&&tab!=="categories"&&<button className="scroll-top" aria-label="Back to top" onClick={()=>window.scrollTo({top:0,behavior:"smooth"})}><ArrowUp/></button>}
 {detailOpen&&p?<div className="detail-bottom"><button className="outline" onClick={()=>toggleWish(p.id)} aria-label="Save product"><Heart fill={wish.includes(p.id)?"currentColor":"none"}/></button><button className="primary" disabled={!available(p)} onClick={()=>add(p)}>{available(p)?"Add to cart":"Unavailable"}</button></div>:<nav aria-label="Main navigation">{[["home","Home",House],["categories","Categories",LayoutGrid],["cart","Cart",ShoppingCart],["wishlist","Wishlist",Heart],["account","Account",UserRound]].map(([t,label,Icon])=><button key={t} className={tab===t?"active":""} aria-current={tab===t?"page":undefined} onClick={()=>switchTab(t)}><span><Icon size={23} strokeWidth={2}/>{t==="cart"&&cartCount>0&&<i className="count">{cartCount}</i>}</span>{label}</button>)}</nav>}
 </div>;
}
createRoot(document.getElementById("root")).render(<Kivora/>);
