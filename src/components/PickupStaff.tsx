import { PickupParcelDesk } from "@/components/PickupParcelDesk";
import {useState,useRef} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {Users,Copy} from "lucide-react";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";

type Member={id:string;station_id:string;user_id:string|null;display_name:string;role:"owner"|"manager"|"collection_agent";status:string;invitation_expires_at:string|null};
const columns="id,station_id,user_id,display_name,role,status,invitation_expires_at";
async function rpc(name:string,args:Record<string,unknown>){const {data,error}=await(supabase as any).rpc(name,args);if(error)throw error;return data;}
const roleName=(r:string)=>r.replaceAll("_"," ");
export function PickupStaffManagement({stationId,userId,role="owner"}:{stationId:string;userId:string;role?:"owner"|"manager"}){
 const [open,setOpen]=useState(false),[name,setName]=useState(""),[inviteRole,setInviteRole]=useState("collection_agent"),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[token,setToken]=useState(""),[page,setPage]=useState(0);
 const lock=useRef(false);const qc=useQueryClient();
 const q=useQuery({queryKey:["pickup-staff",userId,stationId,page],enabled:open,retry:false,refetchInterval:30000,queryFn:async()=>{
 const {data,error}=await(supabase as any).from("pickup_station_members").select(columns).eq("station_id",stationId).order("created_at",{ascending:false}).order("id",{ascending:false}).range(page*25,page*25+24);if(error)throw error;return(data??[]) as Member[];
 }});
 async function run(action:string,member?:Member){
 if(lock.current||!q.isSuccess)return;
 if(action==="invite"?(name.trim().length<2||name.trim().length>100):!member||member.role==="owner"||member.user_id===userId||(role==="manager"&&member.role!=="collection_agent"))return;
 if(!confirm(action==="invite"?"Create a single-use staff invitation?":action+" access for "+member?.display_name+"?"))return;
 lock.current=true;setBusy(true);setMessage("");setToken("");
 try{
 if(action==="invite"){const r=await rpc("pickup_create_member_invite",{_station_id:stationId,_name:name.trim(),_role:role==="manager"?"collection_agent":inviteRole});if(!/^[a-f0-9]{64}$/.test(r?.invitation_token??""))throw Error("Invitation created status unknown. Review staff list before retrying.");setToken(r.invitation_token);setName("");setMessage("Invitation created. Share privately with the intended employee.");}
 else{await rpc("pickup_manage_member",{_member_id:member!.id,_action:action});setMessage("Staff access updated.");}
 await q.refetch();await qc.invalidateQueries({queryKey:["pickup-my-memberships"]});
 }catch(e:any){setMessage(e?.message||"Unable to confirm update. Refresh before retrying.");}
 finally{lock.current=false;setBusy(false);}
 }
 return <div className="space-y-3"><Button variant="outline" type="button" onClick={()=>{setOpen(v=>!v);setToken("");}}><Users size={16}/>{open?"Close staff":"Manage station staff"}</Button>{open&&<div className="space-y-3 rounded-lg border border-border p-3">
 <h3 className="font-bold">Invite a team member</h3><p className="text-xs text-muted-foreground">Invitations expire in 48 hours and can be used once. Staff must sign in and accept, then receive approval before operating.</p>
 <label className="block text-xs font-semibold">Employee name<Input value={name} maxLength={100} disabled={busy} onChange={e=>setName(e.target.value)}/></label>
 <label className="block text-xs font-semibold">Role<select className="mt-1 min-h-11 w-full rounded border border-border bg-background px-2 text-sm" value={inviteRole} disabled={busy} onChange={e=>setInviteRole(e.target.value)}><option value="collection_agent">Collection agent</option>{role==="owner"&&<option value="manager">Manager</option>}</select></label>
 <Button type="button" disabled={busy||!q.isSuccess||name.trim().length<2} onClick={()=>run("invite")}>Create invitation</Button>
 {token&&<div className="space-y-2 rounded-lg bg-muted p-3"><p className="text-xs font-semibold">Private invitation code (shown once)</p><p className="select-all break-all font-mono text-xs">{token}</p><Button variant="outline" size="sm" onClick={async()=>{try{await navigator.clipboard.writeText(token);setMessage("Invitation code copied.");}catch{setMessage("Select and copy the code manually.");}}}><Copy size={14}/>Copy code</Button><p className="text-xs">Ask the employee to sign in at pickup.kivoragh.shop and enter this code under Join a station.</p></div>}
 {message&&<p role="status" className="text-xs">{message}</p>}
 <div className="flex items-center justify-between"><h3 className="font-semibold text-sm">Team members</h3><Button size="sm" variant="ghost" disabled={q.isFetching||busy} onClick={()=>q.refetch()}>Refresh</Button></div>
 {q.isPending?<p className="text-xs">Loading staff…</p>:q.isError?<p role="alert" className="text-xs text-destructive">Unable to verify staff records. Actions unavailable.</p>:<>{q.data?.map(m=><div key={m.id} className="space-y-2 rounded border border-border p-2"><div className="flex justify-between gap-2"><div><p className="text-sm font-medium break-words">{m.display_name}</p><p className="text-xs capitalize text-muted-foreground">{roleName(m.role)}</p></div><span className="text-xs capitalize">{m.status}</span></div>{m.status==="invited"&&m.invitation_expires_at&&<p className="text-xs">Expires {new Date(m.invitation_expires_at).toLocaleString()}</p>}{m.role!=="owner"&&m.user_id!==userId&&(role==="owner"||m.role==="collection_agent")&&<div className="flex flex-wrap gap-1">{(m.status==="pending"?["approve","revoke"]:m.status==="active"?["suspend","revoke"]:m.status==="suspended"?["restore","revoke"]:m.status==="invited"?["revoke"]:[]).map(a=><Button key={a} size="sm" variant="outline" disabled={busy} onClick={()=>run(a,m)} className="capitalize">{a}</Button>)}</div>}</div>)}<div className="flex justify-between"><Button size="sm" variant="outline" disabled={!page||busy||q.isFetching} onClick={()=>setPage(p=>p-1)}>Previous</Button><Button size="sm" variant="outline" disabled={(q.data?.length??0)<25||busy||q.isFetching} onClick={()=>setPage(p=>p+1)}>Next</Button></div></>}
 </div>}</div>;
}

