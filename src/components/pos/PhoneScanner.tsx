import { useEffect, useRef, useState } from "react";
import { Smartphone, ScanBarcode, X, Link2, CheckCircle2 } from "lucide-react";
import QRCode from "qrcode";
import { supabase } from "@/integrations/supabase/client";
import { BarcodeScanner } from "./BarcodeScanner";

type Result = { ok: boolean; message: string };
type Session = { token: string; key: string };
type Reply = { status: string; expires_at?: string; pin?: string | null; scan_id?: string; barcode?: string; scan_status?: string; ok?: boolean | null; message?: string | null };
type ActionArgs = { _pin?: string; _scan_id?: string; _barcode?: string; _ok?: boolean; _message?: string };
const secret = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2,"0")).join("");
const validSecret = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
async function action(session: Session, name: string, args: ActionArgs = {}): Promise<Reply> {
  const { data, error } = await supabase.rpc("pos_scanner_action", { _token: session.token, _device_key: session.key, _action: name, ...args });
  if (error) throw new Error(error.message);
  if (!data || typeof data !== "object" || Array.isArray(data) || typeof data.status !== "string") throw new Error("Invalid scanner response");
  return data as Reply;
}
async function guestAction(session: Session, name: "join" | "phone_poll" | "submit" | "disconnect", args: Pick<ActionArgs, "_pin" | "_scan_id" | "_barcode"> = {}): Promise<Reply> {
  const { data, error } = await supabase.rpc("pos_guest_scanner_action", { _token: session.token, _device_key: session.key, _action: name, ...args });
  if (error) throw new Error(error.message);
  if (!data || typeof data !== "object" || Array.isArray(data) || typeof data.status !== "string") throw new Error("Invalid scanner response");
  return data as Reply;
}
const revokeGuest = (session: Session) => { void guestAction(session, "disconnect").catch(() => undefined); };
const revoke = (session: Session) => { void action(session, "disconnect").catch(() => undefined); };

