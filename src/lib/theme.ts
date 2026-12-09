import { useEffect, useState, useCallback } from "react";
export type ThemeMode = "light" | "dark" | "system";
const STORAGE_KEY="kivora-theme";
const EVENT="kivora-theme-change";
let temporaryMode:ThemeMode|null=null;
function valid(v:unknown):v is ThemeMode{return v==="light"||v==="dark"||v==="system";}
export function getStoredTheme():ThemeMode{
 if(typeof window==="undefined")return "system";
 if(temporaryMode)return temporaryMode;
 try{const v=localStorage.getItem(STORAGE_KEY);return valid(v)?v:"system";}catch{return "system";}
}
export function applyTheme(mode:ThemeMode){
 if(typeof document==="undefined")return;
 const dark=mode==="dark"||(mode==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);
 document.documentElement.classList.toggle("dark",dark);
 document.documentElement.style.colorScheme=dark?"dark":"light";
}
export const themeInitScript=`(function(){try{var t=localStorage.getItem('kivora-theme');if(t!=='light'&&t!=='dark')t='system';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light';}catch(e){}})();`;
export function useTheme(){
 const [mode,setMode]=useState<ThemeMode>("system");
 useEffect(()=>{
  const sync=()=>{const m=getStoredTheme();setMode(m);applyTheme(m);};
  const storage=(e:StorageEvent)=>{if(e.key===STORAGE_KEY||e.key===null){temporaryMode=null;sync();}};
  const mq=window.matchMedia("(prefers-color-scheme: dark)");
  const system=()=>{if(getStoredTheme()==="system")applyTheme("system");};
  sync();window.addEventListener(EVENT,sync);window.addEventListener("storage",storage);mq.addEventListener("change",system);
  return()=>{window.removeEventListener(EVENT,sync);window.removeEventListener("storage",storage);mq.removeEventListener("change",system);};
 },[]);
 const setTheme=useCallback((next:ThemeMode)=>{
  if(!valid(next))return;
  try{localStorage.setItem(STORAGE_KEY,next);temporaryMode=null;}catch{temporaryMode=next;}
  setMode(next);applyTheme(next);window.dispatchEvent(new Event(EVENT));
 },[]);
 return {theme:mode,setTheme};
}
