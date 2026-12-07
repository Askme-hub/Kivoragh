import { portalForHost } from "./portal-domains";
import * as seller from "./portal-icons/seller";
import * as admin from "./portal-icons/admin";
import * as pos from "./portal-icons/pos";
import * as pickup from "./portal-icons/pickup";
const icons={seller,admin,pos,pickup};
export function portalIconResponse(request:Request):Response|null{
 const url=new URL(request.url);
 const match=/^\/portal-brand\/(seller|admin|pos|pickup)-(192|512)-v2\.png$/.exec(url.pathname);
 if(!match||!["GET","HEAD"].includes(request.method))return null;
 const kind=match[1] as keyof typeof icons;
 if(portalForHost(url.hostname)?.kind!==kind)return new Response(null,{status:404});
 const encoded=match[2]==="192"?icons[kind].png192:icons[kind].png512;
 const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
 return new Response(request.method==="HEAD"?null:bytes,{headers:{"Content-Type":"image/png","Cache-Control":"public, max-age=86400","X-Content-Type-Options":"nosniff"}});
}
