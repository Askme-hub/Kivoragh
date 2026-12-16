import { useQuery } from "@tanstack/react-query";
import { BACKEND_PUBLIC_KEY, BACKEND_URL } from "@/lib/config";
import { authClient } from "./client";
export interface Profile {
  display_name: string | null;
  email: string | null;
  avatar_url: string | null;
  phone: string | null;
  phone_verified_at: string | null;
}
export function useAccountProfile(userId: string | undefined) {
  return useQuery<Profile | null>({
    queryKey: ["private", "profile", userId],
    enabled: !!userId,
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      if (!userId) return null;
      const { data, error } = await authClient.getSession();
      // The provider has verified the user via Auth; a session from any other identity must never be used.
      if (error || !data.session || data.session.user.id !== userId) throw new Error("Account session unavailable");
      const controller = new AbortController();
      const abort = () => controller.abort();
      if (signal.aborted) abort();
      signal.addEventListener("abort", abort);
      const timeout = setTimeout(abort, 20_000);
      try {
        const query = "select=display_name,email,avatar_url,phone,phone_verified_at&id=eq." + encodeURIComponent(userId) + "&limit=1";
        const response = await fetch(BACKEND_URL + "/rest/v1/profiles?" + query, {
          headers: { apikey: BACKEND_PUBLIC_KEY, Authorization: `Bearer ${data.session.access_token}`, Accept: "application/json" },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Profile unavailable");
        const rows = await response.json() as Profile[];
        if (!Array.isArray(rows) || rows.length > 1) throw new Error("Invalid profile response");
        return rows[0] ?? null;
      } finally {
        clearTimeout(timeout);
        signal.removeEventListener("abort", abort);
      }
    },
  });
}
