import { useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { Smartphone, ScanBarcode, X, Link2, CheckCircle2 } from "lucide-react";
import QRCode from "qrcode";
import { supabase } from "@/integrations/supabase/client";
import { BarcodeScanner } from "./BarcodeScanner";

type Result = { ok: boolean; message: string };
const lifetime = 30 * 60_000;
const secret = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2,"0")).join("");
const validSecret = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const topic = (userId: string, token: string) => "pos-scan:" + userId + ":" + token;
const send = (c: RealtimeChannel | null, event: string, payload: object) => c?.send({type:"broadcast",event,payload}).catch(()=>undefined);

export function PhonePair({ userId, onCode }: { userId: string; onCode: (code:string)=>Result }) {
  const [session,setSession] = useState<string|null>(null);
  const [open,setOpen] = useState(false);
  const [qr,setQr] = useState("");
  const [link,setLink] = useState("");
  const [status,setStatus] = useState("Disconnected");
  const [candidate,setCandidate] = useState<{id:string;pin:string}|null>(null);
  const [connected,setConnected] = useState(false);
  const channel = useRef<RealtimeChannel|null>(null);
  const approved = useRef<string|null>(null);
  const callback = useRef(onCode);
  callback.current = onCode;
  const disconnect = () => { setSession(null); setConnected(false); setCandidate(null); setQr(""); setLink(""); setStatus("Disconnected"); };
  useEffect(()=>{
    if (!session) return;
    let alive=true;
    const results=new Map<string,Result>();
    let lastSeen=Date.now();
    approved.current=null;
    const url=window.location.origin+"/seller/pos#scanner="+session;
    setLink(url);
    QRCode.toDataURL(url,{width:280,margin:4,errorCorrectionLevel:"M"}).then(v=>{if(alive)setQr(v)}).catch(()=>{if(alive)setStatus("QR unavailable — copy link instead")});
    const c=supabase.channel(topic(userId,session),{config:{broadcast:{ack:true}}});
    channel.current=c;
    c.on("broadcast",{event:"hello"},({payload:p})=>{
      if(!alive||!validSecret(p?.phone)||typeof p?.pin!=="string"||!/^\d{6}$/.test(p.pin))return;
      if(approved.current===p.phone){lastSeen=Date.now();setConnected(true);setStatus("Phone connected");void send(c,"approved",{phone:p.phone});return;}
      if(!approved.current)setCandidate({id:p.phone,pin:p.pin});
    }).on("broadcast",{event:"scan"},({payload:p})=>{
      if(!alive||!approved.current||p?.phone!==approved.current||!validSecret(p?.id)||typeof p?.code!=="string"||p.code.length>128||!p.code.trim())return;
      lastSeen=Date.now();
      let result=results.get(p.id);
      if(!result){
        try{result=callback.current(p.code.trim())}catch{result={ok:false,message:"Unable to add item. Check the desktop cart."}}
        results.set(p.id,result);
        if(results.size>512)results.delete(results.keys().next().value!);
      }
      void send(c,"result",{phone:p.phone,id:p.id,...result});
    }).on("broadcast",{event:"bye"},({payload:p})=>{
      if(p?.phone===approved.current){approved.current=null;setConnected(false);setCandidate(null);setStatus("Phone disconnected — approve a new connection");}
    }).subscribe(s=>{if(!alive)return;setStatus(s==="SUBSCRIBED"?"Waiting for phone":s==="CHANNEL_ERROR"||s==="TIMED_OUT"?"Connection unavailable — reconnect":"Connecting…");});
    const expiry=window.setTimeout(disconnect,lifetime);
    const heartbeat=window.setInterval(()=>{if(approved.current&&Date.now()-lastSeen>9000){setConnected(false);setStatus("Phone offline — waiting to reconnect");}},3000);
    return()=>{alive=false;clearTimeout(expiry);clearInterval(heartbeat);if(approved.current)void send(c,"closed",{phone:approved.current});approved.current=null;channel.current=null;void supabase.removeChannel(c);};
  },[session,userId]);
  const start=()=>{setOpen(true);if(!session){setStatus("Connecting…");setSession(secret());}};
  const approve=()=>{if(!candidate||!channel.current)return;approved.current=candidate.id;setCandidate(null);setConnected(true);setStatus("Phone connected");void send(channel.current,"approved",{phone:approved.current});};
  return <>
    <button type="button" onClick={start} className="flex min-h-12 w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 text-left text-sm font-semibold hover:border-primary"><Smartphone size={19} className="shrink-0 text-primary"/><span className="min-w-0 flex-1">{connected?"Phone scanner connected":"Link phone as scanner"}{session&&<span className="block text-xs font-normal text-muted-foreground">{status}</span>}</span><Link2 size={16}/></button>
    {open&&<div role="dialog" aria-modal="true" aria-label="Pair phone scanner" className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-3"><div className="max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-2xl bg-card p-4"><div className="flex items-center justify-between gap-2"><h2 className="font-bold">Link your phone</h2><button type="button" onClick={()=>setOpen(false)} aria-label="Close pairing" className="grid h-11 w-11 place-items-center"><X size={20}/></button></div><p role="status" className="text-sm font-semibold text-primary">{status}</p>
    {!connected&&session&&<><p className="mt-2 text-sm text-muted-foreground">Sign into the same seller account on your phone. Scan this private QR with your phone camera, then approve the matching code here.</p>{qr&&<img src={qr} alt="Private phone pairing QR code" className="mx-auto mt-3 h-auto w-56 max-w-full rounded-xl bg-white"/>}<button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(link);setStatus("Link copied — open it on your phone");}catch{setStatus("Unable to copy link");}}} className="mt-2 min-h-11 w-full rounded-xl border border-border text-sm font-semibold">Copy pairing link</button></>}
    {candidate&&!connected&&<div className="mt-3 rounded-xl border border-primary bg-primary-soft p-3"><p className="text-sm font-semibold">Does your phone show this code?</p><p className="my-2 text-center text-3xl font-bold tracking-widest">{candidate.pin}</p><button type="button" onClick={approve} className="min-h-12 w-full rounded-xl bg-primary text-sm font-bold text-primary-foreground">Approve phone</button></div>}
    {connected&&<p className="mt-3 text-sm text-muted-foreground">Scan items on the phone. They appear in this cart. You can close this dialog and continue selling.</p>}
    <p className="mt-3 text-xs text-muted-foreground">Session expires after 30 minutes or when you leave the Sell tab. Keep the pairing link private. Only barcode values are sent; payment stays on this terminal.</p>
    {session?<button type="button" onClick={disconnect} className="mt-3 min-h-12 w-full rounded-xl border border-destructive text-sm font-semibold text-destructive">Disconnect scanner</button>:<button type="button" onClick={start} className="mt-3 min-h-12 w-full rounded-xl bg-primary text-sm font-bold text-primary-foreground">Start new pairing</button>}
    </div></div>}
  </>;
}

