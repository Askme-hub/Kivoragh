import { useQuery } from "@tanstack/react-query";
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
      const { data, error } = await authClient.from("profiles")
        .select("display_name,email,avatar_url,phone,phone_verified_at").eq("id", userId).abortSignal(signal).maybeSingle();
      if (error) throw error;
      return data as Profile | null;
    },
  });
}
