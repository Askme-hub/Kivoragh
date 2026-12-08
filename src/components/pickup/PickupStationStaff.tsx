import { useEffect, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, ShieldCheck, UserPlus, Users, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { pickupDb, pickupError } from "./ApprovedStationTools";

type StaffRole="owner"|"manager";
type Member={id:string;display_name:string;user_id:string|null;role:string;status:string;invitation_expires_at:string|null};
const field="mt-1 min-h-11 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm";
const panel="rounded-2xl border border-border bg-card p-4 sm:p-5";
const roleName=(r:string)=>r.replaceAll("_"," ");
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function PickupStationStaff({userId,stationId,role}:{userId:string;stationId:string;role:StaffRole}){
  const qc=useQueryClient();
  const q=useQuery({queryKey:["pickup-station-staff",userId,stationId],queryFn:async()=>{
    const r=await pickupDb.from("pickup_station_members").select("id,display_name,user_id,role,status,invitation_expires_at").eq("station_id",stationId).order("created_at",{ascending:false}).limit(200);
    if(r.error)throw r.error;return (r.data??[]) as Member[];
  },refetchInterval:15000});
  const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");
  const [invite,setInvite]=useState<{url:string;expires:string}|null>(null);
  const [adding,setAdding]=useState(false);
  async function create(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(busy)return;const f=new FormData(e.currentTarget);setBusy(true);setError("");setNotice("");setInvite(null);
    try{
      const r=await pickupDb.rpc("pickup_create_member_invite",{_station_id:stationId,_name:String(f.get("name")??"").trim(),_role:role==="owner"?String(f.get("role")):"collection_agent"});
      if(r.error)throw r.error;
      if(typeof r.data?.invitation_token!=="string"||!/^[a-f0-9]{64}$/.test(r.data.invitation_token))throw Error("Invitation could not be generated.");
      setInvite({url:"https://pickup.kivoragh.shop/portal#pickup-invite="+r.data.invitation_token,expires:String(r.data.expires_at??"")});
      setAdding(false);await q.refetch();
    }catch(e){setError(pickupError(e));}finally{setBusy(false);}
  }
  async function manage(m:Member,action:string){
    if(busy||m.user_id===userId||m.role==="owner"||role==="manager"&&m.role!=="collection_agent")return;
    if(!window.confirm(action.charAt(0).toUpperCase()+action.slice(1)+" "+m.display_name+"?"))return;
    setBusy(true);setError("");setNotice("");
    try{
      const r=await pickupDb.rpc("pickup_manage_member",{_member_id:m.id,_action:action});if(r.error)throw r.error;
      setNotice("Membership updated.");setInvite(null);await Promise.all([q.refetch(),qc.invalidateQueries({queryKey:["pickup-my-memberships",userId]})]);
    }catch(e){setError(pickupError(e));}finally{setBusy(false);}
  }
  return <section className="space-y-4">
    <div className={panel}><div className="flex flex-wrap items-start justify-between gap-3"><div className="flex min-w-0 gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Users size={23}/></span><div><h2 className="font-display text-lg font-bold">Team & permissions</h2><p className="mt-1 text-sm text-muted-foreground">Invite staff using their own Kivora accounts. Confirm their account ID before approving membership.</p></div></div><Button disabled={busy} onClick={()=>setAdding(x=>!x)}><UserPlus size={17}/> Invite staff</Button></div>
      {adding&&<form onSubmit={create} className="mt-4 space-y-3 border-t border-border pt-4"><fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium">Staff name<input name="name" required minLength={2} maxLength={100} className={field}/></label><label className="text-sm font-medium">Role<select name="role" className={field} defaultValue="collection_agent"><option value="collection_agent">Collection agent</option>{role==="owner"&&<option value="manager">Manager</option>}</select></label></fieldset><p className="text-xs text-muted-foreground">Managers can manage collection agents and business conversations. Collection agents have no pricing or messaging permissions. Parcel operations are not enabled yet.</p><Button disabled={busy} type="submit">{busy?"Generating…":"Generate invitation"}</Button></form>}
      {invite&&<div className="mt-4 space-y-3 rounded-xl border border-emerald-500/30 p-3"><p className="font-semibold">Single-use invitation ready</p><p className="text-xs text-muted-foreground">Expires {new Date(invite.expires).toLocaleString("en-GH")}. Share only with the intended staff member. The link will not be displayed again after leaving this screen.</p><input readOnly aria-label="Invitation link" value={invite.url} onFocus={e=>e.currentTarget.select()} className={field}/><div className="flex gap-2"><Button variant="outline" onClick={async()=>{try{await navigator.clipboard.writeText(invite.url);setNotice("Invitation copied.");}catch{setError("Select and copy the link manually.");}}}><Copy size={16}/> Copy link</Button><Button variant="ghost" onClick={()=>setInvite(null)}>Hide</Button></div></div>}
    </div>
    {error&&<p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}{notice&&<p role="status" className="rounded-xl bg-muted p-3 text-sm">{notice}</p>}
    {q.isPending?<div role="status" className="h-32 animate-pulse rounded-2xl bg-muted"><span className="sr-only">Loading team</span></div>:q.isError?<div role="alert" className={panel}><AlertCircle size={20}/><p className="my-2 text-sm">Could not load staff.</p><Button variant="outline" onClick={()=>void q.refetch()}>Retry</Button></div>:<div className={panel+" space-y-3"}><h3 className="font-semibold">Station members</h3>{!q.data.length&&<p className="text-sm text-muted-foreground">No members found.</p>}{q.data.map(m=>{
      const allowed=m.role!=="owner"&&m.user_id!==userId&&(role==="owner"||m.role==="collection_agent");
      const actions=allowed?(m.status==="pending"?["approve","revoke"]:m.status==="active"?["suspend","revoke"]:m.status==="suspended"?["restore","revoke"]:m.status==="invited"?["revoke"]:[]):[];
      return <article key={m.id} className="space-y-2 rounded-xl border border-border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0"><p className="break-words font-semibold">{m.display_name}{m.user_id===userId?" (you)":""}</p><p className="text-xs capitalize text-muted-foreground">{roleName(m.role)}</p></div><span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${m.status==="active"?"bg-emerald-500/10 text-emerald-700 dark:text-emerald-300":"bg-muted text-muted-foreground"}`}>{m.status}</span></div>{m.status==="pending"&&uuid(m.user_id)&&<p className="break-all rounded-lg bg-muted p-2 text-xs">Accepted account ID: {m.user_id}. Confirm this with your staff member before approval.</p>}{m.status==="invited"&&m.invitation_expires_at&&<p className="text-xs text-muted-foreground">Expires {new Date(m.invitation_expires_at).toLocaleString("en-GH")}</p>}<div className="flex flex-wrap gap-2">{actions.map(action=><Button key={action} size="sm" variant={action==="approve"?"default":"outline"} disabled={busy} onClick={()=>void manage(m,action)} className="capitalize">{action}</Button>)}</div></article>;
    })}{q.data.length===200&&<p className="text-xs text-muted-foreground">Showing up to 200 recent members.</p>}</div>}
  </section>;
}

export function PickupInviteAcceptance({userId}:{userId:string}){
  const qc=useQueryClient();const [token,setToken]=useState<string|null>(null);const [invalid,setInvalid]=useState(false);const [busy,setBusy]=useState(false);const [notice,setNotice]=useState("");const [error,setError]=useState("");
  useEffect(()=>{
    const read=()=>{const hash=window.location.hash;const match=hash.match(/^#pickup-invite=([a-f0-9]{64})$/);setToken(match?.[1]??null);setInvalid(hash.startsWith("#pickup-invite")&&!match);};
    read();window.addEventListener("hashchange",read);return()=>window.removeEventListener("hashchange",read);
  },[]);
  async function accept(){
    if(!token||busy)return;setBusy(true);setError("");setNotice("");
    try{const r=await pickupDb.rpc("pickup_accept_invite",{_token:token});if(r.error)throw r.error;
      window.history.replaceState(window.history.state,"",window.location.pathname+window.location.search);setToken(null);
      setNotice("Invitation accepted. Your station owner or manager must approve your membership before you can operate.");
      await qc.invalidateQueries({queryKey:["pickup-my-memberships",userId]});
    }catch(e){setError(pickupError(e));}finally{setBusy(false);}
  }
  if(!token&&!invalid&&!notice&&!error)return null;
  return <section className={panel+" space-y-3"}><h2 className="flex items-center gap-2 font-bold"><ShieldCheck size={20} className="text-primary"/> Station staff invitation</h2>
    {invalid&&<p role="alert" className="text-sm text-destructive">Invalid invitation link. Ask your station owner for a new one.</p>}
    {token&&<><p className="text-sm">Only accept an invitation received from your employer. Your current account will be associated with the station.</p><p className="break-all rounded-lg bg-muted p-2 text-xs">Your account ID: {userId}</p><Button disabled={busy} onClick={()=>void accept()}>{busy?"Accepting…":"Accept invitation"}</Button></>}
    {notice&&<p role="status" className="text-sm">{notice}</p>}{error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  </section>;
}
