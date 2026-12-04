import {Capacitor,registerPlugin} from "@capacitor/core";
import {accountClient} from "./catalogue";
const native=registerPlugin("PushNotifications");
const storageKey="kivora-push-installation-v1";
export function pushAvailable(){return Capacitor.getPlatform()==="android"&&Capacitor.isPluginAvailable("PushNotifications")}
function deviceId(){let id=localStorage.getItem(storageKey);if(!id){id=crypto.randomUUID();localStorage.setItem(storageKey,id)}return id}
let running=false;
export async function enablePush(userId){
 if(!pushAvailable())throw Error("Android push plugin is not configured in this build.");
 if(running)throw Error("Push registration is already in progress.");
 running=true;const handles=[];let timeout,settled=false;
 try{
  const {data,error}=await accountClient.auth.getUser();if(error||data.user?.id!==userId)throw Error("Sign in again.");
  let permission=await native.checkPermissions();
  if(permission.receive!=="granted")permission=await native.requestPermissions();
  if(permission.receive!=="granted")throw Error("Notification permission was not granted.");
  const id=deviceId();
  const token=await new Promise(async(resolve,reject)=>{
   const done=(err,value)=>{if(settled)return;settled=true;err?reject(err):resolve(value)};
   timeout=setTimeout(()=>done(Error("Push registration timed out.")),15000);
   try{
    handles.push(await native.addListener("registration",event=>done(null,event.value)));
    handles.push(await native.addListener("registrationError",()=>done(Error("Firebase registration failed."))));
    await native.register();
   }catch{done(Error("Could not register for notifications."))}
  });
  const current=await accountClient.auth.getUser();if(current.error||current.data.user?.id!==userId)throw Error("Account changed. Enable notifications again.");
  const {data:registered,error:saveError}=await accountClient.rpc("register_mobile_push",{p_device:id,p_token:token});
  if(saveError||registered!==true)throw Error("Push server registration is not available.");
 }finally{clearTimeout(timeout);await Promise.allSettled(handles.map(h=>h.remove()));running=false}
}
export async function disablePush(){
 if(!pushAvailable())return;
 const id=localStorage.getItem(storageKey);
 let error=false;
 if(id){try{const result=await accountClient.rpc("unregister_mobile_push",{p_device:id});error=!!result.error||result.data!==true}catch{error=true}}
 try{await native.unregister()}catch{error=true}
 try{await native.removeAllDeliveredNotifications()}catch{}
 if(error)throw Error("Push removal could not be fully confirmed. Disable notifications in Android settings if needed.");
}
