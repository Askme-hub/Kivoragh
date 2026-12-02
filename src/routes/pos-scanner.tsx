import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Smartphone } from "lucide-react";
import { PhoneScanner } from "@/components/pos/PhoneScanner";

export const Route = createFileRoute("/pos-scanner")({
  component: GuestScannerPage,
  head: () => ({ meta: [
    { title: "Phone scanner — Kivora POS" },
    { name: "robots", content: "noindex, nofollow" },
    { name: "referrer", content: "no-referrer" },
  ] }),
});

function GuestScannerPage() {
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const read = () => {
      const match = window.location.hash.match(/^#scanner=([a-f0-9]{64})$/);
      setToken(match?.[1] ?? null);
      setReady(true);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const close = () => {
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    setToken(null);
  };
  if (!ready) return <p role="status" className="p-6 text-sm text-muted-foreground">Opening scanner…</p>;
  if (token) return <PhoneScanner key={token} token={token} onExit={close} />;
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <Smartphone size={42} className="text-primary" />
      <h1 className="text-xl font-bold">Kivora phone scanner</h1>
      <p className="text-sm text-muted-foreground">Scan a new pairing QR from the POS terminal. No account or seller password is needed.</p>
      <p className="text-xs text-muted-foreground">This page cannot access a store dashboard or process payments.</p>
    </div>
  );
}
