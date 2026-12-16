import AsyncStorage from "@react-native-async-storage/async-storage";
import { colorScheme } from "nativewind";
import { useSyncExternalStore } from "react";
import { appearanceMode, type AppearanceMode } from "./model";

const KEY="kivora.native.appearance.v1";
let state:{mode:AppearanceMode;ready:boolean;storageError:boolean}={mode:"system",ready:false,storageError:false};
const listeners=new Set<()=>void>();
let initializing:Promise<void>|null=null;
let writes=Promise.resolve();
const emit=(next:typeof state)=>{state=next;listeners.forEach(l=>l());};
const subscribe=(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener);};};
const snapshot=()=>state;
export function initializeAppearance() {
  if(initializing)return initializing;
  initializing=AsyncStorage.getItem(KEY).then(raw=>{
    const mode=appearanceMode(raw);
    colorScheme.set(mode);
    emit({mode,ready:true,storageError:false});
  }).catch(()=>{
    // Leave the already active system/default theme intact on storage failure.
    emit({...state,ready:true,storageError:true});
  });
  return initializing;
}
export function changeAppearance(mode:AppearanceMode) {
  if(!state.ready)return;
  try{colorScheme.set(mode);}catch{emit({...state,storageError:true});return;}
  emit({mode,ready:true,storageError:false});
  writes=writes.then(()=>AsyncStorage.setItem(KEY,mode)).then(()=>{
    if(state.mode===mode)emit({...state,storageError:false});
  }).catch(()=>{if(state.mode===mode)emit({...state,storageError:true});});
}
export function useAppearancePreference(){return useSyncExternalStore(subscribe,snapshot,snapshot);}
