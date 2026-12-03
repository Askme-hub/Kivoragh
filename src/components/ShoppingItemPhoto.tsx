import { useState } from "react";
export function ShoppingItemPhoto({src,alt}:{src:string;alt:string}){
  const [failed,setFailed]=useState(false);
  return src&&!failed?<img src={src} alt={alt} width={112} height={112} loading="lazy" decoding="async" onError={()=>setFailed(true)} className="h-full w-full object-contain"/>:<span className="grid h-full place-items-center px-1 text-center text-[10px] text-muted-foreground">Photo unavailable</span>;
}
