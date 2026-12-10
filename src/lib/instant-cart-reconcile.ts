// Remove only exact, verified purchase lines on explicit customer request.
// A changed quantity, price or seller might represent a new intended purchase.
export type PurchasedLine={product_id:string;seller_id:string;qty:number;price:number};
export function matchingPurchasedIds<T extends {product:{id:string;sellerId?:string;price:number};qty:number}>(cart:readonly T[],purchased:readonly PurchasedLine[]){
 const ids=new Set<string>();
 for(const line of purchased){
  if(ids.has(line.product_id))throw Error("Duplicate purchased product");
  ids.add(line.product_id);
 }
 const byId=new Map(purchased.map(p=>[p.product_id,p]));
 return cart.filter(c=>{
  const p=byId.get(c.product.id);
  return !!p&&c.product.sellerId===p.seller_id&&c.qty===p.qty&&Math.round(c.product.price*100)===Math.round(p.price*100);
 }).map(c=>c.product.id);
}
