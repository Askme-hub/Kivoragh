import {SellerInstantCarrierEvidence} from "@/components/SellerInstantCarrierEvidence";
import {SellerPickupInstantRates} from "@/components/SellerPickupInstantRates";
import {createFileRoute,Link} from "@tanstack/react-router";
import {useAuth} from "@/hooks/use-auth";
import {useState} from "react";
import {MapPin,ClipboardList,PackageCheck,ArrowRight,Truck} from "lucide-react";
import {SellerPickupPartners} from "@/components/SellerPickupPartners";
import {SellerPickupQuotations} from "@/components/SellerPickupQuotations";
import {PickupParcelDesk} from "@/components/PickupParcelDesk";
import {cn} from "@/lib/utils";
export const Route=createFileRoute("/seller/pickup")({component:SellerPickup,head:()=>({meta:[{title:"Pickup & logistics — Kivora Seller Centre"}]})});
const tabs=[{id:"partners",label:"Station partners",icon:MapPin,description:"Find stations and manage agreements"},{id:"quotes",label:"Quotations",icon:ClipboardList,description:"Confirm transport charges"},{id:"rates",label:"Transport rates",icon:Truck,description:"Configure instant pricing"},{id:"parcels",label:"Parcels",icon:PackageCheck,description:"Track sealed parcels"}] as const;
function SellerPickup(){
 const {user}=useAuth();const [tab,setTab]=useState<(typeof tabs)[number]["id"]>("partners");
 if(!user)return null;
 return <main className="dashboard-canvas mx-auto max-w-7xl min-w-0 space-y-4 px-3 py-4 sm:px-5 lg:px-6"><header className="rounded-2xl border border-border bg-card p-4 sm:p-6"><p className="text-xs font-semibold text-primary">Operations / Pickup &amp; logistics</p><h1 className="mt-1 text-2xl font-bold tracking-tight">Pickup &amp; logistics</h1><p className="mt-2 max-w-xl text-sm text-muted-foreground">Manage station agreements, customer delivery quotations and parcel tracking in one workspace.</p><Link to="/seller/orders" className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary">View orders and print parcel slips <ArrowRight size={16}/></Link></header><div aria-label="Pickup sections" className="grid grid-cols-2 gap-2 sm:grid-cols-4">{tabs.map(t=><button key={t.id} type="button" aria-pressed={tab===t.id} onClick={()=>setTab(t.id)} className={cn("flex min-h-[84px] min-w-0 flex-col items-start gap-2 rounded-xl border p-3 text-left text-xs font-semibold sm:text-sm",tab===t.id?"border-primary bg-primary-soft text-primary":"border-border bg-card text-foreground")}><t.icon size={20}/><span className="break-words">{t.label}</span><span className="hidden text-xs font-normal text-muted-foreground sm:block">{t.description}</span></button>)}</div><div key={tab}>{tab==="partners"?<SellerPickupPartners userId={user.id}/>:tab==="quotes"?<><SellerPickupQuotations userId={user.id}/><SellerInstantCarrierEvidence key={user.id} userId={user.id}/></>:tab==="rates"?<SellerPickupInstantRates key={user.id} userId={user.id}/>:<PickupParcelDesk key={user.id} userId={user.id}/>}</div><p className="rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground">Parcel slips are printed from seller order details. Keep parcels sealed throughout transport and collection.</p></main>;
}