export function PhonePair({ userId, staffSellerId, onCode }: { userId: string; staffSellerId?: string; onCode: (code:string)=>Result }) {
  const [session,setSession] = useState<Session|null>(null);
  const [open,setOpen] = useState(false);
  const [qr,setQr] = useState("");
  const [link,setLink] = useState("");
  const [status,setStatus] = useState("Disconnected");
  const [candidate,setCandidate] = useState<{pin:string}|null>(null);
  const [connected,setConnected] = useState(false);
  const [starting,setStarting] = useState(false);
  const [approving,setApproving] = useState(false);
  const callback = useRef(onCode);
  callback.current = onCode;
  const activeSession = useRef<Session|null>(null);
  const mounted = useRef(false);
  const startingRef = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; const current = activeSession.current; activeSession.current = null; if (current) revoke(current); }; }, [userId]);
  const disconnect = () => {
    const current = activeSession.current;
    activeSession.current = null;
    setSession(null);setConnected(false);setCandidate(null);setQr("");setLink("");setStatus(current ? "Disconnecting…" : "Disconnected");
    if (current) void action(current, "disconnect").then(r=>{if(mounted.current&&!activeSession.current&&!startingRef.current)setStatus(r.status==="closed"?"Disconnected":"Disconnected locally — server closure unconfirmed");}).catch(()=>{if(mounted.current&&!activeSession.current&&!startingRef.current)setStatus("Disconnected locally — server closure unconfirmed; session expires automatically");});
  };
  const start = async () => {
    setOpen(true);
    if (activeSession.current || startingRef.current) return;
    startingRef.current = true; setStarting(true); setStatus("Creating secure session…");
    const next = { token: secret(), key: secret() };
    try {
      const credentials = { _token: next.token, _desktop_key: next.key };
      const { data, error } = staffSellerId
        ? await supabase.rpc("create_staff_pos_scanner_session", { _seller_id: staffSellerId, ...credentials })
        : await supabase.rpc("create_pos_scanner_session", credentials);
      if (error) throw new Error(error.message);
      if (!data || typeof data !== "object" || Array.isArray(data) || data.status !== "pairing") { revoke(next); throw new Error("Scanner session could not be confirmed"); }
      if (!mounted.current) { revoke(next); return; }
      activeSession.current = next;
      setSession(next);
    } catch (e) { revoke(next); if (mounted.current) setStatus(e instanceof Error ? e.message : "Could not create secure session"); }
    finally { startingRef.current = false; if (mounted.current) setStarting(false); }
  };
  useEffect(() => {
    if (!session) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    let ack: { id: string; result: Result } | null = null;
    const seen = new Set<string>();
    const url = window.location.origin + "/pos-scanner#scanner=" + session.token;
    setLink(url);
    QRCode.toDataURL(url,{width:280,margin:4,errorCorrectionLevel:"M"}).then(v=>{if(alive)setQr(v)}).catch(()=>{if(alive)setStatus("QR unavailable — copy link instead")});
    const current = () => alive && activeSession.current === session;
    const poll = async () => {
      if (!current()) return;
      let interrupted = false;
      try {
        // Retry only the acknowledgment, never the cart operation.
        if (ack) {
          const r = await action(session,"ack",{_scan_id:ack.id,_ok:ack.result.ok,_message:ack.result.message});
          if (!current()) return;
          if (r.status === "closed") { disconnect();setStatus("Session closed — pair again");return; }
          if (r.status !== "completed") throw new Error("Acknowledgment not confirmed");
          ack = null;
        }
        const r = await action(session,"desktop_poll");
        if (!current()) return;
        if (r.status === "closed") { disconnect();setStatus("Session closed — pair again");return; }
        if (r.status === "pairing") {
          setCandidate(r.pin && /^\d{6}$/.test(r.pin) ? {pin:r.pin} : null);
          setConnected(false);setStatus(r.pin ? "Phone awaiting approval" : "Waiting for phone");
        } else if (r.status === "approved") {
          setConnected(true);setCandidate(null);setStatus("Phone paired — ready for scans");
          if (validSecret(r.scan_id) && typeof r.barcode === "string" && r.barcode.trim() && r.barcode.length <= 128 && !seen.has(r.scan_id)) {
            seen.add(r.scan_id);
            let result: Result;
            try { result=callback.current(r.barcode.trim()); } catch { result={ok:false,message:"Unable to add item. Check the desktop cart."}; }
            ack={id:r.scan_id,result};
          }
        } else throw new Error("Unexpected scanner status");
      } catch {
        interrupted = true;
        if (current()) {setConnected(false);setStatus("Connection interrupted — checking session. Check the cart before rescanning.");}
      }
      if (current()) timer=setTimeout(poll,interrupted ? 2500 : ack ? 100 : 1200);
    };
    void poll();
    return () => {alive=false;clearTimeout(timer);};
  },[session,userId]);
  const approve = async () => {
    if(!candidate||!session||approving)return;
    setApproving(true);
    try {
      const r=await action(session,"approve",{_pin:candidate.pin});
      if(activeSession.current!==session)return;
      if(r.status==="closed"){disconnect();setStatus("Session closed — pair again");return;}
      if(r.status!=="approved")throw new Error("Approval not confirmed");
      setCandidate(null);setConnected(true);setStatus("Phone paired — ready for scans");
    } catch(e){if(activeSession.current===session)setStatus(e instanceof Error?e.message:"Approval failed");}
    finally{if(mounted.current)setApproving(false);}
  };
  return <>
    <button type="button" onClick={()=>void start()} className="flex min-h-12 w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 text-left text-sm font-semibold hover:border-primary"><Smartphone size={19} className="shrink-0 text-primary"/><span className="min-w-0 flex-1">{connected?"Phone scanner paired":"Link phone as scanner"}{session&&<span className="block text-xs font-normal text-muted-foreground">{status}</span>}</span><Link2 size={16}/></button>
    {open&&<div role="dialog" aria-modal="true" aria-label="Pair phone scanner" className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-3"><div className="max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-2xl bg-card p-4"><div className="flex items-center justify-between gap-2"><h2 className="font-bold">Link your phone</h2><button type="button" onClick={()=>setOpen(false)} aria-label="Close pairing" className="grid h-11 w-11 place-items-center"><X size={20}/></button></div><p role="status" className="text-sm font-semibold text-primary">{status}</p>
    {!connected&&session&&<><p className="mt-2 text-sm text-muted-foreground">Scan this private QR with any phone camera. No login required. Approve only when the code matches your phone.</p>{qr&&<img src={qr} alt="Private phone pairing QR code" className="mx-auto mt-3 h-auto w-56 max-w-full rounded-xl bg-white"/>}<button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(link);setStatus("Link copied — open it on your phone");}catch{setStatus("Unable to copy link");}}} className="mt-2 min-h-11 w-full rounded-xl border border-border text-sm font-semibold">Copy pairing link</button></>}
    {candidate&&!connected&&<div className="mt-3 rounded-xl border border-primary bg-primary-soft p-3"><p className="text-sm font-semibold">Does your phone show this code?</p><p className="my-2 text-center text-3xl font-bold tracking-widest">{candidate.pin}</p><button type="button" onClick={()=>void approve()} disabled={approving} className="min-h-12 w-full rounded-xl bg-primary text-sm font-bold text-primary-foreground">{approving?"Approving…":"Approve phone"}</button></div>}
    {connected&&<p className="mt-3 text-sm text-muted-foreground">Scan items on the phone. They appear in this cart. You can close this dialog and continue selling.</p>}
    <p className="mt-3 text-xs text-muted-foreground">Session expires after 30 minutes. Disconnect to revoke immediately; leaving the terminal attempts revocation. Keep the pairing link private. The phone can only send barcodes; sales and payment stay on this terminal. {staffSellerId && "Cashier membership must remain active."}</p>
    {session?<button type="button" onClick={disconnect} className="mt-3 min-h-12 w-full rounded-xl border border-destructive text-sm font-semibold text-destructive">Disconnect scanner</button>:<button type="button" onClick={()=>void start()} disabled={starting} className="mt-3 min-h-12 w-full rounded-xl bg-primary text-sm font-bold text-primary-foreground">{starting?"Creating session…":"Start new pairing"}</button>}
    </div></div>}
  </>;
}

