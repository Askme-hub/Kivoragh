import { createServerFn } from "@tanstack/react-start";
import { resolveMapConfig, type MapConfig } from "./map-config";

// This is a browser-restricted map tile key, deliberately returned to the map
// client only when it is opened. Never use a server-only credential here.
export const getPublicMapConfig = createServerFn({ method: "POST" })
  .handler(async (): Promise<MapConfig | null> => {
    const key = process.env.KIVORA_GEOAPIFY_KEY?.trim();
    if (!key) return null;
    return resolveMapConfig({
      geoapifyKey: key,
      allowPrivate: process.env.KIVORA_PRIVATE_MAPS,
    });
  });
