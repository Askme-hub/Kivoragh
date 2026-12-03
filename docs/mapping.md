# Kivora map configuration (Phase 8C)

## Recommended initial provider: Geoapify

1. Create a project in https://myprojects.geoapify.com/ (review the current commercial terms, quotas and privacy/DPA).
2. Generate a dedicated browser key. Restrict HTTP referrers to the actual production host, https://kivoragh.shop/ (and www only if actually used). Use a separate restricted preview key for development. See https://myprojects.geoapify.com/help/api-keys/. Do not commit or share an unrestricted key.
3. In Lovable Cloud Secrets add `KIVORA_GEOAPIFY_KEY` (no VITE prefix) with the dedicated, referrer-restricted browser key. Publish the project. The server function returns only the intended public map configuration when the map is opened. This key is visible in browser requests; never use an unrestricted or server-only credential. For other deployment environments, `VITE_KIVORA_GEOAPIFY_KEY` remains a build-time fallback.
4. Verify the public pickup map and attribution. The default style is osm-bright, 256px raster tiles. Linked Geoapify, OpenMapTiles and OpenStreetMap attribution is included automatically.
5. After the operator has reviewed the provider privacy terms/DPA and accepted the use of map tile requests for personal delivery locations, add `KIVORA_PRIVATE_MAPS` with value `true` in Lovable Secrets and publish. Build-time-only deployments may instead use `VITE_KIVORA_PRIVATE_MAPS=true`. Customers must separately choose to open the map after seeing the provider notice. GPS capture and written addresses remain available without a provider.

Geoapify currently offers a commercial free plan within usage limits and attribution conditions: https://www.geoapify.com/pricing/. Monitor project statistics and limits. No provider account, key, or subscription is created by this repository change.

## Alternative provider

`VITE_KIVORA_MAP_TILE_URL` (HTTPS URL containing {z}, {x}, {y}) and `VITE_KIVORA_MAP_ATTRIBUTION` (plain text) override the convenience key. Ensure attribution is compliant; providers requiring custom linked credits may need a code change. Production disables public OSM fallback unless explicitly set `VITE_KIVORA_OSM_TEST=true` for limited public test use; never available for private pins. See https://operations.osmfoundation.org/policies/tiles/.

## Privacy and cache behavior

## Database and order behavior

Requires the Phase 8A nullable coordinate pairs on addresses, seller_profiles and orders. The saved address is account-scoped. Seller pickup pins are public business locations only. Door order coordinates come from the customer's confirmed address; pickup coordinates are resolved server-side from the selected seller. Existing orders without pins still work. Order detail directions explicitly open Google Maps; clicking shares the destination with Google.

Before launch, test seller profile save/disable, GPS permission denial, missing provider, mobile drag and zoom, tile errors, address edits, checkout order snapshots, old rows with null coordinates, and customer/seller access isolation. Verify CDN CSP and deployment build. No real-time rider tracking or automated route calculation is included.

The PWA no longer caches HTML navigation responses or arbitrary cross-origin images. Its runtime image cache is limited to public product-images storage paths. On activation, the worker removes the former broad HTML and image caches. This intentionally removes the previous offline navigation fallback; catalogue assets still cache. Confirm service worker update on existing installations.

## Verification checklist

- Run `npm run typecheck`, `npm run test`, `npm run build` in a configured project environment.
- Test restricted-key map requests, map pan/zoom, attribution, unavailable tiles and retry.
- Confirm GPS denial and private maps disabled still allow checkout using a written address.
- Verify saved pin persists and editing address clears the old pin.
- Verify pickup uses the seller's persisted coordinates and order snapshots do not change after edits.
- Confirm different customer accounts cannot read each other's addresses/orders and unrelated sellers cannot access order destinations.
- Check browser Cache Storage: no old html-navigations/images caches and no cached tile requests after service worker activation.
- Test Moolre and COD in controlled transactions before production rollout.
