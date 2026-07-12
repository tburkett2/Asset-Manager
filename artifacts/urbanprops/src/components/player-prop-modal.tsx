import { useMemo } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { useListPlayers, useGetPlayerGameLogs } from "@workspace/api-client-react";
import { BarChart, Bar, Cell, ReferenceLine, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import type { PlayerGameLog } from "@workspace/api-client-react";

// Map statType string → PlayerGameLog field key
const STAT_FIELD: Partial<Record<string, keyof PlayerGameLog>> = {
  points:           "points",
  rebounds:         "rebounds",
  assists:          "assists",
  threes:           "threePointersMade",
  passing_yards:    "passingYards",
  rushing_yards:    "rushingYards",
  receiving_yards:  "receivingYards",
  receptions:       "receptions",
  steals:           "steals",
  blocks:           "blocks",
  turnovers:        "turnovers",
};

interface Props {
  open: boolean;
  onClose: () => void;
  playerName: string;
  sport: string;
  statType: string;
  lineNumber: number;
  bookmaker?: string | null;
  overPrice?: number | null;
  underPrice?: number | null;
}

function formatOdds(n: number | null | undefined) {
  if (n == null) return "—";
  return n > 0 ? `+${n}` : `${n}`;
}

function statLabel(statType: string) {
  return statType.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

interface TooltipPayload {
  payload?: { value: number; opponent: string; date: string };
}

function CustomTooltip({ active, payload }: { active?: boolean; payload?: TooltipPayload[] }) {
  if (!active || !payload?.[0]?.payload) return null;
  const d = payload[0].payload;
  return (
    <div className="bg-popover border border-border rounded-lg px-3 py-2 text-xs shadow-lg">
      <p className="font-semibold text-foreground">{d.opponent}</p>
      <p className="text-muted-foreground">{d.date}</p>
      <p className="font-bold text-foreground mt-1">{d.value}</p>
    </div>
  );
}

export function PlayerPropModal({
  open, onClose, playerName, sport, statType, lineNumber,
  bookmaker, overPrice, underPrice,
}: Props) {
  // Search by last name within the sport
  const lastName = playerName.split(" ").slice(-1)[0] ?? playerName;
  const { data: players = [], isLoading: searchLoading } = useListPlayers(
    { search: lastName, sport, limit: 5 },
    { query: { enabled: open && !!playerName, queryKey: ["/api/players", "modal", lastName, sport] } }
  );

  // Pick the best name match
  const player = useMemo(() => {
    const lower = playerName.toLowerCase();
    return (
      players.find((p) => p.name.toLowerCase() === lower) ??
      players.find((p) => p.name.toLowerCase().includes(lastName.toLowerCase())) ??
      players[0] ??
      null
    );
  }, [players, playerName, lastName]);

  const { data: logs = [], isLoading: logsLoading } = useGetPlayerGameLogs(
    player?.id ?? 0,
    { query: { enabled: !!player, queryKey: ["/api/players", player?.id ?? 0, "game-logs", "modal"] } }
  );

  const field = STAT_FIELD[statType];

  // Last 5 games for the bar chart (most recent first → reverse for chronological)
  const last5 = useMemo(() => {
    return [...logs]
      .slice(0, 5)
      .reverse()
      .map((log) => {
        const raw = field ? (log[field] as number | null | undefined) : null;
        const value = raw ?? 0;
        return {
          date: log.gameDate ? new Date(log.gameDate).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—",
          opponent: log.opponent ?? "—",
          value,
          over: value >= lineNumber,
        };
      });
  }, [logs, field, lineNumber]);

  // Hit rate counts
  const hitCount = last5.filter((g) => g.over).length;
  const allTimeHits = logs.filter((log) => {
    const raw = field ? (log[field] as number | null | undefined) : null;
    return (raw ?? 0) >= lineNumber;
  }).length;
  const avg = useMemo(() => {
    const vals = logs
      .slice(0, 10)
      .map((l) => (field ? (l[field] as number | null | undefined) : null))
      .filter((v): v is number => v != null);
    return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  }, [logs, field]);

  const isLoading = searchLoading || logsLoading;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg bg-card border-border">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3 flex-wrap">
            <span className="text-xl font-bold">{playerName}</span>
            <Badge variant="outline">{sport}</Badge>
            {player && (
              <span className="text-sm font-normal text-muted-foreground">{player.team}</span>
            )}
          </DialogTitle>
        </DialogHeader>

        {/* Prop line summary */}
        <div className="bg-muted/30 rounded-xl px-4 py-3 flex items-center justify-between flex-wrap gap-3">
          <div>
            <p className="text-xs text-muted-foreground uppercase tracking-wide">{statLabel(statType)}</p>
            <p className="text-2xl font-bold text-foreground">{lineNumber}</p>
          </div>
          <div className="flex gap-4">
            <div className="text-center">
              <p className="text-xs text-muted-foreground">Over</p>
              <p className={`text-lg font-bold tabular-nums ${(overPrice ?? 0) > 0 ? "text-emerald-400" : "text-rose-400"}`}>
                {formatOdds(overPrice)}
              </p>
            </div>
            <div className="text-center">
              <p className="text-xs text-muted-foreground">Under</p>
              <p className={`text-lg font-bold tabular-nums ${(underPrice ?? 0) > 0 ? "text-emerald-400" : "text-rose-400"}`}>
                {formatOdds(underPrice)}
              </p>
            </div>
            {bookmaker && (
              <div className="text-center">
                <p className="text-xs text-muted-foreground">Book</p>
                <p className="text-sm font-mono uppercase text-muted-foreground">{bookmaker}</p>
              </div>
            )}
          </div>
        </div>

        {isLoading ? (
          <div className="space-y-3 py-4">
            <div className="h-4 bg-muted/40 rounded animate-pulse w-1/3" />
            <div className="h-40 bg-muted/40 rounded animate-pulse" />
          </div>
        ) : !player ? (
          <p className="text-center text-muted-foreground py-8 text-sm">
            No player profile found for "{playerName}"
          </p>
        ) : (
          <>
            {/* Hit rate summary row */}
            <div className="grid grid-cols-3 gap-3">
              <div className="bg-muted/20 rounded-lg p-3 text-center">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">L5 Hit Rate</p>
                <p className={`text-xl font-bold mt-0.5 ${hitCount >= 3 ? "text-emerald-400" : hitCount <= 1 ? "text-rose-400" : "text-amber-400"}`}>
                  {hitCount}/5
                </p>
              </div>
              <div className="bg-muted/20 rounded-lg p-3 text-center">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">L10 Hit Rate</p>
                <p className={`text-xl font-bold mt-0.5 ${allTimeHits / Math.min(logs.length, 10) >= 0.6 ? "text-emerald-400" : allTimeHits / Math.min(logs.length, 10) <= 0.3 ? "text-rose-400" : "text-amber-400"}`}>
                  {Math.min(allTimeHits, 10)}/{Math.min(logs.length, 10)}
                </p>
              </div>
              <div className="bg-muted/20 rounded-lg p-3 text-center">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">L10 Avg</p>
                <p className="text-xl font-bold mt-0.5 text-sky-400">
                  {avg != null ? avg.toFixed(1) : "—"}
                </p>
              </div>
            </div>

            {/* Bar chart — last 5 games */}
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
                Last 5 Games — {statLabel(statType)}
              </p>
              {last5.length === 0 ? (
                <p className="text-center text-muted-foreground text-sm py-6">No game log data</p>
              ) : (
                <ResponsiveContainer width="100%" height={180}>
                  <BarChart data={last5} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip content={<CustomTooltip />} cursor={{ fill: "hsl(var(--muted)/0.3)" }} />
                    <ReferenceLine
                      y={lineNumber}
                      stroke="hsl(var(--primary))"
                      strokeDasharray="4 3"
                      strokeWidth={2}
                      label={{
                        value: `Line ${lineNumber}`,
                        position: "insideTopRight",
                        fontSize: 10,
                        fill: "hsl(var(--primary))",
                      }}
                    />
                    <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={52}>
                      {last5.map((entry, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={entry.over ? "hsl(142 76% 36%)" : "hsl(0 72% 51%)"}
                          fillOpacity={0.85}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}

              {/* Legend */}
              <div className="flex items-center gap-4 mt-2 justify-center">
                <span className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                  <span className="w-3 h-3 rounded-sm bg-emerald-600 inline-block" />
                  Over line
                </span>
                <span className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                  <span className="w-3 h-3 rounded-sm bg-rose-600 inline-block" />
                  Under line
                </span>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
