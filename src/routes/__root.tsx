import { canonicalBusinessPage, portalAllowsPage, portalForHost } from "@/lib/portal-domains";
import { portalThemes } from "@/lib/portal-pwa";
import { PortalInstallButton } from "@/components/PortalInstallButton";
import { usePortal } from "@/components/PortalLanding";
import { PromoPopup } from "@/components/PromoPopup";
import { WhatsAppSupport } from "@/components/WhatsAppSupport";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  redirect,
  Navigate,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { StorefrontMobileHeader, isMobileFocusRoute } from "@/components/StorefrontMobileHeader";
import { MobileBottomNav } from "@/components/MobileBottomNav";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { OfflineBanner } from "@/components/OfflineBanner";
import { useLiveStock } from "@/lib/products";
import { Toaster } from "@/components/ui/sonner";
import { themeInitScript } from "@/lib/theme";
import { registerServiceWorker } from "@/lib/register-sw";
import { useEffect } from "react";
import { AuthProvider } from "@/hooks/use-auth";
import { OfflineScreen } from "@/components/OfflineScreen";
import { InstallSheet, InstalledNotificationPrompt } from "@/components/InstallSheet";
import { CompleteAccountPrompt } from "@/components/CompleteAccountPrompt";
import { Preloader, RouteProgress } from "@/components/Preloader";

import appCss from "../styles.css?url";


function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return <OfflineScreen onRetry={() => { router.invalidate(); reset(); }} />;
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  beforeLoad: ({ location }) => {
    if (typeof window === "undefined") return;
    const canonical = canonicalBusinessPage(window.location.hostname, location.pathname, location.searchStr);
    if(canonical) throw redirect({href:canonical,replace:true});
    const portal = portalForHost(window.location.hostname);
    if (portal && !portalAllowsPage(portal,location.pathname)) throw redirect({to:"/portal",replace:true});
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Kivora Ghana — Everything You Need" },
      { name: "description", content: "Shop electronics, fashion, groceries and more on Kivora Ghana. Fast delivery, secure payments and amazing deals." },
      { name: "author", content: "Kivora" },
      { property: "og:title", content: "Kivora Ghana — Everything You Need" },
      { property: "og:description", content: "Shop everything you need on Kivora Ghana." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "Kivora Ghana — Everything You Need" },
      { name: "twitter:description", content: "Shop everything you need on Kivora Ghana." },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },

    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700;800&family=Outfit:wght@600;700;800&family=Ubuntu:wght@400;500;700&display=swap" },

      { rel: "manifest", href: "/app-manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/app-touch-v2.png" },
      { rel: "apple-touch-startup-image", href: "/splash-1170x2532.png", media: "(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3)" },
      { rel: "apple-touch-startup-image", href: "/splash-1284x2778.png", media: "(device-width: 428px) and (device-height: 926px) and (-webkit-device-pixel-ratio: 3)" },
      { rel: "apple-touch-startup-image", href: "/splash-1125x2436.png", media: "(device-width: 375px) and (device-height: 812px) and (-webkit-device-pixel-ratio: 3)" },
      { rel: "apple-touch-startup-image", href: "/splash-828x1792.png", media: "(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 2)" },
      { rel: "apple-touch-startup-image", href: "/splash-1536x2048.png", media: "(device-width: 768px) and (device-height: 1024px) and (-webkit-device-pixel-ratio: 2)" },
      { rel: "icon", type: "image/png", sizes: "192x192", href: "/app-icon-v2.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  const portal=usePortal();
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        <meta name="apple-mobile-web-app-title" content={portal?.name ?? "Kivora"}/>
        <meta name="theme-color" content={portal ? portalThemes[portal.kind].color : "#ff7a00"}/>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript + `;(function(){var h=location.hostname;var p={"seller.kivoragh.shop":"seller","admin.kivoragh.shop":"admin","pos.kivoragh.shop":"pos","pickup.kivoragh.shop":"pickup"};if(Object.prototype.hasOwnProperty.call(p,h))document.documentElement.dataset.portal=p[h];})();` }} />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const path = useRouterState({ select: state => state.location.pathname.replace(/\/$/, "") || "/" });
  const scannerOnly = path.replace(/\/$/, "") === "/pos-scanner";
  const portal=usePortal();
  const workspace = !!portal || path === "/portal" || path.startsWith("/seller") || path.startsWith("/admin") || ["/staff-invite", "/staff-pos"].includes(path.replace(/\/$/, ""));
  const showFooter = !workspace && !["/login", "/cart", "/checkout", "/search", "/forgot-password", "/reset-password"].includes(path) && !path.startsWith("/payment/");

  const followedSellersView=useRouterState({select:state=>state.location.pathname.replace(/\/$/,"")==="/account"&&new URLSearchParams(state.location.searchStr).get("view")==="followed"});
  const mobileNav = !workspace && !isMobileFocusRoute(path) && !followedSellersView;
  const mobileFooter = !["/","/categories","/wishlist","/account","/food"].includes(path) && !path.startsWith("/products/");
  const paymentFlow = path === "/checkout" || path.startsWith("/payment/");

  useEffect(() => {
    void registerServiceWorker();
  }, []);

  if (portal && !portalAllowsPage(portal,path)) return <Navigate to="/portal" replace />;

  // Guest scanner is intentionally isolated from account and marketplace UI.
  if (scannerOnly) return <main className="min-h-dvh bg-background"><Outlet /></main>;

  return (
    <QueryClientProvider client={queryClient}>
      <Preloader enabled={!workspace && path === "/"} />
      <RouteProgress />
      <AuthProvider>
      <LiveStockSync />
      <div className={workspace ? "min-h-screen flex flex-col bg-background" : "storefront-shell min-h-dvh flex flex-col bg-background"}>
        {!workspace && <StorefrontMobileHeader />}
        {!workspace && !paymentFlow && <TopNav />}
        <main className={workspace ? "flex-1 w-full max-w-[1440px] mx-auto md:p-3" : `flex-1 min-w-0 w-full md:max-w-7xl mx-auto md:px-4 ${mobileNav && path !== "/cart" && !(showFooter && mobileFooter) ? "pb-[calc(64px+env(safe-area-inset-bottom))] md:pb-0" : ""}`}>
          <Outlet />
        </main>
        {portal && ["/","/portal","/staff-invite","/login"].includes(path) && <div className="mx-auto w-full max-w-md px-5 pb-6"><PortalInstallButton portal={portal}/></div>}
        {showFooter && <div className={mobileFooter ? "contents" : "hidden md:contents"}><Footer /></div>}
        {mobileNav && <MobileBottomNav />}
        {!workspace && !paymentFlow && <div className="hidden md:contents"><WhatsAppSupport /></div>}
      </div>

      <OfflineBanner />
      {!workspace && !paymentFlow && <PromoPopup />}
      {!workspace && <InstallSheet />}
      {!workspace && path === "/account" && <InstalledNotificationPrompt />}
      {!workspace && <CompleteAccountPrompt />}
      <Toaster position="top-center" />
      </AuthProvider>
    </QueryClientProvider>
  );
}

function LiveStockSync() {
  useLiveStock();
  return null;
}
