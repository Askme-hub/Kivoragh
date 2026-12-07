import { useState } from "react";
import { Download, Share, PlusSquare } from "lucide-react";
import { useInstallPrompt } from "@/lib/pwa";
import { PORTAL_APPS } from "@/lib/portal-pwa";
import type { Portal } from "@/lib/portal-domains";

export function PortalInstallButton({portal}:{portal:Portal}){
  const {available,installed,isIOS,promptInstall}=useInstallPrompt();
  const [showHelp,setShowHelp]=useState(false);
  const [busy,setBusy]=useState(false);
  const app=PORTAL_APPS[portal.kind];
  if(installed)return null;
  async function install(){
    if(!available){setShowHelp(v=>!v);return;}
    setBusy(true);
    try{const result=await promptInstall();if(result!=="accepted")setShowHelp(true);}
    catch{setShowHelp(true);}
    finally{setBusy(false);}
  }
  return <div className="space-y-2">
    <button type="button" disabled={busy} aria-expanded={showHelp} onClick={()=>void install()} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-border bg-background px-3 text-sm font-semibold hover:bg-muted"><Download size={18}/>{busy?"Opening installer…":"Install "+app.name}</button>
    {showHelp&&<div role="status" className="space-y-2 rounded-xl bg-muted p-3 text-xs leading-relaxed text-muted-foreground">
      {isIOS?<><p>Open this portal in Safari.</p><p className="flex items-center gap-2"><Share size={16}/>Tap Share, then Add to Home Screen <PlusSquare size={16}/>.</p></>:<p>On Android or desktop Chrome or Edge, open the browser menu and choose Install app or Add to Home screen. On macOS Safari, use File → Add to Dock. Availability depends on the browser.</p>}
      <p>This app opens its own portal. An internet connection is required for business operations.</p>
    </div>}
  </div>;
}
