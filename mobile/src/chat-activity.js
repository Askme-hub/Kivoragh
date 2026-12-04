import {useCallback,useEffect,useRef,useState} from "react";
import {accountClient as client} from "./catalogue";

// Ephemeral state only. Never transmit the draft or store typing activity in the database.
export function useChatActivity(id,user,peer,enabled){
 const [state,setState]=useState({online:false,typing:false,connected:false});
 const channelRef=useRef(null),connected=useRef(false),lastSent=useRef(0),localTyping=useRef(false),timer=useRef(null),remoteTimer=useRef(null);
 const stop=useCallback(()=>{
  clearTimeout(timer.current);const ch=channelRef.current;
  if(localTyping.current&&ch&&connected.current)void ch.send({type:"broadcast",event:"typing",payload:{user_id:user,typing:false}}).catch(()=>{});
  localTyping.current=false;lastSent.current=0;
 },[user]);
 const type=useCallback(()=>{
  const ch=channelRef.current;if(!ch||!connected.current||document.visibilityState!=="visible")return;
  const now=Date.now();
  if(!localTyping.current||now-lastSent.current>=800){localTyping.current=true;lastSent.current=now;void ch.send({type:"broadcast",event:"typing",payload:{user_id:user,typing:true}}).catch(()=>{})}
  clearTimeout(timer.current);timer.current=setTimeout(stop,1800);
 },[user,stop]);
 useEffect(()=>{
  setState({online:false,typing:false,connected:false});
  if(!enabled||!id||!user||!peer)return;
  let active=true;const ch=client.channel("kivora-private-chat:"+id,{config:{private:true,presence:{key:user}}});
  channelRef.current=ch;
  function sync(){
   if(!active)return;
   const online=(ch.presenceState()[peer]??[]).some(m=>m.user_id===peer);
   setState(s=>({...s,online,typing:online&&s.typing}));
  }
  function visibility(){
   if(!connected.current)return;
   if(document.visibilityState==="hidden"){stop();void ch.untrack().catch(()=>{});setState(s=>({...s,typing:false}));}
   else void ch.track({user_id:user,online_at:new Date().toISOString()}).catch(()=>{});
  }
  ch.on("presence",{event:"sync"},sync).on("presence",{event:"leave"},sync)
   .on("broadcast",{event:"typing"},({payload})=>{
    if(!active||document.visibilityState!=="visible"||payload?.user_id!==peer||typeof payload.typing!=="boolean")return;
    clearTimeout(remoteTimer.current);setState(s=>({...s,typing:payload.typing}));
    if(payload.typing)remoteTimer.current=setTimeout(()=>{if(active)setState(s=>({...s,typing:false}))},3000);
   }).subscribe(status=>{
    if(!active)return;connected.current=status==="SUBSCRIBED";
    if(connected.current){setState(s=>({...s,connected:true}));visibility()}
    else{clearTimeout(remoteTimer.current);clearTimeout(timer.current);localTyping.current=false;setState({online:false,typing:false,connected:false})}
   });
  document.addEventListener("visibilitychange",visibility);
  return()=>{active=false;document.removeEventListener("visibilitychange",visibility);stop();clearTimeout(remoteTimer.current);connected.current=false;channelRef.current=null;void client.removeChannel(ch)};
 },[id,user,peer,enabled,stop]);
 return {...state,type,stop};
}
