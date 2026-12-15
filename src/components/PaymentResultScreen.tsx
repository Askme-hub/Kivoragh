import { Link } from "@tanstack/react-router";
import { Check, X, Clock3, Loader2, ShieldCheck, ChevronRight, Headphones } from "lucide-react";
import type { ReactNode } from "react";
import kivoraIcon from "@/assets/kivora-icon.png";

type ResultKind="paid"|"placed"|"failed"|"review"|"loading";
const theme={
  paid:{title:"Payment successful!",label:"PAYMENT CONFIRMED",icon:Check,ink:"text-[#16834b] dark:text-[#74dba0]",surface:"bg-[#e6f5ec] dark:bg-[#18392a]",circle:"bg-[#16834b] text-white"},
  placed:{title:"Order placed successfully!",label:"ORDER CONFIRMED",icon:Check,ink:"text-[#16834b] dark:text-[#74dba0]",surface:"bg-[#e6f5ec] dark:bg-[#18392a]",circle:"bg-[#16834b] text-white"},
  failed:{title:"Payment not completed",label:"PAYMENT NOT CONFIRMED",icon:X,ink:"text-destructive",surface:"bg-destructive/10",circle:"bg-destructive text-destructive-foreground"},
  review:{title:"Payment awaiting confirmation",label:"VERIFICATION REQUIRED",icon:Clock3,ink:"text-warning-ink",surface:"bg-warning-soft",circle:"bg-[#b77915] text-white"},
  loading:{title:"Confirming your payment",label:"SECURE VERIFICATION",icon:Loader2,ink:"text-primary",surface:"bg-primary/10",circle:"bg-primary text-primary-foreground"},
};
export function PaymentResultScreen({kind,message,summary,notice,children}:{kind:ResultKind;message:string;summary?:ReactNode;notice?:ReactNode;children:ReactNode}){
  const t=theme[kind],Icon=t.icon;
  return <div className="reference-payment-result min-h-dvh bg-background text-foreground" style={{fontFamily:'Ubuntu, Figtree, system-ui, sans-serif'}}>
    <header className="border-b border-border bg-card pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex min-h-16 max-w-lg items-center justify-between gap-3 px-4">
        <Link to="/" aria-label="Kivora home" className="flex items-center gap-2"><img src={kivoraIcon} alt="" className="h-8 w-8 object-contain"/><span className="text-xl font-bold">Kivora</span></Link>
        <span className="flex items-center gap-1 text-xs text-muted-foreground"><ShieldCheck size={16} className="text-success"/> Secure checkout</span>
      </div>
    </header>
    <div className="mx-auto flex max-w-lg flex-col gap-3 px-4 pb-[calc(24px+env(safe-area-inset-bottom))] pt-6">
      <section aria-live="polite" aria-busy={kind==="loading"} className="rounded-xl bg-card px-5 pb-6 pt-7 text-center">
        <div className={"mx-auto grid h-28 w-28 place-items-center rounded-full "+t.surface}>
          <div className={"grid h-20 w-20 place-items-center rounded-full "+t.circle}><Icon size={42} strokeWidth={2.5} className={kind==="loading"?"animate-spin motion-reduce:animate-none":undefined}/></div>
        </div>
        <p className={"mt-5 text-xs font-bold tracking-wide "+t.ink}>{t.label}</p>
        <h1 className="mt-2 text-[26px] font-bold leading-tight">{t.title}</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{message}</p>
      </section>
      {summary&&<section className="overflow-hidden rounded-xl bg-card"><h2 className="border-b border-border px-4 py-3 text-sm font-medium text-muted-foreground">Order summary</h2><div className="space-y-3 px-4 py-4 text-sm">{summary}</div></section>}
      {notice&&<div className="rounded-lg border border-border bg-card p-4 text-sm leading-relaxed">{notice}</div>}
      <div className="space-y-2 pt-2">{children}</div>
      <Link to="/help" className="mt-2 flex min-h-14 items-center gap-3 rounded-lg bg-card px-4 py-3"><Headphones size={22} className="shrink-0 text-primary"/><span className="min-w-0 flex-1"><span className="block text-sm font-medium">Need help?</span><span className="block text-xs text-muted-foreground">Contact Kivora support</span></span><ChevronRight size={18}/></Link>
      <p className="px-2 text-center text-xs leading-relaxed text-muted-foreground">Never share your Mobile Money PIN or password with anyone.</p>
    </div>
  </div>;
}
export function ResultRow({label,children}:{label:string;children:ReactNode}){
  return <div className="flex items-start justify-between gap-4"><span className="shrink-0 text-muted-foreground">{label}</span><strong className="min-w-0 break-words text-right font-medium">{children}</strong></div>;
}