export function PickupStaffAccess({userId}:{userId:string}){
 const [code,setCode]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const lock=useRef(false);
 const q=useQuery({queryKey:["pickup-my-memberships",userId],retry:false,refetchInterval:30000,queryFn:async()=>{
 const {data,error}=await(supabase as any).from("pickup_station_members").select(columns).eq("user_id",userId).neq("role","owner");if(error)throw error;
 const rows=(data??[]) as Member[];
 const activeIds=rows.filter(m=>m.status==="active").map(m=>m.station_id);
 if(!activeIds.length)return {rows,stations:[] as {id:string;business_name:string;status:string;station_code:string}[]};
 const s=await(supabase as any).from("pickup_stations").select("id,business_name,status,station_code").in("id",activeIds);if(s.error)throw s.error;
 return {rows,stations:(s.data??[]) as {id:string;business_name:string;status:string;station_code:string}[]};
 }});
 async function join(){
 if(lock.current||!q.isSuccess||!/^[a-f0-9]{64}$/.test(code.trim()))return;
 lock.current=true;setBusy(true);setMessage("");
 try{const r=await rpc("pickup_accept_invite",{_token:code.trim()});if(r?.status!=="pending")throw Error("Invitation status unknown. Refresh memberships.");setCode("");setMessage("Invitation accepted. Wait for your station owner or authorized manager to approve access.");await q.refetch();}
 catch(e:any){setMessage(e?.message||"Invitation could not be accepted. Check your memberships.");}finally{lock.current=false;setBusy(false);}
 }
 return <section className="space-y-3 rounded-xl border border-border bg-card p-4"><h2 className="text-lg font-bold">Staff access</h2><p className="text-xs text-muted-foreground">Join an existing station using a private invitation code.</p><div className="flex flex-wrap gap-2"><Input className="min-w-0 flex-1" autoComplete="off" aria-label="Private invitation code" value={code} maxLength={64} disabled={busy} onChange={e=>setCode(e.target.value)} placeholder="Enter invitation code"/><Button disabled={busy||!q.isSuccess||!/^[a-f0-9]{64}$/.test(code.trim())} onClick={join}>Join station</Button></div>{message&&<p role="status" className="text-sm">{message}</p>}<div className="flex justify-between items-center"><h3 className="font-semibold text-sm">My assigned stations</h3><Button variant="outline" size="sm" disabled={q.isFetching||busy} onClick={()=>q.refetch()}>Refresh</Button></div>{q.isPending?<p className="text-xs">Checking memberships…</p>:q.isError?<p role="alert" className="text-xs text-destructive">Unable to verify memberships. Refresh to retry.</p>:<>{!q.data?.rows.length&&<p className="text-xs text-muted-foreground">No staff assignments.</p>}{q.data?.rows.map(m=>{const s=q.data.stations.find(s=>s.id===m.station_id);const active=m.status==="active"&&s?.status==="approved";return <article key={m.id} className="space-y-2 rounded-lg border border-border p-3"><p className="font-semibold text-sm">{s?.business_name??"Station assignment"}</p><p className="text-xs capitalize">{roleName(m.role)} · {m.status}</p>{active?<><p className="text-xs">{s?.station_code} · Access approved.</p><PickupParcelDesk stationId={m.station_id} userId={userId}/>{m.role==="manager"&&<PickupStaffManagement stationId={m.station_id} userId={userId} role="manager"/>}</>:<p className="text-xs text-muted-foreground">{m.status==="pending"?"Awaiting staff approval.":"Operational access unavailable."}</p>}</article>})}</>}</section>;
}