export function PhoneScanner({userId,token,onExit}:{userId:string;token:string;onExit:()=>void}){
  const [status,setStatus]=useState("Connecting…");
  const [ready,setReady]=useState(false);
  const [camera,setCamera]=useState(false);
  const [manual,setManual]=useState("");
  const [pending,setPending]=useState(false);
  const [last,setLast]=useState<Result|null>(null);
  const pin=useRef("");
  const phone=useRef("");
  const channel=useRef<RealtimeChannel|null>(null);
  const active=useRef(false);
  const outstanding=useRef<string|null>(null);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const [displayPin,setDisplayPin]=useState("");
  useEffect(()=>{
    if(!validSecret(token)){setStatus("Invalid pairing link");return;}
    let alive=true,subscribed=false,seen=0;
    phone.current=secret();pin.current=String(crypto.getRandomValues(new Uint32Array(1))[0]%1_000_000).padStart(6,"0");setDisplayPin(pin.current);
    const c=supabase.channel(topic(userId,token),{config:{broadcast:{ack:true}}});
    channel.current=c;
    const hello=()=>{if(subscribed)void send(c,"hello",{phone:phone.current,pin:pin.current})};
    const offline=(message:string)=>{active.current=false;setReady(false);setCamera(false);setStatus(message);};
    c.on("broadcast",{event:"approved"},({payload:p})=>{if(alive&&p?.phone===phone.current){seen=Date.now();active.current=true;setReady(true);setStatus("Connected to POS");}})
    .on("broadcast",{event:"result"},({payload:p})=>{if(!alive||p?.phone!==phone.current||p?.id!==outstanding.current)return;if(timer.current)clearTimeout(timer.current);outstanding.current=null;setPending(false);setLast({ok:p.ok===true,message:typeof p.message==="string"?p.message:"Desktop responded"});if(p.ok===true)navigator.vibrate?.(80);})
    .on("broadcast",{event:"closed"},({payload:p})=>{if(p?.phone===phone.current)offline("Session closed. Pair again from the POS.");})
    .subscribe(s=>{if(!alive)return;subscribed=s==="SUBSCRIBED";if(subscribed){setStatus("Waiting for approval on desktop");hello()}else offline("Connection interrupted. Check internet.");});
    const heartbeat=setInterval(()=>{if(active.current&&Date.now()-seen>9000)offline("Desktop disconnected — waiting to reconnect");hello()},2500);
    return()=>{alive=false;active.current=false;clearInterval(heartbeat);if(timer.current)clearTimeout(timer.current);void send(c,"bye",{phone:phone.current});channel.current=null;void supabase.removeChannel(c);};
  },[userId,token]);
  const submit=(code:string)=>{
    setCamera(false);const value=code.trim();if(!active.current||outstanding.current||!value||value.length>128)return;
    const id=secret();outstanding.current=id;setPending(true);setLast(null);setManual("");
    void send(channel.current,"scan",{phone:phone.current,id,code:value});
    timer.current=setTimeout(()=>{outstanding.current=null;setPending(false);setLast({ok:false,message:"No confirmation received. Check the desktop cart before scanning again."});},7000);
  };
  return <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-4 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-5">
    <div className="flex items-center justify-between"><h1 className="text-xl font-bold">Kivora phone scanner</h1><button type="button" onClick={onExit} className="grid h-11 w-11 place-items-center rounded-xl border border-border" aria-label="Disconnect and exit"><X size={20}/></button></div>
    <div className="rounded-3xl bg-[#26231f] p-5 text-white"><Smartphone size={30} className="text-[#ffb76c]"/><p role="status" className="mt-3 text-lg font-bold">{status}</p>{!ready&&displayPin&&<><p className="mt-2 text-sm text-white/75">Match this code on your POS and approve.</p><p className="mt-3 text-4xl font-bold tracking-widest">{displayPin}</p></>}{ready&&<p className="mt-2 text-sm text-white/75">Scan a product barcode to add it to the desktop sale.</p>}</div>
    <button type="button" disabled={!ready||pending} onClick={()=>setCamera(true)} className="flex min-h-20 items-center justify-center gap-3 rounded-2xl bg-primary px-4 text-lg font-bold text-primary-foreground disabled:opacity-40"><ScanBarcode size={28}/>{pending?"Waiting for POS…":"Scan barcode"}</button>
    <form onSubmit={e=>{e.preventDefault();submit(manual)}} className="flex min-w-0 gap-2"><input value={manual} onChange={e=>setManual(e.target.value)} maxLength={128} autoComplete="off" aria-label="Barcode" placeholder="Enter barcode manually" className="min-h-12 min-w-0 flex-1 rounded-xl border border-border bg-card px-3 text-base"/><button disabled={!ready||pending||!manual.trim()} className="min-h-12 rounded-xl border border-border px-4 text-sm font-bold disabled:opacity-40">Send</button></form>
    {last&&<div role="status" className={"rounded-xl border p-4 text-sm font-semibold "+(last.ok?"border-success/30 bg-success-soft text-success-ink":"border-destructive/30 bg-card text-destructive")}>{last.ok&&<CheckCircle2 size={20} className="mb-2"/>}{last.message}</div>}
    <p className="text-xs text-muted-foreground">Both devices need internet. Camera scanning needs a supported browser and camera permission. You can always type the barcode.</p>
    {camera&&ready&&<BarcodeScanner onDetected={submit} onClose={()=>setCamera(false)}/>}
  </div>;
}
