import { portalForHost, type Portal } from "./portal-domains";

// Existing marketplace identity is unchanged. Keep in sync with public/manifest.webmanifest.
const marketplaceManifest = {
  "name": "Kivora Ghana — Everything You Need",
  "short_name": "Kivora",
  "description": "Shop electronics, fashion, groceries and more on Kivora Ghana.",
  "start_url": "/",
  "id": "/",
  "scope": "/",
  "display": "standalone",
  "orientation": "portrait",
  "background_color": "#ffffff",
  "theme_color": "#ff7a00",
  "categories": [
    "shopping",
    "lifestyle"
  ],
  "lang": "en-GH",
  "icons": [
    {
      "src": "/icon-192.png",
      "sizes": "192x192",
      "type": "image/png",
      "purpose": "any"
    },
    {
      "src": "/icon-512.png",
      "sizes": "512x512",
      "type": "image/png",
      "purpose": "any"
    },
    {
      "src": "/icon-maskable-512.png",
      "sizes": "512x512",
      "type": "image/png",
      "purpose": "maskable"
    }
  ],
  "shortcuts": [
    {
      "name": "Track my orders",
      "short_name": "Orders",
      "url": "/orders",
      "icons": [
        {
          "src": "/icon-192.png",
          "sizes": "192x192"
        }
      ]
    },
    {
      "name": "Today's flash deals",
      "short_name": "Deals",
      "url": "/#flash-sales",
      "icons": [
        {
          "src": "/icon-192.png",
          "sizes": "192x192"
        }
      ]
    },
    {
      "name": "My cart",
      "short_name": "Cart",
      "url": "/cart",
      "icons": [
        {
          "src": "/icon-192.png",
          "sizes": "192x192"
        }
      ]
    },
    {
      "name": "Seller Hub",
      "short_name": "Sell",
      "url": "/seller",
      "icons": [
        {
          "src": "/icon-192.png",
          "sizes": "192x192"
        }
      ]
    }
  ]
} as const;
export const PORTAL_APPS = {
  seller: { name: "Kivora Seller", color: "#ea580c", shortcuts: [{name:"Seller dashboard",url:"/seller"},{name:"Orders",url:"/seller/orders"},{name:"Products",url:"/seller/products"}] },
  admin: { name: "Kivora Admin", color: "#23324f", shortcuts: [{name:"Admin dashboard",url:"/admin"}] },
  pos: { name: "Kivora POS", color: "#2563eb", shortcuts: [{name:"Assigned stores",url:"/staff-invite"},{name:"Owner POS",url:"/seller/pos"}] },
  pickup: { name: "Kivora Pickup", color: "#168052", shortcuts: [] },
} as const;
type Kind=Portal["kind"];
const icons: Record<Kind,Record<192|512,string>> = {
  "seller": {
    "192": "iVBORw0KGgoAAAANSUhEUgAAAMAAAADAAQMAAABoEv5EAAAABlBMVEXqWAz///9Qs5yLAAAAT0lEQVR42u3VMQrAIBBE0VnjvXJ1PVL6gDaB3UYsYqP8136rQVgJAPDX3YJXkpRGbwmEXcPn8s9e2GoWqpnpscwkhGND9lPIJITVFwcAgg5C4hufm2QpiQAAAABJRU5ErkJggg==",
    "512": "iVBORw0KGgoAAAANSUhEUgAAAgAAAAIAAQMAAADOtka5AAAABlBMVEXqWAz///9Qs5yLAAAAkklEQVR42u3YwQqAIBRFQY3+/5evuyAiRGxjzuxe2CHeKiwFAAAAAAAAAADgG/U+ZviVY/YLBAQEBAQEBAQEBAQEBAQEBAQEBFYJ1OejDB23RAEBAQEBgd8Fzt5/QK4pliggICAgICAgICAgICAgICAgILB34OU+MZYoICAgICAgICAgICAgICAAAAAAAAAAMKsBgSgHAt9J10UAAAAASUVORK5CYII="
  },
  "admin": {
    "192": "iVBORw0KGgoAAAANSUhEUgAAAMAAAADAAQMAAABoEv5EAAAABlBMVEUjMk////88d0vIAAAAo0lEQVR42u2WsQ4CIRBEx4Oe+yP89POPzp7Ls+BEYmJrRrOvgQDFZJjsrhQEgQ1t2i+fHn3jYqIAm4eqy9ghSTqyg6plGNXX9LTLwSumo26XhVfeF9lR1e1YjSoDnV0Jmo2qBECTAKsfPFZJ1S3t+X7NZh3njFPB4wenXO1nuoy6cwE2eDVoj5mhjuIQjeWnJpn3Qmo3i6qOUDmpspzbg+DPeQDCF1B9rQ86UQAAAABJRU5ErkJggg==",
    "512": "iVBORw0KGgoAAAANSUhEUgAAAgAAAAIAAQMAAADOtka5AAAABlBMVEUjMk////88d0vIAAAA90lEQVR42u3cwQqDQAxFUVP6/7+crkpt0ai0i5Kcu3XmCm/xmAzosgAAAAAAAAAAAPyYzPr57dsXEBAQ/Isgyi44sUyIBAT9+yBPLhUiAUHvPsgLy4VIQNC3D/LiFiESEBAQEBDMFUTIgICgueB+fqyIzVlCiAQEs/ogipsFIRIQtBFsTAFZtkEIkYBg4PlgPR+kEAkIBvfB88YghEhAYF5YPcpigxAJCCbMC1neIwqRgGDC+eD9O6Y8WC5EAoLefbB3JgghEhAQEBAQDD4f+N6ZgEAf7DdCCJGAYHAfvDohhEhAMEFwiP8nEhDoAwAAAAAAAAD44AGr0Bub9McD0QAAAABJRU5ErkJggg=="
  },
  "pos": {
    "192": "iVBORw0KGgoAAAANSUhEUgAAAMAAAADAAQMAAABoEv5EAAAABlBMVEUlY+v///8tVMD8AAAAW0lEQVR42u2WMQrAIBAEj2jvk/x6/NfB2ggSomKTNM5Ui3PVFt6ZAQCMyZL8EeyazZ4rWlf+ynQ1F9mTLCnoppKlKLG/tExXCMSPgr+dPfiJCP2+Yg9ybwPAPhUgax1CFBolEQAAAABJRU5ErkJggg==",
    "512": "iVBORw0KGgoAAAANSUhEUgAAAgAAAAIAAQMAAADOtka5AAAABlBMVEUlY+v///8tVMD8AAAAtklEQVR42u3aMQqEMBBA0Yx4/yvHxoCJxEBsxLxfCK7rY5lqcE1JkiRJkiRJkiRJkuaK+jR3LuXuLdvbXwAAAAAAAOBrwD5cGarPsiECAAAAALDkflD2gDiP1zNDBAAAAABgvf0gBl8PQwQAAAAAAAAAAAAAAAAAAAAAAAAA0Py/UN446HW/bogAAAAAAPwOCPsBAAAAAACA5+cHZQdoV4dsiAAAAAAArANIkiRJkiRJkiRJ0mwHN/8PSgHEZ38AAAAASUVORK5CYII="
  },
  "pickup": {
    "192": "iVBORw0KGgoAAAANSUhEUgAAAMAAAADAAQMAAABoEv5EAAAABlBMVEUWgFL///+gtAngAAAAWUlEQVR42mNgGAWjYBSMglFAPmCEUP8xhJhw6Ri5ElDw/wMDA/9/CMkwGlajEqMS9JNgQTA/Mo4GCXES9v//HxgNEmLLdggYLduZRtsMVEtXo2AUjIJRgAQAkncPozwUwmgAAAAASUVORK5CYII=",
    "512": "iVBORw0KGgoAAAANSUhEUgAAAgAAAAIAAQMAAADOtka5AAAABlBMVEUWgFL///+gtAngAAAAmUlEQVR42u3YuwqAMAxA0ab0/385bh1Ei69ByDlbFS8lU7A1AAAAAAAAAACAb8T+Qd78oL+9gYCAgICAgMDfAmO1A+TJ2RAFBAQEBAQEBAQEBAQEBAQEBAQEBAQESgfG6mUYooCAgICAgP1gyssbgiEKCAgICAhU2Q/CEAUEBAQEBOwHh38PDFFAQEBAQKBkAAAAAAAAAOCpDb/8BwsG7YhlAAAAAElFTkSuQmCC"
  }
};
export function manifestForHost(host:string){
  const portal=portalForHost(host);
  if(!portal)return marketplaceManifest;
  const app=PORTAL_APPS[portal.kind];
  return {
    id:"/",start_url:"/portal",scope:"/",name:app.name,short_name:app.name,
    description:portal.description,display:"standalone",
    background_color:"#ffffff",theme_color:app.color,lang:"en-GH",categories:["business","productivity"],
    icons:[192,512].map(size=>({src:"/app-icon.png?size="+size,sizes:size+"x"+size,type:"image/png",purpose:"any maskable"})),
    shortcuts:app.shortcuts.map(item=>({...item,icons:[{src:"/app-icon.png?size=192",sizes:"192x192",type:"image/png"}]})),
  };
}
// These endpoints deliberately do not occupy a public/static asset path.
// Use the request URL hostname, not caller-controlled forwarded headers.
export function portalPwaResponse(request:Request):Response|null{
  const url=new URL(request.url);
  if(url.pathname!=="/app-manifest.webmanifest"&&url.pathname!=="/app-icon.png")return null;
  if(!["GET","HEAD"].includes(request.method))return new Response(null,{status:405,headers:{Allow:"GET, HEAD","Cache-Control":"no-store"}});
  const head=request.method==="HEAD";
  const headers={"Cache-Control":"no-store","Vary":"Host","X-Content-Type-Options":"nosniff"};
  if(url.pathname==="/app-manifest.webmanifest"){
    return new Response(head?null:JSON.stringify(manifestForHost(url.hostname)),{headers:{...headers,"Content-Type":"application/manifest+json; charset=utf-8"}});
  }
  const size=url.searchParams.get("size")==="512"?512:192;
  const portal=portalForHost(url.hostname);
  if(!portal)return new Response(null,{status:302,headers:{...headers,Location:size===512?"/icon-512.png":"/apple-touch-icon.png"}});
  const bytes=Uint8Array.from(atob(icons[portal.kind][size]),c=>c.charCodeAt(0));
  return new Response(head?null:bytes,{headers:{...headers,"Content-Type":"image/png","Content-Length":String(bytes.length)}});
}
