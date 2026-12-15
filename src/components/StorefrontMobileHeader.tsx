import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import { ArrowLeft, Search, ShoppingCart, Ellipsis } from "lucide-react";
import { useEffect, useState } from "react";
import { useShop } from "@/lib/store";
import kivoraIcon from "@/assets/kivora-icon.png";

const searchRoutes=new Set(["/","/categories","/wishlist","/account","/food"]);
const accountDetailRoutes=new Set(["/inbox","/my-reviews","/vouchers","/settings","/help","/shipping","/returns","/privacy","/terms","/recently-viewed","/referrals"]);
const fullScreenRoutes=new Set(["/login","/search","/checkout","/messages","/forgot-password","/reset-password"]);
export function isMobileFocusRoute(path:string){
  return accountDetailRoutes.has(path)||fullScreenRoutes.has(path)||path.startsWith("/payment/")||path.startsWith("/products/")||path==="/orders"||path.startsWith("/orders/");
}
const titles:Record<string,string>={"/cart":"Cart","/orders":"Orders","/inbox":"Inbox","/messages":"Messages","/settings":"Settings","/help":"Help & support","/vouchers":"Vouchers","/referrals":"Invite & earn","/my-reviews":"Ratings & reviews","/recently-viewed":"Recently viewed","/shipping":"Delivery information"};
export function StorefrontMobileHeader(){
  const path=useRouterState({select:s=>s.location.pathname.replace(/\/$/,"")||"/"});
  const router=useRouter();
  const followed=useRouterState({select:s=>s.location.pathname.replace(/\/$/,"")==="/account"&&new URLSearchParams(s.location.searchStr).get("view")==="followed"});
  const accountDetail=accountDetailRoutes.has(path)||followed;
  const categoryListing=useRouterState({select:s=>{if(s.location.pathname.replace(/\/$/,"")!=="/categories")return false;const params=new URLSearchParams(s.location.searchStr);return !!params.get("c")||params.get("view")==="products";}});
  const categoryName=useRouterState({select:s=>s.location.pathname.replace(/\/$/,"")==="/categories"?new URLSearchParams(s.location.searchStr).get("c"):null});
  const count=useShop(s=>s.cartCount());
  const [mounted,setMounted]=useState(false);
  const [menu,setMenu]=useState(false);
  useEffect(()=>setMenu(false),[path]);
  useEffect(()=>setMounted(true),[]);
  if(fullScreenRoutes.has(path)||path==="/cart"||path.startsWith("/payment/"))return null;
  const product=path.startsWith("/products/");
  const orders=path==="/orders"||path.startsWith("/orders/");
  const shop=path.startsWith("/shop/");
  const search=searchRoutes.has(path)||product||orders||accountDetail||shop||path.startsWith("/store/");
  const back=()=>{
    if(router.history.canGoBack()){router.history.back();return;}
    if(categoryListing){void router.navigate({to:"/categories",search:categoryName?{browse:categoryName}:{}});return;}
    void router.navigate({to:product?"/categories":orders||accountDetail?"/account":"/"});
  };
  return <header className="reference-mobile-header sticky top-0 z-40 border-b border-border bg-card pt-[env(safe-area-inset-top)] md:hidden">
    <div className="flex min-h-[60px] items-center gap-2 px-3 py-2">
      {path==="/" ? <Link to="/" aria-label="Kivora home" className="grid h-11 w-9 shrink-0 place-items-center"><img src={kivoraIcon} alt="Kivora" width={32} height={32} className="h-8 w-8 object-contain"/></Link> : (path!=="/account"||followed)&&<button type="button" aria-label="Go back" onClick={back} className="grid h-11 w-9 shrink-0 place-items-center"><ArrowLeft size={23}/></button>}
      {search?<Link to="/search" search={{q:""}} aria-label="Search on Kivora" className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-muted px-4 text-foreground focus-visible:ring-2 focus-visible:ring-primary"><Search size={21} className="shrink-0"/><span className="truncate text-sm font-normal">Search on Kivora</span></Link>:<h1 className="min-w-0 flex-1 truncate text-xl font-bold">{titles[path]??"Kivora"}</h1>}
      {(product||orders||accountDetail||shop||categoryListing||path==="/wishlist")&&<Link to="/cart" aria-label={mounted? "Cart, "+count+" items":"Cart"} className="relative grid h-11 w-10 shrink-0 place-items-center"><ShoppingCart size={23}/>{mounted&&count>0&&<span className="absolute right-0 top-0 rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">{count>99?"99+":count}</span>}</Link>}
      {product&&<button type="button" aria-label="More product options" aria-expanded={menu} onClick={()=>setMenu(v=>!v)} className="grid h-11 w-7 shrink-0 place-items-center"><Ellipsis size={23}/></button>}
    </div>
    {product&&menu&&<nav aria-label="Product options" className="absolute right-2 top-full min-w-40 rounded-md border border-border bg-card p-1 shadow-md"><Link to="/" onClick={()=>setMenu(false)} className="flex min-h-11 items-center px-3 text-sm">Home</Link><Link to="/wishlist" onClick={()=>setMenu(false)} className="flex min-h-11 items-center px-3 text-sm">Wishlist</Link><Link to="/help" onClick={()=>setMenu(false)} className="flex min-h-11 items-center px-3 text-sm">Help & support</Link></nav>}
  </header>;
}
