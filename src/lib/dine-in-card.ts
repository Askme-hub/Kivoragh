import QRCode from "qrcode";
import {areaLabel,dineInMenuUrl,type DiningTable} from "./dine-in";
import {canvasToBlob} from "./shop-card";
function fit(ctx:CanvasRenderingContext2D,value:string,size:number,maxWidth:number,weight=700){
 let current=size;
 do{ctx.font=`${weight} ${current}px Arial, sans-serif`;if(ctx.measureText(value).width<=maxWidth)break;current-=2;}while(current>14);
}
async function optionalImage(url:string|undefined|null){
 if(!url)return null;
 return new Promise<HTMLImageElement|null>(resolve=>{
  const image=new Image();
  const timer=setTimeout(()=>resolve(null),3500);
  image.crossOrigin="anonymous";
  image.onload=()=>{clearTimeout(timer);resolve(image);};
  image.onerror=()=>{clearTimeout(timer);resolve(null);};
  image.src=url;
 });
}
/** 5 x 7 inch card at 300 pixels per inch; crisp black QR with four-module quiet zone. */
export async function renderDiningCard(shop:{name:string;slug:string;logo?:string|null},table:DiningTable,category?:string){
 const canvas=document.createElement("canvas");canvas.width=1500;canvas.height=2100;
 const ctx=canvas.getContext("2d");if(!ctx)throw Error("Unable to draw menu card");
 ctx.fillStyle="#fff7ed";ctx.fillRect(0,0,1500,2100);
 ctx.fillStyle="#f97316";ctx.fillRect(0,0,1500,30);ctx.fillRect(0,2070,1500,30);
 ctx.textAlign="center";ctx.textBaseline="middle";
 const logo=await optionalImage(shop.logo);
 if(logo){ctx.save();ctx.beginPath();ctx.arc(750,180,100,0,Math.PI*2);ctx.clip();ctx.fillStyle="#fff";ctx.fillRect(650,80,200,200);const scale=Math.min(200/logo.width,200/logo.height);ctx.drawImage(logo,750-logo.width*scale/2,180-logo.height*scale/2,logo.width*scale,logo.height*scale);ctx.restore();}
 else{ctx.fillStyle="#f97316";ctx.beginPath();ctx.arc(750,180,94,0,Math.PI*2);ctx.fill();ctx.fillStyle="#fff";fit(ctx,shop.name.trim().slice(0,2).toUpperCase(),78,160);ctx.fillText(shop.name.trim().slice(0,2).toUpperCase(),750,180);}
 ctx.fillStyle="#22201e";fit(ctx,shop.name,85,1340);ctx.fillText(shop.name,750,340);
 const label=table.label;fit(ctx,label,144,1340);ctx.fillText(label,750,555);
 ctx.fillStyle="#64574c";const location=[category,areaLabel(table.area),table.section].filter(Boolean).join(" · ");fit(ctx,location,54,1330,500);ctx.fillText(location,750,665);
 const qr=QRCode.create(dineInMenuUrl(shop.slug,table.qr_token),{errorCorrectionLevel:"H"});
 const modules=qr.modules.size,cell=Math.floor(920/(modules+8)),size=cell*(modules+8),left=Math.floor((1500-size)/2),top=760;
 ctx.fillStyle="#fff";ctx.fillRect(left,top,size,size);ctx.fillStyle="#000";
 for(let y=0;y<modules;y++)for(let x=0;x<modules;x++)if(qr.modules.get(y,x))ctx.fillRect(left+(x+4)*cell,top+(y+4)*cell,cell,cell);
 ctx.fillStyle="#22201e";fit(ctx,"Scan to view our menu",70,1300);ctx.fillText("Scan to view our menu",750,1770);
 ctx.fillStyle="#9a3412";fit(ctx,"Powered by Kivora",62,1300);ctx.fillText("Powered by Kivora",750,1900);
 ctx.fillStyle="#64574c";fit(ctx,"Discover more at kivoragh.shop",40,1300,500);ctx.fillText("Discover more at kivoragh.shop",750,1985);
 return canvasToBlob(canvas);
}
