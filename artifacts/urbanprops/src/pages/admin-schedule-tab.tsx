import { LEAGUE_CODES, leagueLabel } from "@/lib/leagues";
import { useEffect, useState } from "react";
import { GameSeasonFields } from "@/components/game-season-fields";
import type { GamePhase, GamePlayByPlayEvent, GamePlayByPlayInput } from "@workspace/api-client-react";
import { trackEvent } from "@/lib/analytics";
import {
  useAdminListGames, useAdminUpdateGame, useAdminDeleteGame,
  useAdminFindGameDuplicates, useAdminMergeDuplicateGames,
  useAdminGetGameLogs, useAdminUpdateGameLog, useAdminDeleteGameLog,
  useAdminCreateGame,
  getAdminListGamesQueryKey, getAdminGetGameLogsQueryKey,
  useGetGameEligiblePlayers, useUpsertGamePlayerLog,
  useGetGamePlayByPlay, useAdminCreateGamePlayByPlayEvent,
  useAdminUpdateGamePlayByPlayEvent, useAdminDeleteGamePlayByPlayEvent,
  getGetGamePlayByPlayQueryKey,
  type Game, type AdminGameLog, type GameDuplicateCandidate,
} from "@workspace/api-client-react";
import { statCols, numStat, formatStatValue, statInputStep, type StatCol } from "@/lib/statCols";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Pencil, Trash2, CalendarDays, RefreshCw, CheckCircle2, X, Loader2, ClipboardList, Plus, Search, AlertTriangle, GitMerge, ListOrdered,
} from "lucide-react";

const SPORTS = LEAGUE_CODES;

const TEAMS_BY_SPORT: Record<string, string[]> = {
  NBA: [
    "Atlanta Hawks", "Boston Celtics", "Brooklyn Nets", "Charlotte Hornets",
    "Chicago Bulls", "Cleveland Cavaliers", "Dallas Mavericks", "Denver Nuggets",
    "Detroit Pistons", "Golden State Warriors", "Houston Rockets", "Indiana Pacers",
    "Los Angeles Clippers", "Los Angeles Lakers", "Memphis Grizzlies", "Miami Heat",
    "Milwaukee Bucks", "Minnesota Timberwolves", "New Orleans Pelicans", "New York Knicks",
    "Oklahoma City Thunder", "Orlando Magic", "Philadelphia 76ers", "Phoenix Suns",
    "Portland Trail Blazers", "Sacramento Kings", "San Antonio Spurs", "Toronto Raptors",
    "Utah Jazz", "Washington Wizards",
  ],
  WNBA: [
    "Atlanta Dream", "Chicago Sky", "Connecticut Sun", "Dallas Wings",
    "Golden State Valkyries", "Indiana Fever", "Las Vegas Aces", "Los Angeles Sparks",
    "Minnesota Lynx", "New York Liberty", "Phoenix Mercury", "Portland Fire",
    "Seattle Storm", "Toronto Tempo", "Washington Mystics",
  ],
  NFL: [
    "Arizona Cardinals", "Atlanta Falcons", "Baltimore Ravens", "Buffalo Bills",
    "Carolina Panthers", "Chicago Bears", "Cincinnati Bengals", "Cleveland Browns",
    "Dallas Cowboys", "Denver Broncos", "Detroit Lions", "Green Bay Packers",
    "Houston Texans", "Indianapolis Colts", "Jacksonville Jaguars", "Kansas City Chiefs",
    "Las Vegas Raiders", "Los Angeles Chargers", "Los Angeles Rams", "Miami Dolphins",
    "Minnesota Vikings", "New England Patriots", "New Orleans Saints", "New York Giants",
    "New York Jets", "Philadelphia Eagles", "Pittsburgh Steelers", "San Francisco 49ers",
    "Seattle Seahawks", "Tampa Bay Buccaneers", "Tennessee Titans", "Washington Commanders",
  ],
  MLB: [
    "Arizona Diamondbacks", "Atlanta Braves", "Baltimore Orioles", "Boston Red Sox",
    "Chicago Cubs", "Chicago White Sox", "Cincinnati Reds", "Cleveland Guardians",
    "Colorado Rockies", "Detroit Tigers", "Houston Astros", "Kansas City Royals",
    "Los Angeles Angels", "Los Angeles Dodgers", "Miami Marlins", "Milwaukee Brewers",
    "Minnesota Twins", "New York Mets", "New York Yankees", "Oakland Athletics",
    "Philadelphia Phillies", "Pittsburgh Pirates", "San Diego Padres", "San Francisco Giants",
    "Seattle Mariners", "St. Louis Cardinals", "Tampa Bay Rays", "Texas Rangers",
    "Toronto Blue Jays", "Washington Nationals",
  ],
};

