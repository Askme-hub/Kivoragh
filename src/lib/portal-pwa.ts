import { portalForHost } from "./portal-domains";

const themes = {
 seller: { color:"#c2410c", short:"Kivora Seller", shortcut:"Seller dashboard", path:"/seller" },
 admin: { color:"#1e3a8a", short:"Kivora Admin", shortcut:"Admin dashboard", path:"/admin" },
 pos: { color:"#0f766e", short:"Kivora POS", shortcut:"Assigned stores", path:"/staff-invite" },
 pickup: { color:"#166534", short:"Kivora Pickup", shortcut:"Pickup portal", path:"/portal" },
} as const;

export function portalManifest(hostname:string){
 const portal=portalForHost(hostname);
 if(!portal)return null;
 const theme=themes[portal.kind];
 return {
  id:"/portal", name:theme.short, short_name:theme.short, description:portal.description,
  start_url:"/portal", scope:"/", display:"standalone", background_color:"#ffffff",
  theme_color:theme.color, lang:"en-GH",
  icons:[
   {src:"/portal-icons/"+portal.kind+".svg",sizes:"any",type:"image/svg+xml",purpose:"any"},
   {src:"/icon-192.png",sizes:"192x192",type:"image/png",purpose:"any"},
   {src:"/icon-512.png",sizes:"512x512",type:"image/png",purpose:"any"},
  ],
  shortcuts:[{name:theme.shortcut,url:theme.path}],
 };
}
export function appManifestResponse(request:Request):Response|null{
 const url=new URL(request.url);
 if(url.pathname!=="/app-manifest.webmanifest"||!["GET","HEAD"].includes(request.method))return null;
 const manifest=portalManifest(url.hostname);
 if(!manifest)return new Response(null,{status:302,headers:{Location:"/manifest.webmanifest","Cache-Control":"no-store"}});
 return new Response(request.method==="HEAD"?null:JSON.stringify(manifest),{headers:{"Content-Type":"application/manifest+json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
}
