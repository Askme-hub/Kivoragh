import {createFileRoute} from "@tanstack/react-router";
export const Route=createFileRoute("/api/public/mobile-auth")({
 server:{handlers:{
  OPTIONS:async({request})=>(await import("@/lib/mobile-auth.server")).options(request),
  POST:async({request})=>(await import("@/lib/mobile-auth.server")).handleMobileAuth(request)
 }}
});
