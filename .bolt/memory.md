# Project memory

## Product intent & audience

- Kivora: an existing live marketplace (food/delivery-oriented) — not a new project.
- Work happens directly on the existing GitHub repo, main branch.
- Role is strictly frontend UI/UX development based on user-provided design references.
- Audience: marketplace shoppers on desktop and mobile.

## Brand personality & voice

- Inferred as practical, production-focused, commerce-forward given the live-marketplace context.

## Visual design & UX direction

- Current focus: homepage + product cards (first design task), restyled from user-supplied screenshots.
- Homepage pattern: mobile-first marketplace layout — rounded search bar, call-to-order line, promotional carousel, category shortcuts, essentials banner, flash-sale section, product sections.
- Product cards: large image area, floating add-to-cart button, wishlist control, prominent pricing with discount badges, ratings, quantity controls.
- Responsive grids: two-column mobile product grid expanding to wider desktop grids.
- Palette (inferred from screenshots): warm Kivora orange accents, cream promotional sections, dark flash-sale band.
- Polished spacing, shadows, subtle hover/tap feedback; keep loading skeletons and animations.
- Preserve existing desktop navigation and mobile bottom nav; visual improvements only.
- Preserve all existing data, routes, cart/wishlist behavior, and backend connections while restyling.

## Decisions, constraints & rationale

- Frontend-only mandate: may modify UI components, layouts, styling, responsiveness, cards, banners, navigation, skeletons, animations.
- Prohibited: backend/database/SQL/RLS, authentication/authorization, Moolre payment integration, checkout/order processing, delivery/food ordering logic, wallets/referrals/commissions, POS/inventory, API contracts, edge functions, env variables, hosting/domains/deployment.
- No new databases; existing integrations must remain intact.
- Workflow: propose changes + affected files for approval before implementing; after implementing, run available frontend checks, then report modified files.
- If a UI improvement requires backend changes, stop and request approval.
- Framework: Vite + React.
- First approved-scope targets: `src/routes/index.tsx`, `src/components/ProductCard.tsx`, `src/components/BannerSlider.tsx`, `src/components/MobileBottomNav.tsx`, `src/styles.css`.

## Open questions & assumptions

- Assumption: backend exists with payments already integrated (per prohibition list); no backend work needed.
- Unknown: full design system / component library and theming approach in the repo.
- Unknown: which frontend checks (lint/build) are available.
- Awaiting approval of the homepage/product-card proposal before implementation.