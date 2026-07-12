import { useState } from "react";
import { useListOdds } from "@workspace/api-client-react";
import { useMyRole } from "@/hooks/useMyRole";
import { TierGate } from "@/components/tier-gate";
import { TrendingUp, RefreshCw, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { PlayerPropModal } from "@/components/player-prop-modal";

const SPORTS = ["All", "NBA", "WNBA", "NFL", "MLB"];

const BOOKMAKERS = [
  { key: "all",        label: "All Books" },
  { key: "fanduel",    label: "FanDuel" },
  { key: "draftkings", label: "DraftKings" },
  { key: "betmgm",     label: "BetMGM" },
  { key: "betrivers",  label: "BetRivers" },
];

function americanToImplied(price: number): number {
  return price > 0 ? 100 / (price + 100) : -price / (-price + 100);
}

function fdNoVigOverProb(fdOver: number | null | undefined, fdUnder: number | null | undefined): number | null {
  if (fdOver == null || fdUnder == null) return null;
  const io = americanToImplied(fdOver);
  const iu = americanToImplied(fdUnder);
  const total = io + iu;
  return total === 0 ? null : io / total;
}

function probToAmerican(p: number): string {
  if (p >= 1) return "-∞";
  if (p <= 0) return "+∞";
  const odds = p >= 0.5 ? -Math.round((p / (1 - p)) * 100) : Math.round(((1 - p) / p) * 100);
  return odds > 0 ? `+${odds}` : `${odds}`;
}

interface SelectedEntry {
  playerName: string;
  sport: string;
  statType: string;
  lineNumber: number;
  bookmaker?: string | null;
  overPrice?: number | null;
  underPrice?: number | null;
}

export default function OddsPage() {
  const { tier, isLoading: roleLoading } = useMyRole();
  const [sport, setSport] = useState("All");
  const [bookmaker, setBookmaker] = useState("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<SelectedEntry | null>(null);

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
            Refreshed every 12 hours · True odds &amp; EV based on FanDuel lines · Click any row to see player stats
          </p>
        </div>

        {/* Filters */}
        <div className="space-y-3">
          <div className="flex gap-2 flex-wrap">
            {SPORTS.map((s) => (
              <button key={s} onClick={() => setSport(s)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${sport === s ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-muted/80"}`}>
                {s}
              </button>
            ))}
          </div>
          <div className="flex gap-2 flex-wrap items-center">
            <span className="text-xs text-muted-foreground">Book:</span>
            {BOOKMAKERS.map((b) => (
              <button key={b.key} onClick={() => setBookmaker(b.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${bookmaker === b.key ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-muted/80"}`}>
                {b.label}
              </button>
            ))}
          </div>
          <Input placeholder="Search player or team..." value={search}
            onChange={(e) => setSearch(e.target.value)} className="w-64" />
        </div>

        {isLoading ? (
          <div className="grid gap-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-14 bg-muted/30 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-20 text-muted-foreground">
            <RefreshCw className="w-10 h-10 mx-auto mb-3 opacity-30" />
            <p className="text-lg font-medium">No odds data available</p>
            <p className="text-sm mt-1">Live odds refresh every 12 hours from The Odds API</p>
          </div>
        ) : (
          <>
            {/* Column headers */}
            <div className="grid grid-cols-[1fr_auto_auto_auto_auto_auto_auto] gap-x-6 px-4 text-[10px] uppercase tracking-wider text-muted-foreground font-medium">
              <span>Player / Line</span>
              <span className="text-right">Over</span>
              <span className="text-right">Under</span>
              <span className="text-right">True Over</span>
              <span className="text-right">Model</span>
              <span className="text-right">Pick</span>
              <span className="text-right">Book</span>
            </div>

            <div className="grid gap-2">
              {filtered.map((entry, i) => {
                const fdNoVig = fdNoVigOverProb(entry.fdOverPrice, entry.fdUnderPrice);
                const modelP = entry.modelOverProb != null ? entry.modelOverProb / 100 : null;
                const ev = modelP != null && fdNoVig != null ? modelP - fdNoVig : null;
                const hasEV = ev != null && Math.abs(ev) >= 0.02;

                const signalP = modelP ?? fdNoVig;
                const pick: "over" | "under" | null =
                  signalP != null && signalP > 0.55 ? "over"
                  : signalP != null && signalP < 0.45 ? "under"
                  : null;

                return (
                  <div
                    key={`${entry.id ?? i}`}
                    onClick={() => entry.playerName && entry.statType && entry.lineNumber != null && setSelected({
                      playerName: entry.playerName,
                      sport: entry.sport ?? "",
                      statType: entry.statType,
                      lineNumber: entry.lineNumber,
                      bookmaker: entry.bookmaker,
                      overPrice: entry.overPrice,
                      underPrice: entry.underPrice,
                    })}
                    className="grid grid-cols-[1fr_auto_auto_auto_auto_auto_auto] gap-x-6 items-center bg-card border border-border rounded-xl px-4 py-3 cursor-pointer hover:border-primary/40 hover:bg-card/80 transition-colors"
                  >
                    {/* Player / stat / game */}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm text-foreground">{entry.playerName}</span>
                        <Badge variant="outline" className="text-[10px]">{entry.sport}</Badge>
                        {hasEV && (
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${ev! > 0 ? "bg-emerald-500/20 text-emerald-400" : "bg-rose-500/20 text-rose-400"}`}>
                            {ev! > 0 ? "+EV" : "-EV"}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        <span className="capitalize">{entry.statType?.replace(/_/g, " ")}</span>
                        {" · "}<span className="text-foreground font-medium">{entry.lineNumber}</span>
                        {" · "}<span className="opacity-60">{entry.awayTeam} @ {entry.homeTeam}</span>
                      </p>
                    </div>

                    {/* Over */}
                    <div className="text-right tabular-nums">
                      {entry.overPrice != null ? (
                        <span className={`text-sm font-bold ${entry.overPrice > 0 ? "text-emerald-400" : "text-rose-400"}`}>
                          {entry.overPrice > 0 ? `+${entry.overPrice}` : entry.overPrice}
                        </span>
                      ) : <span className="text-muted-foreground text-xs">—</span>}
                    </div>

                    {/* Under */}
                    <div className="text-right tabular-nums">
                      {entry.underPrice != null ? (
                        <span className={`text-sm font-bold ${entry.underPrice > 0 ? "text-emerald-400" : "text-rose-400"}`}>
                          {entry.underPrice > 0 ? `+${entry.underPrice}` : entry.underPrice}
                        </span>
                      ) : <span className="text-muted-foreground text-xs">—</span>}
                    </div>

                    {/* True Over (FanDuel no-vig) */}
                    <div className="text-right">
                      {fdNoVig != null ? (
                        <span className="text-sm font-bold text-sky-400 tabular-nums">
                          {probToAmerican(fdNoVig)}
                          <span className="block text-[10px] font-normal text-muted-foreground">
                            {(fdNoVig * 100).toFixed(1)}%
                          </span>
                        </span>
                      ) : <span className="text-muted-foreground text-xs">—</span>}
                    </div>

                    {/* Model % */}
                    <div className="text-right">
                      {entry.modelOverProb != null ? (
                        <span className="text-sm font-bold text-violet-400 tabular-nums">
                          {entry.modelOverProb.toFixed(1)}%
                        </span>
                      ) : <span className="text-muted-foreground text-xs">—</span>}
                    </div>

                    {/* Pick suggestion */}
                    <div className="text-right">
                      {pick === "over" ? (
                        <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-400 uppercase tracking-wide">
                          Over ↑
                        </span>
                      ) : pick === "under" ? (
                        <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-400 uppercase tracking-wide">
                          Under ↓
                        </span>
                      ) : (
                        <span className="text-muted-foreground text-xs">—</span>
                      )}
                    </div>

                    {/* Bookmaker */}
                    <div className="text-right">
                      <span className="text-xs font-mono text-muted-foreground uppercase">
                        {entry.bookmaker ?? "—"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Player prop detail modal */}
      {selected && (
        <PlayerPropModal
          open={!!selected}
          onClose={() => setSelected(null)}
          playerName={selected.playerName}
          sport={selected.sport}
          statType={selected.statType}
          lineNumber={selected.lineNumber}
          bookmaker={selected.bookmaker}
          overPrice={selected.overPrice}
          underPrice={selected.underPrice}
        />
      )}
    </TierGate>
  );
}
