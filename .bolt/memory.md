# Project memory

## Product intent & audience

- Kivora: an existing live marketplace (food/delivery-oriented) — not a new project.
- Work happens directly on the existing GitHub repo, main branch.
- Role is strictly frontend UI/UX development based on user-provided design references.
- Audience: marketplace shoppers on desktop and mobile.

## Brand personality & voice

- No explicit brand voice defined yet; inferred as practical and production-focused given the live-marketplace context.

## Visual design & UX direction

- No design references provided yet. Scope when they arrive: colors, typography, icons, spacing, product cards, banners, navigation, loading skeletons, animations, responsive layouts (desktop + mobile).
- Preserve existing routes, data flows, and event handlers while restyling.

## Decisions, constraints & rationale

- Frontend-only mandate: may modify UI components, layouts, styling, responsiveness, cards, banners, navigation, skeletons, animations.
- Prohibited: Lovable Cloud backend, database/SQL/migrations/RLS, authentication/authorization, Moolre payment integration, checkout/order processing, delivery/food ordering logic, wallets/referrals/commissions, POS/inventory, API contracts, edge functions, env variables, hosting/domains/deployment.
- No new databases; existing integrations must remain intact.
- Workflow constraint: propose changes + affected files for approval before implementing; after implementing, verify and run available frontend checks, then report modified files.
- No independent publishing or production infrastructure changes.
- If a UI improvement requires backend changes, stop and request approval instead of proceeding.
- Framework: Vite + React.

## Open questions & assumptions

- Assumption: backend is Lovable Cloud with Moolre payments (per prohibition list).
- Unknown: design system / existing component library, theming approach, and which design reference will come first.
- Unknown: which frontend checks (lint/build) are available in the repo.