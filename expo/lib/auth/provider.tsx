import type { Session, User } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState, Platform } from "react-native";
import { authClient } from "./client";

type AuthState = { status: "loading" | "guest" | "unavailable"; user: null } | { status: "signed-in"; user: User };
type AuthContextValue = AuthState & { retry: () => Promise<void>; signOut: () => Promise<void> };
const Context = createContext<AuthContextValue | null>(null);
const loading: AuthState = { status: "loading", user: null };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(loading);
  const revision = useRef(0);
  const mounted = useRef(false);
  const verifiedId = useRef<string | null>(null);
  const qc = useQueryClient();
  const clearPrivate = useCallback(() => {
    void qc.cancelQueries({ queryKey: ["private"] });
    qc.removeQueries({ queryKey: ["private"] });
  }, [qc]);

  const verify = useCallback(async (session: Session | null) => {
    if (!mounted.current) return;
    const seq = ++revision.current;
    if (!session) {
      verifiedId.current = null;
      clearPrivate();
      setState({ status: "guest", user: null });
      return;
    }
    // A restored session's locally stored user is not itself proof of identity.
    const before = verifiedId.current;
    if (before !== session.user.id) {
      verifiedId.current = null;
      clearPrivate();
      setState(loading);
    }
    try {
      const { data, error } = await authClient.auth.getUser(session.access_token);
      if (!mounted.current || seq !== revision.current) return;
      if (error || !data.user || data.user.id !== session.user.id) throw new Error("Could not verify current account");
      verifiedId.current = data.user.id;
      setState({ status: "signed-in", user: data.user });
    } catch {
      if (!mounted.current || seq !== revision.current) return;
      verifiedId.current = null;
      clearPrivate();
      setState({ status: "unavailable", user: null });
    }
  }, [clearPrivate]);

  const retry = useCallback(async () => {
    const seq = ++revision.current;
    try {
      const { data, error } = await authClient.auth.getSession();
      if (!mounted.current || seq !== revision.current) return;
      if (error) throw error;
      await verify(data.session);
    } catch {
      if (!mounted.current || seq !== revision.current) return;
      verifiedId.current = null;
      clearPrivate();
      setState({ status: "unavailable", user: null });
    }
  }, [verify, clearPrivate]);

  useEffect(() => {
    mounted.current = true;
    const pending = new Set<ReturnType<typeof setTimeout>>();
    const { data: { subscription } } = authClient.auth.onAuthStateChange((_event, session) => {
      // Never call a second auth method while Supabase holds its callback lock.
      const task = setTimeout(() => { pending.delete(task); void verify(session); }, 0);
      pending.add(task);
    });
    void retry();
    const onActivity = (active: boolean) => {
      if (active) { void authClient.auth.startAutoRefresh(); void retry(); }
      else void authClient.auth.stopAutoRefresh();
    };
    const appState = Platform.OS === "web" ? null : AppState.addEventListener("change", (value) => onActivity(value === "active"));
    if (Platform.OS !== "web" && AppState.currentState === "active") void authClient.auth.startAutoRefresh();
    return () => {
      mounted.current = false;
      revision.current++;
      subscription.unsubscribe();
      pending.forEach(clearTimeout);
      appState?.remove();
      if (Platform.OS !== "web") void authClient.auth.stopAutoRefresh();
      clearPrivate();
    };
  }, [verify, retry, clearPrivate]);

  const signOut = useCallback(async () => {
    // Local scope logs out this phone, not the customer's other devices or website.
    const { error } = await authClient.auth.signOut({ scope: "local" });
    if (error) throw error;
    await verify(null);
  }, [verify]);

  const value = useMemo<AuthContextValue>(() => ({ ...state, retry, signOut }), [state, retry, signOut]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useAuth(): AuthContextValue {
  const value = useContext(Context);
  if (!value) throw new Error("AuthProvider missing");
  return value;
}
