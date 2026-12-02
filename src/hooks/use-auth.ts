import { createContext, createElement, Fragment, useContext, useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

type AuthState = { session: Session | null; user: User | null; loading: boolean };
const AuthContext = createContext<AuthState>({ session: null, user: null, loading: true });

/** One auth subscription per app, not one per consumer. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ session: null, user: null, loading: true });
  const qc = useQueryClient();
  useEffect(() => {
    let alive = true;
    let initialized = false;
    let previousId: string | null = null;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const apply = (session: Session | null, event?: string) => {
      if (!alive) return;
      const nextId = session?.user.id ?? null;
      // Unkeyed legacy private queries must never survive a change of identity.
      if (initialized && previousId !== nextId) qc.clear();
      if (!initialized && nextId) qc.clear();
      initialized = true;
      previousId = nextId;
      setState({ session, user: session?.user ?? null, loading: false });
      if (event === "USER_UPDATED" && nextId) {
        void qc.invalidateQueries({ queryKey: ["profile", nextId] });
        void qc.invalidateQueries({ queryKey: ["is-admin", nextId] });
      }
    };
    let eventSeen = false;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      eventSeen = true;
      // Defer cache work until outside Supabase's auth callback.
      const timer = setTimeout(() => { timers.delete(timer); apply(session, event); }, 0);
      timers.add(timer);
    });
    void supabase.auth.getSession().then(({data}) => {
      if (!eventSeen) apply(data.session);
    }).catch(() => { if (!eventSeen) apply(null); });
    return () => { alive = false; subscription.unsubscribe(); timers.forEach(clearTimeout); };
  }, [qc]);
  // Remount account-dependent consumers after switching identity.
  return createElement(AuthContext.Provider, { value: state },
    createElement(Fragment, { key: state.user?.id ?? "guest" }, children));
}

export function useAuth() { return useContext(AuthContext); }

export function useIsAdmin(user: User | null | undefined) {
  return useQuery({
    queryKey: ["is-admin", user?.id],
    queryFn: async () => {
      if (!user) return false;
      const { data, error } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id)
        .eq("role", "admin")
        .maybeSingle();
      if (error) throw error;
      return !!data;
    },
    enabled: !!user,
  });
}