export function PhoneScanner({userId,token,onExit}:{userId?:string;token:string;onExit:()=>void}){
  const [status,setStatus]=useState("Connecting…");
  const [ready,setReady]=useState(false);
  const [camera,setCamera]=useState(false);
  const [manual,setManual]=useState("");
  const [pending,setPending]=useState(false);
  const [last,setLast]=useState<Result|null>(null);
  const [displayPin,setDisplayPin]=useState("");
  const device=useRef<Session|null>(null);
  const active=useRef(false);
  const outstanding=useRef<{id:string;started:number}|null>(null);
  useEffect(()=>{
    if(!validSecret(token)){setStatus("Invalid pairing link");return;}
    const session={token,key:secret()};
    device.current=session;
    let alive=true,joined=false,started=false;
    let timer:ReturnType<typeof setTimeout>;
    const pin=String(crypto.getRandomValues(new Uint32Array(1))[0]%1_000_000).padStart(6,"0");
    setDisplayPin(pin);
    active.current=false;outstanding.current=null;setPending(false);setReady(false);
    const current=()=>alive&&device.current===session;
    const offline=(message:string)=>{active.current=false;setReady(false);setCamera(false);setStatus(message);};
    const poll=async()=>{
      if(!current())return;
      started=true;
      try{
        const queued=outstanding.current;
        const r=joined?await guestAction(session,"phone_poll",queued?{_scan_id:queued.id}:{}):await guestAction(session,"join",{_pin:pin});
        if(!current()){if(!alive)revokeGuest(session);return;}
        if(r.status==="closed"){offline("Session closed or expired. Pair again from the POS.");outstanding.current=null;setPending(false);return;}
        joined=true;
        if(r.status==="approved"){
          active.current=true;setReady(true);setStatus("Paired with POS");
          if(queued&&outstanding.current?.id===queued.id){
            if(r.scan_status==="completed"){
              outstanding.current=null;setPending(false);setLast({ok:r.ok===true,message:r.message??"Desktop responded"});if(r.ok===true)navigator.vibrate?.(80);
            }else if(Date.now()-queued.started>10000){
              setStatus("Scan confirmation pending — check desktop cart");
              setLast({ok:false,message:"Do not rescan. Check the desktop cart or disconnect and pair again if confirmation cannot be recovered."});
            }
          }
        }else if(r.status==="waiting"){offline("Waiting for approval on desktop");}
        else throw new Error("Unexpected scanner status");
      }catch(e){if(current())offline(e instanceof Error?e.message:"Connection interrupted — retrying");}
      if(current())timer=setTimeout(poll,outstanding.current?1000:1800);
    };
    // Defer the first request so a development StrictMode effect probe cannot register and revoke a phone.
    timer=setTimeout(poll,0);
    return()=>{alive=false;active.current=false;clearTimeout(timer);if(device.current===session)device.current=null;if(started)revokeGuest(session);};
  },[userId,token]);
  const submit=async(code:string)=>{
    setCamera(false);const value=code.trim(),session=device.current;
    if(!session||!active.current||outstanding.current||!value||value.length>128)return;
    const id=secret();outstanding.current={id,started:Date.now()};setPending(true);setLast(null);setManual("");
    try{
      const r=await guestAction(session,"submit",{_scan_id:id,_barcode:value});
      if(device.current!==session||outstanding.current?.id!==id)return;
      if(r.status==="closed"){active.current=false;setReady(false);outstanding.current=null;setPending(false);setStatus("Session closed — pair again");}
      else if(r.status==="completed"){outstanding.current=null;setPending(false);setLast({ok:r.ok===true,message:r.message??"Desktop responded"});}
    }catch{
      if(device.current===session&&outstanding.current?.id===id)setLast({ok:false,message:"Submission not confirmed. Checking the original scan; do not rescan."});
    }
  };
  const exit=()=>{const session=device.current;device.current=null;active.current=false;if(session)revokeGuest(session);onExit();};
  return <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-4 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-5">
    <div className="flex items-center justify-between"><h1 className="text-xl font-bold">Kivora phone scanner</h1><button type="button" onClick={exit} className="grid h-11 w-11 place-items-center rounded-xl border border-border" aria-label="Disconnect and exit"><X size={20}/></button></div>
    <div className="rounded-3xl bg-[#26231f] p-5 text-white"><Smartphone size={30} className="text-[#ffb76c]"/><p role="status" className="mt-3 text-lg font-bold">{status}</p>{!ready&&displayPin&&<><p className="mt-2 text-sm text-white/75">Match this code on your POS and approve.</p><p className="mt-3 text-4xl font-bold tracking-widest">{displayPin}</p></>}{ready&&<p className="mt-2 text-sm text-white/75">Scan a product barcode to add it to the desktop sale.</p>}</div>
    <button type="button" disabled={!ready||pending} onClick={()=>setCamera(true)} className="flex min-h-20 items-center justify-center gap-3 rounded-2xl bg-primary px-4 text-lg font-bold text-primary-foreground disabled:opacity-40"><ScanBarcode size={28}/>{pending?"Waiting for POS…":"Scan barcode"}</button>
    <form onSubmit={e=>{e.preventDefault();submit(manual)}} className="flex min-w-0 gap-2"><input value={manual} onChange={e=>setManual(e.target.value)} maxLength={128} autoComplete="off" aria-label="Barcode" placeholder="Enter barcode manually" className="min-h-12 min-w-0 flex-1 rounded-xl border border-border bg-card px-3 text-base"/><button disabled={!ready||pending||!manual.trim()} className="min-h-12 rounded-xl border border-border px-4 text-sm font-bold disabled:opacity-40">Send</button></form>
    {last&&<div role="status" className={"rounded-xl border p-4 text-sm font-semibold "+(last.ok?"border-success/30 bg-success-soft text-success-ink":"border-destructive/30 bg-card text-destructive")}>{last.ok&&<CheckCircle2 size={20} className="mb-2"/>}{last.message}</div>}
    <p className="text-xs text-muted-foreground">No seller login required. This phone can only send barcodes after POS approval. Both devices need internet. Camera scanning needs a supported browser and camera permission. You can always type the barcode.</p>
    {camera&&ready&&<BarcodeScanner onDetected={submit} onClose={()=>setCamera(false)}/>}
  </div>;
}
