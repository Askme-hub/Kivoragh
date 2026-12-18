/** Store filters use the product's assigned ID, not a guessed name or keyword. */
export type ShopTaxonomy = {category?:string|null;subcategoryId?:string|null};
export function shopCategories(products:readonly ShopTaxonomy[]):string[]{
  return [...new Set(products.flatMap(p=>p.category?[p.category]:[]))].sort((a,b)=>a.localeCompare(b));
}
export function linkedSubcategories<T extends {id:string}>(products:readonly ShopTaxonomy[],category:string|null,subcategories:readonly T[]):T[]{
  if(!category)return [];
  const linked=new Set(products.filter(p=>p.category===category).map(p=>p.subcategoryId));
  return subcategories.filter(s=>linked.has(s.id));
}
export function matchesShopTaxonomy(product:ShopTaxonomy,category:string|null,subcategoryId:string|null):boolean{
  return (!category||product.category===category)&&(!subcategoryId||product.subcategoryId===subcategoryId);
}
