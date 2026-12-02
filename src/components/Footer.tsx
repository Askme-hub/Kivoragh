import { useSiteContent, telHref, waNumber } from "@/lib/site-content";
import { Link, useRouterState } from "@tanstack/react-router";
import { Phone, Mail, MapPin, Download, Smartphone, Share2, MessageCircle, ArrowUp } from "lucide-react";
import { toast } from "sonner";
import kivoraIcon from "@/assets/kivora-icon.png";
import { useInstallPrompt, setInstallSheetOpen } from "@/lib/pwa";

const groups = [
  { title: "Explore Kivora", links: [
    { to: "/categories", label: "Shop products" },
    { to: "/food", label: "Food & groceries" },
    { to: "/seller", label: "Sell on Kivora" },
    { to: "/orders", label: "Track orders" },
  ] },
  { title: "Help & policies", links: [
    { to: "/help", label: "Help centre" },
    { to: "/shipping", label: "Delivery information" },
    { to: "/returns", label: "Return policy" },
    { to: "/terms", label: "Terms of service" },
    { to: "/privacy", label: "Privacy policy" },
  ] },
] as const;

export function Footer() {
  const site = useSiteContent();
  const path = useRouterState({ select: s => s.location.pathname });
  const { available, installed, isIOS } = useInstallPrompt();
  if (["/login", "/checkout", "/search", "/forgot-password", "/reset-password"].includes(path) || path.startsWith("/payment/")) return null;
  const productPage = path.startsWith("/products/");

  const share = async () => {
    const url = "https://kivoragh.shop/";
    const data = { title: "Kivora", text: "Discover Kivora — Ghana's marketplace.", url };
    try {
      if (navigator.share) { await navigator.share(data); return; }
      await navigator.clipboard.writeText(url);
      toast.success("Kivora link copied");
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) toast.error("Unable to share the link. Visit kivoragh.shop to share.");
    }
  };
  const install = () => setInstallSheetOpen(true);
  const linkClass = "inline-flex min-h-11 max-w-full items-center text-sm leading-snug text-white/75 transition hover:text-[#ffb76c] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ffb76c]";

  return (
    <footer className={`mt-auto min-w-0 border-t border-white/10 bg-[#24201e] text-white ${productPage ? "pb-[calc(144px+env(safe-area-inset-bottom))] md:pb-20 lg:pb-0" : "pb-[calc(64px+env(safe-area-inset-bottom))] md:pb-0"}`}>
      <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 sm:pt-8">
        <div className="flex min-w-0 flex-col gap-4 rounded-2xl border border-white/10 bg-white/[0.05] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/10 text-[#ffb76c]"><Smartphone size={23}/></span>
            <div className="min-w-0"><h2 className="font-bold">Kivora in your pocket</h2><p className="mt-1 text-xs leading-relaxed text-white/70">{installed ? "Kivora is installed on this device." : "Install the web app on your home screen. App Store and Google Play coming soon."}</p></div>
          </div>
          <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2 sm:flex sm:shrink-0">
            {!installed && <button type="button" onClick={install} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#ff7a00] px-3 text-sm font-bold text-[#24201e] hover:bg-[#ff9a42]"><Download size={17}/>{available || isIOS ? "Install app" : "Install web app"}</button>}
            <button type="button" onClick={share} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/20 px-3 text-sm font-semibold text-white hover:bg-white/10"><Share2 size={17}/> Share Kivora</button>
          </div>
        </div>

        <div className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-5 py-6 sm:gap-6 lg:grid-cols-[1.3fr_1fr_1fr_1.2fr] lg:py-10">
          <div className="col-span-2 min-w-0 lg:col-span-1">
            <Link to="/" aria-label="Kivora home" className="inline-flex min-h-11 items-center gap-2.5"><img src={kivoraIcon} alt="" className="h-10 w-10 rounded-xl object-contain"/><span className="font-display text-2xl font-bold tracking-tight">Kivora<span className="text-[#ff9a42]">.</span></span></Link>
            <p className="mt-2 max-w-xs text-sm leading-relaxed text-white/75">Your everyday marketplace for products, local food and businesses across Ghana.</p>
          </div>
          {groups.map(group => <nav key={group.title} aria-label={group.title} className="min-w-0">
            <h3 className="mb-1 text-sm font-bold text-white">{group.title}</h3>
            <ul>{group.links.map(link => <li key={link.to}><Link to={link.to} className={linkClass}>{link.label}</Link></li>)}</ul>
          </nav>)}
          <div className="col-span-2 min-w-0 lg:col-span-1">
            <h3 className="mb-1 text-sm font-bold">Contact & support</h3>
            <div className="flex flex-col">
              {site.phone_primary && <a href={telHref(site.phone_primary)} className={linkClass}><Phone size={16} className="mr-2 shrink-0 text-[#ffb76c]"/>{site.phone_primary}</a>}
              {site.phone_secondary && <a href={telHref(site.phone_secondary)} className={linkClass}><Phone size={16} className="mr-2 shrink-0 text-[#ffb76c]"/>{site.phone_secondary}</a>}
              {site.email && <a href={`mailto:${site.email}`} className={linkClass}><Mail size={16} className="mr-2 shrink-0 text-[#ffb76c]"/><span className="min-w-0 break-all">{site.email}</span></a>}
              {site.whatsapp && <a href={`https://wa.me/${waNumber(site.whatsapp)}`} target="_blank" rel="noopener noreferrer" className={linkClass}><MessageCircle size={16} className="mr-2 shrink-0 text-[#ffb76c]"/> WhatsApp support</a>}
              <span className="flex min-h-11 items-center gap-2 text-sm text-white/75"><MapPin size={16} className="shrink-0 text-[#ffb76c]"/> Ghana</span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 py-4">
          <p className="text-xs text-white/70">© {new Date().getFullYear()} Kivora Ghana. All rights reserved.</p>
          <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })} className="inline-flex min-h-11 items-center gap-2 text-xs font-semibold text-white/80 hover:text-[#ffb76c]"><ArrowUp size={16}/> Back to top</button>
        </div>
      </div>
    </footer>
  );
}
