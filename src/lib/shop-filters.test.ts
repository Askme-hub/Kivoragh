import {describe,expect,it} from "vitest";
import {linkedSubcategories,matchesShopTaxonomy,shopCategories} from "./shop-filters";
const products=[{category:"Fashion",subcategoryId:"a"},{category:"Fashion",subcategoryId:"b"},{category:"Fashion"},{category:"Electronics",subcategoryId:"c"},{category:null}];
describe("seller storefront taxonomy",()=>{
 it("shows categories assigned to products and only linked subcategories of the selected parent",()=>{
  expect(shopCategories(products)).toEqual(["Electronics","Fashion"]);
  expect(linkedSubcategories(products,"Fashion",[{id:"a"},{id:"b"},{id:"c"},{id:"unused"}])).toEqual([{id:"a"},{id:"b"}]);
  expect(linkedSubcategories(products,null,[{id:"a"}])).toEqual([]);
 });
 it("uses exact linked IDs and keeps unclassified products visible under All",()=>{
  expect(products.filter(p=>matchesShopTaxonomy(p,null,null))).toHaveLength(5);
  expect(products.filter(p=>matchesShopTaxonomy(p,"Fashion",null))).toHaveLength(3);
  expect(products.filter(p=>matchesShopTaxonomy(p,"Fashion","a"))).toEqual([products[0]]);
  expect(products.filter(p=>matchesShopTaxonomy(p,"Electronics","a"))).toEqual([]);
 });
});
