import { useState } from "react";
import { Download } from "lucide-react";
import { useInstallPrompt } from "@/lib/pwa";
import type { Portal } from "@/lib/portal-domains";

export function PortalInstallButton({portal}:{portal:Portal}){
 const {available,installed,isIOS,promptInstall}=useInstallPrompt();
 const [help,setHelp]=useState(false),[busy,setBusy]=useState(false);
 if(installed)return null;
 async function install(){
  if(!available){setHelp(true);return;}
  setBusy(true);
  try{const result=await promptInstall();if(result==="unavailable")setHelp(true);}
  catch{setHelp(true);}
  finally{setBusy(false);}
 }
 return <div className="space-y-2">
  <button type="button" disabled={busy} onClick={()=>void install()} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 text-sm font-semibold"><Download size={17}/>{busy?"Opening install…":"Install "+portal.name}</button>
  {help&&<p role="status" className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">{isIOS?"In Safari, tap Share, then Add to Home Screen.":"In Chrome or Edge, use the address-bar install icon or browser menu to install this site as an app, if supported."} Business operations require an internet connection.</p>}
 </div>;
}
