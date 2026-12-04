import {createFileRoute} from "@tanstack/react-router";
export const Route=createFileRoute("/api/public/mobile-checkout-quote")({
 server:{handlers:{
  OPTIONS:async({request})=>(await import("@/lib/mobile-checkout-quote.server")).options(request),
  POST:async({request})=>(await import("@/lib/mobile-checkout-quote.server")).handleQuote(request)
 }}
});
