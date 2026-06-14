import { useState } from "react";
import { useGetLeaderboard } from "@workspace/api-client-react";
import { Trophy, Medal, TrendingUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";

const SPORTS = ["NBA", "WNBA", "NFL", "MLB"];

const SPORT_STATS: Record<string, { key: string; label: string }[]> = {
  NBA: [
    { key: "points", label: "Points" },
    { key: "rebounds", label: "Rebounds" },
    { key: "assists", label: "Assists" },
    { key: "steals", label: "Steals" },
    { key: "blocks", label: "Blocks" },
    { key: "three_pointers_made", label: "3-Pointers" },
  ],
  WNBA: [
    { key: "points", label: "Points" },
    { key: "rebounds", label: "Rebounds" },
    { key: "assists", label: "Assists" },
  ],
  NFL: [
    { key: "passing_yards", label: "Pass Yards" },
    { key: "rushing_yards", label: "Rush Yards" },
    { key: "receiving_yards", label: "Rec Yards" },
    { key: "receptions", label: "Receptions" },
  ],
  MLB: [
    { key: "hits", label: "Hits" },
    { key: "home_runs", label: "Home Runs" },
    { key: "rbi", label: "RBI" },
    { key: "strikeouts_as_pitcher", label: "Strikeouts (P)" },
  ],
};

const SPORT_COLORS: Record<string, string> = {
  NBA: "text-orange-400 bg-orange-400/10 border-orange-400/20",
  WNBA: "text-pink-400 bg-pink-400/10 border-pink-400/20",
  NFL: "text-blue-400 bg-blue-400/10 border-blue-400/20",
  MLB: "text-red-400 bg-red-400/10 border-red-400/20",
};

function RankIcon({ rank }: { rank: number }) {
  if (rank === 1) return <Trophy className="w-4 h-4 text-yellow-400" />;
  if (rank === 2) return <Medal className="w-4 h-4 text-slate-400" />;
  if (rank === 3) return <Medal className="w-4 h-4 text-amber-700" />;
  return <span className="text-muted-foreground text-sm w-4 text-center">{rank}</span>;
}

function LeaderboardTable({ sport, statType }: { sport: string; statType: string }) {
  const { data, isLoading } = useGetLeaderboard(sport, statType);

  if (isLoading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-12 bg-muted/30 rounded animate-pulse" />
        ))}
      </div>
    );
  }

  if (!data?.length) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        <TrendingUp className="w-8 h-8 mx-auto mb-2 opacity-40" />
        <p>No data available</p>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      {data.map((entry: any, idx: number) => (
        <div
          key={`${entry.playerId}-${idx}`}
          className={`flex items-center gap-3 px-4 py-3 rounded-lg transition-colors
            ${idx < 3 ? "bg-primary/5 border border-primary/10" : "hover:bg-muted/40"}`}
        >
          <div className="w-6 flex justify-center">
            <RankIcon rank={idx + 1} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-medium text-foreground text-sm truncate">{entry.playerName}</p>
            <p className="text-xs text-muted-foreground">{entry.team}</p>
          </div>
          <div className="text-right">
            <p className="font-bold text-foreground tabular-nums">{Number(entry.value).toFixed(1)}</p>
            <p className="text-xs text-muted-foreground">{entry.gamesPlayed}G avg</p>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Leaderboards() {
  const [sport, setSport] = useState("NBA");
  const stats = SPORT_STATS[sport] ?? [];
  const [statType, setStatType] = useState(stats[0]?.key ?? "points");

  const handleSportChange = (s: string) => {
    setSport(s);
    setStatType(SPORT_STATS[s]?.[0]?.key ?? "points");
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-foreground flex items-center gap-3">
          <Trophy className="w-8 h-8 text-yellow-400" />
          Leaderboards
        </h1>
        <p className="text-muted-foreground mt-1">Top performers by stat — averages over last 10 games</p>
      </div>

      {/* Sport Tabs */}
      <div className="flex gap-2 flex-wrap">
        {SPORTS.map((s) => (
          <button
            key={s}
            onClick={() => handleSportChange(s)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors border ${
              sport === s
                ? SPORT_COLORS[s]
                : "border-border text-muted-foreground hover:bg-muted"
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      {/* Stat Tabs */}
      <div className="flex gap-2 flex-wrap">
        {stats.map((s) => (
          <button
            key={s.key}
            onClick={() => setStatType(s.key)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              statType === s.key
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:bg-muted/80"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* Table */}
      <div className="bg-card border border-border rounded-xl p-4">
        <div className="flex items-center gap-2 mb-4">
          <Badge variant="outline" className={SPORT_COLORS[sport]}>{sport}</Badge>
          <span className="text-sm text-muted-foreground">·</span>
          <span className="text-sm font-medium text-foreground">
            {stats.find((s) => s.key === statType)?.label ?? statType}
          </span>
        </div>
        <LeaderboardTable sport={sport} statType={statType} />
      </div>
    </div>
  );
}
