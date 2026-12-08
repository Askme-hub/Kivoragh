import { useEffect,useRef,useState } from "react";
import { LocateFixed,MapPin,X } from "lucide-react";
import { resolveMapConfig,type MapConfig } from "@/lib/map-config";
import { getPublicMapConfig } from "@/lib/map-config.functions";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";

export type Coordinates={lat:number;lng:number};
export function coordinates(lat:unknown,lng:unknown):Coordinates|null{
  return typeof lat==="number"&&typeof lng==="number"&&Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180?{lat,lng}:null;
}
const GHANA:Coordinates={lat:7.95,lng:-1.05};
type MapInstance={
  setView(point:[number,number],zoom:number):MapInstance;
  getCenter():Coordinates;getZoom():number;
  on(event:string,fn:()=>void):MapInstance;remove():void;invalidateSize():void;
};
type TileLayer={addTo(map:MapInstance):TileLayer;on(event:string,fn:()=>void):TileLayer};
type Leaflet={circleMarker(point:[number,number],options:Record<string,unknown>):{addTo(map:MapInstance):unknown};map(element:HTMLElement,options:Record<string,unknown>):MapInstance;tileLayer(url:string,options:Record<string,unknown>):TileLayer};
let pending:Promise<Leaflet>|undefined;
function loadLeaflet():Promise<Leaflet>{
  if(pending)return pending;
  pending=new Promise<Leaflet>((resolve,reject)=>{
    const css=document.createElement("link");
    css.rel="stylesheet";css.href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    css.integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=";css.crossOrigin="anonymous";
    const script=document.createElement("script");
    script.src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    script.integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=";script.crossOrigin="anonymous";
    const timer=window.setTimeout(()=>fail(),15000);
    function fail(){window.clearTimeout(timer);css.remove();script.remove();reject(Error("Map library unavailable"));}
    css.onerror=fail;script.onerror=fail;
    script.onload=()=>{const L=(window as Window&{L?:Leaflet}).L;if(!L){fail();return;}window.clearTimeout(timer);resolve(L);};
    css.onload=()=>document.head.appendChild(script);
    document.head.appendChild(css);
  }).catch(e=>{pending=undefined;throw e;});
  return pending;
}
const buildConfig=resolveMapConfig({
  geoapifyKey:import.meta.env.VITE_KIVORA_GEOAPIFY_KEY,
  tileUrl:import.meta.env.VITE_KIVORA_MAP_TILE_URL,
  attribution:import.meta.env.VITE_KIVORA_MAP_ATTRIBUTION,
  allowPrivate:import.meta.env.VITE_KIVORA_PRIVATE_MAPS,
  allowOsmTest:import.meta.env.VITE_KIVORA_OSM_TEST,
  development:import.meta.env.DEV,
});
function useMapConfiguration(open:boolean){
  const fetchConfig=useServerFn(getPublicMapConfig);
  return useQuery({queryKey:["public-map-configuration"],enabled:open,staleTime:60_000,gcTime:300_000,retry:false,queryFn:async()=>{
    const runtime=await fetchConfig();
    return runtime??buildConfig;
  }});
}
function providerAvailable(config:MapConfig|null|undefined,publicPoint:boolean){return !!config&&(publicPoint||config.privateAllowed);}
function ProviderNotice({config}:{config:MapConfig|null|undefined}){
  if(!config)return null;
  return <p className="text-xs text-muted-foreground">Opening the map sends requests for the viewed area to {config?.provider}. {config?.privacyUrl&&<a href={config.privacyUrl} target="_blank" rel="noopener noreferrer" className="underline">Provider privacy policy</a>}. GPS capture without a map does not send map requests.</p>;
}

