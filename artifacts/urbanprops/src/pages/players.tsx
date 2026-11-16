import { LEAGUES } from "@/lib/leagues";
import { useState } from "react";
import { trackEvent } from "@/lib/analytics";
import { useListPlayers, useListPlayerTeams } from "@workspace/api-client-react";
import { Link } from "wouter";
import { Users, Search, ChevronUp, ChevronDown, ChevronsUpDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

type SortKey = "name" | "team" | "avgPoints" | "avgRebounds" | "avgAssists" | "avgPassingYards" | "avgRushingYards" | "avgReceivingYards";
type SortDir = "asc" | "desc";

const SPORT_COLORS: Record<string, string> = {
  NBA: "bg-orange-500/10 text-orange-400 border-orange-500/30",
  WNBA: "bg-purple-500/10 text-purple-400 border-purple-500/30",
  NFL: "bg-green-500/10 text-green-400 border-green-500/30",
  MLB: "bg-blue-500/10 text-blue-400 border-blue-500/30",
};

function SortIcon({ col, active, dir }: { col: string; active: string; dir: SortDir }) {
  if (col !== active) return <ChevronsUpDown className="w-3.5 h-3.5 opacity-30" />;
  return dir === "asc"
    ? <ChevronUp className="w-3.5 h-3.5 text-primary" />
    : <ChevronDown className="w-3.5 h-3.5 text-primary" />;
}

function statLabel(sport: string) {
  if (sport === "NFL") return ["Pass Yds", "Rush Yds", "Rec Yds"];
  if (sport === "MLB") return ["Hits", "K's", "—"];
  return ["PTS", "REB", "AST"];
}

function statValues(player: any) {
  if (player.sport === "NFL") return [
    player.avgPassingYards ?? player.avgReceivingYards ?? "—",
    player.avgRushingYards ?? "—",
    player.avgReceivingYards && player.avgPassingYards ? player.avgReceivingYards : "—",
  ];
  if (player.sport === "MLB") return [
    player.avgHits ?? "—",
    player.avgStrikeouts ?? "—",
    "—",
  ];
  return [player.avgPoints ?? "—", player.avgRebounds ?? "—", player.avgAssists ?? "—"];
}

export default function Players() {
  const [search, setSearch] = useState("");
  const [sport, setSport] = useState<string>("ALL");
  const [team, setTeam] = useState<string>("ALL");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [sortBy, setSortBy] = useState<"name" | "team">("name");

  const { data: teams = [] } = useListPlayerTeams(
    sport === "ALL" ? undefined : { sport },
  );

  const { data: players, isLoading } = useListPlayers({
    sport: sport === "ALL" ? undefined : sport,
    team: team === "ALL" ? undefined : team,
    search: search || undefined,
    limit: 1000,
    offset: 0,
  });

  function handleSportChange(value: string) {
    if (value !== sport) trackEvent("players_filter_changed", { filter: "sport", sport: value });
    setSport(value);
    setTeam("ALL");
  }

  function toggleSort(key: SortKey) {
    if (key === "name" || key === "team") setSortBy(key);
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  const sorted = [...(players ?? [])].sort((a, b) => {
    const av = (a as any)[sortKey] ?? "";
    const bv = (b as any)[sortKey] ?? "";
    const cmp = typeof av === "number" && typeof bv === "number"
      ? av - bv
      : String(av).localeCompare(String(bv));
    return sortDir === "asc" ? cmp : -cmp;
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white mb-2">Players</h1>
        <p className="text-muted-foreground">Browse and filter players across all leagues.</p>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search players or teams…"
            className="pl-9 bg-card border-border"
          />
        </div>
        <Select value={sport} onValueChange={handleSportChange}>
          <SelectTrigger className="w-40 bg-card border-border">
            <SelectValue placeholder="Sport" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Sports</SelectItem>
            {LEAGUES.map(l => <SelectItem key={l.code} value={l.code}>{l.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select
          value={team}
          onValueChange={(value) => {
            if (value !== team) trackEvent("players_filter_changed", { filter: "team", sport, has_team_filter: value !== "ALL" });
            setTeam(value);
          }}
          disabled={teams.length === 0}
        >
          <SelectTrigger className="w-48 bg-card border-border">
            <SelectValue placeholder="All Teams" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Teams</SelectItem>
            {teams.map((t) => (
              <SelectItem key={t} value={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center gap-2">
        <label htmlFor="players-sort" className="text-sm text-muted-foreground">Sort players by</label>
        <Select value={sortBy} onValueChange={value => {
          const key = value as "name" | "team";
          setSortBy(key);
          setSortKey(key);
          setSortDir("asc");
        }}>
          <SelectTrigger id="players-sort" className="w-44 bg-card border-border">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="name">Player name</SelectItem>
            <SelectItem value="team">Team</SelectItem>
          </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground">Click the Team column to reverse the team order.</span>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/30">
                {[
                  { key: "name" as SortKey, label: "Player" },
                  { key: "team" as SortKey, label: "Team" },
                ].map(({ key, label }) => (
                  <th
                    key={key}
                    onClick={() => toggleSort(key)}
                    className="text-left px-4 py-3 font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none"
                  >
                    <span className="flex items-center gap-1.5">
                      {label} <SortIcon col={key} active={sortKey} dir={sortDir} />
                    </span>
                  </th>
                ))}
                <th className="text-left px-4 py-3 font-medium text-muted-foreground">Sport</th>
                <th className="text-left px-4 py-3 font-medium text-muted-foreground">Pos</th>
                <th className="text-right px-4 py-3 font-medium text-muted-foreground">Stat 1</th>
                <th className="text-right px-4 py-3 font-medium text-muted-foreground">Stat 2</th>
                <th className="text-right px-4 py-3 font-medium text-muted-foreground">Stat 3</th>
              </tr>
            </thead>
            <tbody>
              {isLoading &&
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i} className="border-b border-border/50">
                    {Array.from({ length: 7 }).map((_, j) => (
                      <td key={j} className="px-4 py-3">
                        <Skeleton className="h-4 w-full" />
                      </td>
                    ))}
                  </tr>
                ))}
              {!isLoading && sorted.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-muted-foreground">
                    <Users className="w-8 h-8 mx-auto mb-3 opacity-30" />
                    No players found.
                  </td>
                </tr>
              )}
              {sorted.map((player) => {
                const stats = statValues(player);
                const labels = statLabel(player.sport);
                return (
                  <tr
                    key={player.id}
                    className="border-b border-border/50 hover:bg-muted/20 transition-colors group"
                  >
                    <td className="px-4 py-3">
                      <Link href={`/players/${player.id}`} onClick={() => trackEvent("player_profile_opened", { sport: player.sport, source: "players" })} className="font-medium text-white group-hover:text-primary transition-colors">
                        #{player.jerseyNumber && <span className="text-muted-foreground text-xs mr-1">{player.jerseyNumber}</span>}
                        {player.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{player.team}</td>
                    <td className="px-4 py-3">
                      <Badge className={`border text-xs ${SPORT_COLORS[player.sport] ?? ""}`}>
                        {player.sport}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{player.position}</td>
                    {stats.map((s, i) => (
                      <td key={i} className="px-4 py-3 text-right font-mono text-xs">
                        <span className="text-muted-foreground text-[10px] mr-1">{labels[i]}</span>
                        <span className="text-foreground">{s}</span>
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!isLoading && sorted.length > 0 && (
          <div className="px-4 py-3 border-t border-border/50 text-xs text-muted-foreground">
            {sorted.length} players
          </div>
        )}
      </div>
    </div>
  );
}
