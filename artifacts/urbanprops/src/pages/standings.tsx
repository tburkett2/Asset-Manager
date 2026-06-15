import { useState } from "react";
import { useGetStandings } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "wouter";
import { Trophy, TrendingUp, TrendingDown, Minus } from "lucide-react";

const SPORTS = ["NBA", "NFL", "MLB", "WNBA"] as const;
type Sport = typeof SPORTS[number];

const SPORT_COLORS: Record<Sport, string> = {
  NBA: "text-orange-400",
  NFL: "text-emerald-400",
  MLB: "text-blue-400",
  WNBA: "text-pink-400",
};

function StreakBadge({ streak }: { streak: string }) {
  const isWin = streak.startsWith("W");
  const isLoss = streak.startsWith("L");
  if (isWin) return (
    <span className="flex items-center gap-1 text-emerald-400 font-medium text-xs">
      <TrendingUp className="w-3 h-3" />{streak}
    </span>
  );
  if (isLoss) return (
    <span className="flex items-center gap-1 text-red-400 font-medium text-xs">
      <TrendingDown className="w-3 h-3" />{streak}
    </span>
  );
  return (
    <span className="flex items-center gap-1 text-muted-foreground text-xs">
      <Minus className="w-3 h-3" />{streak}
    </span>
  );
}

function StandingsTable({ sport }: { sport: Sport }) {
  const { data, isLoading } = useGetStandings(sport);

  if (isLoading) return (
    <div className="space-y-2 p-1">
      {[...Array(8)].map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
    </div>
  );

  if (!data || data.length === 0) return (
    <div className="py-12 text-center text-muted-foreground text-sm">
      <Trophy className="w-8 h-8 mx-auto mb-2 opacity-30" />
      No standings data yet — games need to be completed with scores recorded.
    </div>
  );

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border">
            <th className="text-left px-4 py-3 text-muted-foreground font-medium text-xs uppercase tracking-wider w-6">#</th>
            <th className="text-left px-4 py-3 text-muted-foreground font-medium text-xs uppercase tracking-wider">Team</th>
            <th className="text-right px-3 py-3 text-muted-foreground font-medium text-xs uppercase tracking-wider">W</th>
            <th className="text-right px-3 py-3 text-muted-foreground font-medium text-xs uppercase tracking-wider">L</th>
            <th className="text-right px-3 py-3 text-muted-foreground font-medium text-xs uppercase tracking-wider">PCT</th>
            <th className="text-right px-3 py-3 text-muted-foreground font-medium text-xs uppercase tracking-wider hidden sm:table-cell">GP</th>
            <th className="text-right px-3 py-3 text-muted-foreground font-medium text-xs uppercase tracking-wider hidden md:table-cell">PPG</th>
            <th className="text-right px-3 py-3 text-muted-foreground font-medium text-xs uppercase tracking-wider hidden md:table-cell">PAPG</th>
            <th className="text-right px-4 py-3 text-muted-foreground font-medium text-xs uppercase tracking-wider hidden sm:table-cell">STRK</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/40">
          {data.map((entry, idx) => {
            const isTop = idx === 0;
            return (
              <tr
                key={entry.team}
                className={`hover:bg-muted/20 transition-colors ${isTop ? "bg-primary/5" : ""}`}
              >
                <td className="px-4 py-3 text-muted-foreground text-xs">{idx + 1}</td>
                <td className="px-4 py-3">
                  <Link
                    href={`/teams/${sport}/${entry.team}`}
                    className="font-semibold text-foreground hover:text-primary transition-colors"
                  >
                    {entry.team}
                    {isTop && <span className="ml-2 text-[10px] text-primary opacity-70">↑ Leader</span>}
                  </Link>
                </td>
                <td className="text-right px-3 py-3 font-bold text-emerald-400">{entry.wins}</td>
                <td className="text-right px-3 py-3 text-red-400 font-medium">{entry.losses}</td>
                <td className="text-right px-3 py-3 font-semibold text-foreground tabular-nums">
                  {entry.winPct.toFixed(3).replace(/^0/, "")}
                </td>
                <td className="text-right px-3 py-3 text-muted-foreground hidden sm:table-cell">{entry.gamesPlayed}</td>
                <td className="text-right px-3 py-3 text-muted-foreground hidden md:table-cell tabular-nums">
                  {entry.pointsFor?.toFixed(1)}
                </td>
                <td className="text-right px-3 py-3 text-muted-foreground hidden md:table-cell tabular-nums">
                  {entry.pointsAgainst?.toFixed(1)}
                </td>
                <td className="text-right px-4 py-3 hidden sm:table-cell">
                  {entry.streak ? <StreakBadge streak={entry.streak} /> : <span className="text-muted-foreground text-xs">—</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function Standings() {
  const [sport, setSport] = useState<Sport>("NBA");

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-foreground">Standings</h1>
        <p className="text-muted-foreground text-sm mt-1">League standings derived from completed game results</p>
      </div>

      {/* Sport tabs */}
      <div className="flex gap-2 border-b border-border">
        {SPORTS.map((s) => (
          <button
            key={s}
            onClick={() => setSport(s)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors -mb-px ${
              sport === s
                ? `border-current ${SPORT_COLORS[s]} font-semibold`
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      {/* Table */}
      <div className="border border-border rounded-lg overflow-hidden bg-card">
        <StandingsTable sport={sport} />
      </div>

      <p className="text-xs text-muted-foreground">
        * Standings are computed from completed games with recorded scores. Click a team name to view their roster, schedule, and top performers.
      </p>
    </div>
  );
}
