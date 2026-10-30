import { useState } from "react";
import { useParams, Link, useSearch } from "wouter";
import { useGetSeasonTeamDetail, getGetSeasonTeamDetailQueryKey } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import {
  Users, Calendar, Trophy, AlertTriangle, TrendingUp,
  ChevronLeft, Shirt, Star,
} from "lucide-react";

const INJURY_COLORS: Record<string, { badge: string; dot: string }> = {
  active:       { badge: "bg-emerald-500/20 text-emerald-400 border-emerald-500/30", dot: "bg-emerald-400" },
  questionable: { badge: "bg-yellow-500/20 text-yellow-400 border-yellow-500/30",   dot: "bg-yellow-400" },
  doubtful:     { badge: "bg-orange-500/20 text-orange-400 border-orange-500/30",   dot: "bg-orange-400" },
  "day-to-day": { badge: "bg-yellow-500/20 text-yellow-400 border-yellow-500/30",   dot: "bg-yellow-400" },
  out:          { badge: "bg-red-500/20 text-red-400 border-red-500/30",             dot: "bg-red-400" },
};

const SPORT_STAT_LABELS: Record<string, string[]> = {
  NBA:  ["Points", "Rebounds", "Assists"],
  WNBA: ["Points", "Rebounds", "Assists"],
  NFL:  ["Pass Yds", "Rush Yds", "Rec Yds"],
  MLB:  ["Hits", "HRs", "Ks"],
};

type TabId = "schedule" | "roster" | "performers" | "injuries";

const TABS: { id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "schedule",   label: "Schedule",       icon: Calendar },
  { id: "roster",     label: "Roster",         icon: Users },
  { id: "performers", label: "Top Performers", icon: TrendingUp },
  { id: "injuries",   label: "Injury Report",  icon: AlertTriangle },
];

