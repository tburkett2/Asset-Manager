import { useMemo, useState } from "react";
import {
  useGetLeaderboard,
  useGetTeamLeaderboard,
  type LeaderboardEntry,
  type TeamRatingEntry,
} from "@workspace/api-client-react";
import { ArrowDownUp, ChevronDown, ChevronUp, TrendingUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";

type Direction = "asc" | "desc";
type SortHeaderProps = {
  label: string;
  active: boolean;
  direction: Direction;
  onClick: () => void;
};

function SortHeader({ label, active, direction, onClick }: SortHeaderProps) {
  return (
    <th scope="col" aria-sort={active ? direction === "asc" ? "ascending" : "descending" : "none"}
      className="whitespace-nowrap px-3 py-3 text-left text-xs font-semibold text-muted-foreground">
      <button type="button" onClick={onClick} className="inline-flex items-center gap-1.5 hover:text-foreground">
        {label}
        {active ? direction === "asc" ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />
          : <ArrowDownUp className="h-3.5 w-3.5 opacity-45" />}
      </button>
    </th>
  );
}

function compareValues(a: string | number | null | undefined, b: string | number | null | undefined, direction: Direction) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  const numericStrings = (value: string | number) => typeof value === "number" ||
    (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value));
  const compared = numericStrings(a) && numericStrings(b)
    ? Number(a) - Number(b)
    : String(a).localeCompare(String(b));
  return direction === "asc" ? compared : -compared;
}

type PlayerSort = "rank" | "playerName" | "team" | "value" | "gamesPlayed";

