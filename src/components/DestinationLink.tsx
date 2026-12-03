import { MapPin } from "lucide-react";
export function DestinationLink({lat,lng,pickup=false}:{lat:unknown;lng:unknown;pickup?:boolean}){
  if(typeof lat!=="number"||typeof lng!=="number"||!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)return null;
  return <div className="mt-2 print:hidden">
    <a href={"https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(lat+","+lng)} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="inline-flex min-h-11 items-center gap-2 rounded border border-border px-3 text-sm font-semibold text-primary"><MapPin size={17}/>{pickup?"Directions to pickup station":"Directions to delivery point"}</a>
    <p className="mt-1 text-xs text-muted-foreground">Opens Google Maps and shares the saved destination with that service.</p>
  </div>;
}