function StreetMap({config,initial,publicPoint,onConfirm,readOnly=false}:{config:MapConfig;initial:Coordinates|null;publicPoint:boolean;onConfirm:(p:Coordinates)=>void;readOnly?:boolean}){
  const el=useRef<HTMLDivElement>(null);
  const map=useRef<MapInstance|null>(null);
  const start=useRef(initial);
  const [center,setCenter]=useState<Coordinates|null>(initial);
  const [ready,setReady]=useState(false);
  const [tileReady,setTileReady]=useState(false);
  const [error,setError]=useState("");
  const [zoom,setZoom]=useState(initial?16:7);
  const [moving,setMoving]=useState(false);
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    let stopped=false;let instance:MapInstance|null=null;let resize:ResizeObserver|undefined;
    setReady(false);setTileReady(false);setError("");setMoving(false);
    const point=start.current??GHANA;
    if(!config||!providerAvailable(config,publicPoint))return;
    const provider=config;
    void loadLeaflet().then(L=>{
      if(stopped||!el.current)return;
      instance=L.map(el.current,{scrollWheelZoom:false,minZoom:5,maxZoom:19,zoomControl:true,attributionControl:true}).setView([point.lat,point.lng],start.current?16:7);
      map.current=instance;
      if(readOnly&&start.current)L.circleMarker([point.lat,point.lng],{radius:9,color:"#ffffff",weight:3,fillColor:"#ff7a00",fillOpacity:1}).addTo(instance);
      const tiles=L.tileLayer(provider.url,{maxZoom:19,attribution:provider.attribution,referrerPolicy:"strict-origin-when-cross-origin",updateWhenIdle:true,keepBuffer:1});
      let failed=false;
      tiles.on("loading",()=>{failed=false;if(!stopped){setTileReady(false);setError("");}}).on("load",()=>{if(!stopped)setTileReady(!failed);}).on("tileerror",()=>{failed=true;if(!stopped){setError("Some map images could not load. Try again or use GPS.");setTileReady(false);}}).addTo(instance);
      const update=()=>{if(!instance||stopped)return;const p=instance.getCenter();setCenter(coordinates(p.lat,p.lng));setZoom(instance.getZoom());};
      instance.on("movestart",()=>{if(!stopped)setMoving(true);});instance.on("moveend",()=>{update();if(!stopped)setMoving(false);});instance.on("zoomend",update);update();setReady(true);
      if(typeof ResizeObserver!=="undefined"){resize=new ResizeObserver(()=>instance?.invalidateSize());resize.observe(el.current);}
    }).catch(()=>{if(!stopped)setError("Map could not load. Check your connection and retry.");});
    return()=>{stopped=true;resize?.disconnect();instance?.remove();map.current=null;};
  },[config,publicPoint,retry,readOnly]);
  if(!providerAvailable(config,publicPoint))return <p className="rounded border border-border p-3 text-xs text-muted-foreground">Street maps are not configured for this location yet. You can still capture a GPS pin or type your address.</p>;
  return <div className="space-y-2">
    <div className="relative isolate overflow-hidden rounded border border-border">
      <div ref={el} aria-label="Interactive street map; use zoom and pan to choose a location" className="h-[300px] w-full bg-muted"/>
      {ready&&!readOnly&&<div className="pointer-events-none absolute inset-0 z-[500] flex items-center justify-center"><MapPin size={38} fill="#ff7a00" stroke="white" className="-translate-y-1/2 drop-shadow"/></div>}
      {!ready&&!error&&<div className="pointer-events-none absolute inset-0 grid place-items-center text-sm">Loading map…</div>}
    </div>
    {error&&<div role="status" className="flex items-center justify-between gap-2 text-xs"><span>{error}</span><button type="button" onClick={()=>setRetry(n=>n+1)} className="min-h-11 font-semibold text-primary">Retry map</button></div>}
    {readOnly?<p className="text-xs text-muted-foreground">The orange marker is the saved pickup point. Pan to explore nearby streets.</p>:<>
      <p className="text-xs text-muted-foreground">Move the map under the pin. Zoom in to street level before confirming.</p>
      <button type="button" disabled={!ready||moving||!tileReady||!!error||!center||zoom<15} onClick={()=>{const p=map.current?.getCenter();const valid=coordinates(p?.lat,p?.lng);if(valid)onConfirm(valid);}} className="min-h-11 w-full rounded bg-primary px-3 text-sm font-bold text-primary-foreground disabled:opacity-50">Confirm this pin</button>
    </>}
    {config?.testOnly&&<a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener noreferrer" className="text-xs text-muted-foreground underline">Report a map issue</a>}
  </div>;
}
export function LocationPicker({value,onChange,publicPoint=false,disabled=false,label}:{value:Coordinates|null;onChange:(p:Coordinates|null)=>void;publicPoint?:boolean;disabled?:boolean;label?:string}){
  const [open,setOpen]=useState(false);
  const mapQuery=useMapConfiguration(open&&!disabled);
  const config=mapQuery.data;
  const [consent,setConsent]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [candidate,setCandidate]=useState<(Coordinates&{accuracy:number})|null>(null);
  const generation=useRef(0);
  useEffect(()=>()=>{generation.current++;},[]);
  const locate=()=>{
    if(disabled||busy)return;
    if(!window.isSecureContext||!navigator.geolocation){setError("GPS is not available on this device.");return;}
    const id=++generation.current;setBusy(true);setError("");setCandidate(null);setOpen(false);setConsent(false);
    navigator.geolocation.getCurrentPosition(pos=>{
      if(id!==generation.current)return;
      const p=coordinates(pos.coords.latitude,pos.coords.longitude);
      setBusy(false);
      if(!p){setError("Invalid GPS coordinates.");return;}
      setCandidate({...p,accuracy:pos.coords.accuracy});
    },()=>{if(id!==generation.current)return;setBusy(false);setError("Location unavailable or permission denied. You can enter your address manually.");},{enableHighAccuracy:true,timeout:15000,maximumAge:0});
  };
  return <div className="space-y-2 rounded-lg border border-border p-3">
    <p className="text-sm font-semibold">{label??(publicPoint?"Public pickup point":"Delivery location (optional)")}</p>
    <p className="text-xs text-muted-foreground">{publicPoint?"Only pin a public location where customers are allowed to collect orders. Opening the map shares the viewed area with the map provider; saving publishes the selected point.":"Your confirmed pin is saved with your address. Keep the written address and landmark accurate. Opening a street map shares the viewed area with the map provider; GPS capture alone does not."}</p>
    {value&&<div className="flex items-center gap-2 text-xs"><MapPin size={16} className="text-primary"/><span className="flex-1">Selected pin: {value.lat.toFixed(6)}, {value.lng.toFixed(6)}</span><button type="button" disabled={disabled} onClick={()=>{generation.current++;setBusy(false);setCandidate(null);setOpen(false);onChange(null);}} className="min-h-11 text-destructive">Remove</button></div>}
    <div className="flex flex-wrap gap-2"><button type="button" disabled={disabled||busy} onClick={locate} className="inline-flex min-h-11 items-center gap-1 rounded border border-border px-3 text-sm font-semibold text-primary"><LocateFixed size={17}/>{busy?"Finding GPS…":"Use current location"}</button><button type="button" disabled={disabled||busy} onClick={()=>{setOpen(o=>!o);setConsent(false);}} className="inline-flex min-h-11 items-center gap-1 rounded border border-border px-3 text-sm font-semibold text-primary">{open?<X size={16}/>:<MapPin size={16}/>} {open?"Close map":"Choose on map"}</button></div>
    {candidate&&<div className="space-y-1 rounded bg-muted p-2 text-xs"><p>GPS accuracy: approximately {Math.round(candidate.accuracy)} m. Confirm only if this is the correct location.</p><button type="button" disabled={disabled} onClick={()=>{onChange({lat:candidate.lat,lng:candidate.lng});setCandidate(null);setOpen(false);}} className="min-h-11 font-bold text-primary">Confirm GPS pin</button><button type="button" onClick={()=>setCandidate(null)} className="ml-3 min-h-11">Discard</button></div>}
    {error&&<p role="alert" className="text-xs text-destructive">{error}</p>}
    {open&&!disabled&&(mapQuery.isPending?<p role="status" className="text-xs text-muted-foreground">Checking map configuration…</p>:mapQuery.isError?<div role="status" className="text-xs">Could not check map configuration. <button type="button" onClick={()=>void mapQuery.refetch()} className="min-h-11 font-semibold text-primary">Retry</button></div>:!config||!providerAvailable(config,publicPoint)?<p className="text-xs text-muted-foreground">Street maps are not configured yet. Use GPS or your written address.</p>:!consent?<div className="space-y-2 rounded border border-border p-3"><ProviderNotice config={config}/><button type="button" onClick={()=>setConsent(true)} className="min-h-11 rounded bg-primary px-3 text-sm font-semibold text-primary-foreground">Open street map</button></div>:<StreetMap config={config} initial={candidate??value} publicPoint={publicPoint} onConfirm={p=>{onChange(p);setCandidate(null);setOpen(false);setConsent(false);}}/>)}
  </div>;
}
export function PickupMap({point,publicPoint=true}:{point:Coordinates;publicPoint?:boolean}){
  const [open,setOpen]=useState(false);
  const mapQuery=useMapConfiguration(open);
  const config=mapQuery.data;
  const [consent,setConsent]=useState(false);
  return <div className="mt-2"><button type="button" onClick={()=>{setOpen(v=>!v);setConsent(false);}} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary"><MapPin size={17}/>{open?"Close map":"View pickup on map"}</button>{open&&(mapQuery.isPending?<p role="status" className="text-xs text-muted-foreground">Checking map configuration…</p>:mapQuery.isError?<button type="button" onClick={()=>void mapQuery.refetch()} className="min-h-11 text-xs font-semibold text-primary">Retry map configuration</button>:!providerAvailable(config,publicPoint)?<p className="text-xs text-muted-foreground">Street maps are not configured for this location yet.</p>:!consent?<div className="space-y-2 rounded border border-border p-3"><ProviderNotice config={config}/><button type="button" onClick={()=>setConsent(true)} className="min-h-11 rounded bg-primary px-3 text-sm font-semibold text-primary-foreground">Open street map</button></div>:<StreetMap config={config!} initial={point} publicPoint={publicPoint} readOnly onConfirm={()=>{}}/>)}</div>;
}
