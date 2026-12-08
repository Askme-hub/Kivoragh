import { coordinates, type Coordinates } from "@/components/LocationPicker";
export function stationPoint(lat:unknown,lng:unknown):Coordinates|null{
 const p=coordinates(lat,lng);
 return p&&p.lat>=4&&p.lat<=12&&p.lng>=-4&&p.lng<=2?p:null;
}
export function stationDirections(p:Coordinates){
 return "https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(p.lat+","+p.lng);
}
