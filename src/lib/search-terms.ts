export function cleanSearch(value:string){return value.trim().replace(/\s+/g," ").slice(0,120);}
export function searchTerms(value:string){
  // Only letters and numbers may enter a PostgREST filter expression.
  return [...new Set((cleanSearch(value).toLowerCase().match(/[\p{L}\p{N}]+/gu)??[]))].slice(0,12);
}
