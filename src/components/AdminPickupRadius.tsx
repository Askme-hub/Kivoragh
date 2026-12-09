import {useState,useRef} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
export function AdminPickupRadius(){
 const [draft,setDraft]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");const lock=useRef(false);const qc=useQueryClient();
 const q=useQuery({queryKey:["pickup-radius"],retry:false,queryFn:async()=>{const r=await(supabase as any).rpc("pickup_search_radius");const n=Number(r.data);if(r.error||r.data==null||!Number.isFinite(n)||n<1||n>50)throw Error("Unavailable");return n;}});
 const value=draft||String(q.data??"");
 async function save(){const n=Number(value);if(lock.current||!q.isSuccess||!Number.isInteger(n)||n<1||n>50||!confirm("Change pickup search radius to "+n+" km?"))return;lock.current=true;setBusy(true);setMessage("");try{const r=await(supabase as any).rpc("pickup_admin_set_search_radius",{_radius:n});if(r.error)throw Error("Unable to save");setDraft("");await q.refetch();await qc.invalidateQueries({queryKey:["nearby-seller-pickup"]});setMessage("Search radius saved.");}catch{setMessage("Unable to confirm save. Refresh before retrying.");}finally{setBusy(false);lock.current=false;}}
 return <section className="space-y-3 rounded-2xl border border-border bg-card p-4"><h2 className="font-bold">Pickup discovery radius</h2><p className="text-xs text-muted-foreground">Same region only. Uses saved delivery pins, with town matching when GPS is missing. Distances are straight-line estimates.</p>{q.isPending?<p>Loading radius…</p>:q.isError?<Button type="button" variant="outline" onClick={()=>q.refetch()}>Retry radius</Button>:<><label className="block text-sm">Radius (km)<Input type="number" min="1" max="50" step="1" value={value} disabled={busy} onChange={e=>setDraft(e.target.value)}/></label><Button type="button" disabled={busy||!draft||!Number.isInteger(Number(value))||Number(value)<1||Number(value)>50} onClick={save}>Save radius</Button></>}{message&&<p role="status" className="text-xs">{message}</p>}</section>;
}
