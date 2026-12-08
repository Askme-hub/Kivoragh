import { PublicStationVerification } from "@/components/pickup/ApprovedStationTools";
import { createFileRoute } from "@tanstack/react-router";
import { PortalLanding, usePortal } from "@/components/PortalLanding";
import { MARKETPLACE_ORIGIN } from "@/lib/portal-domains";

export const Route = createFileRoute("/portal")({
  validateSearch: (search:Record<string,unknown>)=>({verify:typeof search.verify==="string"?search.verify:undefined}),
  component: PortalPage,
  head: () => ({meta:[{title:"Kivora Business Portals"},{name:"robots",content:"noindex, nofollow"}]}),
});
function PortalPage(){
  const portal=usePortal();
  const {verify}=Route.useSearch();
  if(portal?.kind==="pickup" && verify!==undefined) return <PublicStationVerification key={verify} token={verify.startsWith("kps-")?verify.slice(4):verify}/>;
  return portal?<PortalLanding portal={portal}/>:<div className="mx-auto max-w-md p-6 text-center space-y-3"><h1 className="text-xl font-bold">Kivora Business Portals</h1><p className="text-sm text-muted-foreground">Open the assigned business portal address to continue.</p><a className="text-primary font-semibold" href={MARKETPLACE_ORIGIN}>Go to the marketplace</a></div>;
}
