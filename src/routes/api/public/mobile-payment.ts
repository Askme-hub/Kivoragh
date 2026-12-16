import {createFileRoute} from "@tanstack/react-router";
export const Route=createFileRoute("/api/public/mobile-payment")({
 server:{handlers:{
  OPTIONS:async({request})=>(await import("@/lib/mobile-payment.server")).options(request),
  POST:async({request})=>(await import("@/lib/mobile-payment.server")).handleMobilePayment(request)
 }}
});
