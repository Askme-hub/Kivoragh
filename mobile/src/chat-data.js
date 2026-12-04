import {accountClient as c} from "./catalogue";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function check(r){if(r.error)throw Error("Chat request failed. Please retry.");return r.data}
async function verify(user){const {data,error}=await c.auth.getUser();if(error||data.user?.id!==user)throw Error("Sign in again.")}
function peer(row,user){return row.customer_id===user?row.seller_id:row.customer_id}
async function ownThread(user,id){if(!uuid.test(user)||!uuid.test(id))throw Error("Invalid conversation");const row=check(await c.from("conversations").select("id,customer_id,seller_id").eq("id",id).or("customer_id.eq."+user+",seller_id.eq."+user).maybeSingle());if(!row)throw Error("Conversation unavailable.");return row}
export async function listChats(user,signal){
 const rows=check(await c.from("conversations").select("id,customer_id,seller_id,last_message_at").or("customer_id.eq."+user+",seller_id.eq."+user).order("last_message_at",{ascending:false}).limit(50).abortSignal(signal))??[];
 if(!rows.length)return [];
 const ids=[...new Set(rows.map(r=>peer(r,user)))];
 const [shops,profiles]=await Promise.all([c.from("seller_profiles").select("user_id,shop_name").in("user_id",ids).abortSignal(signal),c.from("profiles").select("id,display_name").in("id",ids).abortSignal(signal)]);
 const names=new Map((profiles.data??[]).map(p=>[p.id,p.display_name]));
 for(const s of shops.data??[])if(s.shop_name)names.set(s.user_id,s.shop_name);
 return rows.map(r=>({...r,name:names.get(peer(r,user))||"Kivora user"}));
}
export async function startChat(user,product){
 await verify(user);if(!uuid.test(product))throw Error("Invalid product.");
 const p=check(await c.from("storefront_product_prices").select("seller_id").eq("id",product).eq("approval_status","approved").maybeSingle());
 if(!p?.seller_id||!uuid.test(p.seller_id)||p.seller_id===user)throw Error("Seller chat unavailable.");
 const filter="and(customer_id.eq."+user+",seller_id.eq."+p.seller_id+"),and(customer_id.eq."+p.seller_id+",seller_id.eq."+user+")";
 const find=async()=>check(await c.from("conversations").select("id").or(filter).order("created_at",{ascending:true}).limit(1).maybeSingle());
 const old=await find();if(old)return old.id;
 const r=await c.from("conversations").insert({customer_id:user,seller_id:p.seller_id,product_id:product}).select("id").single();
 if(r.error?.code==="23505"){const existing=await find();if(existing)return existing.id}
 return check(r).id;
}
export async function loadChat(user,id,signal){
 const row=await ownThread(user,id),other=peer(row,user);
 const [m,b]=await Promise.all([c.from("messages").select("id,sender_id,body,created_at,read,delivered").eq("conversation_id",id).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(100).abortSignal(signal),c.from("chat_blocks").select("blocker_id").or("and(blocker_id.eq."+user+",blocked_id.eq."+other+"),and(blocker_id.eq."+other+",blocked_id.eq."+user+")").abortSignal(signal)]);
 const blocks=check(b)??[];return {messages:(check(m)??[]).reverse(),peer:other,blocked:!!blocks.length,ownBlock:blocks.some(x=>x.blocker_id===user)};
}
export async function markRead(user,id,ids){if(!ids.length)return;await ownThread(user,id);check(await c.from("messages").update({read:true,delivered:true}).eq("conversation_id",id).neq("sender_id",user).in("id",ids).eq("read",false))}
export async function send(user,id,text,product){
 await verify(user);await ownThread(user,id);text=text.trim();
 if(!text||text.length>2000||/^\[\[(order|product):/i.test(text))throw Error("Enter a plain-text message up to 2,000 characters.");
 const body=product&&uuid.test(product)?"[[product:"+product+"]]\n"+text:text;
 const {error}=await c.from("messages").insert({conversation_id:id,sender_id:user,body});
 if(error)throw Error("Message not confirmed. Refresh before resending.");
}
export async function block(user,id,enabled){
 await verify(user);const other=peer(await ownThread(user,id),user);
 if(enabled){const r=await c.from("chat_blocks").insert({blocker_id:user,blocked_id:other});if(r.error&&r.error.code!=="23505")check(r)}
 else check(await c.from("chat_blocks").delete().eq("blocker_id",user).eq("blocked_id",other));
}
export async function report(user,id,reason){
 await verify(user);const other=peer(await ownThread(user,id),user);
 if(!["Spam","Harassment","Suspected fraud","Other"].includes(reason))throw Error("Select a reason.");
 check(await c.from("chat_reports").insert({conversation_id:id,reporter_id:user,reported_user_id:other,reason}));
}
export function watchChat(id,refresh){
 const channel=c.channel("mobile-chat:"+id+":"+crypto.randomUUID()).on("postgres_changes",{event:"*",schema:"public",table:"messages",filter:"conversation_id=eq."+id},refresh).subscribe();
 return ()=>{void c.removeChannel(channel)};
}
