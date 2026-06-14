import { useGetMyRole } from "@workspace/api-client-react";
import { useUser } from "@clerk/react";

export type Tier = "free" | "premium" | "admin";

export function useMyRole() {
  const { isSignedIn } = useUser();
  const { data, isLoading } = useGetMyRole({ query: { enabled: !!isSignedIn, queryKey: ["/api/me/role"] } });

  const tier = (data?.tier as Tier) ?? "free";

  return {
    tier,
    isAdmin: tier === "admin",
    isPremium: tier === "premium" || tier === "admin",
    isFree: tier === "free",
    isLoading,
  };
}
