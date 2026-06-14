import { useState } from "react";
import { useListOdds } from "@workspace/api-client-react";
import { useMyRole } from "@/hooks/useMyRole";
import { TierGate } from "@/components/tier-gate";
import { TrendingUp, TrendingDown, RefreshCw, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";

const SPORTS = ["All", "NBA", "WNBA", "NFL", "MLB"];

const BOOKMAKER_LOGOS: Record<string, string> = {
  draftkings: "DK",
  fanduel: "FD",
  betmgm: "MGM",
};

function OddsChip({ price }: { price: number | null | undefined }) {
  if (price == null) return <span className="text-muted-foreground text-xs">—</span>;
  const isPos = price > 0;
  return (
    <span className={`font-bold tabular-nums text-sm ${isPos ? "text-emerald-400" : "text-rose-400"}`}>
      {isPos ? `+${price}` : price}
    </span>
  );
}

export default function OddsPage() {
  const { tier, isLoading: roleLoading } = useMyRole();
  const [sport, setSport] = useState("All");
  const [search, setSearch] = useState("");

  const { data: odds = [], isLoading } = useListOdds(
    {
      sport: sport === "All" ? undefined : sport,
      limit: 100,
    },
    { query: { enabled: tier !== "free", queryKey: ["/api/odds", sport] } }
  );

  const filtered = odds.filter((o) => {
    if (!search) return true;
    return (
      o.playerName?.toLowerCase().includes(search.toLowerCase()) ||
      o.homeTeam?.toLowerCase().includes(search.toLowerCase()) ||
      o.awayTeam?.toLowerCase().includes(search.toLowerCase())
    );
  });

  if (roleLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <TierGate required="premium" currentTier={tier}>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold text-foreground flex items-center gap-3">
            <TrendingUp className="w-8 h-8 text-primary" />
            Live Odds
          </h1>
          <p className="text-muted-foreground mt-1 flex items-center gap-2">
            <Clock className="w-4 h-4" />
            Refreshed every 2 hours from major sportsbooks
          </p>
        </div>

        {/* Filters */}
        <div className="flex gap-3 flex-wrap items-center">
          <div className="flex gap-2">
            {SPORTS.map((s) => (
              <button
                key={s}
                onClick={() => setSport(s)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  sport === s
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:bg-muted/80"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
          <Input
            placeholder="Search player or team..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-56"
          />
        </div>

        {isLoading ? (
          <div className="grid gap-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-20 bg-muted/30 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-20 text-muted-foreground">
            <RefreshCw className="w-10 h-10 mx-auto mb-3 opacity-30" />
            <p className="text-lg font-medium">No odds data available</p>
            <p className="text-sm mt-1">Live odds refresh every 2 hours from The Odds API</p>
          </div>
        ) : (
          <div className="grid gap-3">
            {filtered.map((entry: any, i) => (
              <div key={`${entry.id ?? i}`} className="bg-card border border-border rounded-xl p-4 flex items-center gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <p className="font-semibold text-foreground">{entry.playerName}</p>
                    <Badge variant="outline" className="text-xs">{entry.sport}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {entry.awayTeam} @ {entry.homeTeam}
                    {entry.commenceTime ? ` · ${new Date(entry.commenceTime).toLocaleDateString()}` : ""}
                  </p>
                  <p className="text-xs text-muted-foreground capitalize mt-0.5">
                    {entry.statType?.replace(/_/g, " ")} — Line: <span className="text-foreground font-medium">{entry.lineNumber}</span>
                  </p>
                </div>
                <div className="flex gap-6">
                  <div className="text-center">
                    <p className="text-xs text-muted-foreground mb-1">Over</p>
                    <OddsChip price={entry.overPrice} />
                  </div>
                  <div className="text-center">
                    <p className="text-xs text-muted-foreground mb-1">Under</p>
                    <OddsChip price={entry.underPrice} />
                  </div>
                  <div className="text-center">
                    <p className="text-xs text-muted-foreground mb-1">Book</p>
                    <span className="text-xs font-mono text-foreground uppercase">
                      {BOOKMAKER_LOGOS[entry.bookmaker ?? ""] ?? entry.bookmaker ?? "—"}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </TierGate>
  );
}
