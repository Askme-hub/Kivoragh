import { createFileRoute, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { MessagesPage } from "@/components/MessagesPage";

export const Route = createFileRoute("/messages")({
  component: MessagesRoute,
  validateSearch: (s: Record<string, unknown>) => ({ c: typeof s.c === "string" ? s.c : undefined }),
  head: () => ({
    meta: [
      { title: "Messages — Kivora Ghana" },
      { name: "description", content: "Chat with sellers on Kivora Ghana." },
      { name: "robots", content: "noindex" },
    ],
  }),
  beforeLoad: async () => {
    if (typeof window === "undefined") return;
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw redirect({ to: "/login" });
  },
});

function MessagesRoute() {
  const { user, loading } = useAuth();
  const { c } = Route.useSearch();
  if (loading) return <div className="mx-auto max-w-lg space-y-3 p-4" role="status" aria-label="Loading messages"><div className="h-10 w-36 animate-pulse rounded bg-muted"/>{[0,1,2,3].map(i=><div key={i} className="h-20 animate-pulse rounded-lg bg-muted"/>)}</div>;
  if (!user) return <div className="p-6 text-center">Sign in to view your messages.</div>;
  return <MessagesPage key={user.id} userId={user.id} initialConversationId={c} />;
}