export function PlayerLeaderboardTable({ sport, statType, statLabel }: {
  sport: string;
  statType: string;
  statLabel: string;
}) {
  const { data, isLoading, isError } = useGetLeaderboard(sport, statType);
  const [sortBy, setSortBy] = useState<PlayerSort>("value");
  const [direction, setDirection] = useState<Direction>("desc");

  const sorted = useMemo(() => [...(data ?? [])].sort((a, b) => {
    const compared = compareValues(a[sortBy] as string | number | null | undefined, b[sortBy] as string | number | null | undefined, direction);
    return compared || a.playerName.localeCompare(b.playerName);
  }), [data, direction, sortBy]);

  const selectSort = (field: PlayerSort) => {
    if (field === sortBy) {
      setDirection((current) => current === "asc" ? "desc" : "asc");
    } else {
      setSortBy(field);
      setDirection(field === "playerName" || field === "team" ? "asc" : "desc");
    }
  };

  if (isLoading) return <div className="space-y-2">{Array.from({ length: 8 }, (_, i) => <div key={i} className="h-12 rounded bg-muted/30 animate-pulse" />)}</div>;
  if (isError) return <p className="py-10 text-center text-sm text-destructive">Could not load leaderboard data.</p>;
  if (!data?.length) {
    return <div className="py-12 text-center text-muted-foreground"><TrendingUp className="mx-auto mb-2 h-8 w-8 opacity-40" /><p>No data available</p></div>;
  }

  return (
    <div className="max-h-[70vh] overflow-auto rounded-lg border border-border">
      <table className="w-full min-w-[620px] text-sm">
        <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur">
          <tr className="border-b border-border">
            <SortHeader label="Rank" active={sortBy === "rank"} direction={direction} onClick={() => selectSort("rank")} />
            <SortHeader label="Player" active={sortBy === "playerName"} direction={direction} onClick={() => selectSort("playerName")} />
            <SortHeader label="Team" active={sortBy === "team"} direction={direction} onClick={() => selectSort("team")} />
            <SortHeader label={statLabel} active={sortBy === "value"} direction={direction} onClick={() => selectSort("value")} />
            <SortHeader label="Games" active={sortBy === "gamesPlayed"} direction={direction} onClick={() => selectSort("gamesPlayed")} />
          </tr>
        </thead>
        <tbody className="divide-y divide-border/50">
          {sorted.map((entry) => (
            <tr key={entry.playerId} className="hover:bg-muted/20">
              <td className="px-3 py-3 font-mono text-muted-foreground">#{entry.rank}</td>
              <td className="px-3 py-3 font-medium text-foreground">{entry.playerName}</td>
              <td className="px-3 py-3 text-muted-foreground">{entry.team}</td>
              <td className="px-3 py-3 text-right font-bold tabular-nums text-foreground">{Number(entry.value).toFixed(1)}</td>
              <td className="px-3 py-3 text-right tabular-nums text-muted-foreground">{entry.gamesPlayed ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="sticky bottom-0 border-t border-border bg-card px-3 py-2 text-xs text-muted-foreground">
        Showing {sorted.length} players with at least three recorded games. Click a column heading to sort.
      </p>
    </div>
  );
}

type TeamSort = "team" | "offensiveRating" | "offensiveRank" | "defensiveRating" | "defensiveRank" | "gradeScore" | "gamesPlayed";

export function TeamRatingsTable({ sport }: { sport: "NBA" | "WNBA" }) {
  const { data, isLoading, isError } = useGetTeamLeaderboard(sport);
  const [sortBy, setSortBy] = useState<TeamSort>("gradeScore");
  const [direction, setDirection] = useState<Direction>("desc");
  const sorted = useMemo(() => [...(data ?? [])].sort((a, b) => {
    const compared = compareValues(
      a[sortBy] as string | number | null | undefined,
      b[sortBy] as string | number | null | undefined,
      direction,
    );
    return compared || a.team.localeCompare(b.team);
  }), [data, direction, sortBy]);

  const selectSort = (field: TeamSort) => {
    if (field === sortBy) {
      setDirection((current) => current === "asc" ? "desc" : "asc");
    } else {
      setSortBy(field);
      setDirection(field === "team" ? "asc" : "desc");
    }
  };

  if (isLoading) return <div className="space-y-2">{Array.from({ length: 8 }, (_, i) => <div key={i} className="h-12 rounded bg-muted/30 animate-pulse" />)}</div>;
  if (isError) return <p className="py-10 text-center text-sm text-destructive">Could not load team ratings.</p>;
  if (!data?.length) return <p className="py-12 text-center text-sm text-muted-foreground">No team ratings are available for this season.</p>;

  const noRatedTeams = data.every((entry) => entry.offensiveRating === null || entry.defensiveRating === null);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2 text-xs text-muted-foreground">
        <span>{data[0].seasonLabel} season · ratings require 3 complete, verified regular-season box scores per team</span>
        <span title="ORTG is points scored and DRTG is points allowed per 100 estimated possessions. Estimated possessions = FGA + 0.44 × FTA − OREB + turnovers.">How ratings work</span>
      </div>
      {noRatedTeams && (
        <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-4 py-3 text-sm text-amber-200">
          Ratings will appear when this season has complete box scores marked as regular-season games. Unclassified games are not included.
        </div>
      )}
      <div className="max-h-[70vh] overflow-auto rounded-lg border border-border">
        <table className="w-full min-w-[850px] text-sm">
          <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur">
            <tr className="border-b border-border">
              <SortHeader label="Team" active={sortBy === "team"} direction={direction} onClick={() => selectSort("team")} />
              <SortHeader label="ORTG" active={sortBy === "offensiveRating"} direction={direction} onClick={() => selectSort("offensiveRating")} />
              <SortHeader label="ORTG Rank" active={sortBy === "offensiveRank"} direction={direction} onClick={() => selectSort("offensiveRank")} />
              <SortHeader label="DRTG" active={sortBy === "defensiveRating"} direction={direction} onClick={() => selectSort("defensiveRating")} />
              <SortHeader label="DRTG Rank" active={sortBy === "defensiveRank"} direction={direction} onClick={() => selectSort("defensiveRank")} />
              <SortHeader label="Team Grade" active={sortBy === "gradeScore"} direction={direction} onClick={() => selectSort("gradeScore")} />
              <SortHeader label="Games" active={sortBy === "gamesPlayed"} direction={direction} onClick={() => selectSort("gamesPlayed")} />
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {sorted.map((entry: TeamRatingEntry) => (
              <tr key={entry.team} className="hover:bg-muted/20">
                <td className="px-3 py-3 font-medium text-foreground">{entry.team}</td>
                <td className="px-3 py-3 text-right font-mono tabular-nums">{entry.offensiveRating?.toFixed(1) ?? "—"}</td>
                <td className="px-3 py-3 text-right tabular-nums">{entry.offensiveRank == null ? "—" : `#${entry.offensiveRank}`}</td>
                <td className="px-3 py-3 text-right font-mono tabular-nums">{entry.defensiveRating?.toFixed(1) ?? "—"}</td>
                <td className="px-3 py-3 text-right tabular-nums">{entry.defensiveRank == null ? "—" : `#${entry.defensiveRank}`}</td>
                <td className="px-3 py-3 text-right">
                  {entry.grade
                    ? <Badge variant="outline" title={`Combined league-rank score: ${entry.gradeScore}%`}
                        className={entry.grade.startsWith("A") ? "border-emerald-500/40 text-emerald-400"
                          : entry.grade.startsWith("B") ? "border-sky-500/40 text-sky-400"
                            : entry.grade.startsWith("C") ? "border-amber-500/40 text-amber-400"
                              : entry.grade.startsWith("D") ? "border-orange-500/40 text-orange-400"
                                : "border-rose-500/40 text-rose-400"}>{entry.grade}</Badge>
                    : <span className="text-muted-foreground">—</span>}
                </td>
                <td className="px-3 py-3 text-right tabular-nums text-muted-foreground">{entry.gamesPlayed}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
          Estimated possessions = FGA + 0.44 × FTA − OREB + turnovers. The grade equally combines ORTG and DRTG league percentiles. Higher ORTG and lower DRTG rank better. Click any heading to sort.
        </p>
      </div>
    </div>
  );
}
