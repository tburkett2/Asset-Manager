import { isBasketballLeague, isTennisLeague } from "@/lib/leagues";
import { formatStatValue } from "@/lib/statCols";
import { useRoute } from "wouter";
import { trackEvent } from "@/lib/analytics";
import {
  useGetPlayer,
  useGetPlayerGameLogs,
  useGetPlayerPropLines,
  useGetPlayerTrend,
  useSavePlayer,
  useRemoveSavedPlayer,
  useGetSavedPlayers,
  getGetSavedPlayersQueryKey,
  getGetPlayerQueryKey,
  useAdminUpdatePlayer,
} from "@workspace/api-client-react";
import { useState } from "react";
import { Link } from "wouter";
import {
  ArrowLeft, Bookmark, BookmarkCheck, TrendingUp, TrendingDown,
  Users, Activity, ChevronRight, Pencil, Check, X,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useMyRole } from "@/hooks/useMyRole";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from "recharts";
import { useQueryClient } from "@tanstack/react-query";

const SPORT_COLORS: Record<string, string> = {
  NBA: "bg-orange-500/10 text-orange-400 border-orange-500/30",
  WNBA: "bg-purple-500/10 text-purple-400 border-purple-500/30",
  NFL: "bg-green-500/10 text-green-400 border-green-500/30",
  MLB: "bg-blue-500/10 text-blue-400 border-blue-500/30",
};

const CONFIDENCE_STYLES: Record<string, string> = {
  HIGH: "bg-primary/10 text-primary border-primary/30",
  MEDIUM: "bg-yellow-500/10 text-yellow-400 border-yellow-500/30",
  LOW: "bg-muted/30 text-muted-foreground border-border",
};

