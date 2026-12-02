import { createFileRoute } from "@tanstack/react-router";

// The parent route owns the full POS terminal, including the paired phone scanner.
// Keep this index route as a placeholder rather than a second independent POS implementation.
export const Route = createFileRoute("/seller/pos/")({ component: () => null });
