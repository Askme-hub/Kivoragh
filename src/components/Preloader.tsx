import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import kivoraIcon from "@/assets/kivora-icon.png";

/** Brief hydration splash. Product and route skeletons handle subsequent data loading. */
export function Preloader() {
  const [phase, setPhase] = useState<"show" | "fade" | "gone">("show");

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fade = window.setTimeout(() => setPhase(reduced ? "gone" : "fade"), reduced ? 0 : 350);
    const remove = window.setTimeout(() => setPhase("gone"), reduced ? 0 : 550);
    return () => { window.clearTimeout(fade); window.clearTimeout(remove); };
  }, []);

  if (phase === "gone") return null;
  return (
    <div aria-hidden="true" className={`kivora-startup-splash pointer-events-none fixed inset-0 z-[100] grid place-items-center bg-background px-6 transition-opacity duration-200 motion-reduce:transition-none ${phase === "fade" ? "opacity-0" : "opacity-100"}`}>
      <div className="flex w-full max-w-xs flex-col items-center text-center">
        <div className="grid h-20 w-20 place-items-center rounded-3xl border border-border bg-card shadow-soft sm:h-24 sm:w-24">
          <img src={kivoraIcon} alt="" className="h-16 w-16 rounded-2xl object-contain sm:h-20 sm:w-20"/>
        </div>
        <p className="mt-4 font-display text-4xl font-bold tracking-tight text-foreground">Kivora<span className="text-primary">.</span></p>
        <p className="mt-1 text-sm text-muted-foreground">Everything you need.</p>
        <div className="mt-6 h-1 w-24 overflow-hidden rounded-full bg-primary/15">
          <div className="h-full w-1/3 rounded-full bg-primary motion-safe:animate-[kivora-load_1s_ease-in-out_infinite] motion-reduce:w-full"/>
        </div>
      </div>
    </div>
  );
}

/** Delayed indicator avoids flickering during fast client-side navigation. */
export function RouteProgress() {
  const loading = useRouterState({ select: s => s.status === "pending" });
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!loading) { setVisible(false); return; }
    const timeout = window.setTimeout(() => setVisible(true), 150);
    return () => window.clearTimeout(timeout);
  }, [loading]);
  if (!loading || !visible) return null;
  return (
    <div role="status" aria-label="Loading page" className="pointer-events-none fixed inset-x-0 top-0 z-[90] h-0.5 overflow-hidden bg-primary/20">
      <div className="h-full w-1/3 rounded-full bg-primary motion-safe:animate-[kivora-load_1s_ease-in-out_infinite] motion-reduce:w-full"/>
    </div>
  );
}
