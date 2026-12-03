# Kivora map configuration

The optional location picker uses Leaflet 1.9.4 (official version-pinned CSS and JS with subresource integrity). It loads only when the user opens a map. GPS capture uses browser permission and does not call the old public reverse-geocoding service. A user must confirm a pin and save their address or shop settings.

## Production tile provider

Set these public Vite build-time environment variables in the deployment environment, then rebuild:

- `VITE_KIVORA_MAP_TILE_URL`: HTTPS raster tile URL template containing {z}, {x}, {y}.
- `VITE_KIVORA_MAP_ATTRIBUTION`: provider-required attribution text.

Choose a provider whose terms permit commercial use and whose privacy terms are suitable for delivery address maps. Never embed a secret or unrestricted server-side API key in a VITE variable. Use a restricted browser token where required. Public OSM tile hosts are not accepted as a private map provider. Without configuration, private addresses can still use GPS and written details; public pickup maps use OSM tiles for limited interactive testing. OSM attribution remains visible. Do not prefetch or bulk download tiles. Review https://operations.osmfoundation.org/policies/tiles/ before deployment.

## Database and order behavior

Requires the Phase 8A nullable coordinate pairs on addresses, seller_profiles and orders. The saved address is account-scoped. Seller pickup pins are public business locations only. Door order coordinates come from the customer's confirmed address; pickup coordinates are resolved server-side from the selected seller. Existing orders without pins still work. Order detail directions explicitly open Google Maps; clicking shares the destination with Google.

Before launch, test seller profile save/disable, GPS permission denial, missing provider, mobile drag and zoom, tile errors, address edits, checkout order snapshots, old rows with null coordinates, and customer/seller access isolation. Verify CDN CSP and deployment build. No real-time rider tracking or automated route calculation is included.
