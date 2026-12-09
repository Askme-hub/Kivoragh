// Exact normalized region and town matching. No nationwide fallback or inferred GPS.
export function normalizePickupLocation(value:unknown):string {
 return typeof value==="string"?value.normalize("NFKC").trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim().replace(/ region$/,""):"";
}
export function pickupLocationMatches(station:{region?:unknown;town?:unknown},location:{region?:unknown;town?:unknown}):boolean{
 const region=normalizePickupLocation(location.region),town=normalizePickupLocation(location.town);
 return !!region&&!!town&&normalizePickupLocation(station.region)===region&&normalizePickupLocation(station.town)===town;
}
