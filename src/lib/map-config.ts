/** Public build-time configuration. Never put a server credential here. */
export type MapEnvironment={
  geoapifyKey?:string;
  tileUrl?:string;
  attribution?:string;
  allowPrivate?:string;
  allowOsmTest?:string;
  development?:boolean;
};
export type MapConfig={url:string;attribution:string;provider:string;privacyUrl?:string;privateAllowed:boolean;testOnly:boolean};
const osmAttribution='<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>';
const geoAttribution='Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer">Geoapify</a> | <a href="https://openmaptiles.org/" target="_blank" rel="noopener noreferrer">© OpenMapTiles</a> | '+osmAttribution;
const escapeHtml=(s:string)=>s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]??c));
export function resolveMapConfig(env:MapEnvironment):MapConfig|null{
  const key=env.geoapifyKey?.trim();
  const custom=env.tileUrl?.trim();
  const attribution=env.attribution?.trim();
  const privateAllowed=env.allowPrivate==="true";
  // Explicit generic URL overrides the convenience key, retaining provider portability.
  if(custom){
    try{
      if(!["{z}","{x}","{y}"].every(part=>custom.includes(part)))return null;
      const parsed=new URL(custom.replaceAll("{z}","0").replaceAll("{x}","0").replaceAll("{y}","0"));
      if(parsed.protocol!=="https:"||parsed.username||parsed.password||parsed.hash||!attribution)return null;
      const host=parsed.hostname.toLowerCase().replace(/\.$/,"");
      const osm=host==="openstreetmap.org"||host.endsWith(".openstreetmap.org");
      if(osm&&!env.development&&env.allowOsmTest!=="true")return null;
      if(osm)return {url:"https://tile.openstreetmap.org/{z}/{x}/{y}.png",attribution:osmAttribution,provider:"OpenStreetMap",privacyUrl:"https://osmfoundation.org/wiki/Privacy_Policy",privateAllowed:false,testOnly:true};
      if(host==="maps.geoapify.com")return {url:custom,attribution:geoAttribution,provider:"Geoapify",privacyUrl:"https://www.geoapify.com/privacy-policy/",privateAllowed,testOnly:false};
      return {url:custom,attribution:escapeHtml(attribution),provider:"Kivora's configured map provider",privateAllowed,testOnly:false};
    }catch{return null;}
  }
  if(key&&key!=="YOUR_API_KEY"&&/^[A-Za-z0-9_-]+$/.test(key)){
    return {url:"https://maps.geoapify.com/v1/tile/osm-bright/{z}/{x}/{y}.png?apiKey="+encodeURIComponent(key),attribution:geoAttribution,provider:"Geoapify",privacyUrl:"https://www.geoapify.com/privacy-policy/",privateAllowed,testOnly:false};
  }
  if(env.development||env.allowOsmTest==="true")return {url:"https://tile.openstreetmap.org/{z}/{x}/{y}.png",attribution:osmAttribution,provider:"OpenStreetMap",privacyUrl:"https://osmfoundation.org/wiki/Privacy_Policy",privateAllowed:false,testOnly:true};
  return null;
}
