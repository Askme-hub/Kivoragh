import { useEffect, useRef, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useShop } from "@/lib/store";
import { useAuth } from "@/hooks/use-auth";
import { GiftEnvelope, envelopeCtaClass } from "@/components/GiftEnvelope";
import { getPopupCampaigns } from "@/lib/popup-campaigns.functions";
import { pickCampaign, readViews, type PopupCampaign } from "@/lib/popup-campaigns";

const SEEN_KEY = "kv_popup_seen";
const SESSION_KEY = "kv_promo_campaign_session_v2";
const WELCOME_KEY = "kv_popup_welcome_session_v2";
const BLOCKED = ["/checkout","/admin","/seller","/login","/forgot-password","/reset-password","/orders","/payment","/subscription","/staff-invite","/staff-pos","/pos-scanner","/pickup","/portal","/account","/settings","/inbox"];
function read(key:string, local=false) { try { return (local ? localStorage : sessionStorage).getItem(key); } catch { return null; } }
function write(key:string,value:string,local=false) { try { (local ? localStorage : sessionStorage).setItem(key,value); } catch {} }
function safeLink(value?:string) {
  if (!value) return "/";
  if (value.startsWith("/") && !value.startsWith("//") && !value.includes("\\")) return value;
  try { const u = new URL(value); if (["http:","https:"].includes(u.protocol)) return u.href; } catch {}
  return "/";
}

export function PromoPopup() {
  const path = useRouterState({ select: s => s.location.pathname });
  const cartCount = useShop(s => s.cart.length);
  const blocked = BLOCKED.some(b => path === b || path.startsWith(b + "/"));
  const query = useQuery({ queryKey:["popup-campaigns"], queryFn:()=>getPopupCampaigns(), enabled:!blocked, staleTime:30000, refetchOnWindowFocus:true });
  const [open,setOpen] = useState<PopupCampaign|null>(null);
  const [welcome,setWelcome] = useState(false);
  const [imageFailed,setImageFailed] = useState(false);
  const [tick,setTick] = useState(0);
  const exitRef = useRef(false);
  const shown = useRef(false);
  const welcomed = useRef(false);
  const {user,loading} = useAuth();
  useEffect(()=>{
    const bump=()=>setTick(t=>t+1);
    const leave=(e:MouseEvent)=>{if(e.clientY<=0){exitRef.current=true;bump();}};
    let idle=setTimeout(()=>{exitRef.current=true;bump();},25000);
    const reset=()=>{clearTimeout(idle);idle=setTimeout(()=>{exitRef.current=true;bump();},25000);};
    document.addEventListener("mouseout",leave);
    window.addEventListener("kv:view",bump);
    window.addEventListener("touchstart",reset,{passive:true});
    window.addEventListener("scroll",reset,{passive:true});
    return ()=>{clearTimeout(idle);document.removeEventListener("mouseout",leave);window.removeEventListener("kv:view",bump);window.removeEventListener("touchstart",reset);window.removeEventListener("scroll",reset);};
  },[]);
  useEffect(()=>{if(blocked){setOpen(null);setWelcome(false);}else if(user)setWelcome(false);},[blocked,user]);
  useEffect(()=>{
    if(blocked||open||welcome||!query.isSuccess||shown.current||read(SESSION_KEY))return;
    let seen:Record<string,number>={};
    try { const parsed=JSON.parse(read(SEEN_KEY,true)||"{}"); if(parsed&&typeof parsed==="object")seen=parsed; } catch {}
    const campaign=pickCampaign(query.data,{views:readViews(),cartCount,exitIntent:exitRef.current,seen,now:Date.now()});
    if(!campaign)return;
    const t=setTimeout(()=>{
      if(shown.current||read(SESSION_KEY))return;
      shown.current=true;setImageFailed(false);setOpen(campaign);
      write(SESSION_KEY,"1");write(SEEN_KEY,JSON.stringify({...seen,[campaign.id]:Date.now()}),true);
    },campaign.trigger==="cart_nudge"?0:2500);
    return ()=>clearTimeout(t);
  },[tick,query.data,query.isSuccess,cartCount,blocked,open,welcome,path]);
  useEffect(()=>{
    if(blocked||loading||user||open||welcome||!query.isSuccess||shown.current||read(SESSION_KEY)||welcomed.current||read(WELCOME_KEY))return;
    const t=setTimeout(()=>{
      if(shown.current||read(SESSION_KEY))return;
      welcomed.current=true;write(WELCOME_KEY,"1");setWelcome(true);
    },5000);
    return ()=>clearTimeout(t);
  },[blocked,loading,user,open,welcome,query.isSuccess,query.data,path]);
  useEffect(()=>{
    if(!open&&!welcome)return;
    const onKey=(e:KeyboardEvent)=>{if(e.key==="Escape"){setOpen(null);setWelcome(false);}};
    window.addEventListener("keydown",onKey);
    return ()=>window.removeEventListener("keydown",onKey);
  },[open,welcome]);
  if(blocked)return null;
  if(welcome)return <GiftEnvelope eyebrow="Free surprises for new shoppers" title="Register to unlock surprises & perks" perks={[{tag:"Kivora",text:"Member perks & fast order tracking"}]} onClose={()=>setWelcome(false)} cta={<Link to="/login" onClick={()=>setWelcome(false)} className={envelopeCtaClass}>Register to unlock</Link>}/>;
  if(!open)return null;
  const close=()=>setOpen(null);
  const link=safeLink(open.link_url);
  const label=open.cta_label||"Shop now";
  const cta=<a href={link} onClick={close} className={envelopeCtaClass}>{label}</a>;
  const image=safeLink(open.image_url);
  if(open.image_url&&image!=="/"&&!imageFailed)return (
    <div role="dialog" aria-modal="true" aria-label={open.title} className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4" onClick={close}>
      <div className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-card shadow-2xl" onClick={e=>e.stopPropagation()}>
        <button type="button" autoFocus aria-label="Close flyer" onClick={close} className="absolute right-2 top-2 z-10 grid h-11 w-11 place-items-center rounded-full bg-black/75 text-white"><X size={22}/></button>
        <img src={image} alt={open.title} onError={()=>setImageFailed(true)} className="block w-full max-h-[65dvh] object-contain bg-muted"/>
        <div className="space-y-2 p-4 text-center"><h2 className="font-bold">{open.title}</h2>{open.subtitle&&<p className="text-sm text-muted-foreground">{open.subtitle}</p>}{open.code&&<p className="text-sm font-semibold">Code: {open.code}</p>}{cta}</div>
      </div>
    </div>
  );
  return <GiftEnvelope eyebrow="A gift from Kivora" title={open.title} perks={[{tag:"Kivora",text:open.subtitle||"Shop safely across Ghana"},...(open.code?[{tag:open.code,text:"Use this code at checkout"}]:[])]} onClose={close} cta={cta}/>;
}
