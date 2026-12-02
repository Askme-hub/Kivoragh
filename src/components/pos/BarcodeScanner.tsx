import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

export function BarcodeScanner({
  onDetected,
  onClose,
}: {
  onDetected: (code: string) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState<string | null>(null);
  const [manual, setManual] = useState("");
  const callback = useRef(onDetected);
  callback.current = onDetected;

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let raf = 0;
    let detector: { detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue: string }>> } | null = null;

    const start = async () => {
      try {
        // Prefer native BarcodeDetector (Chrome / Android / Edge)
        const BD = (window as any).BarcodeDetector;
        if (BD) {
          try {
            detector = new BD({
              formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code", "itf"],
            });
          } catch {
            detector = new BD();
          }
        }

        if (!detector) { setErr("Automatic barcode reading is not supported by this browser. Enter the code below or try a compatible Android browser."); return; }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (!video) { stream.getTracks().forEach(t=>t.stop()); return; }
        video.srcObject = stream;
        await video.play();


        const tick = async () => {
          if (stopped) return;
          if (!video || video.readyState < 2) {
            raf = requestAnimationFrame(tick);
            return;
          }
          try {
            const codes = await detector!.detect(video);
            if (stopped) return;
            if (codes?.length) {
              const value = codes[0].rawValue?.trim();
              if (value) {
                stopped = true;
                stream?.getTracks().forEach(t=>t.stop());
                callback.current(value);
                return;
              }
            }
          } catch {
            // ignore frame errors
          }
          if (!stopped) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch (e: any) {
        if (!stopped) setErr(e?.message ?? "Could not open camera. Allow camera access or type the barcode.");
      }
    };

    start();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[90] flex h-dvh min-h-0 flex-col bg-black pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <div className="flex items-center justify-between p-4 text-white">
        <div>
          <p className="font-bold">Scan barcode</p>
          <p className="text-xs opacity-70">Point at EAN, UPC, Code 128 or QR</p>
        </div>
        <button type="button" onClick={onClose} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/10" aria-label="Close scanner">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="relative mx-3 min-h-0 flex-1 overflow-hidden rounded-2xl bg-black">
        <video ref={videoRef} className="h-full w-full object-cover" playsInline muted />
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-40 w-[80%] max-w-sm rounded-xl border-2 border-primary/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
        </div>
      </div>
      {err && <p className="px-4 pt-3 text-center text-xs text-amber-200">{err}</p>}
      <form
        className="flex min-w-0 shrink-0 gap-2 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (manual.trim()) callback.current(manual.trim());
        }}
      >
        <input
          value={manual}
          onChange={(e) => setManual(e.target.value)}
          placeholder="Or type barcode and press Go"
          aria-label="Enter barcode manually"
          maxLength={128}
          className="min-w-0 flex-1 rounded-xl border border-white/20 bg-white/10 px-3 py-2.5 text-base text-white placeholder:text-white/50"
          autoComplete="off"
        />
        <button type="submit" className="rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground">
          Go
        </button>
      </form>
    </div>
  );
}

