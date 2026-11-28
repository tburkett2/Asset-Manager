import { LEAGUE_CODES, leagueLabel, isBasketballLeague, isBaseballLeague, isTennisLeague } from "@/lib/leagues";
import { formatStatValue } from "@/lib/statCols";
import { trackEvent } from "@/lib/analytics";
import { scheduleDateRange } from "@/lib/schedule-dates";
import { useState, useEffect } from "react";
import {
  useListGames,
  useGetGameBoxScore,
  useGetGamePlayByPlay,
  useGetGameEligiblePlayers,
  useUpsertGamePlayerLog,
  getGetGameBoxScoreQueryKey,
  getGetGameEligiblePlayersQueryKey,
} from "@workspace/api-client-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ChevronDown, ChevronUp, Calendar, MapPin, Clock,
  Users, ClipboardEdit, Loader2, CheckCircle, ChevronsUpDown, Check,
  Search, X, ListOrdered,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { WeekCalendar } from "@/components/schedule/week-calendar";

const SPORTS = ["All", ...LEAGUE_CODES] as const;
type Sport = typeof SPORTS[number];
type StatusFilter = "All" | "Upcoming" | "Completed";

const SPORT_COLORS: Record<string, string> = {
  NBA: "text-orange-400",
  NFL: "text-emerald-400",
  MLB: "text-blue-400",
  WNBA: "text-pink-400",
};

type StatField = { key: string; label: string };

const BASKETBALL_FIELDS: StatField[] = [
  { key: "minutesPlayed",     label: "MIN" },
  { key: "points",            label: "PTS" },
  { key: "rebounds",          label: "REB" },
  { key: "assists",           label: "AST" },
  { key: "steals",            label: "STL" },
  { key: "blocks",            label: "BLK" },
  { key: "threePointersMade", label: "3PM" },
  { key: "fieldGoalsMade",    label: "FGM" },
  { key: "fieldGoalAttempts", label: "FGA" },
  { key: "freeThrowsMade",    label: "FTM" },
  { key: "freeThrowAttempts", label: "FTA" },
  { key: "turnovers",         label: "TO" },
];

const NFL_FIELDS: StatField[] = [
  { key: "passingYards",        label: "Pass Yds" },
  { key: "passingTouchdowns",   label: "Pass TD" },
  { key: "rushingYards",        label: "Rush Yds" },
  { key: "rushingTouchdowns",   label: "Rush TD" },
  { key: "receivingYards",      label: "Rec Yds" },
  { key: "receptions",          label: "Rec" },
  { key: "receivingTouchdowns", label: "Rec TD" },
  { key: "interceptions",       label: "INT" },
];

const MLB_FIELDS: StatField[] = [
  { key: "atBats",              label: "AB" },
  { key: "hits",                label: "H" },
  { key: "homeRuns",            label: "HR" },
  { key: "rbi",                 label: "RBI" },
  { key: "inningsPitched",      label: "IP" },
  { key: "strikeoutsAsPitcher", label: "K (P)" },
];

function getSportFields(sport: string): StatField[] {
  if (isBasketballLeague(sport)) return BASKETBALL_FIELDS;
  if (sport === "NFL") return NFL_FIELDS;
  if (isBaseballLeague(sport)) return MLB_FIELDS;
  return [];
}

function StatusBadge({ status, isCompleted }: { status: string | null; isCompleted: boolean }) {
  if (isCompleted) return <Badge className="bg-emerald-500/20 text-emerald-400 border-emerald-500/30 text-[10px]">Final</Badge>;
  if (status === "live") return <Badge className="bg-red-500/20 text-red-400 border-red-500/30 text-[10px] animate-pulse">Live</Badge>;
  return <Badge className="bg-slate-700/50 text-slate-400 border-slate-600 text-[10px]">Scheduled</Badge>;
}

