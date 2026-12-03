import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useBanners, type Banner } from "@/lib/banners";

export function BannerSlider({banners}: {banners?: Banner[]} = {}) {
  return banners ? <BannerCarousel banners={banners}/> : <ConnectedBannerSlider/>;
}
function ConnectedBannerSlider(){
  const {data:banners=[],isLoading}=useBanners(true);
  return <BannerCarousel banners={banners} isLoading={isLoading}/>;
}

function BannerImage({banner,first}:{banner:Banner;first:boolean}){
  const [failed,setFailed]=useState(false);
  return <div className="overflow-hidden rounded-xl border border-border bg-card">
    {!failed?<img src={banner.image_url} alt={banner.title||"Kivora promotion"} width={960} height={480} loading={first?"eager":"lazy"} fetchPriority={first?"high":"auto"} decoding="async" onError={()=>setFailed(true)} className="aspect-[2/1] w-full bg-muted object-contain"/>:<div className="grid aspect-[2/1] place-items-center bg-muted px-3 text-center text-sm text-muted-foreground">{banner.title||"Promotion"}</div>}
    {(banner.title||banner.subtitle||banner.cta_label)&&<div className="flex items-center gap-2 px-3 py-2">
      <div className="min-w-0 flex-1">{banner.title&&<p className="line-clamp-1 text-sm font-semibold">{banner.title}</p>}{banner.subtitle&&<p className="line-clamp-2 text-xs text-muted-foreground">{banner.subtitle}</p>}</div>
      {banner.cta_label&&banner.link_url&&<span className="shrink-0 text-xs font-bold text-primary">{banner.cta_label}</span>}
    </div>}
  </div>;
}

function BannerCarousel({banners,isLoading=false}:{banners:Banner[];isLoading?:boolean}){
  const rail=useRef<HTMLDivElement>(null);
  const [active,setActive]=useState(0);
  const count=banners.length;
  const index=Math.min(active,Math.max(0,count-1));
  const go=(n:number)=>{
    const el=rail.current;
    const slide=el?.children[Math.max(0,Math.min(n,count-1))] as HTMLElement|undefined;
    if(el&&slide)el.scrollTo({left:slide.offsetLeft,behavior:"auto"});
  };
  if(isLoading)return <div className="aspect-[2/1] rounded-xl bg-muted" aria-label="Loading promotions"/>;
  if(!count)return null;
  return <div className="min-w-0 space-y-1" aria-label="Promotions">
    <div ref={rail} className="relative flex snap-x snap-mandatory gap-2 overflow-x-auto scrollbar-none" onScroll={()=>{
      const el=rail.current;if(!el)return;
      const step=(el.children[1] as HTMLElement|undefined)?.offsetLeft||el.clientWidth;
      if(step>0)setActive(Math.max(0,Math.min(count-1,Math.round(el.scrollLeft/step))));
    }}>
      {banners.map((b,i)=>{
        const content=<BannerImage key={b.image_url} banner={b} first={i===0}/>;
        const href=b.link_url?.trim();
        const safeInternal=href?.startsWith("/")&&!href.startsWith("//")&&!href.includes("\\");
        return <div key={b.id} className="w-full min-w-0 shrink-0 snap-start">
          {safeInternal?<Link to={href!} className="block">{content}</Link>:href&&/^https?:\/\//i.test(href)?<a href={href} className="block">{content}</a>:content}
        </div>;
      })}
    </div>
    {count>1&&<div className="flex items-center justify-center gap-2">
      <button type="button" aria-label="Previous promotion" disabled={index===0} onClick={()=>go(index-1)} className="grid h-11 w-11 shrink-0 place-items-center disabled:opacity-30"><ChevronLeft size={18}/></button>
      <div className="flex min-w-0 flex-wrap justify-center gap-0.5">{banners.map((b,i)=><button key={b.id} type="button" onClick={()=>go(i)} aria-label={"Promotion "+(i+1)} aria-current={i===index?"true":undefined} className="grid h-8 w-7 place-items-center"><span className={i===index?"h-2 w-5 rounded-full bg-foreground":"h-2 w-2 rounded-full border border-foreground"}/></button>)}</div>
      <button type="button" aria-label="Next promotion" disabled={index===count-1} onClick={()=>go(index+1)} className="grid h-11 w-11 shrink-0 place-items-center disabled:opacity-30"><ChevronRight size={18}/></button>
    </div>}
  </div>;
}
