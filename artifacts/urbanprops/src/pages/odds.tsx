import { useState } from "react";
import { useListOdds } from "@workspace/api-client-react";
import { useMyRole } from "@/hooks/useMyRole";
import { TierGate } from "@/components/tier-gate";
import { TrendingUp, RefreshCw, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";

const SPORTS = ["All", "NBA", "WNBA", "NFL", "MLB"];

const BOOKMAKERS = [
  { key: "all",        label: "All Books" },
  { key: "fanduel",    label: "FanDuel" },
  { key: "draftkings", label: "DraftKings" },
  { key: "betmgm",     label: "BetMGM" },
  { key: "betrivers",  label: "BetRivers" },
];

// American odds → implied probability (0–1, includes vig)
function americanToImplied(price: number): number {
  return price > 0 ? 100 / (price + 100) : -price / (-price + 100);
}

// Remove vig using FanDuel's over/under prices → true over probability (0–1)
function fdNoVigOverProb(fdOver: number | null | undefined, fdUnder: number | null | undefined): number | null {
  if (fdOver == null || fdUnder == null) return null;
  const io = americanToImplied(fdOver);
  const iu = americanToImplied(fdUnder);
  const total = io + iu;
  if (total === 0) return null;
  return io / total;
}

// True probability → American odds string
function probToAmerican(p: number): string {
  if (p >= 1) return "-∞";
  if (p <= 0) return "+∞";
  const odds = p >= 0.5 ? -Math.round((p / (1 - p)) * 100) : Math.round(((1 - p) / p) * 100);
  return odds > 0 ? `+${odds}` : `${odds}`;
}

function OddsChip({ price }: { price: number | null | undefined }) {
  if (price == null) return <span className="text-muted-foreground text-xs">—</span>;
  const isPos = price > 0;
  return (
    <span className={`font-bold tabular-nums text-sm ${isPos ? "text-emerald-400" : "text-rose-400"}`}>
      {isPos ? `+${price}` : price}
    </span>
  );
}

// EV = model probability vs FanDuel no-vig probability
// Positive → our model thinks this is more likely than FD's fair line → +EV
function EVBadge({
  modelOverProb,
  fdNoVig,
}: {
  modelOverProb: number | null | undefined;
  fdNoVig: number | null;
}) {
  if (modelOverProb == null || fdNoVig == null) return null;
  const ev = modelOverProb / 100 - fdNoVig;
  if (Math.abs(ev) < 0.02) return null; // too close to call
  const positive = ev > 0;
  return (
    <span
      className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
        positive ? "bg-emerald-500/20 text-emerald-400" : "bg-rose-500/20 text-rose-400"
      }`}
    >
      {positive ? `+EV` : `-EV`}
    </span>
  );
}

export default function OddsPage() {
  const { tier, isLoading: roleLoading } = useMyRole();
  const [sport, setSport] = useState("All");
  const [bookmaker, setBookmaker] = useState("all");
  const [search, setSearch] = useState("");

  const { data: odds = [], isLoading } = useListOdds(
    {
      sport: sport === "All" ? undefined : sport,
      bookmaker: bookmaker === "all" ? undefined : bookmaker,
      limit: 200,
    },
    { query: { enabled: tier !== "free", queryKey: ["/api/odds", sport, bookmaker] } }
  );

  const filtered = odds.filter((o) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      o.playerName?.toLowerCase().includes(q) ||
      o.homeTeam?.toLowerCase().includes(q) ||
      o.awayTeam?.toLowerCase().includes(q)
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
            Refreshed every 2 hours · True odds &amp; EV based on FanDuel lines
          </p>
        </div>

        {/* Filters */}
        <div className="space-y-3">
          <div className="flex gap-2 flex-wrap">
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

          <div className="flex gap-2 flex-wrap items-center">
            <span className="text-xs text-muted-foreground">Book:</span>
            {BOOKMAKERS.map((b) => (
              <button
                key={b.key}
                onClick={() => setBookmaker(b.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  bookmaker === b.key
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:bg-muted/80"
                }`}
              >
                {b.label}
              </button>
            ))}
          </div>

          <Input
            placeholder="Search player or team..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-64"
          />
        </div>

        {/* Legend */}
        <div className="flex gap-4 text-xs text-muted-foreground flex-wrap">
          <span><span className="text-sky-400 font-semibold">True Odds</span> — FanDuel no-vig fair line</span>
          <span><span className="text-violet-400 font-semibold">Model %</span> — our probability engine</span>
          <span>
            <span className="bg-emerald-500/20 text-emerald-400 font-bold px-1 rounded">+EV</span>{" "}
            model thinks Over is underpriced vs FanDuel fair value
          </span>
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
            {filtered.map((entry, i) => {
              // True odds always derived from FanDuel's prices
              const fdNoVig = fdNoVigOverProb(entry.fdOverPrice, entry.fdUnderPrice);
              return (
                <div
                  key={`${entry.id ?? i}`}
                  className="bg-card border border-border rounded-xl p-4 flex items-center gap-4"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <p className="font-semibold text-foreground">{entry.playerName}</p>
                      <Badge variant="outline" className="text-xs">{entry.sport}</Badge>
                      <EVBadge modelOverProb={entry.modelOverProb} fdNoVig={fdNoVig} />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {entry.awayTeam} @ {entry.homeTeam}
                      {entry.commenceTime
                        ? ` · ${new Date(entry.commenceTime).toLocaleDateString()}`
                        : ""}
                    </p>
                    <p className="text-xs text-muted-foreground capitalize mt-0.5">
                      {entry.statType?.replace(/_/g, " ")} — Line:{" "}
                      <span className="text-foreground font-medium">{entry.lineNumber}</span>
                    </p>
                  </div>

                  <div className="flex gap-5 items-start flex-wrap justify-end">
                    {/* Book's actual odds */}
                    <div className="flex gap-4">
                      <div className="text-center">
                        <p className="text-xs text-muted-foreground mb-1">Over</p>
                        <OddsChip price={entry.overPrice} />
                      </div>
                      <div className="text-center">
                        <p className="text-xs text-muted-foreground mb-1">Under</p>
                        <OddsChip price={entry.underPrice} />
                      </div>
                    </div>

                    {/* FanDuel true (no-vig) odds */}
                    {fdNoVig != null && (
                      <div className="text-center border-l border-border pl-5">
                        <p className="text-xs text-muted-foreground mb-1">True Over</p>
                        <span className="font-bold tabular-nums text-sm text-sky-400">
                          {probToAmerican(fdNoVig)}
                        </span>
                        <p className="text-[10px] text-muted-foreground mt-0.5">
                          {(fdNoVig * 100).toFixed(1)}%
                        </p>
                      </div>
                    )}

                    {/* Model probability */}
                    {entry.modelOverProb != null && (
                      <div className="text-center border-l border-border pl-5">
                        <p className="text-xs text-muted-foreground mb-1">Model</p>
                        <span className="font-bold tabular-nums text-sm text-violet-400">
                          {entry.modelOverProb.toFixed(1)}%
                        </span>
                      </div>
                    )}

                    {/* Bookmaker label */}
                    <div className="text-center">
                      <p className="text-xs text-muted-foreground mb-1">Book</p>
                      <span className="text-xs font-mono text-foreground uppercase">
                        {entry.bookmaker ?? "—"}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </TierGate>
  );
}