export default function TeamDetail() {
  const params = useParams<{ sport: string; abbr: string }>();
  const sport = params.sport?.toUpperCase() ?? "";
  const abbr  = params.abbr?.toUpperCase() ?? "";
  const [tab, setTab] = useState<TabId>("schedule");
  const [performerScope, setPerformerScope] = useState<"team" | "league">("team");

  const season = new URLSearchParams(useSearch()).get("season") ?? "current";
  const standingsHref = `/standings?sport=${sport}&season=${encodeURIComponent(season)}`;
  const { data, isLoading, error } = useGetSeasonTeamDetail(sport, abbr, season, {
    query: { queryKey: getGetSeasonTeamDetailQueryKey(sport, abbr, season), staleTime: 0, placeholderData: undefined },
  });

  if (isLoading) return (
    <div className="space-y-6">
      <Skeleton className="h-24 w-full rounded-xl" />
      <div className="grid grid-cols-3 gap-3">
        {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-20 rounded-lg" />)}
      </div>
      <Skeleton className="h-64 w-full rounded-lg" />
    </div>
  );

  if (error || !data) return (
    <div className="text-center py-20">
      <AlertTriangle className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
      <p className="text-muted-foreground text-sm">Team not found or no data available.</p>
      <Link href={standingsHref} className="text-primary text-sm mt-2 inline-block hover:underline">← Back to Standings</Link>
    </div>
  );

  const { record, upcomingGames, recentGames, roster, topPerformers, leagueTopPerformers } = data;
  const injuredPlayers = data.injuredPlayers ?? [];
  const statLabels = SPORT_STAT_LABELS[sport] ?? ["Points", "Rebounds", "Assists"];
  const performers = performerScope === "team" ? topPerformers : leagueTopPerformers;

  return (
    <div className="space-y-6">
      {/* Back */}
      <Link href={standingsHref} className="flex items-center gap-1.5 text-muted-foreground hover:text-foreground text-sm transition-colors w-fit">
        <ChevronLeft className="w-4 h-4" />Back to Standings
      </Link>

      {/* Header card */}
      <div className="rounded-xl border border-border bg-card p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center">
              <Shirt className="w-6 h-6 text-primary" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-foreground">{abbr}</h1>
              <p className="text-muted-foreground text-sm">{sport} · {season === "current" ? "Current season" : `${season} season (starting year)`}</p>
            </div>
          </div>
          <div className="flex gap-6 text-center">
            <div>
              <p className="text-3xl font-bold text-emerald-400">{record.wins}</p>
              <p className="text-xs text-muted-foreground uppercase tracking-wider mt-0.5">Wins</p>
            </div>
            <div className="border-l border-border" />
            <div>
              <p className="text-3xl font-bold text-red-400">{record.losses}</p>
              <p className="text-xs text-muted-foreground uppercase tracking-wider mt-0.5">Losses</p>
            </div>
            <div className="border-l border-border" />
            <div>
              <p className="text-3xl font-bold text-foreground">
                {record.gamesPlayed > 0
                  ? ((record.wins + (record.gamesPlayed - record.wins - record.losses) * 0.5) / record.gamesPlayed).toFixed(3).replace(/^0/, "")
                  : ".000"}
              </p>
              <p className="text-xs text-muted-foreground uppercase tracking-wider mt-0.5">Win %</p>
            </div>
          </div>
        </div>
      </div>

      <p className="text-xs text-muted-foreground">Record and schedule reflect the selected regular season. Roster, injuries and top performers show current data, not historical snapshots.</p>
      {/* Tabs */}
      <div className="flex gap-1 overflow-x-auto border-b border-border">
        {TABS.map(({ id, label, icon: Icon }) => {
          const isActive = tab === id;
          const count = id === "injuries" ? injuredPlayers.length : id === "roster" ? roster.length : null;
          return (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap -mb-px ${
                isActive
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
              {count !== null && count > 0 && (
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${isActive ? "bg-primary/20 text-primary" : "bg-muted text-muted-foreground"}`}>
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ── Schedule Tab ── */}
      {tab === "schedule" && (
        <div className="space-y-4">
          {upcomingGames.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">Upcoming Games</h3>
              <div className="space-y-2">
                {upcomingGames.map((g) => {
                  const isHome = g.homeTeam.toUpperCase() === abbr;
                  const opponent = isHome ? g.awayTeam : g.homeTeam;
                  return (
                    <div key={g.id} className="flex items-center justify-between p-3 rounded-lg border border-border bg-card hover:border-primary/30 transition-colors">
                      <div className="flex items-center gap-3">
                        <div className="w-2 h-2 rounded-full bg-blue-400" />
                        <div>
                          <p className="text-sm font-medium text-foreground">
                            {isHome ? "vs " : "@ "}
                            <Link href={`/teams/${sport}/${encodeURIComponent(opponent)}?season=${encodeURIComponent(season)}`} className="hover:text-primary transition-colors">{opponent}</Link>
                          </p>
                          <p className="text-xs text-muted-foreground">{g.date}{g.venue ? ` · ${g.venue}` : ""}</p>
                        </div>
                      </div>
                      <Badge className="bg-slate-700/50 text-slate-400 border-slate-600 text-[10px]">Scheduled</Badge>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {recentGames.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">Recent Results</h3>
              <div className="space-y-2">
                {recentGames.map((g) => {
                  const isHome = g.homeTeam.toUpperCase() === abbr;
                  const teamScore = isHome ? g.homeScore : g.awayScore;
                  const oppScore  = isHome ? g.awayScore : g.homeScore;
                  const opponent  = isHome ? g.awayTeam : g.homeTeam;
                  const won = teamScore != null && oppScore != null && teamScore > oppScore;
                  const lost = teamScore != null && oppScore != null && teamScore < oppScore;
                  return (
                    <div key={g.id} className="flex items-center justify-between p-3 rounded-lg border border-border bg-card">
                      <div className="flex items-center gap-3">
                        <div className={`w-2 h-2 rounded-full ${won ? "bg-emerald-400" : lost ? "bg-red-400" : "bg-muted-foreground"}`} />
                        <div>
                          <p className="text-sm font-medium text-foreground">
                            {isHome ? "vs " : "@ "}
                            <Link href={`/teams/${sport}/${encodeURIComponent(opponent)}?season=${encodeURIComponent(season)}`} className="hover:text-primary transition-colors">{opponent}</Link>
                          </p>
                          <p className="text-xs text-muted-foreground">{g.date}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className={`text-sm font-bold ${won ? "text-emerald-400" : lost ? "text-red-400" : "text-muted-foreground"}`}>
                          {won ? "W" : lost ? "L" : "—"} {teamScore ?? "—"}–{oppScore ?? "—"}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {upcomingGames.length === 0 && recentGames.length === 0 && (
            <div className="text-center py-12 text-muted-foreground">
              <Calendar className="w-8 h-8 mx-auto mb-2 opacity-30" />
              <p className="text-sm">No games on record for this team yet.</p>
            </div>
          )}
        </div>
      )}

      {/* ── Roster Tab ── */}
      {tab === "roster" && (
        <div>
          {roster.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <Users className="w-8 h-8 mx-auto mb-2 opacity-30" />
              <p className="text-sm">No players found for this team.</p>
            </div>
          ) : (
            <div className="border border-border rounded-lg overflow-hidden bg-card">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/30">
                      <th className="text-left px-4 py-3 text-muted-foreground font-medium text-xs uppercase">#</th>
                      <th className="text-left px-4 py-3 text-muted-foreground font-medium text-xs uppercase">Player</th>
                      <th className="text-left px-4 py-3 text-muted-foreground font-medium text-xs uppercase">Pos</th>
                      <th className="text-right px-4 py-3 text-muted-foreground font-medium text-xs uppercase hidden sm:table-cell">GP</th>
                      {statLabels.map((l) => (
                        <th key={l} className="text-right px-3 py-3 text-muted-foreground font-medium text-xs uppercase hidden md:table-cell">{l}</th>
                      ))}
                      <th className="text-right px-4 py-3 text-muted-foreground font-medium text-xs uppercase">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {roster.map((p) => {
                      const injStyle = INJURY_COLORS[p.injuryStatus ?? "active"] ?? INJURY_COLORS["active"];
                      return (
                        <tr key={p.id} className="hover:bg-muted/20 transition-colors">
                          <td className="px-4 py-3 text-muted-foreground text-xs">{p.jerseyNumber ?? "—"}</td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              {p.imageUrl ? (
                                <img src={p.imageUrl} alt={p.name} className="w-7 h-7 rounded-full object-cover shrink-0" />
                              ) : (
                                <div className="w-7 h-7 rounded-full bg-muted flex items-center justify-center shrink-0">
                                  <Users className="w-3.5 h-3.5 text-muted-foreground" />
                                </div>
                              )}
                              <Link href={`/players/${p.id}`} className="font-medium text-foreground hover:text-primary transition-colors">
                                {p.name}
                              </Link>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">{p.position}</td>
                          <td className="text-right px-4 py-3 text-muted-foreground hidden sm:table-cell">{p.gamesPlayed ?? 0}</td>
                          {(sport === "NBA" || sport === "WNBA") ? (
                            <>
                              <td className="text-right px-3 py-3 hidden md:table-cell">{p.avgPoints?.toFixed(1) ?? "—"}</td>
                              <td className="text-right px-3 py-3 hidden md:table-cell text-muted-foreground">{p.avgRebounds?.toFixed(1) ?? "—"}</td>
                              <td className="text-right px-3 py-3 hidden md:table-cell text-muted-foreground">{p.avgAssists?.toFixed(1) ?? "—"}</td>
                            </>
                          ) : sport === "NFL" ? (
                            <>
                              <td className="text-right px-3 py-3 hidden md:table-cell">{p.avgPassingYards?.toFixed(0) ?? "—"}</td>
                              <td className="text-right px-3 py-3 hidden md:table-cell text-muted-foreground">{p.avgRushingYards?.toFixed(0) ?? "—"}</td>
                              <td className="text-right px-3 py-3 hidden md:table-cell text-muted-foreground">{p.avgReceivingYards?.toFixed(0) ?? "—"}</td>
                            </>
                          ) : (
                            <>
                              <td className="text-right px-3 py-3 hidden md:table-cell">{p.avgHits?.toFixed(1) ?? "—"}</td>
                              <td className="text-right px-3 py-3 hidden md:table-cell text-muted-foreground">—</td>
                              <td className="text-right px-3 py-3 hidden md:table-cell text-muted-foreground">{p.avgStrikeouts?.toFixed(1) ?? "—"}</td>
                            </>
                          )}
                          <td className="text-right px-4 py-3">
                            <Badge className={`${injStyle.badge} text-[10px] capitalize`}>
                              {p.injuryStatus ?? "active"}
                            </Badge>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Top Performers Tab ── */}
      {tab === "performers" && (
        <div className="space-y-4">
          <div className="flex gap-1 bg-muted/30 p-1 rounded-lg w-fit">
            {(["team", "league"] as const).map((s) => (
              <button
                key={s}
                onClick={() => setPerformerScope(s)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors capitalize ${
                  performerScope === s
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {s === "team" ? `${abbr} Leaders` : `${sport} League Leaders`}
              </button>
            ))}
          </div>

          {performers.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <Star className="w-8 h-8 mx-auto mb-2 opacity-30" />
              <p className="text-sm">No performance data yet.</p>
            </div>
          ) : (
            <div>
              {Array.from(new Set(performers.map((p) => p.statType))).map((statType) => {
                const group = performers.filter((p) => p.statType === statType);
                return (
                  <div key={statType} className="mb-6">
                    <div className="flex items-center gap-2 mb-3">
                      <Trophy className="w-4 h-4 text-primary" />
                      <h3 className="text-sm font-semibold text-foreground">{statType}</h3>
                    </div>
                    <div className="space-y-2">
                      {group.map((entry, idx) => (
                        <div key={`${entry.playerId}-${statType}`} className="flex items-center gap-3 p-3 rounded-lg border border-border bg-card hover:border-primary/30 transition-colors">
                          <span className="text-lg font-bold text-muted-foreground/40 w-6 shrink-0">#{idx + 1}</span>
                          {entry.imageUrl ? (
                            <img src={entry.imageUrl} alt={entry.playerName} className="w-8 h-8 rounded-full object-cover shrink-0" />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center shrink-0">
                              <Users className="w-4 h-4 text-muted-foreground" />
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <Link href={`/players/${entry.playerId}`} className="font-medium text-foreground hover:text-primary transition-colors text-sm">
                              {entry.playerName}
                            </Link>
                            <p className="text-xs text-muted-foreground">{entry.team} · {entry.gamesPlayed}G</p>
                          </div>
                          <div className="text-right">
                            <p className="text-lg font-bold text-primary">{entry.value}</p>
                            <p className="text-[10px] text-muted-foreground uppercase">avg</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── Injury Report Tab ── */}
      {tab === "injuries" && (
        <div className="space-y-4">
          {injuredPlayers.length === 0 ? (
            <div className="text-center py-12">
              <div className="w-12 h-12 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center mx-auto mb-3">
                <Trophy className="w-6 h-6 text-emerald-400" />
              </div>
              <p className="font-medium text-foreground">All Clear</p>
              <p className="text-sm text-muted-foreground mt-1">No players are currently listed as injured or questionable.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {injuredPlayers.map((p) => {
                const injStyle = INJURY_COLORS[p.injuryStatus ?? "active"] ?? INJURY_COLORS["active"];
                return (
                  <div key={p.id} className="flex items-center gap-3 p-4 rounded-lg border border-border bg-card">
                    {p.imageUrl ? (
                      <img src={p.imageUrl} alt={p.name} className="w-10 h-10 rounded-full object-cover shrink-0" />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center shrink-0">
                        <Users className="w-5 h-5 text-muted-foreground" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Link href={`/players/${p.id}`} className="font-medium text-foreground hover:text-primary transition-colors">
                          {p.name}
                        </Link>
                        <span className="text-xs text-muted-foreground">{p.position}</span>
                      </div>
                      {p.injuryNote && <p className="text-xs text-muted-foreground mt-0.5">{p.injuryNote}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <div className={`w-2 h-2 rounded-full ${injStyle.dot}`} />
                      <Badge className={`${injStyle.badge} text-[10px] capitalize whitespace-nowrap`}>
                        {p.injuryStatus ?? "active"}
                      </Badge>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Injury status is updated via Admin → Players. Options: active, questionable, doubtful, day-to-day, out.
          </p>
        </div>
      )}
    </div>
  );
}
