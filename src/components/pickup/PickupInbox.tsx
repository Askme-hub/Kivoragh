import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, MessageCircle, Send, RefreshCw, Lock, Unlock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { pickupDb, pickupError } from "./ApprovedStationTools";
import type { PickupSide } from "./PickupAgreements";
type Thread={id:string;station_id:string;seller_id:string;station_name:string;station_code:string;seller_shop_name:string;closed:boolean;last_message_at:string};
type Message={id:string;sender_side:PickupSide;sender_id:string;body:string;created_at:string};
const panel="rounded-2xl border border-border bg-card";
const date=(s:string)=>new Date(s).toLocaleString("en-GH",{dateStyle:"medium",timeStyle:"short"});
const size=30;
export function PickupInbox({userId,side,stationId,initialThread}:{userId:string;side:PickupSide;stationId?:string;initialThread?:string|null}){
  const [selected,setSelected]=useState<string|null>(initialThread??null);const [page,setPage]=useState(0);
  const q=useQuery({queryKey:["pickup-inbox",userId,side,stationId,page],enabled:side==="seller"||!!stationId,queryFn:async()=>{
    let request=pickupDb.from("pickup_conversations").select("id,station_id,seller_id,station_name,station_code,seller_shop_name,closed,last_message_at",{count:"exact"});
    request=side==="seller"?request.eq("seller_id",userId):request.eq("station_id",stationId!);
    const r=await request.order("last_message_at",{ascending:false}).order("id").range(page*size,(page+1)*size-1);
    if(r.error)throw r.error;return {rows:(r.data??[]) as Thread[],count:r.count??0};
  },refetchInterval:8000});
  // Resolve the selected thread independently of inbox pagination and refresh permissions.
  const active=useQuery({queryKey:["pickup-thread",userId,side,stationId,selected],enabled:!!selected,queryFn:async()=>{
    let request=pickupDb.from("pickup_conversations").select("id,station_id,seller_id,station_name,station_code,seller_shop_name,closed,last_message_at").eq("id",selected!);
    request=side==="seller"?request.eq("seller_id",userId):request.eq("station_id",stationId!);
    const r=await request.maybeSingle();if(r.error)throw r.error;return r.data as Thread|null;
  },refetchInterval:5000});
  return <section className={panel+" overflow-hidden"}>
    <div className="flex items-center gap-3 border-b border-border p-4"><div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary"><MessageCircle size={23}/></div><div className="flex-1"><h2 className="font-display text-lg font-bold">Partner messages</h2><p className="text-xs text-muted-foreground">Private business conversations</p></div><Button variant="outline" size="icon" aria-label="Refresh inbox" onClick={()=>{void q.refetch();if(selected)void active.refetch();}}><RefreshCw size={16} className={q.isFetching?"animate-spin":""}/></Button></div>
    <div className="grid min-w-0 lg:grid-cols-[minmax(220px,0.85fr)_minmax(0,1.5fr)]">
      <aside className={(selected?"hidden lg:block ":"")+"min-w-0 border-border lg:border-r"} aria-label="Conversations">
        {q.isPending?<div role="status" className="m-3 h-24 animate-pulse rounded-xl bg-muted"><span className="sr-only">Loading conversations</span></div>:q.isError?<p role="alert" className="p-4 text-sm">Could not load conversations. Try refreshing.</p>:<>
        {!q.data?.rows.length&&<div className="p-6 text-center text-sm text-muted-foreground">No conversations yet. {side==="seller"?"Open a station listing and choose Message.":"Seller messages will appear here."}</div>}
        <div className="max-h-[520px] divide-y divide-border overflow-y-auto">{q.data?.rows.map(c=><button key={c.id} type="button" onClick={()=>setSelected(c.id)} aria-pressed={selected===c.id} className={`flex min-h-20 w-full items-center gap-3 px-3 py-3 text-left hover:bg-muted ${selected===c.id?"bg-primary/10":""}`}><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><MessageCircle size={20}/></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{side==="seller"?c.station_name:c.seller_shop_name}</span><span className="mt-1 block text-xs text-muted-foreground">{date(c.last_message_at)}</span>{c.closed&&<span className="text-xs text-muted-foreground">Closed</span>}</span></button>)}</div>
        <div className="flex items-center justify-between p-3"><Button size="sm" variant="outline" disabled={!page} onClick={()=>setPage(x=>x-1)}>Previous</Button><span className="text-xs">{page+1}</span><Button size="sm" variant="outline" disabled={(page+1)*size>=(q.data?.count??0)} onClick={()=>setPage(x=>x+1)}>Next</Button></div>
        </>}
      </aside>
      <div className={(selected?"":"hidden lg:block ")+"min-w-0"}>
        {selected&&<button type="button" className="flex min-h-11 items-center gap-2 px-4 text-sm font-semibold text-primary lg:hidden" onClick={()=>setSelected(null)}><ArrowLeft size={17}/> Conversations</button>}
        {!selected?<div className="grid min-h-80 place-items-center p-5 text-center text-sm text-muted-foreground">Select a conversation to start messaging.</div>:active.isPending?<p role="status" className="p-5 text-sm">Opening conversation…</p>:active.isError||!active.data?<div role="alert" className="p-5 text-sm">This conversation is unavailable. <Button variant="outline" onClick={()=>void active.refetch()}>Retry</Button> <Button variant="ghost" onClick={()=>setSelected(null)}>Back</Button></div>:<ThreadView key={active.data.id} thread={active.data} side={side} userId={userId}/>}
      </div>
    </div>
  </section>;
}
function ThreadView({thread:t,side,userId}:{thread:Thread;side:PickupSide;userId:string}){
  const qc=useQueryClient();const [body,setBody]=useState("");const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [limit,setLimit]=useState(50);
  // Keep an identical client request ID if the network loses the response.
  const pending=useRef<{id:string;body:string}|null>(null);const scroll=useRef<HTMLDivElement>(null);const lastId=useRef<string|undefined>(undefined);
  const q=useQuery({queryKey:["pickup-messages",userId,t.id,limit],queryFn:async()=>{
    const r=await pickupDb.from("pickup_messages").select("id,sender_side,sender_id,body,created_at").eq("conversation_id",t.id).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(limit);
    if(r.error)throw r.error;return ((r.data??[]) as Message[]).reverse();
  },refetchInterval:4000});
  const latest=q.data?.at(-1)?.id;
  useEffect(()=>{if(latest&&latest!==lastId.current){const el=scroll.current;if(el&&(!lastId.current||el.scrollHeight-el.scrollTop-el.clientHeight<160))el.scrollTop=el.scrollHeight;lastId.current=latest;}},[latest]);
  const refresh=()=>Promise.all([qc.invalidateQueries({queryKey:["pickup-messages",userId,t.id]}),qc.invalidateQueries({queryKey:["pickup-thread",userId]}),qc.invalidateQueries({queryKey:["pickup-inbox",userId]})]);
  async function send(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const text=body.trim();if(busy||t.closed||!text||q.isError||q.isPending)return;
    setBusy(true);setError("");
    try{
      if(!pending.current||pending.current.body!==text)pending.current={id:crypto.randomUUID(),body:text};
      const r=await pickupDb.rpc("pickup_send_message",{_conversation_id:t.id,_client_message_id:pending.current.id,_body:text});
      if(r.error)throw r.error;pending.current=null;setBody("");await refresh();requestAnimationFrame(()=>{if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight;});
    }catch(e){setError(pickupError(e));}finally{setBusy(false);}
  }
  async function close(){
    if(busy||!window.confirm(t.closed?"Reopen this conversation?":"Close this conversation? New messages will be blocked."))return;
    setBusy(true);setError("");try{const r=await pickupDb.rpc("pickup_set_conversation_closed",{_conversation_id:t.id,_closed:!t.closed});if(r.error)throw r.error;await refresh();}catch(e){setError(pickupError(e));}finally{setBusy(false);}
  }
  return <div className="flex min-h-[430px] min-w-0 flex-col">
    <header className="flex items-center gap-2 border-b border-border px-4 py-3"><div className="min-w-0 flex-1"><p className="break-words font-bold">{side==="seller"?t.station_name:t.seller_shop_name}</p><p className="text-xs text-muted-foreground">{t.station_code}{t.closed?" · Closed":""}</p></div>{side==="station"&&<Button size="sm" variant="outline" disabled={busy} onClick={()=>void close()}>{t.closed?<Unlock size={15}/>:<Lock size={15}/>} {t.closed?"Reopen":"Close"}</Button>}</header>
    <div ref={scroll} role="log" aria-label="Messages" className="flex h-[min(55dvh,420px)] min-h-56 flex-col gap-3 overflow-y-auto bg-muted/20 p-4">
      {q.isPending?<p role="status" className="text-center text-sm text-muted-foreground">Loading messages…</p>:q.isError?<div role="alert" className="text-center text-sm">Unable to load messages. <Button variant="outline" onClick={()=>void q.refetch()}>Retry</Button></div>:<>
        {(q.data?.length??0)>=limit&&limit<500&&<Button variant="ghost" size="sm" className="self-center" onClick={()=>setLimit(x=>Math.min(500,x+50))}>Load older messages</Button>}
        {limit===500&&(q.data?.length??0)>=500&&<p className="text-center text-xs text-muted-foreground">Showing the latest 500 messages.</p>}
        {!q.data?.length&&<p className="m-auto text-center text-sm text-muted-foreground">Start a conversation about pricing, location or collection arrangements.</p>}
        {q.data?.map(m=>{const own=m.sender_side===side;return <div key={m.id} className={`max-w-[86%] space-y-1 ${own?"self-end":"self-start"}`}><div className={`whitespace-pre-wrap break-words rounded-2xl px-3 py-2.5 text-sm ${own?"rounded-br-sm bg-primary text-primary-foreground":"rounded-bl-sm border border-border bg-card"}`}>{m.body}</div><p className={`text-[10px] text-muted-foreground ${own?"text-right":""}`}>{own&&m.sender_id!==userId?"Your team · ":""}{date(m.created_at)}</p></div>;})}
      </>}
    </div>
    {error&&<p role="alert" className="px-4 pt-2 text-sm text-destructive">{error}</p>}
    {t.closed?<p className="p-4 text-center text-sm text-muted-foreground">This conversation is closed.</p>:<form className="flex items-end gap-2 border-t border-border p-3" onSubmit={send}><label className="min-w-0 flex-1"><span className="sr-only">Message</span><textarea rows={2} maxLength={2000} disabled={busy} value={body} onChange={e=>setBody(e.target.value)} placeholder="Write a message…" className="w-full resize-y rounded-xl border border-input bg-background px-3 py-2 text-sm"/></label><Button type="submit" size="icon" aria-label="Send message" disabled={busy||!body.trim()||q.isError||q.isPending} className="size-11 shrink-0"><Send size={18}/></Button></form>}
    <p className="px-4 pb-3 text-xs text-muted-foreground">Messages refresh automatically. Do not share passwords or payment PINs.</p>
  </div>;
}
