import { Link } from "@tanstack/react-router";
import { InstallAppButton } from "@/components/InstallAppButton";

const links=[
  {to:"/help",label:"Help Center"},
  {to:"/shipping",label:"Delivery"},
  {to:"/returns",label:"Returns"},
  {to:"/terms",label:"Terms"},
  {to:"/privacy",label:"Privacy"},
] as const;

/** A compact footer for desktop browser visitors only. The installed app uses Account. */
export function Footer(){
  return <footer className="border-t border-border bg-card text-muted-foreground">
    <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-6 py-3">
      <p className="text-xs">© {new Date().getFullYear()} Kivora Ghana</p>
      <nav aria-label="Help and policies" className="flex flex-wrap items-center gap-x-5 gap-y-1">
        {links.map(link=><Link key={link.to} to={link.to} className="inline-flex min-h-9 items-center text-xs hover:text-primary focus-visible:underline">{link.label}</Link>)}
        <a href="https://seller.kivoragh.shop/seller" className="inline-flex min-h-9 items-center text-xs hover:text-primary">Sell on Kivora</a>
      </nav>
      <div className="w-16"><InstallAppButton variant="nav"/></div>
    </div>
  </footer>;
}