function BoxScoreTable({ gameId, sport }: { gameId: number; sport: string }) {
  const { data, isLoading } = useGetGameBoxScore(gameId);

  if (isLoading) return (
    <div className="p-4 space-y-2">
      {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}
    </div>
  );

  if (!data) return <div className="p-4 text-muted-foreground text-sm">No box score data available.</div>;

  const isBasketball = isBasketballLeague(sport);
  const isNFL = sport === "NFL";

  const cols = isTennisLeague(sport) ? [] : isBasketball
    ? [
        { key: "points", label: "PTS" },
        { key: "rebounds", label: "REB" },
        { key: "assists", label: "AST" },
        { key: "steals", label: "STL" },
        { key: "blocks", label: "BLK" },
        { key: "threePointersMade", label: "3PM" },
        { key: "turnovers", label: "TO" },
      ]
    : isNFL
    ? [
        { key: "passingYards", label: "PASS YDS" },
        { key: "rushingYards", label: "RUSH YDS" },
        { key: "receivingYards", label: "REC YDS" },
        { key: "receptions", label: "REC" },
      ]
    : [
        { key: "hits", label: "H" },
        { key: "homeRuns", label: "HR" },
        { key: "rbi", label: "RBI" },
        { key: "strikeoutsAsPitcher", label: "K" },
      ];

  const renderTeamTable = (players: typeof data.homePlayers, teamName: string) => {
    if (players.length === 0) return null;
    return (
      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-2 bg-muted/30">{teamName}</p>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border/50">
                <th className="text-left px-4 py-2 text-muted-foreground font-medium">Player</th>
                {cols.map((c) => (
                  <th key={c.key} className="text-right px-2 py-2 text-muted-foreground font-medium">{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {players.map((p) => (
                <tr key={p.playerId} className="border-b border-border/30 hover:bg-muted/20 transition-colors">
                  <td className="px-4 py-2 font-medium text-foreground">
                    <Link href={`/players/${p.playerId}`} className="hover:text-primary transition-colors">
                      {p.playerName}
                    </Link>
                    {p.position && <span className="text-muted-foreground ml-1 text-[10px]">{p.position}</span>}
                  </td>
                  {cols.map((c) => (
                    <td key={c.key} className="text-right px-2 py-2 text-muted-foreground">
                      {formatStatValue(c.key, (p as unknown as Record<string, unknown>)[c.key])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div className="border-t border-border/50 divide-y divide-border/30">
      {renderTeamTable(data.homePlayers, data.game.homeTeam)}
      {renderTeamTable(data.awayPlayers, data.game.awayTeam)}
      {data.homePlayers.length === 0 && data.awayPlayers.length === 0 && (
        <div className="p-4 text-muted-foreground text-sm text-center">No player stats logged for this game yet.</div>
      )}
    </div>
  );
}

function GamePlayByPlayTimeline({ gameId }: { gameId: number }) {
  const { data: events, isLoading, isError } = useGetGamePlayByPlay(gameId);

  return (
    <section className="border-t border-border/50 p-4" aria-label="Game play-by-play">
      <h3 className="mb-3 text-sm font-semibold text-foreground">Play-by-Play</h3>
      {isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : isError ? (
        <p className="text-sm text-destructive">Could not load play-by-play for this game.</p>
      ) : !events?.length ? (
        <p className="rounded-md border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          No play-by-play has been entered for this game yet.
        </p>
      ) : (
        <ol className="space-y-2">
          {events.map((event) => (
            <li key={event.id} className="flex gap-3 rounded-md bg-muted/30 p-3 text-sm">
              <div className="w-20 shrink-0 text-xs text-muted-foreground">
                <div className="font-semibold text-foreground">{event.segment}</div>
                <div>Play {event.sequence}</div>
                {event.gameClock && <div>{event.gameClock}</div>}
              </div>
              <div className="min-w-0">
                <p className="text-foreground">{event.description}</p>
                {(event.team || event.playerName) && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {[event.playerName, event.team].filter(Boolean).join(" · ")}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

// ─── Searchable Player Combobox ───────────────────────────────────────────────

interface EligiblePlayerOption {
  id: number;
  name: string;
  team: string;
  position?: string | null;
}

function PlayerCombobox({
  players,
  value,
  onChange,
  homeTeam,
  awayTeam,
  loading,
}: {
  players: EligiblePlayerOption[];
  value: string;
  onChange: (v: string) => void;
  homeTeam: string;
  awayTeam: string;
  loading: boolean;
}) {
  const [open, setOpen] = useState(false);

  const homePlayers = players.filter((p) => p.team === homeTeam);
  const awayPlayers = players.filter((p) => p.team === awayTeam);
  const selectedPlayer = players.find((p) => String(p.id) === value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full justify-between font-normal"
          disabled={loading}
        >
          {loading ? (
            <span className="text-muted-foreground">Loading players…</span>
          ) : selectedPlayer ? (
            <span>
              {selectedPlayer.name}
              {selectedPlayer.position && (
                <span className="text-muted-foreground ml-1.5 text-xs">{selectedPlayer.position}</span>
              )}
              <span className="text-muted-foreground ml-1.5 text-xs">— {selectedPlayer.team}</span>
            </span>
          ) : (
            <span className="text-muted-foreground">Search players from both teams…</span>
          )}
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <Command>
          <CommandInput placeholder="Type to search by name or position…" />
          <CommandList>
            <CommandEmpty>No players found.</CommandEmpty>
            {homePlayers.length > 0 && (
              <CommandGroup heading={`🏠 ${homeTeam}`}>
                {homePlayers.map((p) => (
                  <CommandItem
                    key={p.id}
                    value={`${p.name} ${p.position ?? ""} ${p.team}`}
                    onSelect={() => {
                      onChange(String(p.id));
                      setOpen(false);
                    }}
                  >
                    <Check
                      className={cn("mr-2 h-3.5 w-3.5", value === String(p.id) ? "opacity-100" : "opacity-0")}
                    />
                    <span className="flex-1">{p.name}</span>
                    {p.position && (
                      <span className="text-muted-foreground text-xs ml-2">{p.position}</span>
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {homePlayers.length > 0 && awayPlayers.length > 0 && <CommandSeparator />}
            {awayPlayers.length > 0 && (
              <CommandGroup heading={`✈️ ${awayTeam}`}>
                {awayPlayers.map((p) => (
                  <CommandItem
                    key={p.id}
                    value={`${p.name} ${p.position ?? ""} ${p.team}`}
                    onSelect={() => {
                      onChange(String(p.id));
                      setOpen(false);
                    }}
                  >
                    <Check
                      className={cn("mr-2 h-3.5 w-3.5", value === String(p.id) ? "opacity-100" : "opacity-0")}
                    />
                    <span className="flex-1">{p.name}</span>
                    {p.position && (
                      <span className="text-muted-foreground text-xs ml-2">{p.position}</span>
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

// ─── Player Stats Entry Modal ─────────────────────────────────────────────────

interface GameShape {
  id: number;
  sport: string;
  homeTeam: string;
  awayTeam: string;
}

function PlayerStatsModal({ game, open, onClose }: {
  game: GameShape;
  open: boolean;
  onClose: () => void;
}) {
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>("");
  const [form, setForm] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);

  const queryClient = useQueryClient();

  const { data: eligible, isLoading: loadingPlayers } = useGetGameEligiblePlayers(game.id, {
    query: { enabled: open, queryKey: getGetGameEligiblePlayersQueryKey(game.id) },
  });
  const { data: boxScore } = useGetGameBoxScore(game.id, {
    query: { enabled: open, queryKey: getGetGameBoxScoreQueryKey(game.id) },
  });

  const mutation = useUpsertGamePlayerLog();
  const fields = getSportFields(game.sport);

  // Reset state when modal opens/closes
  useEffect(() => {
    if (!open) {
      setSelectedPlayerId("");
      setForm({});
      setSaved(false);
    }
  }, [open]);

  // Pre-fill from existing box score data when a player is selected
  useEffect(() => {
    if (!selectedPlayerId) {
      setForm({});
      return;
    }
    if (!boxScore) return;
    const pid = parseInt(selectedPlayerId, 10);
    const allPlayers = [...(boxScore.homePlayers ?? []), ...(boxScore.awayPlayers ?? [])];
    const existing = allPlayers.find((p) => p.playerId === pid);
    if (existing) {
      const prefill: Record<string, string> = {};
      const record = existing as unknown as Record<string, unknown>;
      for (const f of fields) {
        const v = record[f.key];
        if (v != null) prefill[f.key] = String(v);
      }
      setForm(prefill);
    } else {
      setForm({});
    }
  }, [selectedPlayerId, boxScore]);

  const setField = (key: string, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = async () => {
    if (!selectedPlayerId) return;
    const playerId = parseInt(selectedPlayerId, 10);
    const statData: Record<string, number | null> = {};
    for (const f of fields) {
      const v = form[f.key];
      statData[f.key] = v === "" || v === undefined ? null : Number(v);
    }

    try {
      await mutation.mutateAsync({ gameId: game.id, data: { playerId, ...statData } });
      trackEvent("box_score_log_saved", { sport: game.sport, action: "upserted", source: "schedule" });
      await queryClient.invalidateQueries({ queryKey: getGetGameBoxScoreQueryKey(game.id) });

      const playerName = eligible?.find((p) => String(p.id) === selectedPlayerId)?.name ?? "Player";
      toast.success(`Stats saved for ${playerName}`);

      setSaved(true);
      setTimeout(() => {
        setSaved(false);
        setSelectedPlayerId("");
        setForm({});
      }, 1500);
    } catch {
      toast.error("Failed to save stats. Please try again.");
    }
  };

  const selectedName = eligible?.find((p) => String(p.id) === selectedPlayerId)?.name;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base">
            Add / Edit Player Stats
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              {game.homeTeam} vs {game.awayTeam}
            </span>
          </DialogTitle>
        </DialogHeader>

        {/* Searchable player combobox */}
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Select Player
          </label>
          <PlayerCombobox
            players={eligible ?? []}
            value={selectedPlayerId}
            onChange={setSelectedPlayerId}
            homeTeam={game.homeTeam}
            awayTeam={game.awayTeam}
            loading={loadingPlayers}
          />
        </div>

        {/* Stat inputs — only shown once a player is selected */}
        {selectedPlayerId && (
          <div className="space-y-3 pt-1">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Stats for {selectedName ?? "Player"}
            </p>
            <div className="grid grid-cols-3 gap-2">
              {fields.map((f) => (
                <div key={f.key} className="space-y-1">
                  <label className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">
                    {f.label}
                  </label>
                  <Input
                    type="number"
                    min="0"
                    step="0.5"
                    value={form[f.key] ?? ""}
                    onChange={(e) => setField(f.key, e.target.value)}
                    placeholder="—"
                    className="h-8 text-sm text-center"
                  />
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-border/40">
              <Button variant="outline" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleSubmit}
                disabled={mutation.isPending || saved}
              >
                {saved ? (
                  <><CheckCircle className="w-3.5 h-3.5 mr-1.5 text-emerald-400" />Saved</>
                ) : mutation.isPending ? (
                  <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />Saving…</>
                ) : (
                  "Save Stats"
                )}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ─── Game Card ────────────────────────────────────────────────────────────────

function GameCard({ game }: {
  game: {
    id: number; sport: string; date: string; homeTeam: string; awayTeam: string;
    homeScore?: number | null; awayScore?: number | null; isCompleted: boolean;
    status?: string | null; venue?: string | null; startTime?: string | null;
  }
}) {
  const [expanded, setExpanded] = useState(false);
  const [playByPlayExpanded, setPlayByPlayExpanded] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  const homeWon = game.isCompleted && game.homeScore != null && game.awayScore != null && game.homeScore > game.awayScore;
  const awayWon = game.isCompleted && game.homeScore != null && game.awayScore != null && game.awayScore > game.homeScore;

  return (
    <div className="border border-border rounded-lg overflow-hidden bg-card hover:border-primary/30 transition-colors">
      <div className="p-4">
        {/* Meta row */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`text-[10px] font-bold uppercase tracking-wider ${SPORT_COLORS[game.sport] ?? "text-muted-foreground"}`}>
              {game.sport}
            </span>
            <span className="text-muted-foreground/40">·</span>
            <span className="text-xs text-muted-foreground">{game.date}</span>
            {game.venue && (
              <>
                <span className="text-muted-foreground/40 hidden sm:inline">·</span>
                <span className="text-xs text-muted-foreground hidden sm:flex items-center gap-1">
                  <MapPin className="w-3 h-3" />{game.venue}
                </span>
              </>
            )}
          </div>
          <StatusBadge status={game.status ?? null} isCompleted={game.isCompleted} />
        </div>

        {/* Teams + Score */}
        <div className="mt-3 flex items-center justify-between gap-2">
          <div className="flex-1 space-y-1.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm">{game.homeTeam}</span>
                <span className="text-[10px] text-muted-foreground/60 uppercase">Home</span>
              </div>
              {game.isCompleted && game.homeScore != null && (
                <span className={`text-lg font-bold tabular-nums ${homeWon ? "text-foreground" : "text-muted-foreground"}`}>
                  {game.homeScore}
                </span>
              )}
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm">{game.awayTeam}</span>
                <span className="text-[10px] text-muted-foreground/60 uppercase">Away</span>
              </div>
              {game.isCompleted && game.awayScore != null && (
                <span className={`text-lg font-bold tabular-nums ${awayWon ? "text-foreground" : "text-muted-foreground"}`}>
                  {game.awayScore}
                </span>
              )}
            </div>
          </div>

          {!game.isCompleted && (
            <div className="text-right">
              {game.startTime ? (
                <div className="flex items-center gap-1 text-muted-foreground text-xs">
                  <Clock className="w-3 h-3" />
                  {new Date(game.startTime).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                </div>
              ) : (
                <div className="flex items-center gap-1 text-muted-foreground text-xs">
                  <Calendar className="w-3 h-3" />TBD
                </div>
              )}
            </div>
          )}
        </div>

        {/* Action buttons */}
        <div className="mt-3 flex items-center gap-3">
          {game.isCompleted && !isTennisLeague(game.sport) && (
            <button
              onClick={() => setExpanded(!expanded)}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary transition-colors"
            >
              <Users className="w-3 h-3" />
              {expanded ? "Hide" : "View"} Box Score
              {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          )}
          <button
            onClick={() => {
              const nextOpen = !playByPlayExpanded;
              setPlayByPlayExpanded(nextOpen);
              if (nextOpen) trackEvent("game_play_by_play_viewed", { sport: game.sport, source: "schedule" });
            }}
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary transition-colors"
          >
            <ListOrdered className="w-3 h-3" />
            {playByPlayExpanded ? "Hide Play-by-Play" : "View Play-by-Play"}
          </button>
          <button
            onClick={() => setModalOpen(true)}
            disabled={isTennisLeague(game.sport)}
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary transition-colors"
          >
            <ClipboardEdit className="w-3 h-3" />
            {isTennisLeague(game.sport) ? "Detailed tennis stats not yet supported" : "Add / Edit Player Stats"}
          </button>
        </div>
      </div>

      {expanded && <BoxScoreTable gameId={game.id} sport={game.sport} />}
      {playByPlayExpanded && <GamePlayByPlayTimeline gameId={game.id} />}

      <PlayerStatsModal
        game={game}
        open={modalOpen}
        onClose={() => setModalOpen(false)}
      />
    </div>
  );
}

// ─── Schedule Page ────────────────────────────────────────────────────────────

export default function Schedule() {
  const [sport, setSport] = useState<Sport>("All");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("All");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [teamSearch, setTeamSearch] = useState<string>("");
  const [teamQuery, setTeamQuery] = useState<string>("");

  // Debounce team input so we don't fire a request on every keystroke
  useEffect(() => {
    const t = setTimeout(() => setTeamQuery(teamSearch.trim()), 350);
    return () => clearTimeout(t);
  }, [teamSearch]);

  const hasDateFilter = dateFrom || dateTo;

  const { data: games, isLoading } = useListGames({
    sport: sport !== "All" ? sport : undefined,
    team: teamQuery || undefined,
    ...scheduleDateRange(dateFrom, dateTo),
    limit: hasDateFilter || teamQuery ? 500 : 300,
  });

  const filtered = (games ?? []).filter((g) => {
    if (statusFilter === "Upcoming") return !g.isCompleted;
    if (statusFilter === "Completed") return g.isCompleted;
    return true;
  });

  const upcoming = filtered
    .filter((g) => !g.isCompleted)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  const completed = filtered
    .filter((g) => g.isCompleted)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const combined =
    statusFilter === "Upcoming" ? upcoming :
    statusFilter === "Completed" ? completed :
    [...upcoming, ...completed];

  const seenIds = new Set<number>();
  const ordered = combined.filter((g) => {
    if (seenIds.has(g.id)) return false;
    seenIds.add(g.id);
    return true;
  });

  return (
    <div className="space-y-6 min-w-0">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-foreground">Schedule</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Game schedule, results, and box scores across all leagues
        </p>
      </div>

      <WeekCalendar
        sport={sport !== "All" ? sport : undefined}
        team={teamQuery || undefined}
        selectedDate={dateFrom && dateFrom === dateTo ? dateFrom : null}
        onSelectDate={(iso) => { setDateFrom(iso); setDateTo(iso); }}
      />

      {/* Sport tabs */}
      <div className="flex gap-1.5 flex-wrap">
        {SPORTS.map((s) => (
          <button
            key={s}
            onClick={() => setSport(s)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              sport === s
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground"
            }`}
          >
            {leagueLabel(s)}
          </button>
        ))}
      </div>

      {/* Team search */}
      <div className="relative w-full max-w-xs">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
        <input
          type="text"
          value={teamSearch}
          onChange={(e) => setTeamSearch(e.target.value)}
          placeholder="Filter by team name…"
          className="w-full pl-8 pr-8 py-1.5 rounded-md text-xs bg-muted border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
        />
        {teamSearch && (
          <button
            onClick={() => setTeamSearch("")}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
            aria-label="Clear team filter"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Date range picker */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-muted-foreground">From</span>
          <div className="relative">
            <Calendar className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="pl-8 pr-3 py-1.5 rounded-md text-xs bg-muted border border-border text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-muted-foreground">To</span>
          <div className="relative">
            <Calendar className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="pl-8 pr-3 py-1.5 rounded-md text-xs bg-muted border border-border text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
        </div>
        {hasDateFilter && (
          <button
            onClick={() => { setDateFrom(""); setDateTo(""); }}
            className="px-2.5 py-1.5 rounded-md text-xs text-muted-foreground hover:text-foreground bg-muted hover:bg-muted/80 transition-colors"
          >
            Clear
          </button>
        )}
        {!hasDateFilter && (
          <span className="text-xs text-muted-foreground">
            Showing games through today. Choose dates to view future games.
          </span>
        )}
      </div>

      {/* Status tabs */}
      <div className="flex gap-1 bg-muted/30 p-1 rounded-lg w-fit">
        {(["All", "Upcoming", "Completed"] as StatusFilter[]).map((s) => (
          <button
            key={s}
            onClick={() => setStatusFilter(s)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              statusFilter === s
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {s}
            {s !== "All" && (
              <span className="ml-1.5 text-[10px] text-muted-foreground/70">
                ({s === "Upcoming" ? upcoming.length : completed.length})
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Game list */}
      {isLoading ? (
        <div className="space-y-3">
          {[...Array(6)].map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-lg" />
          ))}
        </div>
      ) : ordered.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          <Calendar className="w-10 h-10 mx-auto mb-3 opacity-40" />
          <p className="text-sm">No games found for the selected filters.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {ordered.map((game) => (
            <GameCard key={game.id} game={game as Parameters<typeof GameCard>[0]["game"]} />
          ))}
        </div>
      )}
    </div>
  );
}
