import { useState } from "react";
import { Trophy } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PlayerLeaderboardTable, TeamRatingsTable } from "./leaderboard-tables";

const SPORTS = ["NBA", "WNBA", "NFL", "MLB"];

const BASKETBALL_STATS = [
  { key: "points",    label: "Points" },
  { key: "rebounds",  label: "Rebounds" },
  { key: "assists",   label: "Assists" },
  { key: "steals",    label: "Steals" },
  { key: "blocks",    label: "Blocks" },
  { key: "threes",    label: "3-Pointers" },
  { key: "turnovers", label: "Turnovers" },
  { key: "pie",       label: "PIE" },
];

const SPORT_STATS: Record<string, { key: string; label: string }[]> = {
  NBA:  BASKETBALL_STATS,
  WNBA: BASKETBALL_STATS,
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

export default function Leaderboards() {
  const [sport, setSport] = useState("NBA");
  const stats = SPORT_STATS[sport] ?? [];
  const [statType, setStatType] = useState(stats[0]?.key ?? "points");
  const [view, setView] = useState<"players" | "teams">("players");

  const handleSportChange = (s: string) => {
    setSport(s);
    setStatType(SPORT_STATS[s]?.[0]?.key ?? "points");
    if (!["NBA", "WNBA"].includes(s)) setView("players");
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-foreground flex items-center gap-3">
          <Trophy className="w-8 h-8 text-yellow-400" />
          Leaderboards
        </h1>
        <p className="text-muted-foreground mt-1">Player stat leaders and basketball team efficiency ratings</p>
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

      {["NBA", "WNBA"].includes(sport) && (
        <div className="flex gap-2 border-b border-border">
          {([
            ["players", "Player Stats"],
            ["teams", "Team Ratings"],
          ] as const).map(([key, label]) => (
            <button key={key} onClick={() => setView(key)}
              className={`border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
                view === key ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
              }`}>
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Stat Tabs */}
      {view === "players" && (
        <div className="flex gap-2 flex-wrap">
          {stats.map((s) => (
            <button key={s.key} onClick={() => setStatType(s.key)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                statType === s.key ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-muted/80"
              }`}>
              {s.label}
            </button>
          ))}
        </div>
      )}

      {/* Table */}
      <div className="bg-card border border-border rounded-xl p-4">
        <div className="flex items-center gap-2 mb-4">
          <Badge variant="outline" className={SPORT_COLORS[sport]}>{sport}</Badge>
          <span className="text-sm text-muted-foreground">·</span>
          <span className="text-sm font-medium text-foreground">
            {view === "teams" ? "Current-season efficiency" : stats.find((s) => s.key === statType)?.label ?? statType}
          </span>
        </div>
        {view === "teams"
          ? <TeamRatingsTable sport={sport as "NBA" | "WNBA"} />
          : <PlayerLeaderboardTable
              key={`${sport}:${statType}`}
              sport={sport}
              statType={statType}
              statLabel={stats.find((s) => s.key === statType)?.label ?? statType}
            />}
      </div>
    </div>
  );
}
