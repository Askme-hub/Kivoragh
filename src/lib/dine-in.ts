export type DiningArea="indoor"|"outdoor";
export type DiningServices={indoor_enabled:boolean;outdoor_enabled:boolean};
export type DiningTable={id:string;label:string;area:DiningArea;section:string;active:boolean;qr_token:string};
export type DiningContext={table_label:string;area:DiningArea;section:string};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const validTableToken=(value:unknown):value is string=>typeof value==="string"&&UUID.test(value);
export function dineInMenuUrl(slug:string,token:string){
 if(!slug.trim()||!validTableToken(token))throw Error("Invalid menu link");
 return `https://kivoragh.shop/shop/${encodeURIComponent(slug)}?menu=true&table=${encodeURIComponent(token)}`;
}
export const areaLabel=(area:DiningArea)=>area==="indoor"?"Indoor":"Outdoor";
export function areaEnabled(services:DiningServices,area:DiningArea){
 return area==="indoor"?services.indoor_enabled:services.outdoor_enabled;
}
export function validTableDetails(label:string,area:string,section:string){
 return label.trim().length>0&&label.trim().length<=40&&section.trim().length<=60&&!/[\u0000-\u001f\u007f]/.test(label+section)&&(area==="indoor"||area==="outdoor");
}
