import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";

/** Mobile storefront launch only. Route and product skeletons handle later loading. */
export function Preloader({ enabled = true }: { enabled?: boolean }) {
  const [phase, setPhase] = useState<"show" | "fade" | "gone">(enabled ? "show" : "gone");

  useEffect(() => {
    if (phase === "gone") return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fade = window.setTimeout(() => setPhase(reduced ? "gone" : "fade"), reduced ? 0 : 550);
    const remove = window.setTimeout(() => setPhase("gone"), reduced ? 0 : 750);
    return () => { window.clearTimeout(fade); window.clearTimeout(remove); };
    // The splash is a one-time launch effect, not a route-change effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!enabled || phase === "gone") return null;
  return (
    <div
      aria-hidden="true"
      className={`kivora-startup-splash pointer-events-none fixed inset-0 z-[100] grid place-items-center bg-[#ff7a00] px-6 text-white transition-opacity duration-200 motion-reduce:transition-none md:hidden [html[data-portal]_&]:hidden ${phase === "fade" ? "opacity-0" : "opacity-100"}`}
    >
      <div className="flex flex-col items-center text-center">
        <div className="grid size-[104px] place-items-center rounded-full bg-white min-[400px]:size-[116px]">
          <svg viewBox="40 32 185 198" className="h-[76%] w-[76%]" fill="none" aria-hidden="true">
            <path d="M80 82H183Q194 82 196 95L211 202Q214 222 194 222H66Q46 222 49 202L65 95Q67 82 80 82Z" fill="#ff7a00" />
            <path d="M98 96V77A32 32 0 0 1 162 77V96" stroke="white" strokeWidth="16" strokeLinecap="round" />
            <path d="M98 96V77A32 32 0 0 1 162 77V96" stroke="#ff7a00" strokeWidth="12" strokeLinecap="round" />
            <path d="M96 128L114 113V188L96 205V128ZM118 145L151 119H174L135 154L175 210H151L118 172V145Z" fill="white" />
          </svg>
        </div>
        <p className="mt-4 font-display text-[34px] font-bold leading-none tracking-tight min-[400px]:text-[38px]">KIVORA</p>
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