function TrendChart({ playerId, statType }: { playerId: number; statType: string }) {
  const { data: trend, isLoading } = useGetPlayerTrend(playerId, statType);

  if (isLoading) return <Skeleton className="h-48 w-full rounded-lg" />;
  if (!trend || trend.dataPoints.length === 0) {
    return (
      <div className="h-48 flex items-center justify-center text-muted-foreground text-sm rounded-lg bg-muted/20">
        No trend data available
      </div>
    );
  }

  const chartData = trend.dataPoints.map((dp: any) => ({
    ...dp,
    date: dp.gameDate?.slice(5),
  }));

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-4 text-xs text-muted-foreground">
        <span>Avg: <span className="text-foreground font-mono font-medium">{trend.average}</span></span>
        <span>Line: <span className="text-foreground font-mono font-medium">{trend.lineNumber}</span></span>
        <span>Over Rate: <span className={cn("font-mono font-medium", (trend.overRate ?? 0) >= 0.6 ? "text-primary" : (trend.overRate ?? 0) <= 0.4 ? "text-red-400" : "text-foreground")}>
          {Math.round((trend.overRate ?? 0) * 100)}%
        </span></span>
      </div>
      <ResponsiveContainer width="100%" height={180}>
        <LineChart data={chartData} margin={{ top: 5, right: 5, left: -20, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(240 5% 15%)" />
          <XAxis dataKey="date" tick={{ fontSize: 10, fill: "hsl(240 5% 55%)" }} />
          <YAxis tick={{ fontSize: 10, fill: "hsl(240 5% 55%)" }} />
          <Tooltip
            contentStyle={{ backgroundColor: "hsl(240 10% 6%)", border: "1px solid hsl(240 5% 18%)", borderRadius: 8 }}
            labelStyle={{ color: "hsl(240 5% 65%)", fontSize: 11 }}
            itemStyle={{ color: "hsl(168 100% 50%)", fontSize: 12 }}
          />
          {trend.lineNumber > 0 && (
            <ReferenceLine y={trend.lineNumber} stroke="hsl(240 5% 45%)" strokeDasharray="4 4" label={{ value: `Line ${trend.lineNumber}`, fill: "hsl(240 5% 55%)", fontSize: 10 }} />
          )}
          <Line
            type="monotone"
            dataKey="value"
            stroke="hsl(168 100% 50%)"
            strokeWidth={2}
            dot={(props) => {
              const { cx, cy, payload } = props;
              return (
                <circle
                  key={payload.gameDate}
                  cx={cx}
                  cy={cy}
                  r={4}
                  fill={payload.isOver ? "hsl(168 100% 50%)" : "hsl(0 84% 60%)"}
                  stroke="none"
                />
              );
            }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function GameLogsTable({ playerId, sport }: { playerId: number; sport: string }) {
  const { data: logs, isLoading } = useGetPlayerGameLogs(playerId);

  if (isLoading) return <Skeleton className="h-48 w-full" />;
  if (!logs || logs.length === 0) return <p className="text-muted-foreground text-sm py-4">No game logs found.</p>;

  const isBasketball = isBasketballLeague(sport);
  if (isTennisLeague(sport)) return <p className="text-sm text-muted-foreground p-4">Tennis match results are available on Schedule. Detailed tennis statistics are not connected yet.</p>;
  const isFootball = sport === "NFL";

  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-border bg-muted/30">
            <th className="text-left px-3 py-2 text-muted-foreground font-medium">Date</th>
            <th className="text-left px-3 py-2 text-muted-foreground font-medium">Opp</th>
            {isBasketball && <>
              <th className="text-right px-3 py-2 text-muted-foreground font-medium">PTS</th>
              <th className="text-right px-3 py-2 text-muted-foreground font-medium">REB</th>
              <th className="text-right px-3 py-2 text-muted-foreground font-medium">AST</th>
              <th className="text-right px-3 py-2 text-muted-foreground font-medium">3PM</th>
              <th className="text-right px-3 py-2 text-muted-foreground font-medium">STL</th>
              <th className="text-right px-3 py-2 text-muted-foreground font-medium">BLK</th>
            </>}
            {isFootball && <>
              <th className="text-right px-3 py-2 text-muted-foreground font-medium">PassYds</th>
              <th className="text-right px-3 py-2 text-muted-foreground font-medium">RushYds</th>
              <th className="text-right px-3 py-2 text-muted-foreground font-medium">RecYds</th>
              <th className="text-right px-3 py-2 text-muted-foreground font-medium">Rec</th>
            </>}
            {!isBasketball && !isFootball && <>
              <th className="text-right px-3 py-2 text-muted-foreground font-medium">H</th>
              <th className="text-right px-3 py-2 text-muted-foreground font-medium">HR</th>
              <th className="text-right px-3 py-2 text-muted-foreground font-medium">RBI</th>
              <th className="text-right px-3 py-2 text-muted-foreground font-medium">K(P)</th>
              <th className="text-right px-3 py-2 text-muted-foreground font-medium">IP</th>
            </>}
          </tr>
        </thead>
        <tbody>
          {logs.map((log: any) => (
            <tr key={log.id} className="border-b border-border/40 hover:bg-muted/10">
              <td className="px-3 py-2 text-muted-foreground">{log.gameDate?.slice(5)}</td>
              <td className="px-3 py-2 text-muted-foreground">
                <span className="text-[10px] text-muted-foreground/60 mr-0.5">{log.homeAway === "home" ? "vs" : "@"}</span>
                {log.opponent?.split(" ").slice(-1)[0]}
              </td>
              {isBasketball && <>
                <td className="px-3 py-2 text-right font-mono text-white">{formatStatValue("points", log.points)}</td>
                <td className="px-3 py-2 text-right font-mono">{log.rebounds ?? "—"}</td>
                <td className="px-3 py-2 text-right font-mono">{log.assists ?? "—"}</td>
                <td className="px-3 py-2 text-right font-mono">{log.threePointersMade ?? "—"}</td>
                <td className="px-3 py-2 text-right font-mono">{log.steals ?? "—"}</td>
                <td className="px-3 py-2 text-right font-mono">{log.blocks ?? "—"}</td>
              </>}
              {isFootball && <>
                <td className="px-3 py-2 text-right font-mono text-white">{log.passingYards ?? "—"}</td>
                <td className="px-3 py-2 text-right font-mono">{log.rushingYards ?? "—"}</td>
                <td className="px-3 py-2 text-right font-mono">{log.receivingYards ?? "—"}</td>
                <td className="px-3 py-2 text-right font-mono">{log.receptions ?? "—"}</td>
              </>}
              {!isBasketball && !isFootball && <>
                <td className="px-3 py-2 text-right font-mono text-white">{log.hits ?? "—"}</td>
                <td className="px-3 py-2 text-right font-mono">{log.homeRuns ?? "—"}</td>
                <td className="px-3 py-2 text-right font-mono">{log.rbi ?? "—"}</td>
                <td className="px-3 py-2 text-right font-mono">{log.strikeoutsAsPitcher ?? "—"}</td>
                <td className="px-3 py-2 text-right font-mono">{log.inningsPitched ?? "—"}</td>
              </>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function PlayerDetail() {
  const [, params] = useRoute("/players/:id");
  const playerId = parseInt(params?.id ?? "0");
  const queryClient = useQueryClient();

  const { data: player, isLoading } = useGetPlayer(playerId);
  const { data: propLines } = useGetPlayerPropLines(playerId);
  const { data: savedPlayers } = useGetSavedPlayers();
  const [selectedStat, setSelectedStat] = useState<string | null>(null);

  const { mutate: savePlayer, isPending: saving } = useSavePlayer({
    mutation: {
      onSuccess: () => {
        trackEvent("watchlist_changed", { action: "saved", source: "player_detail" });
        return queryClient.invalidateQueries({ queryKey: getGetSavedPlayersQueryKey() });
      },
    },
  });
  const { mutate: removePlayer, isPending: removing } = useRemoveSavedPlayer({
    mutation: {
      onSuccess: () => {
        trackEvent("watchlist_changed", { action: "removed", source: "player_detail" });
        return queryClient.invalidateQueries({ queryKey: getGetSavedPlayersQueryKey() });
      },
    },
  });

  const isSaved = savedPlayers?.some((p: any) => p.id === playerId);
  const { isAdmin } = useMyRole();
  const { mutateAsync: updatePlayer, isPending: savingPhoto } = useAdminUpdatePlayer();
  const [editingPhoto, setEditingPhoto] = useState(false);
  const [photoInput, setPhotoInput] = useState("");

  const handleSavePhoto = async () => {
    if (!player) return;
    try {
      await updatePlayer({
        id: playerId,
        data: {
          name: player.name,
          team: player.team,
          sport: player.sport,
          position: player.position,
          activeStatus: player.activeStatus ?? true,
          imageUrl: photoInput.trim() || undefined,
        },
      });
      await queryClient.invalidateQueries({ queryKey: getGetPlayerQueryKey(playerId) });
      setEditingPhoto(false);
    } catch (err) {
      console.error("Failed to save player image:", err);
      alert("Failed to save image. Make sure the URL is valid and try again.");
    }
  };

  const activeStat = selectedStat ?? propLines?.[0]?.statType ?? null;

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-28 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (!player) {
    return (
      <div className="flex flex-col items-center justify-center py-20">
        <Users className="w-12 h-12 text-muted-foreground/30 mb-4" />
        <p className="text-muted-foreground">Player not found.</p>
        <Link href="/players"><Button variant="link" className="mt-2">Back to Players</Button></Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link href="/players" className="hover:text-foreground flex items-center gap-1 transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" /> Players
        </Link>
        <ChevronRight className="w-3.5 h-3.5" />
        <span className="text-foreground">{player.name}</span>
      </div>

      {/* Player header */}
      <div className="rounded-xl border border-border bg-card p-6 flex items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="flex-shrink-0 space-y-1">
            <div className="relative w-16 h-16 rounded-xl bg-muted flex items-center justify-center overflow-hidden group/avatar">
              {player.imageUrl ? (
                <img src={player.imageUrl} alt={player.name} className="w-full h-full object-cover" />
              ) : (
                <Users className="w-8 h-8 text-muted-foreground" />
              )}
              {isAdmin && (
                <button
                  onClick={() => { setEditingPhoto((v) => !v); setPhotoInput(player.imageUrl ?? ""); }}
                  className="absolute inset-0 bg-black/50 opacity-0 group-hover/avatar:opacity-100 transition-opacity flex items-center justify-center rounded-xl"
                  title="Edit photo URL"
                >
                  <Pencil className="w-4 h-4 text-white" />
                </button>
              )}
            </div>
            {isAdmin && editingPhoto && (
              <div className="flex items-center gap-1 w-48">
                <Input
                  value={photoInput}
                  onChange={(e) => setPhotoInput(e.target.value)}
                  placeholder="Image URL…"
                  className="h-6 text-[11px] font-mono px-2"
                  autoFocus
                  onKeyDown={(e) => { if (e.key === "Enter") handleSavePhoto(); if (e.key === "Escape") setEditingPhoto(false); }}
                />
                <button onClick={handleSavePhoto} disabled={savingPhoto} className="text-primary hover:text-primary/80 flex-shrink-0 disabled:opacity-50">
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button onClick={() => setEditingPhoto(false)} className="text-muted-foreground hover:text-foreground flex-shrink-0">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-2xl font-bold text-white">{player.name}</h1>
              {(player as any).jerseyNumber && (
                <span className="text-muted-foreground text-sm">#{(player as any).jerseyNumber}</span>
              )}
              <Badge className={cn("border text-xs", SPORT_COLORS[player.sport] ?? "")}>
                {player.sport}
              </Badge>
            </div>
            <p className="text-muted-foreground mt-0.5">{player.team} · {player.position}</p>
            <div className="flex gap-4 mt-3 text-sm">
              {(player as any).avgPoints != null && (
                <div className="text-center"><div className="font-mono font-bold text-white">{(player as any).avgPoints}</div><div className="text-[10px] text-muted-foreground">PTS</div></div>
              )}
              {(player as any).avgRebounds != null && (
                <div className="text-center"><div className="font-mono font-bold text-white">{(player as any).avgRebounds}</div><div className="text-[10px] text-muted-foreground">REB</div></div>
              )}
              {(player as any).avgAssists != null && (
                <div className="text-center"><div className="font-mono font-bold text-white">{(player as any).avgAssists}</div><div className="text-[10px] text-muted-foreground">AST</div></div>
              )}
              {(player as any).avgPassingYards != null && (
                <div className="text-center"><div className="font-mono font-bold text-white">{(player as any).avgPassingYards}</div><div className="text-[10px] text-muted-foreground">PASS YDS</div></div>
              )}
              {(player as any).avgRushingYards != null && (
                <div className="text-center"><div className="font-mono font-bold text-white">{(player as any).avgRushingYards}</div><div className="text-[10px] text-muted-foreground">RUSH YDS</div></div>
              )}
              {(player as any).avgHits != null && (
                <div className="text-center"><div className="font-mono font-bold text-white">{(player as any).avgHits}</div><div className="text-[10px] text-muted-foreground">HITS</div></div>
              )}
              {(player as any).avgStrikeouts != null && (
                <div className="text-center"><div className="font-mono font-bold text-white">{(player as any).avgStrikeouts}</div><div className="text-[10px] text-muted-foreground">K's</div></div>
              )}
            </div>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          className={cn(
            "border-border flex-shrink-0",
            isSaved ? "text-primary border-primary/40 hover:bg-primary/10" : "hover:border-primary/40"
          )}
          disabled={saving || removing}
          onClick={() => isSaved ? removePlayer({ playerId }) : savePlayer({ data: { playerId } })}
        >
          {isSaved ? <BookmarkCheck className="w-4 h-4 mr-1.5" /> : <Bookmark className="w-4 h-4 mr-1.5" />}
          {isSaved ? "Saved" : "Save"}
        </Button>
      </div>

      <Tabs defaultValue="props">
        <TabsList className="bg-card border border-border">
          <TabsTrigger value="props">Prop Lines</TabsTrigger>
          <TabsTrigger value="logs">Game Logs</TabsTrigger>
          <TabsTrigger value="trends">Trends</TabsTrigger>
        </TabsList>

        <TabsContent value="props" className="mt-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(!propLines || propLines.length === 0) && (
              <div className="col-span-2 text-center py-12 text-muted-foreground">
                <Activity className="w-8 h-8 mx-auto mb-3 opacity-30" />
                No prop lines available for this player.
              </div>
            )}
            {(propLines ?? []).map((prop: any) => {
              const isHigh = prop.confidence === "HIGH";
              return (
                <Card key={prop.id} className={cn("bg-card border-border", isHigh && "border-primary/30")}>
                  <CardHeader className="pb-2 flex flex-row items-center justify-between">
                    <CardTitle className="text-sm capitalize">{prop.statType.replace(/_/g, " ")}</CardTitle>
                    <Badge className={cn("border text-xs", CONFIDENCE_STYLES[prop.confidence] ?? "")}>
                      {prop.confidence}
                    </Badge>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex items-end gap-3">
                      <div>
                        <div className="text-2xl font-mono font-bold text-white">{prop.lineNumber}</div>
                        <div className="text-xs text-muted-foreground">line</div>
                      </div>
                      {prop.avgStatValue && (
                        <div>
                          <div className="text-lg font-mono text-muted-foreground">{prop.avgStatValue}</div>
                          <div className="text-xs text-muted-foreground">avg (L20)</div>
                        </div>
                      )}
                    </div>
                    <div className="flex gap-3 items-center">
                      <div className="flex-1 h-2 rounded-full bg-muted/50 overflow-hidden">
                        <div className="h-full bg-primary rounded-full" style={{ width: `${prop.calculatedOverProb}%` }} />
                      </div>
                      <span className={cn("text-xs font-mono font-medium w-16 text-right", prop.calculatedOverProb >= 55 ? "text-primary" : "text-muted-foreground")}>
                        {Math.round(prop.calculatedOverProb)}% OVER
                      </span>
                    </div>
                    <div className="flex gap-4 text-xs text-muted-foreground">
                      <span>L5: <span className={cn("font-mono font-medium", prop.hitRateLast5 >= 0.6 ? "text-primary" : prop.hitRateLast5 <= 0.4 ? "text-red-400" : "text-foreground")}>{Math.round(prop.hitRateLast5 * 100)}%</span></span>
                      <span>L10: <span className={cn("font-mono font-medium", prop.hitRateLast10 >= 0.6 ? "text-primary" : prop.hitRateLast10 <= 0.4 ? "text-red-400" : "text-foreground")}>{Math.round(prop.hitRateLast10 * 100)}%</span></span>
                      <span>L20: <span className={cn("font-mono font-medium", prop.hitRateLast20 >= 0.6 ? "text-primary" : prop.hitRateLast20 <= 0.4 ? "text-red-400" : "text-foreground")}>{Math.round(prop.hitRateLast20 * 100)}%</span></span>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>

        <TabsContent value="logs" className="mt-4">
          <GameLogsTable playerId={playerId} sport={player.sport} />
        </TabsContent>

        <TabsContent value="trends" className="mt-4">
          <div className="space-y-4">
            {(!propLines || propLines.length === 0) && (
              <div className="text-center py-12 text-muted-foreground">No trend data available.</div>
            )}
            {propLines && propLines.length > 0 && (
              <>
                <div className="flex flex-wrap gap-2">
                  {propLines.map((prop: any) => (
                    <button
                      key={prop.statType}
                      onClick={() => setSelectedStat(prop.statType)}
                      className={cn(
                        "px-3 py-1.5 rounded-md text-sm font-medium transition-colors border",
                        activeStat === prop.statType
                          ? "bg-primary/10 text-primary border-primary/40"
                          : "text-muted-foreground border-border hover:border-primary/30 hover:text-foreground"
                      )}
                    >
                      {prop.statType.replace(/_/g, " ")}
                    </button>
                  ))}
                </div>
                {activeStat && (
                  <Card className="bg-card border-border">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm capitalize text-muted-foreground flex items-center gap-2">
                        <TrendingUp className="w-4 h-4 text-primary" />
                        {activeStat.replace(/_/g, " ")} — Last 20 Games
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <TrendChart playerId={playerId} statType={activeStat} />
                    </CardContent>
                  </Card>
                )}
              </>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
