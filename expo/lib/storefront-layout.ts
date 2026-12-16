// Sizes for the original Kivora shopping collections. Keep this pure for layout tests.
export const STOREFRONT_MAX=640;
export function railCardWidth(windowWidth:number) {
  const inner=Math.min(Math.max(260,windowWidth),STOREFRONT_MAX)-48;
  return Math.min(210,Math.max(110,Math.floor((inner-12)/2)));
}
export function categoryLayout(windowWidth:number){
  const outer=Math.min(Math.max(260,windowWidth),STOREFRONT_MAX);
  const sidebar=Math.round(Math.min(170,Math.max(86,outer*.29)));
  const inner=outer-sidebar-32;
  const columns=inner>=242?3:2;
  return {sidebar,columns,tileWidth:Math.max(38,Math.floor((inner-8*(columns-1))/columns))};
}
