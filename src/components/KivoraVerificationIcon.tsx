import { KIVORA_VERIFIED_COLOR, KIVORA_VERIFIED_CHECK } from "@/lib/verification-brand";

export function KivoraVerificationIcon({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} style={{ flexShrink: 0 }} aria-hidden="true" focusable="false">
      <circle cx="32" cy="32" r="30" fill={KIVORA_VERIFIED_COLOR} />
      <path d={KIVORA_VERIFIED_CHECK} fill="none" stroke="#FFFFFF" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