function TeamSelect({
  sport, value, onChange, label,
}: { sport: string; value: string; onChange: (v: string) => void; label: string }) {
  const teams = TEAMS_BY_SPORT[sport.toUpperCase()] ?? [];
  if (!teams.length) return (
    <div className="space-y-1">
      <label className="text-xs text-muted-foreground">{label}</label>
      <Input value={value} onChange={e => onChange(e.target.value)} placeholder="Full team or competitor name" className="h-8 text-sm" />
    </div>
  );
  const options = teams.includes(value) ? teams : [value, ...teams].filter(Boolean);

  return (
    <div className="space-y-1">
      <label className="text-xs text-muted-foreground">{label}</label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="h-8 text-sm w-full">
          <SelectValue placeholder="Select team…" />
        </SelectTrigger>
        <SelectContent className="max-h-60">
          {options.map(t => (
            <SelectItem key={t} value={t}>{t}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

// ─── Edit Game Modal ──────────────────────────────────────────────────────────
function EditGameModal({ game, onClose }: { game: Game; onClose: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const update = useAdminUpdateGame();

  const [homeTeam,   setHomeTeam]   = useState(game.homeTeam);
  const [awayTeam,   setAwayTeam]   = useState(game.awayTeam);
  const [homeScore,  setHomeScore]  = useState(game.homeScore?.toString() ?? "");
  const [awayScore,  setAwayScore]  = useState(game.awayScore?.toString() ?? "");
  const [date,       setDate]       = useState(game.date);
  const [status,     setStatus]     = useState(game.status ?? "");
  const [completed,  setCompleted]  = useState(game.isCompleted);
  const [season, setSeason] = useState(game.season?.toString() ?? "");
  const [phase, setPhase] = useState<GamePhase>(game.phase ?? "unknown");

  const save = async () => {
    try {
      await update.mutateAsync({
        gameId: game.id,
        data: {
          homeTeam,
          awayTeam,
          homeScore: homeScore !== "" ? parseInt(homeScore, 10) : null,
          awayScore: awayScore !== "" ? parseInt(awayScore, 10) : null,
          date,
          status: status || null,
          isCompleted: completed,
          season: season === "" ? null : Number(season),
          phase,
        },
      });
      toast({ title: "Game updated" });
      await qc.invalidateQueries();
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to update game";
      toast({ title: "Error", description: msg, variant: "destructive" });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="bg-card border border-border rounded-xl p-6 w-full max-w-lg space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-foreground">Edit Game</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X className="w-5 h-5" /></button>
        </div>
        <GameSeasonFields season={season} setSeason={setSeason} phase={phase} setPhase={setPhase} />
        <div className="grid grid-cols-2 gap-3">
          <TeamSelect sport={game.sport} value={homeTeam} onChange={setHomeTeam} label="Home Team" />
          <TeamSelect sport={game.sport} value={awayTeam} onChange={setAwayTeam} label="Away Team" />
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Home Score</label>
            <Input type="number" value={homeScore} onChange={e => setHomeScore(e.target.value)} className="h-8 text-sm" placeholder="—" />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Away Score</label>
            <Input type="number" value={awayScore} onChange={e => setAwayScore(e.target.value)} className="h-8 text-sm" placeholder="—" />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Date</label>
            <Input type="date" value={date} onChange={e => setDate(e.target.value)} className="h-8 text-sm" />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Status</label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="h-8 text-sm"><SelectValue placeholder="Select status" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="scheduled">Scheduled</SelectItem>
                <SelectItem value="final">Final</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
          <input type="checkbox" checked={completed} onChange={e => setCompleted(e.target.checked)} className="w-4 h-4 accent-primary" />
          <span className="text-foreground">Box score complete</span>
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" onClick={save} disabled={update.isPending}>
            {update.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
            Save Changes
          </Button>
        </div>
      </div>
    </div>
  );
}

// ─── Edit Log Row (inline) ────────────────────────────────────────────────────
function EditLogRow({
  log, sport, onDone,
}: { log: AdminGameLog; sport: string; onDone: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const update = useAdminUpdateGameLog();
  const cols = statCols(sport);

  const [vals, setVals] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const c of cols) {
      const v = log[c.key];
      init[c.key] = v != null ? formatStatValue(c.key, v) : "";
    }
    return init;
  });

  const save = async () => {
    try {
      const data: Record<string, number | null> = {};
      for (const c of cols) data[c.key] = numStat(c.key, vals[c.key]);
      await update.mutateAsync({ logId: log.id, data: data as any });
      trackEvent("box_score_log_saved", { sport, action: "edited", source: "admin_schedule" });
      toast({ title: "Log updated" });
      await qc.invalidateQueries({ queryKey: getAdminGetGameLogsQueryKey(log.gameId) });
      onDone();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to update log";
      toast({ title: "Error", description: msg, variant: "destructive" });
    }
  };

  return (
    <tr className="bg-primary/5">
      <td colSpan={2} className="px-3 py-2 text-xs text-muted-foreground font-medium">
        {log.playerName} <span className="opacity-60">({log.playerTeam})</span>
      </td>
      {cols.map(c => (
        <td key={c.key} className="px-1 py-2">
          <Input
            type="number"
            step={statInputStep(c.key)}
            value={vals[c.key]}
            onChange={e => setVals(v => ({ ...v, [c.key]: e.target.value }))}
            className="h-7 w-16 text-xs text-center px-1"
            placeholder="—"
          />
        </td>
      ))}
      <td className="px-2 py-2">
        <div className="flex gap-1">
          <Button size="sm" className="h-7 px-2 text-xs" onClick={save} disabled={update.isPending}>
            {update.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : "Save"}
          </Button>
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={onDone}>×</Button>
        </div>
      </td>
    </tr>
  );
}

// ─── Add Player Log Form ──────────────────────────────────────────────────────
function AddPlayerLogForm({ game, onAdded }: { game: Game; onAdded: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: eligible, isLoading: loadingPlayers } = useGetGameEligiblePlayers(game.id);
  const upsert = useUpsertGamePlayerLog();
  const cols = statCols(game.sport);

  const [playerId, setPlayerId] = useState<string>("");
  const [vals, setVals] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const c of cols) init[c.key] = "";
    return init;
  });

  const submit = async () => {
    const pid = parseInt(playerId, 10);
    if (!pid || isNaN(pid)) {
      toast({ title: "Select a player first", variant: "destructive" });
      return;
    }
    const data: Record<string, unknown> = { playerId: pid };
    for (const c of cols) data[c.key] = numStat(c.key, vals[c.key]);
    try {
      await upsert.mutateAsync({ gameId: game.id, data: data as any });
      trackEvent("box_score_log_saved", { sport: game.sport, action: "upserted", source: "admin_schedule" });
      toast({ title: "Player log saved" });
      await qc.invalidateQueries({ queryKey: getAdminGetGameLogsQueryKey(game.id) });
      setPlayerId("");
      setVals(() => {
        const reset: Record<string, string> = {};
        for (const c of cols) reset[c.key] = "";
        return reset;
      });
      onAdded();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to save log";
      toast({ title: "Error", description: msg, variant: "destructive" });
    }
  };

  return (
    <div className="px-5 py-4 border-t border-border space-y-3 bg-muted/10">
      <h3 className="text-sm font-semibold text-foreground">Add Player Log</h3>
      <div className="flex flex-wrap gap-2 items-end">
        <div className="space-y-1 min-w-[180px]">
          <label className="text-xs text-muted-foreground">Player</label>
          <Select value={playerId} onValueChange={setPlayerId}>
            <SelectTrigger className="h-8 text-sm" data-testid="player-select">
              <SelectValue placeholder={loadingPlayers ? "Loading…" : "Select player…"} />
            </SelectTrigger>
            <SelectContent className="max-h-60">
              {(eligible ?? []).map(p => (
                <SelectItem key={p.id} value={String(p.id)}>
                  {p.name} <span className="text-muted-foreground text-xs">({p.team})</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {cols.map(c => (
          <div key={c.key} className="space-y-1">
            <label className="text-xs text-muted-foreground">{c.label}</label>
            <Input
              type="number"
              step={statInputStep(c.key)}
              value={vals[c.key]}
              onChange={e => setVals(v => ({ ...v, [c.key]: e.target.value }))}
              className="h-8 w-16 text-sm text-center px-1"
              placeholder="—"
              data-testid={`stat-${c.key}`}
            />
          </div>
        ))}
        <Button
          size="sm"
          onClick={submit}
          disabled={upsert.isPending || !playerId}
          className="h-8 self-end"
          data-testid="add-player-log-btn"
        >
          {upsert.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Plus className="w-4 h-4 mr-1" />}
          Add
        </Button>
      </div>
    </div>
  );
}

// ─── Game Play-by-Play Editor ─────────────────────────────────────────────────
function PlayByPlayModal({ game, onClose }: { game: Game; onClose: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: events = [], isLoading, isError } = useGetGamePlayByPlay(game.id);
  const { data: eligiblePlayers = [] } = useGetGameEligiblePlayers(game.id);
  const createEvent = useAdminCreateGamePlayByPlayEvent();
  const updateEvent = useAdminUpdateGamePlayByPlayEvent();
  const deleteEvent = useAdminDeleteGamePlayByPlayEvent();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [segment, setSegment] = useState("1st");
  const [sequence, setSequence] = useState("1");
  const [gameClock, setGameClock] = useState("");
  const [description, setDescription] = useState("");
  const [team, setTeam] = useState("none");
  const [playerId, setPlayerId] = useState("none");
  const busy = createEvent.isPending || updateEvent.isPending || deleteEvent.isPending;
  const editingEvent = events.find(event => event.id === editingId);
  const selectedHistoricalPlayer = editingEvent?.playerId != null &&
    !eligiblePlayers.some(player => player.id === editingEvent.playerId)
    ? editingEvent
    : null;

  useEffect(() => {
    if (editingId === null) {
      setSequence(String(Math.max(0, ...events.map(event => event.sequence)) + 1));
    }
  }, [events, editingId]);

  const resetForm = () => {
    setEditingId(null);
    setSegment("1st");
    setGameClock("");
    setDescription("");
    setTeam("none");
    setPlayerId("none");
  };

  const edit = (event: GamePlayByPlayEvent) => {
    setEditingId(event.id);
    setSegment(event.segment);
    setSequence(String(event.sequence));
    setGameClock(event.gameClock ?? "");
    setDescription(event.description);
    setTeam(event.team ?? "none");
    setPlayerId(event.playerId == null ? "none" : String(event.playerId));
  };

  const save = async () => {
    const parsedSequence = Number(sequence);
    const data: GamePlayByPlayInput = {
      segment: segment.trim(),
      sequence: parsedSequence,
      gameClock: gameClock.trim() || null,
      description: description.trim(),
      team: team === "none" ? null : team,
      playerId: playerId === "none" ? null : Number(playerId),
    };
    if (!data.segment || !data.description || !Number.isInteger(parsedSequence) || parsedSequence < 1) {
      toast({ title: "Check the play details", description: "Period, play order, and description are required.", variant: "destructive" });
      return;
    }

    try {
      if (editingId === null) {
        await createEvent.mutateAsync({ gameId: game.id, data });
        trackEvent("game_play_by_play_saved", { sport: game.sport, action: "created" });
        toast({ title: "Play added" });
      } else {
        await updateEvent.mutateAsync({ gameId: game.id, eventId: editingId, data });
        trackEvent("game_play_by_play_saved", { sport: game.sport, action: "updated" });
        toast({ title: "Play updated" });
      }
      await qc.invalidateQueries({ queryKey: getGetGamePlayByPlayQueryKey(game.id) });
      resetForm();
    } catch (err: unknown) {
      toast({
        title: "Could not save play",
        description: err instanceof Error ? err.message : "Please check the game, team, and player details.",
        variant: "destructive",
      });
    }
  };

  const remove = async (event: GamePlayByPlayEvent) => {
    if (!confirm(`Delete play ${event.sequence}: ${event.description}?`)) return;
    try {
      await deleteEvent.mutateAsync({ gameId: game.id, eventId: event.id });
      trackEvent("game_play_by_play_saved", { sport: game.sport, action: "deleted" });
      toast({ title: "Play deleted" });
      if (editingId === event.id) resetForm();
      await qc.invalidateQueries({ queryKey: getGetGamePlayByPlayQueryKey(game.id) });
    } catch (err: unknown) {
      toast({
        title: "Could not delete play",
        description: err instanceof Error ? err.message : "Please try again.",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="bg-card border border-border rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-border p-5">
          <div>
            <h2 className="text-lg font-semibold">Play-by-Play</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {game.date} · {game.awayTeam} at {game.homeTeam}
            </p>
          </div>
          <button onClick={onClose} className="rounded p-1 text-muted-foreground hover:text-foreground" aria-label="Close play-by-play editor">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-5">
          <section className="rounded-lg border border-border p-4">
            <h3 className="mb-3 text-sm font-semibold">{editingId === null ? "Add a play" : `Edit play ${sequence}`}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground" htmlFor="play-segment">Period / segment</label>
                <Input id="play-segment" value={segment} onChange={event => setSegment(event.target.value)} placeholder="Q1, 1st inning, Set 2" maxLength={40} />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground" htmlFor="play-sequence">Play order</label>
                <Input id="play-sequence" type="number" min="1" step="1" value={sequence} onChange={event => setSequence(event.target.value)} />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground" htmlFor="play-clock">Game clock (optional)</label>
                <Input id="play-clock" value={gameClock} onChange={event => setGameClock(event.target.value)} placeholder="10:32" maxLength={20} />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground">Team (optional)</label>
                <Select value={team} onValueChange={setTeam}>
                  <SelectTrigger><SelectValue placeholder="No team" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No team</SelectItem>
                    <SelectItem value={game.homeTeam}>{game.homeTeam}</SelectItem>
                    <SelectItem value={game.awayTeam}>{game.awayTeam}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label className="text-xs text-muted-foreground">Player (optional)</label>
                <Select value={playerId} onValueChange={setPlayerId}>
                  <SelectTrigger><SelectValue placeholder="No player" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No player</SelectItem>
                    {selectedHistoricalPlayer?.playerId != null && (
                      <SelectItem value={String(selectedHistoricalPlayer.playerId)}>
                        {selectedHistoricalPlayer.playerName ?? "Previously attributed player"} · {selectedHistoricalPlayer.team ?? "previous team"}
                      </SelectItem>
                    )}
                    {eligiblePlayers.map(player => (
                      <SelectItem key={player.id} value={String(player.id)}>
                        {player.name} · {player.team}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label className="text-xs text-muted-foreground" htmlFor="play-description">What happened?</label>
                <Textarea
                  id="play-description"
                  value={description}
                  onChange={event => setDescription(event.target.value)}
                  placeholder="Describe the play"
                  maxLength={600}
                  rows={3}
                />
                <p className="text-right text-[10px] text-muted-foreground">{description.length}/600</p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              {editingId !== null && <Button size="sm" variant="outline" onClick={resetForm}>Cancel edit</Button>}
              <Button size="sm" onClick={() => void save()} disabled={busy}>
                {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />}
                {editingId === null ? "Add play" : "Save changes"}
              </Button>
            </div>
          </section>

          <section>
            <h3 className="mb-3 text-sm font-semibold">Game events</h3>
            {isLoading ? (
              <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
            ) : isError ? (
              <p className="py-6 text-center text-sm text-destructive">Could not load this game’s events.</p>
            ) : !events.length ? (
              <p className="rounded-md border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
                No plays entered yet. Add the first event above.
              </p>
            ) : (
              <ol className="space-y-2">
                {events.map(event => (
                  <li key={event.id} className="flex items-start gap-3 rounded-md border border-border p-3">
                    <div className="min-w-16 text-xs text-muted-foreground">
                      <div className="font-semibold text-foreground">{event.segment}</div>
                      <div>Play {event.sequence}</div>
                      {event.gameClock && <div>{event.gameClock}</div>}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm">{event.description}</p>
                      {(event.team || event.playerName) && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {[event.playerName, event.team].filter(Boolean).join(" · ")}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => edit(event)} disabled={busy}>Edit</Button>
                      <Button size="sm" variant="destructive" className="h-7 px-2 text-xs" onClick={() => void remove(event)} disabled={busy}>
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        <div className="flex justify-end border-t border-border p-4">
          <Button variant="outline" onClick={onClose}>Close</Button>
        </div>
      </div>
    </div>
  );
}

// ─── Boxscore Modal ───────────────────────────────────────────────────────────
function BoxscoreModal({ game, onClose }: { game: Game; onClose: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: logs, isLoading } = useAdminGetGameLogs(game.id);
  const delLog = useAdminDeleteGameLog();
  const updateGame = useAdminUpdateGame();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [homeScore, setHomeScore] = useState(game.homeScore?.toString() ?? "");
  const [awayScore, setAwayScore] = useState(game.awayScore?.toString() ?? "");
  const [scoreSaved, setScoreSaved] = useState(false);

  const sport = game.sport;
  const cols = statCols(sport);

  const saveScore = async () => {
    try {
      await updateGame.mutateAsync({
        gameId: game.id,
        data: {
          homeTeam: game.homeTeam,
          awayTeam: game.awayTeam,
          date: game.date,
          homeScore: homeScore !== "" ? parseInt(homeScore, 10) : null,
          awayScore: awayScore !== "" ? parseInt(awayScore, 10) : null,
          isCompleted: game.isCompleted,
        },
      });
      await qc.invalidateQueries({ queryKey: getAdminListGamesQueryKey() });
      setScoreSaved(true);
      setTimeout(() => setScoreSaved(false), 2000);
      toast({ title: "Final score saved" });
    } catch (err: unknown) {
      toast({ title: "Error", description: err instanceof Error ? err.message : "Failed", variant: "destructive" });
    }
  };

  const handleDelete = async (logId: number, name: string) => {
    if (!confirm(`Delete log for ${name}?`)) return;
    try {
      await delLog.mutateAsync({ logId });
      toast({ title: `Log for ${name} deleted` });
      await qc.invalidateQueries({ queryKey: getAdminGetGameLogsQueryKey(game.id) });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to delete log";
      toast({ title: "Error", description: msg, variant: "destructive" });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="bg-card border border-border rounded-xl w-full max-w-5xl max-h-[90vh] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <div>
            <h2 className="text-lg font-bold text-foreground">
              Boxscore — {game.homeTeam} vs {game.awayTeam}
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">{game.date} · {game.sport}</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Final Score Bar */}
        <div className="px-5 py-3 border-b border-border bg-muted/10 shrink-0">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Final Score</span>
            <div className="flex items-center gap-2">
              <span className="text-sm text-foreground font-medium w-40 truncate">{game.homeTeam}</span>
              <Input
                type="number"
                value={homeScore}
                onChange={e => setHomeScore(e.target.value)}
                className="h-8 w-16 text-sm text-center px-1"
                placeholder="—"
              />
            </div>
            <span className="text-muted-foreground text-sm">–</span>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                value={awayScore}
                onChange={e => setAwayScore(e.target.value)}
                className="h-8 w-16 text-sm text-center px-1"
                placeholder="—"
              />
              <span className="text-sm text-foreground font-medium w-40 truncate">{game.awayTeam}</span>
            </div>
            <Button size="sm" onClick={saveScore} disabled={updateGame.isPending || (!homeScore && !awayScore)} className="h-8">
              {updateGame.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : null}
              {scoreSaved ? "Saved ✓" : "Save Score"}
            </Button>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-auto flex-1 p-2 min-h-0">
          {isLoading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : !logs?.length ? (
            <div className="text-center py-10 text-muted-foreground text-sm">
              No player logs for this game yet.
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left px-3 py-2 text-muted-foreground">Player</th>
                  <th className="text-left px-3 py-2 text-muted-foreground">Team</th>
                  {cols.map(c => (
                    <th key={c.key} className="text-right px-2 py-2 text-muted-foreground">{c.label}</th>
                  ))}
                  <th className="text-right px-2 py-2 text-muted-foreground">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/30">
                {logs.map(log => (
                  <>
                    <tr key={log.id} className={`hover:bg-muted/20 ${editingId === log.id ? "opacity-30" : ""}`}>
                      <td className="px-3 py-2 font-medium text-foreground">{log.playerName}</td>
                      <td className="px-3 py-2 text-muted-foreground">{log.playerTeam ?? "—"}</td>
                      {cols.map(c => (
                        <td key={c.key} className="text-right px-2 py-2 tabular-nums text-foreground">
                          {log[c.key] != null ? formatStatValue(c.key, log[c.key]) : <span className="text-muted-foreground/40">—</span>}
                        </td>
                      ))}
                      <td className="text-right px-2 py-2">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => setEditingId(editingId === log.id ? null : log.id)}
                            className="p-1 rounded hover:bg-primary/20 text-primary"
                            title="Edit"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => handleDelete(log.id, log.playerName)}
                            className="p-1 rounded hover:bg-red-500/20 text-red-400"
                            title="Delete"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    {editingId === log.id && (
                      <EditLogRow
                        key={`edit-${log.id}`}
                        log={log}
                        sport={sport}
                        onDone={() => setEditingId(null)}
                      />
                    )}
                  </>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Add Player Log Form */}
        <div className="shrink-0">
          <AddPlayerLogForm game={game} onAdded={() => {}} />
        </div>

        <div className="px-5 py-3 border-t border-border shrink-0 flex justify-end">
          <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
        </div>
      </div>
    </div>
  );
}

// ─── Add Game Modal ───────────────────────────────────────────────────────────
function AddGameModal({ onClose }: { onClose: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const create = useAdminCreateGame();

  const [sport,      setSport]      = useState<string>("NBA");
  const [date,       setDate]       = useState("");
  const [homeTeam,   setHomeTeam]   = useState("");
  const [awayTeam,   setAwayTeam]   = useState("");
  const [homeScore,  setHomeScore]  = useState("");
  const [awayScore,  setAwayScore]  = useState("");
  const [status,     setStatus]     = useState("");
  const [completed,  setCompleted]  = useState(false);
  const [venue,      setVenue]      = useState("");
  const [season, setSeason] = useState("");
  const [phase, setPhase] = useState<GamePhase>("unknown");

  const save = async () => {
    if (!date || !homeTeam || !awayTeam) {
      toast({ title: "Date, Home Team, and Away Team are required", variant: "destructive" });
      return;
    }
    try {
      await create.mutateAsync({
        data: {
          sport,
          date,
          homeTeam,
          awayTeam,
          homeScore: homeScore !== "" ? parseInt(homeScore, 10) : null,
          awayScore: awayScore !== "" ? parseInt(awayScore, 10) : null,
          status:    status || null,
          isCompleted: completed,
          venue:     venue || null,
          season: season === "" ? null : Number(season),
          phase,
        },
      });
      toast({ title: "Game created" });
      await qc.invalidateQueries();
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to create game";
      toast({ title: "Error", description: msg, variant: "destructive" });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="bg-card border border-border rounded-xl p-6 w-full max-w-lg space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-foreground">New Game</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X className="w-5 h-5" /></button>
        </div>
        <GameSeasonFields season={season} setSeason={setSeason} phase={phase} setPhase={setPhase} />
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">Sport</label>
          <Select value={sport} onValueChange={setSport}>
            <SelectTrigger className="h-8 text-sm w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SPORTS.map(s => <SelectItem key={s} value={s}>{leagueLabel(s)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <TeamSelect sport={sport} value={homeTeam} onChange={setHomeTeam} label="Home Team" />
          <TeamSelect sport={sport} value={awayTeam} onChange={setAwayTeam} label="Away Team" />
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Date</label>
            <Input type="date" value={date} onChange={e => setDate(e.target.value)} className="h-8 text-sm" />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Status <span className="opacity-60">(optional)</span></label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="h-8 text-sm"><SelectValue placeholder="Select status" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="scheduled">Scheduled</SelectItem>
                <SelectItem value="final">Final</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Home Score <span className="opacity-60">(optional)</span></label>
            <Input type="number" value={homeScore} onChange={e => setHomeScore(e.target.value)} className="h-8 text-sm" placeholder="—" />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Away Score <span className="opacity-60">(optional)</span></label>
            <Input type="number" value={awayScore} onChange={e => setAwayScore(e.target.value)} className="h-8 text-sm" placeholder="—" />
          </div>
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">Venue <span className="opacity-60">(optional)</span></label>
          <Input value={venue} onChange={e => setVenue(e.target.value)} className="h-8 text-sm" placeholder="Arena or stadium name" />
        </div>
        <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
          <input type="checkbox" checked={completed} onChange={e => setCompleted(e.target.checked)} className="w-4 h-4 accent-primary" />
          <span className="text-foreground">Box score complete</span>
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" onClick={save} disabled={create.isPending}>
            {create.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Plus className="w-4 h-4 mr-1" />}
            Create Game
          </Button>
        </div>
      </div>
    </div>
  );
}

// ─── Schedule Tab (main) ──────────────────────────────────────────────────────
export function ScheduleTab() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [sport,    setSport]    = useState("WNBA");
  const [team,     setTeam]     = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo,   setDateTo]   = useState("");
  const [loaded,   setLoaded]   = useState(false);
  const [scanDuplicates, setScanDuplicates] = useState(false);
  const [showReviewedGames, setShowReviewedGames] = useState(false);

  const { data: games, isLoading, refetch } = useAdminListGames(
    loaded ? { sport, team: team.trim() || undefined, dateFrom: dateFrom || undefined, dateTo: dateTo || undefined, limit: dateFrom || dateTo || team ? 2000 : 200 } : undefined,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { query: { enabled: loaded } as any }
  );
  const {
    data: duplicateCandidates = [],
    isLoading: scanningDuplicates,
    refetch: refetchDuplicates,
  } = useAdminFindGameDuplicates(
    { sport },
    { query: { enabled: scanDuplicates } as any }
  );

  const delGame  = useAdminDeleteGame();
  const updateGame = useAdminUpdateGame();
  const mergeGame = useAdminMergeDuplicateGames();
  const [addingGame,    setAddingGame]    = useState(false);
  const [editGame,      setEditGame]      = useState<Game | null>(null);
  const [boxscoreGame,  setBoxscoreGame]  = useState<Game | null>(null);
  const [playByPlayGame, setPlayByPlayGame] = useState<Game | null>(null);
  const duplicateReview = duplicateCandidates as GameDuplicateCandidate[];
  const visibleDuplicateReview = showReviewedGames
    ? duplicateReview
    : duplicateReview.filter(pair => !(pair.firstGame.adminVerified && pair.secondGame.adminVerified));

  const handleDelete = async (game: Game) => {
    if (!confirm(`Delete game: ${game.homeTeam} vs ${game.awayTeam} (${game.date}) and all its logs?`)) return;
    try {
      await delGame.mutateAsync({ gameId: game.id });
      toast({ title: "Game deleted" });
      await qc.invalidateQueries();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to delete game";
      toast({ title: "Error", description: msg, variant: "destructive" });
    }
  };

  const handleVerifyPair = async (pair: GameDuplicateCandidate, verified: boolean) => {
    try {
      await Promise.all([pair.firstGame, pair.secondGame].map(game =>
        updateGame.mutateAsync({ gameId: game.id, data: { adminVerified: verified } })
      ));
      toast({
        title: verified ? "Games marked correct" : "Review mark removed",
        description: verified
          ? "This pair is hidden from future duplicate scans. Its teams and date/time are protected from schedule imports; scores and status can still refresh."
          : "This pair will appear in future scans again, and schedule imports can update its date and matchup.",
      });
      await qc.invalidateQueries();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Could not update both games";
      toast({ title: "Error", description: msg, variant: "destructive" });
      await qc.invalidateQueries();
    }
  };

  const handleMergePair = async (keep: Game, merge: Game) => {
    const confirmed = window.confirm(
      `Keep game #${keep.id} (${keep.date}) and merge game #${merge.id} (${merge.date}) into it?\n\nPlayer box scores will be moved into the kept game. If a player has a log in both, existing values on the kept game's log stay and blank fields are filled from the other log. The duplicate game record will then be removed.`
    );
    if (!confirmed) return;
    try {
      const result = await mergeGame.mutateAsync({
        data: { keepGameId: keep.id, mergeGameId: merge.id },
      });
      toast({
        title: "Games merged",
        description: `${result.logsMoved} box score row${result.logsMoved === 1 ? "" : "s"} moved · ${result.logsCombined} overlapping row${result.logsCombined === 1 ? "" : "s"} combined. Game #${result.keptGameId} remains.`,
      });
      await qc.invalidateQueries();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to merge games";
      toast({ title: "Error", description: msg, variant: "destructive" });
    }
  };

  const load = () => {
    setLoaded(true);
    if (loaded) refetch();
  };

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-wrap gap-2 items-end">
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">Sport</label>
          <Select value={sport} onValueChange={setSport}>
            <SelectTrigger className="h-8 w-28 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SPORTS.map(s => <SelectItem key={s} value={s}>{leagueLabel(s)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">Team</label>
          <Input value={team} onChange={e => setTeam(e.target.value)} placeholder="e.g. Lakers" className="h-8 text-sm w-36" />
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">From</label>
          <Input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="h-8 text-sm w-36" />
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">To</label>
          <Input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="h-8 text-sm w-36" />
        </div>
        <Button size="sm" onClick={load} className="h-8">
          {isLoading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <RefreshCw className="w-4 h-4 mr-2" />}
          Load Games
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-8 gap-1.5"
          disabled={scanningDuplicates}
          onClick={() => {
            if (scanDuplicates) void refetchDuplicates();
            else setScanDuplicates(true);
          }}
        >
          {scanningDuplicates ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          Find Possible Duplicates
        </Button>
        <Button size="sm" variant="outline" onClick={() => setAddingGame(true)} className="h-8 gap-1.5 ml-auto">
          <Plus className="w-4 h-4" />
          New Game
        </Button>
      </div>

      {scanDuplicates && (
        <section className="space-y-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-4">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-foreground">Possible duplicate games</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Matches between the same teams within two days are listed for review. These are suggestions only—same-day games may be doubleheaders. Mark both games correct to hide the pair and protect its teams and date/time from schedule imports. Scores and status can still refresh. You can merge a confirmed duplicate to preserve its box scores, or delete it and its logs.
              </p>
            </div>
            <Button variant="outline" size="sm" className="h-7 shrink-0 text-xs" onClick={() => setShowReviewedGames(value => !value)}>
              {showReviewedGames ? "Hide marked correct" : "Show marked correct"}
            </Button>
            <Button variant="ghost" size="sm" className="h-7" onClick={() => setScanDuplicates(false)}>Hide</Button>
          </div>

          {scanningDuplicates ? (
            <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : visibleDuplicateReview.length === 0 ? (
            <p className="rounded-md border border-border/50 px-3 py-4 text-center text-sm text-muted-foreground">
              {duplicateReview.length > 0 ? "All possible matches are marked correct." : `No possible duplicates found for ${leagueLabel(sport)}.`}
            </p>
          ) : (
            <div className="space-y-2">
              <p className="text-xs font-medium text-amber-300">{visibleDuplicateReview.length} possible matchup pair{visibleDuplicateReview.length === 1 ? "" : "s"} shown</p>
              {visibleDuplicateReview.map(pair => {
                const { firstGame, secondGame, daysApart } = pair;
                const pairVerified = firstGame.adminVerified && secondGame.adminVerified;
                return (
                <div key={`${firstGame.id}-${secondGame.id}`} className="rounded-md border border-border/60 bg-background/50 p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-medium text-foreground">{firstGame.homeTeam} vs {firstGame.awayTeam}</div>
                    <Badge variant="outline" className="text-[10px] text-amber-300">
                      {daysApart === 0 ? "Same day · possible doubleheader" : `${daysApart} day${daysApart === 1 ? "" : "s"} apart`}
                    </Badge>
                  </div>
                  <div className="grid gap-2 md:grid-cols-2">
                    {[firstGame, secondGame].map(game => (
                      <div key={game.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border/40 px-2.5 py-2">
                        <div className="text-xs">
                          <div className="font-medium text-foreground">{game.date} · {game.homeTeam} vs {game.awayTeam}</div>
                          <div className="mt-0.5 text-muted-foreground">
                            Game #{game.id}
                            {game.adminVerified && " · marked correct"}
                            {game.homeScore != null && ` · ${game.homeScore}–${game.awayScore}`}
                            {game.venue && ` · ${game.venue}`}
                          </div>
                        </div>
                        <div className="flex shrink-0 gap-1">
                          <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" onClick={() => setEditGame(game)}>
                            <Pencil className="h-3 w-3" /> Correct date
                          </Button>
                          <Button size="sm" variant="destructive" className="h-7 gap-1 px-2 text-xs" onClick={() => handleDelete(game)} disabled={delGame.isPending}>
                            <Trash2 className="h-3 w-3" /> Delete
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 flex justify-end">
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1 text-xs"
                        disabled={mergeGame.isPending || delGame.isPending}
                        onClick={() => void handleMergePair(firstGame, secondGame)}
                      >
                        <GitMerge className="h-3 w-3" /> Merge, keep #{firstGame.id}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1 text-xs"
                        disabled={mergeGame.isPending || delGame.isPending}
                        onClick={() => void handleMergePair(secondGame, firstGame)}
                      >
                        <GitMerge className="h-3 w-3" /> Merge, keep #{secondGame.id}
                      </Button>
                      <Button
                        size="sm"
                        variant={pairVerified ? "secondary" : "outline"}
                        className="h-7 text-xs"
                        disabled={updateGame.isPending || mergeGame.isPending}
                        onClick={() => void handleVerifyPair(pair, !pairVerified)}
                      >
                        {pairVerified ? "Undo marked correct" : "Mark both games correct"}
                      </Button>
                    </div>
                  </div>
                </div>
              );
              })}
            </div>
          )}
        </section>
      )}

      {/* Table */}
      {!loaded ? (
        <div className="text-center py-12 text-muted-foreground text-sm border border-dashed border-border rounded-lg">
          <CalendarDays className="w-8 h-8 mx-auto mb-2 opacity-30" />
          Select filters and click Load Games to view schedule
        </div>
      ) : isLoading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      ) : !games?.length ? (
        <div className="text-center py-12 text-muted-foreground text-sm border border-dashed border-border rounded-lg">
          No games found for the selected filters.
        </div>
      ) : (
        <div className="border border-border rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/20">
                  <th className="text-left px-4 py-3 text-xs text-muted-foreground font-medium uppercase tracking-wider">Date</th>
                  <th className="text-left px-4 py-3 text-xs text-muted-foreground font-medium uppercase tracking-wider">Match</th>
                  <th className="text-center px-3 py-3 text-xs text-muted-foreground font-medium uppercase tracking-wider">Score</th>
                  <th className="text-center px-3 py-3 text-xs text-muted-foreground font-medium uppercase tracking-wider">Status</th>
                  <th className="text-center px-3 py-3 text-xs text-muted-foreground font-medium uppercase tracking-wider">Done</th>
                  <th className="text-right px-4 py-3 text-xs text-muted-foreground font-medium uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {games.map(game => (
                  <tr key={game.id} className="hover:bg-muted/10 transition-colors">
                    <td className="px-4 py-3 text-muted-foreground tabular-nums text-xs">{game.date}</td>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-foreground">{game.homeTeam}</span>
                      <span className="text-muted-foreground mx-2">vs</span>
                      <span className="font-semibold text-foreground">{game.awayTeam}</span>
                    </td>
                    <td className="px-3 py-3 text-center tabular-nums font-mono text-sm">
                      {game.homeScore != null
                        ? <span className="text-foreground">{game.homeScore}–{game.awayScore}</span>
                        : <span className="text-muted-foreground/40">—</span>}
                    </td>
                    <td className="px-3 py-3 text-center">
                      {game.status
                        ? <Badge variant="outline" className="text-[10px] capitalize">{game.status}</Badge>
                        : <span className="text-muted-foreground/40 text-xs">—</span>}
                    </td>
                    <td className="px-3 py-3 text-center">
                      {game.isCompleted
                        ? <CheckCircle2 className="w-4 h-4 text-emerald-400 mx-auto" />
                        : <span className="text-muted-foreground/30 text-xs">–</span>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => setBoxscoreGame(game)}
                          className="p-1.5 rounded hover:bg-blue-500/20 text-blue-400"
                          title="View/Edit Boxscore"
                        >
                          <ClipboardList className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setPlayByPlayGame(game)}
                          className="p-1.5 rounded hover:bg-violet-500/20 text-violet-400"
                          title="Manage Play-by-Play"
                          aria-label={`Manage play-by-play for ${game.awayTeam} at ${game.homeTeam}`}
                        >
                          <ListOrdered className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setEditGame(game)}
                          className="p-1.5 rounded hover:bg-primary/20 text-primary"
                          title="Edit Game"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDelete(game)}
                          className="p-1.5 rounded hover:bg-red-500/20 text-red-400"
                          title="Delete Game"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2 border-t border-border text-xs text-muted-foreground">
            {games.length} game{games.length !== 1 ? "s" : ""}
          </div>
        </div>
      )}

      {/* Modals */}
      {addingGame   && <AddGameModal                       onClose={() => setAddingGame(false)} />}
      {editGame     && <EditGameModal  game={editGame}     onClose={() => setEditGame(null)} />}
      {boxscoreGame && <BoxscoreModal  game={boxscoreGame} onClose={() => setBoxscoreGame(null)} />}
      {playByPlayGame && <PlayByPlayModal game={playByPlayGame} onClose={() => setPlayByPlayGame(null)} />}
    </div>
  );
}
