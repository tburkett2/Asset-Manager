import { Link } from "wouter";
import { Lock, Crown, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Tier } from "@/hooks/useMyRole";

interface TierGateProps {
  required: "premium" | "admin";
  currentTier: Tier;
  children: React.ReactNode;
}

export function TierGate({ required, currentTier, children }: TierGateProps) {
  const hierarchy: Record<Tier, number> = { free: 0, premium: 1, admin: 2 };
  const hasAccess = hierarchy[currentTier] >= hierarchy[required];

  if (hasAccess) return <>{children}</>;

  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-6 text-center px-4">
      <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center">
        {required === "admin" ? (
          <Crown className="w-8 h-8 text-amber-500" />
        ) : (
          <Lock className="w-8 h-8 text-amber-500" />
        )}
      </div>
      <div>
        <h2 className="text-2xl font-bold text-foreground mb-2">
          {required === "admin" ? "Admin Only" : "Premium Feature"}
        </h2>
        <p className="text-muted-foreground max-w-sm">
          {required === "admin"
            ? "This area is restricted to administrators."
            : "Upgrade to Premium to unlock live odds, the AI parlay builder, matchup predictor, and more."}
        </p>
      </div>
      {required === "premium" && (
        <div className="flex flex-col sm:flex-row gap-3">
          <Button asChild className="gap-2 bg-amber-500 hover:bg-amber-400 text-black font-semibold px-6">
            <Link href="/upgrade">
              <Crown className="w-4 h-4" />
              Upgrade — $9.99/mo
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/dashboard">Back to Dashboard</Link>
          </Button>
        </div>
      )}
      {required === "admin" && (
        <Button asChild variant="outline">
          <Link href="/dashboard">Back to Dashboard</Link>
        </Button>
      )}
    </div>
  );
}
