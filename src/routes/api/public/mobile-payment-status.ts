import {createFileRoute} from "@tanstack/react-router";
export const Route=createFileRoute("/api/public/mobile-payment-status")({
 server:{handlers:{
 OPTIONS:async({request})=>(await import("@/lib/mobile-payment-status.server")).options(request),
 POST:async({request})=>(await import("@/lib/mobile-payment-status.server")).handleMobilePaymentStatus(request)
 }}
});
