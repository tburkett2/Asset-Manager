import { LEAGUES } from "@/lib/leagues";
import { trackEvent } from "@/lib/analytics";
import { CaptureHealth } from "@/components/capture-health";
import React, { useState, useEffect, useRef } from "react";
import {
  useAdminListUsers, useAdminUpdateUserTier,
  useAdminListLeagues, useAdminCreateLeague, useAdminDeleteLeague,
  useAdminListTeams, useAdminCreateTeam, useAdminDeleteTeam,
  useAdminCreatePlayer, useAdminDeletePlayer, useAdminUpdatePlayer,
  useAdminListGames, useAdminImportGameBoxscore,
  useAdminImportPlayersCsv, useAdminImportScheduleCsv,
  useAdminRecalcProps, useRefreshOdds, useAdminWnbaTeamDiff, getAdminWnbaTeamDiffQueryKey,
  useAdminAiSeedPreview, useAdminAiSeedCommit,
  useAdminGetDuplicatePlayers, useAdminMergePlayers,
  useAdminEspnRosterPreview, useAdminEspnRosterCommit,
  useAdminImportLivePlayers, useAdminImportLiveSchedule, useAdminImportLiveBoxScores, useAdminImportAll,
   useAdminPreviewBoxScoreFormatBackfill, useAdminApplyBoxScoreFormatBackfill,
   useAdminGetLatestBoxScoreFormatBackfillJob, getAdminGetLatestBoxScoreFormatBackfillJobQueryKey,
   useAdminRetryBoxScoreFormatBackfillJob,
  useUpsertGamePlayerLog, useGetPlayerGameLogs,
  type AiSeedPreviewData, type AiSeedTeam, type AiSeedPlayer, type AiSeedGame,
  type DuplicatePlayerGroup,
  type EspnRosterPreviewData, type EspnRosterEntry, type EspnRosterDeactivateEntry,
   type LiveImportResult,
} from "@workspace/api-client-react";
import { statCols, num } from "@/lib/statCols";
import { useListPlayers } from "@workspace/api-client-react";
import { useMyRole } from "@/hooks/useMyRole";
import { TierGate } from "@/components/tier-gate";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import {
  Shield, Users, Building2, Trophy, Upload, RefreshCw,
  Trash2, Plus, ChevronDown, Database, Activity, Sparkles, CheckCircle2, GitMerge,
  Link as LinkIcon, UserPlus, UserCheck, UserMinus, AlertCircle, CloudDownload, Loader2,
  Image, Check, X, BarChart2, CalendarDays, ExternalLink, ArrowRightLeft, Search, ClipboardList,
} from "lucide-react";
import { Link } from "wouter";
import { ScheduleTab } from "./admin-schedule-tab";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";

type AdminTab = "users" | "players" | "leagues" | "teams" | "import" | "tools" | "ai-seed" | "dedup" | "espn-roster" | "live-import" | "schedule";

const TABS: { key: AdminTab; label: string; icon: any }[] = [
  { key: "live-import", label: "Live Import", icon: CloudDownload },
  { key: "schedule",    label: "Schedule",    icon: CalendarDays },
  { key: "ai-seed", label: "AI Seed", icon: Sparkles },
  { key: "espn-roster", label: "Update Rosters", icon: LinkIcon },
  { key: "dedup", label: "Dedup", icon: GitMerge },
  { key: "users", label: "Users", icon: Users },
  { key: "players", label: "Players", icon: Activity },
  { key: "leagues", label: "Leagues", icon: Trophy },
  { key: "teams", label: "Teams", icon: Building2 },
  { key: "import", label: "Data Import", icon: Upload },
  { key: "tools", label: "Tools", icon: Database },
];

const TIER_COLORS: Record<string, string> = {
  free: "bg-slate-700/50 text-slate-300 border-slate-600",
  premium: "bg-amber-500/20 text-amber-400 border-amber-500/30",
  admin: "bg-violet-500/20 text-violet-400 border-violet-500/30",
};

// ─── Users Tab ───────────────────────────────────────────────────────────────
function UsersTab() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const { data: users = [], isLoading } = useAdminListUsers({ search: search || undefined });
  const { mutateAsync: updateTier } = useAdminUpdateUserTier();

  const handleTierChange = async (userId: string, tier: string) => {
    try {
      await updateTier({ userId, data: { tier: tier as any } });
      qc.invalidateQueries({ queryKey: ["/api/admin/users"] });
      toast({ title: "Tier updated" });
    } catch (e: any) {
      toast({ title: "Failed", description: e?.message, variant: "destructive" });
    }
  };

  return (
    <div className="space-y-4">
      <Input placeholder="Search by email..." value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-sm" />
      {isLoading ? (
        <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-14 bg-muted/30 rounded animate-pulse" />)}</div>
      ) : (
        <div className="space-y-2">
          {(users as any[]).map((u: any) => (
            <div key={u.id} className="flex items-center gap-4 bg-card border border-border rounded-lg px-4 py-3">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-foreground truncate">{u.email}</p>
                <p className="text-xs text-muted-foreground font-mono">{u.userId}</p>
              </div>
              <Select value={u.tier} onValueChange={(v) => handleTierChange(u.userId, v)}>
                <SelectTrigger className="w-28">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="free">Free</SelectItem>
                  <SelectItem value="premium">Premium</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
              <Badge variant="outline" className={`text-xs ${TIER_COLORS[u.tier] ?? ""}`}>{u.tier}</Badge>
            </div>
          ))}
          {users.length === 0 && <p className="text-sm text-muted-foreground text-center py-8">No users found</p>}
        </div>
      )}
    </div>
  );
}

// ─── Player Game Log Form ──────────────────────────────────────────────────────
function PlayerGameLogForm({ player, onClose }: { player: { id: number; name: string; sport: string }; onClose: () => void }) {
  const { toast } = useToast();
  const cols = statCols(player.sport);
  const { data: games = [] } = useAdminListGames({ sport: player.sport, limit: 200 }, { query: { enabled: true } } as any);
  const { data: existingLogs = [] } = useGetPlayerGameLogs(player.id);
  const upsert = useUpsertGamePlayerLog();

  const existingByGameId = React.useMemo(() => {
    const map: Record<number, typeof existingLogs[0]> = {};
    for (const log of existingLogs as any[]) map[log.gameId] = log;
    return map;
  }, [existingLogs]);

  const emptyVals = () => {
    const r: Record<string, string> = {};
    for (const c of cols) r[c.key] = "";
    return r;
  };

  const [gameId, setGameId] = useState("");
  const [vals, setVals] = useState<Record<string, string>>(emptyVals);

  const handleGameChange = (gid: string) => {
    setGameId(gid);
    const existing = existingByGameId[parseInt(gid, 10)];
    if (existing) {
      const populated: Record<string, string> = {};
      for (const c of cols) {
        const v = (existing as any)[c.key];
        populated[c.key] = v != null ? String(v) : "";
      }
      setVals(populated);
    } else {
      setVals(emptyVals());
    }
  };

  const submit = async () => {
    const gid = parseInt(gameId, 10);
    if (!gid || isNaN(gid)) { toast({ title: "Select a game first", variant: "destructive" }); return; }
    const data: Record<string, unknown> = { playerId: player.id };
    for (const c of cols) data[c.key] = num(vals[c.key]);
    try {
      await upsert.mutateAsync({ gameId: gid, data: data as any });
      trackEvent("box_score_log_saved", { sport: player.sport, action: "upserted", source: "admin_players" });
      const isUpdate = !!existingByGameId[gid];
      toast({ title: isUpdate ? `Log updated for ${player.name}` : `Log saved for ${player.name}` });
      setGameId("");
      setVals(emptyVals());
      onClose();
    } catch (err: unknown) {
      toast({ title: "Error", description: err instanceof Error ? err.message : "Failed", variant: "destructive" });
    }
  };

  const selectedGameHasLog = gameId ? !!existingByGameId[parseInt(gameId, 10)] : false;

  return (
    <div className="px-3 pb-3 space-y-2 border-t border-border bg-muted/10 pt-2">
      <p className="text-xs font-medium text-muted-foreground">
        {selectedGameHasLog ? `Editing existing log for ${player.name}` : `Add game log for ${player.name}`}
      </p>
      <div className="flex flex-wrap gap-2 items-end">
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">Game</label>
          <Select value={gameId} onValueChange={handleGameChange}>
            <SelectTrigger className="h-8 text-xs w-64">
              <SelectValue placeholder="Select game…" />
            </SelectTrigger>
            <SelectContent className="max-h-60">
              {(games as any[]).map((g: any) => {
                const hasLog = !!existingByGameId[g.id];
                return (
                  <SelectItem key={g.id} value={String(g.id)}>
                    <span className="flex items-center gap-1.5">
                      {hasLog && <span className="text-green-400 font-bold">✓</span>}
                      {g.date} — {g.awayTeam} @ {g.homeTeam}
                    </span>
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </div>
        {cols.map(c => (
          <div key={c.key} className="space-y-1">
            <label className="text-xs text-muted-foreground">{c.label}</label>
            <Input
              type="number" step="0.1"
              value={vals[c.key]}
              onChange={e => setVals(v => ({ ...v, [c.key]: e.target.value }))}
              className="h-8 w-14 text-xs text-center px-1"
              placeholder="—"
            />
          </div>
        ))}
        <Button size="sm" onClick={submit} disabled={upsert.isPending || !gameId} className="h-8 self-end">
          {upsert.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Plus className="w-3 h-3 mr-1" />}
          {selectedGameHasLog ? "Update" : "Save"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose} className="h-8 self-end">Cancel</Button>
      </div>
    </div>
  );
}

// ─── Players Tab ──────────────────────────────────────────────────────────────
function PlayersTab() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { mutateAsync: createPlayer, isPending: creating } = useAdminCreatePlayer();
  const { mutateAsync: deletePlayer } = useAdminDeletePlayer();
  const { mutateAsync: updatePlayer, isPending: saving } = useAdminUpdatePlayer();
  const [form, setForm] = useState({ name: "", team: "", sport: "NBA", position: "" });
  const [editPhotoId, setEditPhotoId] = useState<number | null>(null);
  const [photoUrl, setPhotoUrl] = useState("");
  const [editTeamId, setEditTeamId] = useState<number | null>(null);
  const [newTeam, setNewTeam] = useState("");
  const [logPlayerId, setLogPlayerId] = useState<number | null>(null);
  const [filterSport, setFilterSport] = useState("ALL");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const { data: players = [], isLoading } = useListPlayers({
    search: debouncedSearch || undefined,
    sport: filterSport !== "ALL" ? filterSport : undefined,
    limit: 500,
  });

  const filtered = players as any[];

  const handleCreate = async () => {
    if (!form.name || !form.team || !form.position) { toast({ title: "Fill all fields", variant: "destructive" }); return; }
    try {
      await createPlayer({ data: { name: form.name, team: form.team, sport: form.sport, position: form.position, activeStatus: true } });
      qc.invalidateQueries({ queryKey: ["/api/players"] });
      setForm({ name: "", team: "", sport: "NBA", position: "" });
      toast({ title: "Player created" });
    } catch (e: any) { toast({ title: "Failed", description: e?.message, variant: "destructive" }); }
  };

  const handleDelete = async (id: number, name: string) => {
    if (!confirm(`Delete ${name}?`)) return;
    try {
      await deletePlayer({ id });
      qc.invalidateQueries({ queryKey: ["/api/players"] });
      toast({ title: "Player deleted" });
    } catch (e: any) { toast({ title: "Failed", description: e?.message, variant: "destructive" }); }
  };

  const openPhotoEdit = (p: any) => { setEditPhotoId(p.id); setEditTeamId(null); setPhotoUrl(p.imageUrl ?? ""); };
  const openTeamEdit = (p: any) => { setEditTeamId(p.id); setEditPhotoId(null); setNewTeam(p.team); };

  const handleSavePhoto = async (p: any) => {
    try {
      await updatePlayer({ id: p.id, data: { name: p.name, team: p.team, sport: p.sport, position: p.position, activeStatus: p.activeStatus, imageUrl: photoUrl || undefined } });
      qc.invalidateQueries({ queryKey: ["/api/players"] });
      setEditPhotoId(null);
      toast({ title: "Photo URL saved" });
    } catch (e: any) { toast({ title: "Failed", description: e?.message, variant: "destructive" }); }
  };

  const handleSaveTeam = async (p: any) => {
    if (!newTeam.trim()) { toast({ title: "Team name required", variant: "destructive" }); return; }
    try {
      await updatePlayer({ id: p.id, data: { name: p.name, team: newTeam.trim(), sport: p.sport, position: p.position, activeStatus: p.activeStatus } });
      qc.invalidateQueries({ queryKey: ["/api/players"] });
      setEditTeamId(null);
      toast({ title: `${p.name} traded to ${newTeam.trim()}` });
    } catch (e: any) { toast({ title: "Failed", description: e?.message, variant: "destructive" }); }
  };

  return (
    <div className="space-y-4">
      <div className="bg-card border border-border rounded-xl p-4 space-y-3">
        <h4 className="text-sm font-semibold text-foreground">Add Player</h4>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Input placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input placeholder="Team (full name)" value={form.team} onChange={(e) => setForm({ ...form, team: e.target.value })} />
          <Select value={form.sport} onValueChange={(v) => setForm({ ...form, sport: v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {LEAGUES.map(l => <SelectItem key={l.code} value={l.code}>{l.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Input placeholder="Position" value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })} />
        </div>
        <Button onClick={handleCreate} disabled={creating} size="sm" className="gap-2">
          <Plus className="w-4 h-4" />{creating ? "Creating..." : "Add Player"}
        </Button>
      </div>

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <Input
            placeholder="Search players…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8 h-8 text-sm"
          />
        </div>
        <Select value={filterSport} onValueChange={setFilterSport}>
          <SelectTrigger className="w-24 h-8 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All</SelectItem>
            {LEAGUES.map(l => <SelectItem key={l.code} value={l.code}>{l.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground whitespace-nowrap">{filtered.length} players</span>
      </div>

      {isLoading ? (
        <div className="space-y-2">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-12 bg-muted/30 rounded animate-pulse" />)}</div>
      ) : (
        <div className="space-y-1 max-h-[32rem] overflow-y-auto">
          {filtered.map((p: any) => (
            <div key={p.id} className="rounded-lg hover:bg-muted/30 group">
              <div className="flex items-center gap-3 px-3 py-2">
                <div className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center overflow-hidden flex-shrink-0">
                  {p.imageUrl
                    ? <img src={p.imageUrl} alt={p.name} className="w-full h-full object-cover" />
                    : <Users className="w-4 h-4 text-muted-foreground" />}
                </div>
                <div className="flex-1 min-w-0">
                  <span className="text-sm font-medium text-foreground">{p.name}</span>
                  <span className="text-xs text-muted-foreground ml-2">{p.team} · {p.sport} · {p.position}</span>
                </div>
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-all">
                  <button onClick={() => { setLogPlayerId(logPlayerId === p.id ? null : p.id); setEditTeamId(null); setEditPhotoId(null); }} className="text-sky-400 hover:text-sky-300 p-1 rounded" title="Add game log">
                    <ClipboardList className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={() => editTeamId === p.id ? setEditTeamId(null) : openTeamEdit(p)} className="text-amber-400 hover:text-amber-300 p-1 rounded" title="Trade / change team">
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={() => editPhotoId === p.id ? setEditPhotoId(null) : openPhotoEdit(p)} className="text-muted-foreground hover:text-primary p-1 rounded" title="Edit photo URL">
                    <Image className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={() => handleDelete(p.id, p.name)} className="text-rose-400 hover:text-rose-300 p-1 rounded">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              {editTeamId === p.id && (
                <div className="px-3 pb-2 flex items-center gap-2">
                  <span className="text-xs text-muted-foreground whitespace-nowrap">New team:</span>
                  <Input
                    placeholder="Full team name (e.g. Miami Heat)"
                    value={newTeam}
                    onChange={(e) => setNewTeam(e.target.value)}
                    className="h-7 text-xs flex-1"
                    autoFocus
                    onKeyDown={(e) => { if (e.key === "Enter") handleSaveTeam(p); if (e.key === "Escape") setEditTeamId(null); }}
                  />
                  <button onClick={() => handleSaveTeam(p)} disabled={saving} className="text-amber-400 hover:text-amber-300 p-1 rounded disabled:opacity-50">
                    <Check className="w-4 h-4" />
                  </button>
                  <button onClick={() => setEditTeamId(null)} className="text-muted-foreground hover:text-foreground p-1 rounded">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
              {editPhotoId === p.id && (
                <div className="px-3 pb-2 flex items-center gap-2">
                  <Input
                    placeholder="https://example.com/player.jpg"
                    value={photoUrl}
                    onChange={(e) => setPhotoUrl(e.target.value)}
                    className="h-7 text-xs font-mono flex-1"
                    autoFocus
                    onKeyDown={(e) => { if (e.key === "Enter") handleSavePhoto(p); if (e.key === "Escape") setEditPhotoId(null); }}
                  />
                  <button onClick={() => handleSavePhoto(p)} disabled={saving} className="text-primary hover:text-primary/80 p-1 rounded disabled:opacity-50">
                    <Check className="w-4 h-4" />
                  </button>
                  <button onClick={() => setEditPhotoId(null)} className="text-muted-foreground hover:text-foreground p-1 rounded">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
              {logPlayerId === p.id && (
                <PlayerGameLogForm
                  player={{ id: p.id, name: p.name, sport: p.sport }}
                  onClose={() => setLogPlayerId(null)}
                />
              )}
            </div>
          ))}
          {filtered.length === 0 && <p className="text-sm text-muted-foreground text-center py-8">No players match</p>}
        </div>
      )}
    </div>
  );
}

// ─── Leagues Tab ──────────────────────────────────────────────────────────────
function LeaguesTab() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: leagues = [], isLoading } = useAdminListLeagues();
  const { mutateAsync: create, isPending } = useAdminCreateLeague();
  const { mutateAsync: remove } = useAdminDeleteLeague();
  const [form, setForm] = useState({ name: "", displayName: "", sport: "NBA" });

  const handleCreate = async () => {
    if (!form.name) { toast({ title: "Name required", variant: "destructive" }); return; }
    try {
      await create({ data: { name: form.name, displayName: form.displayName || form.name, sport: form.sport } });
      qc.invalidateQueries({ queryKey: ["/api/admin/leagues"] });
      setForm({ name: "", displayName: "", sport: "NBA" });
      toast({ title: "League created" });
    } catch (e: any) { toast({ title: "Failed", description: e?.message, variant: "destructive" }); }
  };

  const handleDelete = async (id: number, name: string) => {
    if (!confirm(`Delete ${name}?`)) return;
    try {
      await remove({ id });
      qc.invalidateQueries({ queryKey: ["/api/admin/leagues"] });
      toast({ title: "Deleted" });
    } catch (e: any) { toast({ title: "Failed", description: e?.message, variant: "destructive" }); }
  };

  return (
    <div className="space-y-4">
      <div className="bg-card border border-border rounded-xl p-4 space-y-3">
        <h4 className="text-sm font-semibold text-foreground">Add League</h4>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Input placeholder="Name (e.g. NBA)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input placeholder="Display Name" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
          <Select value={form.sport} onValueChange={(v) => setForm({ ...form, sport: v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{LEAGUES.map(l => <SelectItem key={l.code} value={l.code}>{l.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <Button onClick={handleCreate} disabled={isPending} size="sm" className="gap-2"><Plus className="w-4 h-4" />{isPending ? "Creating..." : "Add League"}</Button>
      </div>
      {isLoading ? <div className="h-32 bg-muted/30 rounded animate-pulse" /> : (
        <div className="space-y-1">
          {(leagues as any[]).map((l: any) => (
            <div key={l.id} className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-muted/30 group">
              <div className="flex-1"><span className="text-sm font-medium text-foreground">{l.name}</span><span className="text-xs text-muted-foreground ml-2">{l.sport}</span></div>
              <Link href={`/standings?sport=${l.sport}`} className="opacity-0 group-hover:opacity-100 text-sky-400 transition-all flex items-center gap-1 text-xs"><ExternalLink className="w-3 h-3" />Standings</Link>
              <button onClick={() => handleDelete(l.id, l.name)} className="opacity-0 group-hover:opacity-100 text-rose-400 transition-all ml-2"><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
          {leagues.length === 0 && <p className="text-sm text-muted-foreground text-center py-6">No leagues yet</p>}
        </div>
      )}
    </div>
  );
}

// ─── Teams Tab ────────────────────────────────────────────────────────────────
function TeamsTab() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: leagues = [] } = useAdminListLeagues();
  const { data: teams = [], isLoading } = useAdminListTeams({});
  const { mutateAsync: create, isPending } = useAdminCreateTeam();
  const { mutateAsync: remove } = useAdminDeleteTeam();
  const [form, setForm] = useState({ name: "", city: "", abbreviation: "", sport: "NBA", leagueId: "" });

  const handleCreate = async () => {
    if (!form.name || !form.sport) { toast({ title: "Fill required fields", variant: "destructive" }); return; }
    try {
      await create({ data: { name: form.name, city: form.city || undefined, abbreviation: form.abbreviation || undefined, leagueId: form.leagueId ? parseInt(form.leagueId) : 0 } });
      qc.invalidateQueries({ queryKey: ["/api/admin/teams"] });
      setForm({ name: "", city: "", abbreviation: "", sport: "NBA", leagueId: "" });
      toast({ title: "Team created" });
    } catch (e: any) { toast({ title: "Failed", description: e?.message, variant: "destructive" }); }
  };

  const handleDelete = async (id: number, name: string) => {
    if (!confirm(`Delete ${name}?`)) return;
    try {
      await remove({ id });
      qc.invalidateQueries({ queryKey: ["/api/admin/teams"] });
      toast({ title: "Deleted" });
    } catch (e: any) { toast({ title: "Failed", description: e?.message, variant: "destructive" }); }
  };

  return (
    <div className="space-y-4">
      <div className="bg-card border border-border rounded-xl p-4 space-y-3">
        <h4 className="text-sm font-semibold text-foreground">Add Team</h4>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Input placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          <Input placeholder="Abbrev. (e.g. LAL)" value={form.abbreviation} onChange={(e) => setForm({ ...form, abbreviation: e.target.value })} />
          <Select value={form.sport} onValueChange={(v) => setForm({ ...form, sport: v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{LEAGUES.map(l => <SelectItem key={l.code} value={l.code}>{l.label}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={form.leagueId} onValueChange={(v) => setForm({ ...form, leagueId: v })}>
            <SelectTrigger><SelectValue placeholder="League (opt)" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">None</SelectItem>
              {(leagues as any[]).map((l: any) => <SelectItem key={l.id} value={String(l.id)}>{l.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <Button onClick={handleCreate} disabled={isPending} size="sm" className="gap-2"><Plus className="w-4 h-4" />{isPending ? "Creating..." : "Add Team"}</Button>
      </div>
      {isLoading ? <div className="h-32 bg-muted/30 rounded animate-pulse" /> : (
        <div className="space-y-1 max-h-72 overflow-y-auto">
          {(teams as any[]).map((t: any) => {
            const leagueSport = (leagues as any[]).find((l: any) => l.id === t.leagueId)?.sport ?? "NBA";
            return (
              <div key={t.id} className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-muted/30 group">
                <div className="flex-1">
                  <span className="text-sm font-medium text-foreground">{t.name}</span>
                  <span className="text-xs text-muted-foreground ml-2">{t.city ? `${t.city} · ` : ""}{leagueSport}{t.abbreviation ? ` · ${t.abbreviation}` : ""}</span>
                </div>
                <Link href={`/teams/${leagueSport}/${encodeURIComponent(t.name)}`} className="opacity-0 group-hover:opacity-100 text-sky-400 transition-all flex items-center gap-1 text-xs"><ExternalLink className="w-3 h-3" />Roster</Link>
                <button onClick={() => handleDelete(t.id, t.name)} className="opacity-0 group-hover:opacity-100 text-rose-400 transition-all ml-2"><Trash2 className="w-4 h-4" /></button>
              </div>
            );
          })}
          {teams.length === 0 && <p className="text-sm text-muted-foreground text-center py-6">No teams yet</p>}
        </div>
      )}
    </div>
  );
}

// ─── Live Import Tab ──────────────────────────────────────────────────────────
const SPORTS = ["MLB", "NFL", "NBA", "WNBA", "NCAAM", "NCAAW", "NCAABB", "NCAASB", "ATP", "WTA"] as const;
type Sport = typeof SPORTS[number];

function ResultBadge({ result }: { result: LiveImportResult }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2 px-3 bg-background/50 rounded-lg border border-border/50">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-foreground w-12">{result.sport}</span>
        <Badge variant="outline" className="text-xs capitalize">{result.type}</Badge>
      </div>
      <div className="flex items-center gap-3 text-xs">
        <span className="text-emerald-400">{result.synced} synced</span>
        {result.errors > 0 && <span className="text-red-400">{result.errors} errors</span>}
        {result.message && (
          <details className="text-muted-foreground max-w-lg">
            <summary className="cursor-pointer">Import details</summary>
            <p className="whitespace-pre-wrap break-words mt-2">{result.message}</p>
          </details>
        )}
      </div>
    </div>
  );
}

function LiveImportTab() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [results, setResults] = useState<LiveImportResult[]>([]);

  const { mutateAsync: importPlayers, isPending: loadingPlayers } = useAdminImportLivePlayers();
  const { mutateAsync: importSchedule, isPending: loadingSchedule } = useAdminImportLiveSchedule();
  const { mutateAsync: importBoxScores, isPending: loadingBoxScores } = useAdminImportLiveBoxScores();
  const { mutateAsync: importAllMut, isPending: loadingAll } = useAdminImportAll();
  const { refetch: refreshBoxScoreBackfillPreview, isFetching: loadingBackfillPreview } =
    useAdminPreviewBoxScoreFormatBackfill();
  const backfillJobQueryKey = getAdminGetLatestBoxScoreFormatBackfillJobQueryKey();
  const { data: backfillJobData } = useAdminGetLatestBoxScoreFormatBackfillJob({
    query: {
      queryKey: backfillJobQueryKey,
      refetchOnMount: "always",
      staleTime: 0,
      refetchInterval: (query) => {
        const status = query.state.data?.job?.status;
        return status === "queued" || status === "running" ? 3000 : false;
      },
    },
  });
  const { mutateAsync: startBoxScoreBackfill, isPending: startingBackfill } =
    useAdminApplyBoxScoreFormatBackfill();
  const { mutateAsync: retryBoxScoreBackfill, isPending: retryingBackfill } =
    useAdminRetryBoxScoreFormatBackfillJob();

  const [activeSport, setActiveSport] = useState<Sport>("MLB");
  const [scheduleFromDate, setScheduleFromDate] = useState("");
  const [boxscoreFromDate, setBoxscoreFromDate] = useState("");
  const [boxscoreGameLimit, setBoxscoreGameLimit] = useState("10");
  const [backfillPreview, setBackfillPreview] = useState<any>(null);
  const [backfillSport, setBackfillSport] = useState("all");
  const backfillJob = backfillJobData?.job ?? null;
  const backfillJobActive = backfillJob?.status === "queued" || backfillJob?.status === "running";
  const lastNotifiedBackfillState = useRef<string | null>(null);
  const backfillCountsAvailable = backfillJob?.providerResults.every(
    (result) => result.addedValues !== null && result.addedByStat !== null,
  ) ?? true;
  const backfillAddedValueTotal = backfillCountsAvailable
    ? backfillJob?.providerResults.reduce((sum, result) => sum + (result.addedValues ?? 0), 0) ?? 0
    : null;
  const backfillRemainingValueTotal = backfillJob?.remainingBySport.reduce((sum, sport) => sum + sport.missingValues, 0) ?? 0;
  const selectedSportGameCount = backfillPreview?.bySport.find(
    (sport: any) => sport.sport === backfillSport,
  )?.games ?? 0;
  const selectedBackfillHasWork = backfillSport === "all"
    ? Boolean(backfillPreview && (backfillPreview.fractionalPointRows > 0 || backfillPreview.gamesNeedingRefresh > 0))
    : selectedSportGameCount > 0;
  const additionalLeague = !["MLB", "NFL", "NBA", "WNBA"].includes(activeSport);
  const tennis = activeSport === "ATP" || activeSport === "WTA";
  const rosterAvailable = !["NCAABB", "NCAASB"].includes(activeSport);
  const formatStatLabel = (stat: string) => stat
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (letter) => letter.toUpperCase());

  useEffect(() => {
    if (!backfillJob) return;
    const stateKey = `${backfillJob.id}:${backfillJob.status}`;
    if (lastNotifiedBackfillState.current !== stateKey) {
      lastNotifiedBackfillState.current = stateKey;
      if (backfillJob.status === "completed") {
        toast({
          title: `Box-score update #${backfillJob.id} is complete`,
          description: `${backfillAddedValueTotal === null ? "Added-stat counts were not recorded for this earlier job" : `${backfillAddedValueTotal} stat values added`}; ${backfillJob.fractionalPointsNormalized} point totals normalized. See the saved summary below.`,
        });
      } else if (backfillJob.status === "failed") {
        toast({
          title: `Box-score update #${backfillJob.id} stopped`,
          description: backfillJob.failureMessage ?? "Resume the job to continue with unfinished games.",
          variant: "destructive",
        });
      }
    }
    if (backfillJob.status === "completed" || backfillJob.status === "failed") {
      void refreshBoxScoreBackfillPreview().then((response) => {
        if (response.data) setBackfillPreview(response.data);
      });
      void queryClient.invalidateQueries();
    }
  }, [backfillJob?.id, backfillJob?.status]);

  const handleImportPlayers = async (sport: Sport) => {
    try {
      const r = await importPlayers({ sport }) as LiveImportResult;
      await queryClient.invalidateQueries();
      setResults(prev => [r, ...prev.filter(x => !(x.sport === r.sport && x.type === r.type))]);
      toast({ title: `${sport} players: ${r.synced} synced${r.errors ? `, ${r.errors} errors` : ""}` });
    } catch (e: any) {
      toast({ title: "Import failed", description: e?.message, variant: "destructive" });
    }
  };

  const handleImportSchedule = async (sport: Sport) => {
    try {
      const r = await importSchedule({
        sport,
        data: scheduleFromDate ? { fromDate: scheduleFromDate } : undefined,
      }) as LiveImportResult;
      await queryClient.invalidateQueries();
      setResults(prev => [r, ...prev.filter(x => !(x.sport === r.sport && x.type === r.type))]);
      const dateNote = scheduleFromDate ? ` from ${scheduleFromDate}` : "";
      toast({ title: `${sport} schedule${dateNote}: ${r.synced} synced${r.errors ? `, ${r.errors} errors` : ""}` });
    } catch (e: any) {
      toast({ title: "Import failed", description: e?.message, variant: "destructive" });
    }
  };

  const handleImportBoxScores = async (sport: Sport) => {
    try {
      const limit = parseInt(boxscoreGameLimit) || 10;
      const r = await importBoxScores({
        sport,
        data: (boxscoreFromDate || limit !== 10) ? { fromDate: boxscoreFromDate || undefined, gameLimit: limit } : undefined,
      }) as LiveImportResult;
      setResults(prev => [r, ...prev.filter(x => !(x.sport === r.sport && x.type === r.type))]);
      const dateNote = boxscoreFromDate ? ` from ${boxscoreFromDate}` : "";
      toast({ title: `${sport} box scores${dateNote}: ${r.synced} logs synced${r.errors ? `, ${r.errors} errors` : ""}` });
    } catch (e: any) {
      toast({ title: "Import failed", description: e?.message, variant: "destructive" });
    }
  };

  const handleImportAll = async () => {
    try {
      const data = await importAllMut() as any;
      const allResults: LiveImportResult[] = data.results ?? [];
      setResults(allResults);
      toast({ title: `Import complete: ${data.totalSynced} synced, ${data.totalErrors} errors` });
    } catch (e: any) {
      toast({ title: "Import all failed", description: e?.message, variant: "destructive" });
    }
  };

  const handlePreviewBoxScoreBackfill = async () => {
    try {
      const response = await refreshBoxScoreBackfillPreview();
      if (response.data) {
        setBackfillPreview(response.data);
      }
    } catch (e: any) {
      toast({ title: "Could not preview box-score updates", description: e?.message, variant: "destructive" });
    }
  };

  const handleStartBoxScoreBackfill = async () => {
    const confirmed = window.confirm(
      `Start updating ${backfillSport === "all" ? "all supported sports" : backfillSport} box scores in the background? Fractional points will be truncated toward zero across all leagues. Available free feeds will fill missing stats for the selected scope; existing non-null and manually edited values will be preserved.`,
    );
    if (!confirmed) return;
    try {
      const response = await startBoxScoreBackfill({ data: { sport: backfillSport as any } });
      queryClient.setQueryData(backfillJobQueryKey, { job: response.job });
      toast({
        title: response.alreadyRunning ? "Box-score update is already running" : "Box-score update started",
        description: `Job #${response.job.id} will continue if you leave this page.`,
      });
    } catch (e: any) {
      toast({ title: "Could not start box-score update", description: e?.data?.error ?? e?.message, variant: "destructive" });
    }
  };

  const handleRetryBoxScoreBackfill = async () => {
    if (!backfillJob) return;
    try {
      const response = await retryBoxScoreBackfill({ jobId: backfillJob.id });
      queryClient.setQueryData(backfillJobQueryKey, { job: response });
      toast({ title: `Resumed box-score update #${response.id}` });
    } catch (e: any) {
      toast({ title: "Could not resume box-score update", description: e?.data?.error ?? e?.message, variant: "destructive" });
    }
  };

  const anyLoading = loadingPlayers || loadingSchedule || loadingBoxScores || loadingAll ||
    startingBackfill || retryingBackfill || backfillJobActive;

  return (
    <div className="space-y-6">
      {/* Import All */}
      <div className="bg-card border border-primary/20 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <CloudDownload className="w-4 h-4 text-primary" />
              Import Professional Leagues
            </h4>
            <p className="text-xs text-muted-foreground mt-0.5">
              Pulls all players + full season schedules from MLB API, Sleeper (NFL/WNBA), and ESPN (NBA). Data is cached in your DB so the app works even if APIs go down.
            </p>
          </div>
          <Button
            onClick={handleImportAll}
            disabled={anyLoading}
            className="gap-2 shrink-0"
          >
            {loadingAll ? <Loader2 className="w-4 h-4 animate-spin" /> : <CloudDownload className="w-4 h-4" />}
            {loadingAll ? "Importing…" : "Import Pro Leagues"}
          </Button>
        </div>
        <div className="text-xs text-muted-foreground bg-background/40 rounded-lg p-3 grid grid-cols-2 gap-1">
          <span>• <strong>MLB</strong> — statsapi.mlb.com (always works)</span>
          <span>• <strong>NFL</strong> — Sleeper players + ESPN schedule</span>
          <span>• <strong>WNBA</strong> — Sleeper players + ESPN schedule</span>
          <span>• <strong>NBA</strong> — ESPN rosters + ESPN schedule</span>
        </div>
      </div>

      {/* Historical box-score format backfill */}
      <div className="bg-card border border-border rounded-xl p-4 space-y-4">
        <div>
          <h4 className="text-sm font-semibold text-foreground">Update Existing Box Scores</h4>
          <p className="text-xs text-muted-foreground mt-1">
            Truncate old fractional point totals (for example, 9.1 → 9), then fetch missing stats for completed MLB, NFL, NBA, and WNBA box scores.
            Existing non-null and manually edited stats are protected; unsupported leagues and unavailable feed data are left unchanged.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={backfillSport} onValueChange={setBackfillSport}>
            <SelectTrigger className="h-9 w-48 text-xs" aria-label="Choose leagues for box-score update">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All supported sports</SelectItem>
              <SelectItem value="MLB">MLB only</SelectItem>
              <SelectItem value="NBA">NBA only</SelectItem>
              <SelectItem value="NFL">NFL only</SelectItem>
              <SelectItem value="WNBA">WNBA only</SelectItem>
            </SelectContent>
          </Select>
          <Button
            size="sm"
            variant="outline"
            onClick={handlePreviewBoxScoreBackfill}
            disabled={anyLoading || loadingBackfillPreview}
            className="gap-2"
          >
            {loadingBackfillPreview ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
            {loadingBackfillPreview ? "Checking…" : "Preview updates"}
          </Button>
          {backfillJob?.status === "failed" ? (
            <Button
              size="sm"
              onClick={handleRetryBoxScoreBackfill}
              disabled={anyLoading}
              className="gap-2"
            >
              {retryingBackfill ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
              {retryingBackfill ? "Resuming…" : "Resume unfinished games"}
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={handleStartBoxScoreBackfill}
              disabled={anyLoading || loadingBackfillPreview || !selectedBackfillHasWork}
              className="gap-2"
            >
              {startingBackfill ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
              {startingBackfill ? "Starting…" : backfillJobActive ? "Update running…" : "Start background update"}
            </Button>
          )}
        </div>
        {backfillPreview && (
          <div className="rounded-lg bg-background/50 border border-border p-3 space-y-2 text-xs">
            <p className="text-foreground">
              <strong>{backfillPreview.fractionalPointRows}</strong> logs have fractional points.
              {" "}<strong>{backfillPreview.logsWithMissingStats}</strong> player logs from supported leagues have missing current-format stats
              {" "}across <strong>{backfillPreview.gamesNeedingRefresh}</strong> games.
            </p>
            {backfillPreview.bySport.map((sport: any) => (
              <p key={sport.sport} className="text-muted-foreground">
                {sport.sport}: {sport.games} games · {sport.logRows} player logs · {sport.missingValues} missing values
              </p>
            ))}
          </div>
        )}
        {backfillJob && (
          <div className="rounded-lg bg-background/50 border border-border p-3 space-y-3 text-xs" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-foreground">
                Box-score update #{backfillJob.id}: {backfillJob.status === "queued" ? "Queued" :
                  backfillJob.status === "running" ? "Running" :
                    backfillJob.status === "completed" ? "Complete" : "Needs retry"}
              </p>
              {backfillJob.status === "running" && (
                <span className="text-muted-foreground">
                  {backfillJob.currentSport ? `Processing ${backfillJob.currentSport}` : "Preparing update"}
                </span>
              )}
            </div>
            {(backfillJob.status === "queued" || backfillJob.status === "running") && (
              <>
                <div
                  role="progressbar"
                  aria-label="Box-score update progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={backfillJob.progressPercent}
                  className="h-2 overflow-hidden rounded-full bg-muted"
                >
                  <div
                    className="h-full rounded-full bg-primary transition-[width]"
                    style={{ width: `${backfillJob.progressPercent}%` }}
                  />
                </div>
                <p className="text-muted-foreground">
                  {backfillJob.totalGames
                    ? `${backfillJob.processedGames} of ${backfillJob.totalGames} games processed (${backfillJob.progressPercent}%).`
                    : "Normalizing existing point totals."}
                  {" "}You can leave this page; progress is saved after each batch and resumes after an API restart.
                </p>
                <div className="grid gap-1 sm:grid-cols-2">
                  {backfillJob.sportProgress.map((progress) => (
                    <p key={progress.sport} className="text-muted-foreground">
                      {progress.sport}: {progress.processedGames} / {progress.games} games
                    </p>
                  ))}
                </div>
              </>
            )}
            {backfillJob.status === "failed" && (
              <p className="text-destructive">
                {backfillJob.failureMessage ?? "The update stopped before finishing. Resume it to continue with unfinished games."}
              </p>
            )}
            {backfillJob.status === "completed" && (
              <>
                <p className="text-foreground">{backfillJob.message}</p>
                <p className="text-muted-foreground">
                  {backfillAddedValueTotal === null ? "Added-stat counts unavailable for this earlier job" : `${backfillAddedValueTotal} stat values added`} · {backfillJob.fractionalPointsNormalized} point totals normalized separately · {backfillJob.remainingFractionalPointRows ?? 0} fractional points remain · {backfillRemainingValueTotal} missing stat values remain across {backfillJob.remainingLogsWithMissingStats ?? 0} logs
                </p>
                {backfillJob.providerResults.map((result) => (
                  <div key={result.sport} className="rounded-md border border-border/70 px-3 py-2 space-y-1">
                    <p className="text-foreground">
                      {result.sport}: {result.synced} logs processed · {result.errors} feed errors
                    </p>
                    {result.addedValues === null || result.addedByStat === null ? (
                      <p className="text-muted-foreground">Added-stat counts were not recorded for this earlier job.</p>
                    ) : (
                      <>
                        <p className="text-foreground">{result.addedValues} stat values added</p>
                        {Object.entries(result.addedByStat).filter(([, count]) => count > 0).length ? (
                          <p className="text-muted-foreground">
                            {Object.entries(result.addedByStat)
                              .filter(([, count]) => count > 0)
                              .map(([stat, count]) => `${formatStatLabel(stat)}: ${count}`)
                              .join(" · ")}
                          </p>
                        ) : (
                          <p className="text-muted-foreground">No stat values were added by this feed.</p>
                        )}
                      </>
                    )}
                    {result.message && <p className="text-muted-foreground">{result.message}</p>}
                  </div>
                ))}
                {backfillJob.remainingBySport.map((sport) => (
                  <p key={`remaining-${sport.sport}`} className="text-muted-foreground">
                    {sport.sport}: {sport.games} games and {sport.missingValues} missing values remain
                  </p>
                ))}
              </>
            )}
            {backfillJob.errors.map((error, index) => (
              <p key={`${error.sport}-${index}`} className="text-destructive">
                {error.sport}: {error.message}
              </p>
            ))}
          </div>
        )}
      </div>

      {/* Per-sport controls */}
      <div className="bg-card border border-border rounded-xl p-4 space-y-4">
        <h4 className="text-sm font-semibold text-foreground">Import by Sport</h4>
        <div className="flex flex-wrap gap-2">
          {SPORTS.map(s => (
            <button
              key={s}
              onClick={() => setActiveSport(s)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${activeSport === s ? "bg-primary text-primary-foreground" : "bg-background/50 text-muted-foreground hover:text-foreground border border-border"}`}
            >
              {s}
            </button>
          ))}
        </div>
        {additionalLeague && (
          <div className="text-xs text-muted-foreground space-y-2 rounded-lg border border-border p-3" role="status">
            <p>ESPN free feed · partial coverage · may be blocked in production. Schedules load seven days from the selected date (today by default), not a full season.</p>
            {tennis
              ? <p>Singles matches only. Schedule import also adds participants in that window. Players imports participants for the next seven days, not the entire tour. Doubles, match statistics and rankings are not imported.</p>
              : rosterAvailable
                ? <p>Players imports current college basketball rosters from ESPN’s team directory. Missing teams are reported; no players are automatically removed.</p>
                : <p>Current rosters are unsupported: ESPN returns mixed historical baseball/softball players. Use Players or CSV Import to manage rosters.</p>}
            <p>Manual edits and legacy records are protected. Identity and same-day matchup conflicts are skipped and reported, not merged. Standings are unavailable until official season calendars are verified; tennis rankings are not team standings.</p>
          </div>
        )}
        {/* Schedule from-date filter */}
        <div className="flex items-center gap-3 py-2 border-t border-border">
          <label className="text-xs text-muted-foreground whitespace-nowrap">Schedule from date</label>
          <Input
            type="date"
            value={scheduleFromDate}
            onChange={(e) => setScheduleFromDate(e.target.value)}
            className="h-8 text-xs w-40"
          />
          {scheduleFromDate && (
            <button
              onClick={() => setScheduleFromDate("")}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              Clear (use default window)
            </button>
          )}
        </div>

        <div className="flex gap-3 flex-wrap">
          {rosterAvailable && <Button
            size="sm"
            variant="outline"
            onClick={() => handleImportPlayers(activeSport)}
            disabled={anyLoading}
            className="gap-2"
          >
            {loadingPlayers ? <Loader2 className="w-3 h-3 animate-spin" /> : <Users className="w-3 h-3" />}
            {loadingPlayers ? "Importing…" : `${activeSport} Players`}
          </Button>}
          <Button
            size="sm"
            variant="outline"
            onClick={() => handleImportSchedule(activeSport)}
            disabled={anyLoading}
            className="gap-2"
          >
            {loadingSchedule ? <Loader2 className="w-3 h-3 animate-spin" /> : <Activity className="w-3 h-3" />}
            {loadingSchedule ? "Importing…" : `${activeSport} Schedule${scheduleFromDate ? ` from ${scheduleFromDate}` : ""}`}
          </Button>
        </div>

        {/* Box score import controls */}
        {!additionalLeague && <div className="border-t border-border pt-4 space-y-3">
          <div className="flex items-center gap-2">
            <BarChart2 className="w-3.5 h-3.5 text-muted-foreground" />
            <span className="text-xs font-medium text-foreground">Box Scores</span>
            <span className="text-xs text-muted-foreground">— import player game logs from completed games</span>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <label className="text-xs text-muted-foreground whitespace-nowrap">From date</label>
              <Input
                type="date"
                value={boxscoreFromDate}
                onChange={(e) => setBoxscoreFromDate(e.target.value)}
                className="h-8 text-xs w-36"
              />
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs text-muted-foreground whitespace-nowrap">Game limit</label>
              <Input
                type="number"
                min="1"
                max="50"
                value={boxscoreGameLimit}
                onChange={(e) => setBoxscoreGameLimit(e.target.value)}
                className="h-8 text-xs w-16"
              />
            </div>
            {(boxscoreFromDate || boxscoreGameLimit !== "10") && (
              <button
                onClick={() => { setBoxscoreFromDate(""); setBoxscoreGameLimit("10"); }}
                className="text-xs text-muted-foreground hover:text-foreground transition-colors"
              >
                Reset
              </button>
            )}
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => handleImportBoxScores(activeSport)}
            disabled={anyLoading}
            className="gap-2"
          >
            {loadingBoxScores ? <Loader2 className="w-3 h-3 animate-spin" /> : <BarChart2 className="w-3 h-3" />}
            {loadingBoxScores
              ? "Importing…"
              : `${activeSport} Box Scores (last ${boxscoreGameLimit || 10} games${boxscoreFromDate ? ` from ${boxscoreFromDate}` : ""})`}
          </Button>
          <p className="text-xs text-muted-foreground">
            {activeSport === "MLB" && "Fetches from statsapi.mlb.com — works in dev and production."}
            {(activeSport === "NBA" || activeSport === "WNBA") && "⚠ Fetches from ESPN — works from dev environment. May be blocked in production."}
            {activeSport === "NFL" && "⚠ Fetches from ESPN — matches players by name (Sleeper IDs ≠ ESPN IDs). Works from dev."}
          </p>
        </div>}

        {activeSport === "NBA" && (
          <p className="text-xs text-amber-400/80">
            ⚠ NBA schedule uses ESPN — works from dev environment. In production it may be blocked; data cached from dev will still serve correctly.
          </p>
        )}
      </div>

      {/* Results */}
      <p className="text-xs text-muted-foreground">
        Basketball imports include shooting attempts, offensive/defensive rebounds, fouls, and +/−.
        Incomplete games are rejected without replacing saved records. Existing values and manual corrections are protected.
        Recent NBA/WNBA finals are rechecked every two hours while the server is running.
      </p>
      {results.length > 0 && (
        <div className="bg-card border border-border rounded-xl p-4 space-y-2">
          <h4 className="text-sm font-semibold text-foreground">Last Run Results</h4>
          <div className="space-y-1.5">
            {results.map((r, i) => <ResultBadge key={i} result={r} />)}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Game-linked Boxscore Import (3-step) ─────────────────────────────────────
const SPORT_CSV_HINTS: Record<string, string> = {
  NBA:  "player_name,team,min,pts,reb,ast,stl,blk,tov,fgm,fga,tpm,tpa,ftm,fta,oreb,dreb,pf,plus_minus",
  WNBA: "player_name,team,min,pts,reb,ast,stl,blk,tov,fgm,fga,tpm,tpa,ftm,fta,oreb,dreb,pf,plus_minus",
  NFL:  "player_name,team,passingYards,passingTouchdowns,rushingYards,rushingTouchdowns,receivingYards,receptions,interceptions",
  MLB:  "player_name,team,atBats,hits,homeRuns,rbi,strikeoutsAsPitcher",
};

function GameBoxscoreImportSection() {
  const { toast } = useToast();
  const [sport,      setSport]      = useState("NBA");
  const [gameId,     setGameId]     = useState<string>("");
  const [csvData,    setCsvData]    = useState("");
  const [importErrs, setImportErrs] = useState<string[]>([]);
  const [fileBusy, setFileBusy] = useState(false);
  const [fileStatus, setFileStatus] = useState<{ message: string; error?: boolean } | null>(null);
  const [dateFrom,   setDateFrom]   = useState("");
  const [dateTo,     setDateTo]     = useState("");

  const { data: games = [], isLoading: loadingGames } = useAdminListGames(
    { sport, dateFrom: dateFrom || undefined, dateTo: dateTo || undefined, limit: 2000 },
    { query: { enabled: true } as any }
  );
  const { mutateAsync: importBoxscore, isPending: importing } = useAdminImportGameBoxscore();
  const { mutateAsync: createPlayer } = useAdminCreatePlayer();

  type NotFoundEntry = { rawName: string; team: string; row: number };
  type QuickAddForm = { rawName: string; name: string; team: string; position: string; row: number; adding: boolean; added: boolean };

  const [notFoundList, setNotFoundList] = useState<NotFoundEntry[]>([]);
  const [quickForms, setQuickForms] = useState<QuickAddForm[]>([]);

  const POSITIONS: Record<string, string[]> = {
    NBA:  ["PG","SG","SF","PF","C","G","F"],
    WNBA: ["PG","SG","SF","PF","C","G","F"],
    NFL:  ["QB","RB","WR","TE","K","DEF","OL"],
    MLB:  ["SP","RP","C","1B","2B","3B","SS","LF","CF","RF","DH"],
  };

  const selectedGame = (games as any[]).find((g: any) => String(g.id) === gameId);

  const handleBoxscoreFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;

    setFileBusy(true);
    setFileStatus(null);
    try {
      const { readBoxscoreSpreadsheet } = await import("@/lib/boxscoreSpreadsheet");
      const parsed = await readBoxscoreSpreadsheet(file);
      setCsvData(parsed.csvData);
      setImportErrs([]);
      setNotFoundList([]);
      setQuickForms([]);
      setFileStatus({
        message: `Loaded ${parsed.rowCount} player rows from ${file.name}${parsed.worksheetName ? ` · sheet: ${parsed.worksheetName}` : ""}. Review the rows below before importing.`,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not read the selected file.";
      setFileStatus({ message: `${message} The current pasted or loaded data was left unchanged.`, error: true });
      toast({ title: "File could not be loaded", description: message, variant: "destructive" });
    } finally {
      setFileBusy(false);
    }
  };

  const runImport = async () => {
    const result = await importBoxscore({ gameId: parseInt(gameId, 10), data: { csvData } }) as any;
    toast({
      title: `Imported ${result.inserted} row${result.inserted !== 1 ? "s" : ""}`,
      description: result.errors ? `${result.errors} rows had errors` : "All rows imported successfully",
      variant: result.errors ? "destructive" : "default",
    });
    if (result.messages?.length) setImportErrs(result.messages);
    const nf: NotFoundEntry[] = result.notFound ?? [];
    setNotFoundList(nf);
    setQuickForms(nf.map(e => ({ rawName: e.rawName, name: e.rawName, team: e.team, row: e.row, position: POSITIONS[sport]?.[0] ?? "", adding: false, added: false })));
  };

  const handleImport = async () => {
    if (!gameId) { toast({ title: "Select a game first", variant: "destructive" }); return; }
    if (!csvData.trim()) { toast({ title: "Upload a file or paste CSV data first", variant: "destructive" }); return; }
    setImportErrs([]);
    setNotFoundList([]);
    setQuickForms([]);
    try { await runImport(); }
    catch (e: any) { toast({ title: "Import failed", description: e?.message, variant: "destructive" }); }
  };

  const handleAddPlayer = async (idx: number) => {
    const f = quickForms[idx];
    if (!f.name.trim() || !f.position) return;
    setQuickForms(prev => prev.map((x, i) => i === idx ? { ...x, adding: true } : x));
    try {
      await createPlayer({ data: { name: f.name.trim(), team: f.team.trim(), sport, position: f.position } });
      setQuickForms(prev => prev.map((x, i) => i === idx ? { ...x, adding: false, added: true } : x));
      toast({ title: `Added ${f.name.trim()}` });
    } catch (e: any) {
      setQuickForms(prev => prev.map((x, i) => i === idx ? { ...x, adding: false } : x));
      toast({ title: "Failed to add player", description: e?.message, variant: "destructive" });
    }
  };

  const handleReimport = async () => {
    setImportErrs([]);
    setNotFoundList([]);
    setQuickForms([]);
    try { await runImport(); }
    catch (e: any) { toast({ title: "Re-import failed", description: e?.message, variant: "destructive" }); }
  };

  return (
    <div className="bg-card border border-border rounded-xl p-4 space-y-4">
      <h4 className="text-sm font-semibold text-foreground">Import Box Scores (by Game)</h4>

      {/* Step 1 — Sport */}
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Step 1 · Select sport</p>
        <div className="flex gap-2">
          {["NBA","WNBA","NFL","MLB"].map(s => (
            <button
              key={s}
              onClick={() => { setSport(s); setGameId(""); }}
              className={`px-3 py-1.5 rounded text-sm font-medium transition-colors ${
                sport === s ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >{s}</button>
          ))}
        </div>
      </div>

      {/* Step 2 — Game */}
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Step 2 · Select game</p>
        <div className="flex flex-wrap gap-2 items-center">
          <div className="space-y-0.5">
            <label className="text-[10px] text-muted-foreground">From date</label>
            <Input type="date" value={dateFrom} onChange={e => { setDateFrom(e.target.value); setGameId(""); }} className="h-7 text-xs w-36" />
          </div>
          <div className="space-y-0.5">
            <label className="text-[10px] text-muted-foreground">To date</label>
            <Input type="date" value={dateTo} onChange={e => { setDateTo(e.target.value); setGameId(""); }} className="h-7 text-xs w-36" />
          </div>
          {(dateFrom || dateTo) && (
            <button onClick={() => { setDateFrom(""); setDateTo(""); setGameId(""); }} className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 mt-4">Clear</button>
          )}
        </div>
        {loadingGames ? (
          <p className="text-xs text-muted-foreground">Loading games…</p>
        ) : (games as any[]).length === 0 ? (
          <p className="text-xs text-muted-foreground italic">No {sport} games found. Add games in the Schedule tab first.</p>
        ) : (
          <Select value={gameId} onValueChange={setGameId}>
            <SelectTrigger className="h-8 text-sm">
              <SelectValue placeholder="Pick a game…" />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {(games as any[]).map((g: any) => (
                <SelectItem key={g.id} value={String(g.id)}>
                  {g.date} · {g.homeTeam} vs {g.awayTeam}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {selectedGame && (
          <p className="text-xs text-muted-foreground">
            {selectedGame.homeTeam} vs {selectedGame.awayTeam} — {selectedGame.date}
            {selectedGame.isCompleted ? " ✓ completed" : " · upcoming"}
          </p>
        )}
      </div>

      {/* Step 3 — spreadsheet or CSV */}
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Step 3 · Upload or paste box score</p>
        <label className="block text-xs text-muted-foreground" htmlFor="game-boxscore-file">
          Upload a CSV, Excel 97–2003 (.xls), or OpenDocument (.ods) file. Only the first visible sheet is used; .xlsx is not supported.
        </label>
        <Input
          id="game-boxscore-file"
          type="file"
          accept=".csv,.xls,.ods,text/csv,application/vnd.ms-excel,application/vnd.oasis.opendocument.spreadsheet"
          onChange={handleBoxscoreFile}
          disabled={fileBusy}
          className="h-auto py-2 text-xs file:mr-3 file:rounded file:border-0 file:bg-muted file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-foreground"
        />
        {fileBusy && <p className="text-xs text-muted-foreground">Reading spreadsheet…</p>}
        {fileStatus && (
          <p className={`text-xs ${fileStatus.error ? "text-destructive" : "text-emerald-500"}`} role={fileStatus.error ? "alert" : "status"}>
            {fileStatus.message}
          </p>
        )}
        <p className="text-xs text-muted-foreground font-mono bg-muted/30 rounded px-2 py-1.5 break-all">{SPORT_CSV_HINTS[sport]}</p>
        <p className="text-xs text-muted-foreground">Or paste CSV data directly:</p>
        <Textarea
          placeholder={`player_name,team,min,pts,reb,ast,stl,blk,tov,fgm,fga,tpm,tpa,ftm,fta,oreb,dreb,pf,plus_minus\nA. Wilson,Washington Mystics,32,28,8,4,2,1,2,10,18,2,5,6,8,1,7,3,12`}
          value={csvData}
          onChange={e => { setCsvData(e.target.value); setFileStatus(null); }}
          className="font-mono text-xs h-36 resize-none"
        />
      </div>

      <Button onClick={handleImport} disabled={importing || fileBusy || !gameId} size="sm" className="gap-2">
        <Upload className="w-4 h-4" />{importing ? "Importing…" : "Import Box Scores"}
      </Button>

      {importErrs.length > 0 && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 space-y-1">
          <p className="text-xs font-semibold text-destructive">Row errors ({importErrs.length})</p>
          {importErrs.filter(msg => !msg.includes("not found")).map((msg, i) => (
            <p key={i} className="text-xs text-destructive/80 font-mono">{msg}</p>
          ))}
        </div>
      )}

      {quickForms.length > 0 && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 space-y-3">
          <p className="text-xs font-semibold text-amber-400">
            {quickForms.filter(f => !f.added).length} player{quickForms.filter(f => !f.added).length !== 1 ? "s" : ""} not found — add them here then re-import
          </p>
          {quickForms.map((f, idx) => (
            <div key={idx} className={`rounded-lg border p-3 space-y-2 transition-colors ${f.added ? "border-green-500/30 bg-green-500/5" : "border-border bg-muted/20"}`}>
              <div className="flex flex-wrap gap-2 items-end">
                <div className="space-y-0.5 flex-1 min-w-[140px]">
                  <label className="text-[10px] text-muted-foreground">Full name</label>
                  <Input
                    value={f.name}
                    onChange={e => setQuickForms(prev => prev.map((x, i) => i === idx ? { ...x, name: e.target.value } : x))}
                    disabled={f.added}
                    className="h-7 text-xs"
                    placeholder="Full name"
                  />
                </div>
                <div className="space-y-0.5 flex-1 min-w-[120px]">
                  <label className="text-[10px] text-muted-foreground">Team</label>
                  <Input
                    value={f.team}
                    onChange={e => setQuickForms(prev => prev.map((x, i) => i === idx ? { ...x, team: e.target.value } : x))}
                    disabled={f.added}
                    className="h-7 text-xs"
                    placeholder="Team"
                  />
                </div>
                <div className="space-y-0.5">
                  <label className="text-[10px] text-muted-foreground">Position</label>
                  <Select value={f.position} onValueChange={v => setQuickForms(prev => prev.map((x, i) => i === idx ? { ...x, position: v } : x))} disabled={f.added}>
                    <SelectTrigger className="h-7 w-20 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {(POSITIONS[sport] ?? []).map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                {f.added ? (
                  <p className="text-xs text-green-400 font-medium pb-0.5">✓ Added</p>
                ) : (
                  <Button size="sm" className="h-7 text-xs" onClick={() => handleAddPlayer(idx)} disabled={f.adding || !f.name.trim()}>
                    {f.adding ? "Adding…" : "Add Player"}
                  </Button>
                )}
              </div>
              <p className="text-[10px] text-muted-foreground font-mono">CSV row {f.row} — "{f.rawName}"</p>
            </div>
          ))}
          {quickForms.some(f => f.added) && (
            <Button size="sm" variant="outline" className="gap-2 text-xs" onClick={handleReimport} disabled={importing}>
              <Upload className="w-3 h-3" />{importing ? "Re-importing…" : "Re-import Box Score"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

// ─── CSV Import Tab ───────────────────────────────────────────────────────────
function ImportTab() {
  const { toast } = useToast();
  const [playersCsv, setPlayersCsv] = useState("");
  const [scheduleCsv, setScheduleCsv] = useState("");
  const [scheduleDefaultSport, setScheduleDefaultSport] = useState("");
  const [scheduleErrors, setScheduleErrors] = useState<string[]>([]);
  const [playerErrors, setPlayerErrors] = useState<string[]>([]);
  const { mutateAsync: importPlayers, isPending: importingPlayers } = useAdminImportPlayersCsv();
  const { mutateAsync: importSchedule, isPending: importingSchedule } = useAdminImportScheduleCsv();

  const handleImportPlayers = async () => {
    if (!playersCsv.trim()) { toast({ title: "Paste CSV data first", variant: "destructive" }); return; }
    setPlayerErrors([]);
    try {
      const result = await importPlayers({ data: { csvData: playersCsv } }) as any;
      toast({ title: `Imported: ${result.inserted} players`, description: result.errors ? `${result.errors} rows had errors — see details below` : undefined, variant: result.errors ? "destructive" : "default" });
      if (result.messages?.length) setPlayerErrors(result.messages);
    } catch (e: any) { toast({ title: "Import failed", description: e?.message, variant: "destructive" }); }
  };

  const handleImportSchedule = async () => {
    if (!scheduleCsv.trim()) { toast({ title: "Paste CSV data first", variant: "destructive" }); return; }
    setScheduleErrors([]);
    try {
      const payload: Record<string, string> = { csvData: scheduleCsv };
      if (scheduleDefaultSport) payload["defaultSport"] = scheduleDefaultSport;
      const result = await importSchedule({ data: payload as any }) as any;
      toast({
        title: `Schedule import complete`,
        description: `${result.inserted} inserted · ${result.updated} updated${result.errors ? ` · ${result.errors} errors — see details below` : ""}`,
        variant: result.errors ? "destructive" : "default",
      });
      if (result.messages?.length) setScheduleErrors(result.messages);
    } catch (e: any) { toast({ title: "Import failed", description: e?.message, variant: "destructive" }); }
  };

  return (
    <div className="space-y-6">
      <div className="bg-card border border-border rounded-xl p-4 space-y-3">
        <h4 className="text-sm font-semibold text-foreground">Import Players (CSV)</h4>
        <p className="text-xs text-muted-foreground">Required columns: name, team, sport, position · Optional: jerseyNumber, avgPoints, avgRebounds, avgAssists, avgPassingYards, avgRushingYards, avgStrikeouts, avgHits</p>
        <Textarea
          placeholder={"name,team,sport,position\nLeBron James,LAL,NBA,SF"}
          value={playersCsv}
          onChange={(e) => setPlayersCsv(e.target.value)}
          className="font-mono text-xs h-36 resize-none"
        />
        <Button onClick={handleImportPlayers} disabled={importingPlayers} size="sm" className="gap-2">
          <Upload className="w-4 h-4" />{importingPlayers ? "Importing..." : "Import Players"}
        </Button>
        {playerErrors.length > 0 && (
          <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 space-y-1">
            <p className="text-xs font-semibold text-destructive">Row errors ({playerErrors.length})</p>
            {playerErrors.map((msg, idx) => (
              <p key={idx} className="text-xs text-destructive/80 font-mono">{msg}</p>
            ))}
          </div>
        )}
      </div>

      <GameBoxscoreImportSection />

      <div className="bg-card border border-border rounded-xl p-4 space-y-3">
        <h4 className="text-sm font-semibold text-foreground">Import Schedule (CSV)</h4>
        <p className="text-xs text-muted-foreground">
          Required: <span className="font-mono text-foreground">sport, date, homeTeam, awayTeam</span> · Optional: <span className="font-mono text-foreground">time, location, status, homeScore, awayScore, isCompleted, season, phase</span><br />
          Season is the starting year (NBA 2025–26 = 2025). Phase: preseason, regular, postseason, exhibition, or unknown. Only final games with a verified season and regular phase count in standings.<br />
          Date accepts <span className="font-mono text-foreground">YYYY-MM-DD</span>, <span className="font-mono text-foreground">MM/DD/YYYY</span>, or verbose formats. Same game auto-merges.
        </p>
        <div className="flex items-center gap-3">
          <label className="text-xs text-muted-foreground whitespace-nowrap">Default sport <span className="text-muted-foreground/60">(if no sport column)</span></label>
          <Select value={scheduleDefaultSport || "auto"} onValueChange={v => setScheduleDefaultSport(v === "auto" ? "" : v)}>
            <SelectTrigger className="w-36 h-8 text-xs">
              <SelectValue placeholder="Detect from CSV" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Detect from CSV</SelectItem>
              <SelectItem value="NBA">NBA</SelectItem>
              <SelectItem value="WNBA">WNBA</SelectItem>
              <SelectItem value="NFL">NFL</SelectItem>
              <SelectItem value="MLB">MLB</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Textarea
          placeholder={"sport,date,time,homeTeam,awayTeam,location\nNBA,2025-01-15,19:30,LAL,GSW,Crypto.com Arena\nNFL,2025-09-08,20:00,KC,BAL,Arrowhead Stadium"}
          value={scheduleCsv}
          onChange={(e) => setScheduleCsv(e.target.value)}
          className="font-mono text-xs h-36 resize-none"
        />
        <Button onClick={handleImportSchedule} disabled={importingSchedule} size="sm" className="gap-2">
          <Upload className="w-4 h-4" />{importingSchedule ? "Importing..." : "Import Schedule"}
        </Button>
        {scheduleErrors.length > 0 && (
          <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 space-y-1">
            <p className="text-xs font-semibold text-destructive">Row errors ({scheduleErrors.length})</p>
            {scheduleErrors.map((msg, idx) => (
              <p key={idx} className="text-xs text-destructive/80 font-mono">{msg}</p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── AI Seed Tab ──────────────────────────────────────────────────────────────
type SeedPhase = "idle" | "generating" | "editing" | "saving" | "done";

function EditableCell({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  return (
    <Input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={`h-7 text-xs bg-transparent border-border/40 focus:border-primary/50 px-2 ${className ?? ""}`}
    />
  );
}

function AiSeedTab() {
  const { toast } = useToast();
  const [sport, setSport] = useState<"NBA" | "NFL" | "MLB" | "WNBA">("NBA");
  const [phase, setPhase] = useState<SeedPhase>("idle");
  const [gameLogs, setGameLogs] = useState<AiSeedPreviewData["gameLogs"]>([]);
  const [teams, setTeams] = useState<AiSeedTeam[]>([]);
  const [players, setPlayers] = useState<AiSeedPlayer[]>([]);
  const [games, setGames] = useState<AiSeedGame[]>([]);
  const [result, setResult] = useState<{ teamsInserted: number; playersInserted: number; gamesInserted: number; gameLogsInserted: number; message: string } | null>(null);

  // Section toggles
  const [includeTeams, setIncludeTeams] = useState(true);
  const [includePlayers, setIncludePlayers] = useState(true);
  const [includeGames, setIncludeGames] = useState(true);
  const [includeBoxScores, setIncludeBoxScores] = useState(true);
  const [customInstructions, setCustomInstructions] = useState("");
  const [teamCount, setTeamCount] = useState(4);
  const [playersPerTeam, setPlayersPerTeam] = useState(5);

  const { mutateAsync: previewSeed } = useAdminAiSeedPreview();
  const { mutateAsync: commitSeed } = useAdminAiSeedCommit();

  const handleGenerate = async () => {
    setPhase("generating");
    try {
      const data = await previewSeed({
        data: {
          sport,
          includeTeams,
          includePlayers,
          includeGames,
          includeBoxScores,
          customInstructions: customInstructions.trim() || null,
          teamCount,
          playersPerTeam,
        },
      }) as AiSeedPreviewData;
      setTeams(data.teams);
      setPlayers(data.players);
      setGames(data.games);
      setGameLogs(data.gameLogs);
      setPhase("editing");
    } catch (e: any) {
      toast({ title: "Generation failed", description: e?.message, variant: "destructive" });
      setPhase("idle");
    }
  };

  const handleCommit = async () => {
    setPhase("saving");
    try {
      const res = await commitSeed({ data: { sport, teams, players, games, gameLogs } }) as any;
      setResult(res);
      setPhase("done");
      toast({ title: "Saved!", description: res.message });
    } catch (e: any) {
      toast({ title: "Save failed", description: e?.message, variant: "destructive" });
      setPhase("editing");
    }
  };

  const reset = () => { setPhase("idle"); setTeams([]); setPlayers([]); setGames([]); setGameLogs([]); setResult(null); };

  const updateTeam = (i: number, k: keyof AiSeedTeam, v: string) =>
    setTeams(ts => ts.map((t, idx) => idx === i ? { ...t, [k]: v } : t));
  const updatePlayer = (i: number, k: keyof AiSeedPlayer, v: string | number | boolean | null) =>
    setPlayers(ps => ps.map((p, idx) => idx === i ? { ...p, [k]: v } : p));
  const updateGame = (i: number, k: keyof AiSeedGame, v: string | number | null) =>
    setGames(gs => gs.map((g, idx) => idx === i ? { ...g, [k]: v } : g));

  const teamNames = teams.map(t => t.name).filter(Boolean);

  const statCols = sport === "NFL"
    ? [{ key: "avgPassingYards", label: "Pass Yds" }, { key: "avgRushingYards", label: "Rush Yds" }, { key: "avgReceivingYards", label: "Rec Yds" }]
    : sport === "MLB"
    ? [{ key: "avgHits", label: "Avg Hits" }, { key: "avgStrikeouts", label: "Avg K" }]
    : [{ key: "avgPoints", label: "Avg Pts" }, { key: "avgRebounds", label: "Avg Reb" }, { key: "avgAssists", label: "Avg Ast" }];

  if (phase === "done" && result) return (
    <div className="space-y-4">
      <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 p-6 space-y-4">
        <div className="flex items-center gap-2 text-emerald-400 font-semibold"><CheckCircle2 className="w-5 h-5" />Seed saved to database</div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[["Teams", result.teamsInserted], ["Players", result.playersInserted], ["Games", result.gamesInserted], ["Box Score Rows", result.gameLogsInserted]].map(([label, val]) => (
            <div key={label as string} className="bg-muted/30 rounded-lg p-3 text-center">
              <div className="text-2xl font-bold text-foreground">{val}</div>
              <div className="text-xs text-muted-foreground mt-0.5">{label}</div>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Run "Recalculate Props" in the Tools tab to generate prop lines from the new game logs.</p>
      </div>
      <Button variant="outline" size="sm" onClick={reset} className="gap-2"><RefreshCw className="w-4 h-4" />Seed another sport</Button>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Header card */}
      <div className="bg-card border border-border rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-violet-500/20 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5 text-violet-400" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-foreground">AI Data Seeder</h3>
            <p className="text-xs text-muted-foreground">GPT-4o generates teams, rosters, schedules, and box scores — you review and edit before saving</p>
          </div>
        </div>

        <div className="flex items-end gap-3 flex-wrap">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Sport</label>
            <Select value={sport} onValueChange={(v) => setSport(v as any)} disabled={phase !== "idle"}>
              <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(["NBA", "WNBA", "NFL", "MLB"] as const).map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {phase === "idle" && (
            <Button onClick={handleGenerate} className="gap-2 bg-violet-600 hover:bg-violet-700 text-white">
              <Sparkles className="w-4 h-4" />Generate {sport} Preview
            </Button>
          )}
          {phase === "editing" && (
            <>
              <Button onClick={handleCommit} className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white">
                <CheckCircle2 className="w-4 h-4" />Save to Database
              </Button>
              <Button variant="outline" size="sm" onClick={reset} className="text-muted-foreground">Start Over</Button>
            </>
          )}
        </div>

        {/* Section toggles + custom instructions — only shown while idle */}
        {phase === "idle" && (
          <div className="space-y-3 pt-1 border-t border-border/40">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">What to generate</p>
              <div className="flex flex-wrap gap-3">
                {([
                  { label: "Teams", value: includeTeams, set: setIncludeTeams },
                  { label: "Players", value: includePlayers, set: setIncludePlayers },
                  { label: "Schedule", value: includeGames, set: setIncludeGames },
                  { label: "Box Scores", value: includeBoxScores, set: setIncludeBoxScores },
                ] as const).map(({ label, value, set }) => (
                  <label key={label} className="flex items-center gap-2 cursor-pointer select-none group">
                    <div
                      className={`w-4 h-4 rounded border-2 flex items-center justify-center transition-colors ${value ? "bg-violet-600 border-violet-600" : "border-border bg-transparent group-hover:border-violet-500/50"}`}
                      onClick={() => set(!value)}
                    >
                      {value && <svg className="w-2.5 h-2.5 text-white" viewBox="0 0 10 10" fill="none"><path d="M1.5 5L4 7.5L8.5 2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                    </div>
                    <span className="text-xs text-muted-foreground group-hover:text-foreground transition-colors">{label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Team count + players per team */}
            <div className="flex flex-wrap gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  Teams <span className="normal-case text-muted-foreground/60">(1–32)</span>
                </label>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    min={1} max={32}
                    value={teamCount}
                    onChange={e => setTeamCount(Math.min(32, Math.max(1, Number(e.target.value) || 1)))}
                    className="w-20 h-8 text-sm bg-muted/20 border-border/50"
                  />
                  <span className="text-xs text-muted-foreground">
                    {teamCount <= 6 ? "Quick" : teamCount <= 15 ? "~1–2 min" : "~3–5 min"}
                  </span>
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  Players per team <span className="normal-case text-muted-foreground/60">(1–15)</span>
                </label>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    min={1} max={15}
                    value={playersPerTeam}
                    onChange={e => setPlayersPerTeam(Math.min(15, Math.max(1, Number(e.target.value) || 1)))}
                    className="w-20 h-8 text-sm bg-muted/20 border-border/50"
                  />
                  <span className="text-xs text-muted-foreground">
                    {teamCount * playersPerTeam} total players
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Additional Instructions <span className="normal-case text-muted-foreground/60">(optional)</span></label>
              <Textarea
                value={customInstructions}
                onChange={e => setCustomInstructions(e.target.value)}
                placeholder={`e.g. "Include the Golden State Warriors and LeBron James" or "Only use East Coast teams"`}
                className="text-xs min-h-[60px] resize-none bg-muted/20 border-border/50 focus:border-violet-500/50 placeholder:text-muted-foreground/40"
              />
            </div>
          </div>
        )}

        {phase === "generating" && (
          <div className="flex items-center gap-3 rounded-lg bg-violet-500/10 border border-violet-500/20 p-4">
            <div className="w-5 h-5 border-2 border-violet-400 border-t-transparent rounded-full animate-spin shrink-0" />
            <div>
              <p className="text-sm font-medium text-violet-300">AI is building your {sport} dataset…</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Generating {[includeTeams && "teams", includePlayers && "players", includeGames && "schedule", includeBoxScores && "box scores"].filter(Boolean).join(" → ")}. Takes ~20 seconds.
              </p>
            </div>
          </div>
        )}
        {phase === "saving" && (
          <div className="flex items-center gap-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 p-4">
            <div className="w-5 h-5 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin shrink-0" />
            <p className="text-sm font-medium text-emerald-300">Saving to database…</p>
          </div>
        )}
      </div>

      {/* Editable sections */}
      {phase === "editing" && (
        <div className="space-y-4">
          {/* Teams */}
          <div className="bg-card border border-border rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/20">
              <h4 className="text-sm font-semibold text-foreground flex items-center gap-2"><Trophy className="w-4 h-4 text-violet-400" />Teams ({teams.length})</h4>
              <Button size="sm" variant="ghost" className="h-7 text-xs gap-1" onClick={() => setTeams(ts => [...ts, { name: "", city: "", abbreviation: "", conference: "", division: "" }])}>
                <Plus className="w-3 h-3" />Add
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="border-b border-border/50 bg-muted/10">
                  {["Name", "City", "Abbr", "Conference", "Division", ""].map(h => <th key={h} className="text-left px-3 py-2 text-muted-foreground font-medium">{h}</th>)}
                </tr></thead>
                <tbody>
                  {teams.map((t, i) => (
                    <tr key={i} className="border-b border-border/30 hover:bg-muted/10">
                      <td className="px-2 py-1.5 min-w-[160px]"><EditableCell value={t.name ?? ""} onChange={v => updateTeam(i, "name", v)} placeholder="Team name" /></td>
                      <td className="px-2 py-1.5 min-w-[120px]"><EditableCell value={t.city ?? ""} onChange={v => updateTeam(i, "city", v)} placeholder="City" /></td>
                      <td className="px-2 py-1.5 min-w-[70px]"><EditableCell value={t.abbreviation ?? ""} onChange={v => updateTeam(i, "abbreviation", v)} placeholder="ABV" /></td>
                      <td className="px-2 py-1.5 min-w-[100px]"><EditableCell value={t.conference ?? ""} onChange={v => updateTeam(i, "conference", v)} placeholder="Conf" /></td>
                      <td className="px-2 py-1.5 min-w-[120px]"><EditableCell value={t.division ?? ""} onChange={v => updateTeam(i, "division", v)} placeholder="Division" /></td>
                      <td className="px-2 py-1.5"><button onClick={() => setTeams(ts => ts.filter((_, idx) => idx !== i))} className="text-muted-foreground hover:text-red-400 transition-colors"><Trash2 className="w-3.5 h-3.5" /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Players */}
          <div className="bg-card border border-border rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/20">
              <h4 className="text-sm font-semibold text-foreground flex items-center gap-2"><Users className="w-4 h-4 text-violet-400" />Players ({players.length})</h4>
              <Button size="sm" variant="ghost" className="h-7 text-xs gap-1" onClick={() => setPlayers(ps => [...ps, { name: "", team: teamNames[0] ?? "", position: "", jerseyNumber: "" }])}>
                <Plus className="w-3 h-3" />Add
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="border-b border-border/50 bg-muted/10">
                  {["Name", "Team", "Pos", "#", "Active", ...statCols.map(s => s.label), ""].map(h => <th key={h} className="text-left px-3 py-2 text-muted-foreground font-medium whitespace-nowrap">{h}</th>)}
                </tr></thead>
                <tbody>
                  {players.map((p, i) => (
                    <tr key={i} className="border-b border-border/30 hover:bg-muted/10">
                      <td className="px-2 py-1.5 min-w-[150px]"><EditableCell value={p.name ?? ""} onChange={v => updatePlayer(i, "name", v)} placeholder="Player name" /></td>
                      <td className="px-2 py-1.5 min-w-[150px]">
                        <Select value={p.team ?? ""} onValueChange={v => updatePlayer(i, "team", v)}>
                          <SelectTrigger className="h-7 text-xs"><SelectValue placeholder="Team" /></SelectTrigger>
                          <SelectContent>{teamNames.map(n => <SelectItem key={n} value={n} className="text-xs">{n}</SelectItem>)}</SelectContent>
                        </Select>
                      </td>
                      <td className="px-2 py-1.5 min-w-[60px]"><EditableCell value={p.position ?? ""} onChange={v => updatePlayer(i, "position", v)} placeholder="POS" /></td>
                      <td className="px-2 py-1.5 min-w-[50px]"><EditableCell value={p.jerseyNumber ?? ""} onChange={v => updatePlayer(i, "jerseyNumber", v)} placeholder="#" /></td>
                      <td className="px-2 py-1.5 text-center">
                        <button
                          onClick={() => updatePlayer(i, "activeStatus", !(p.activeStatus ?? true))}
                          className={`w-8 h-4 rounded-full transition-colors flex items-center px-0.5 ${(p.activeStatus ?? true) ? "bg-emerald-600" : "bg-muted/60"}`}
                          title={(p.activeStatus ?? true) ? "Active" : "Inactive"}
                        >
                          <span className={`w-3 h-3 rounded-full bg-white shadow transition-transform ${(p.activeStatus ?? true) ? "translate-x-4" : "translate-x-0"}`} />
                        </button>
                      </td>
                      {statCols.map(({ key }) => (
                        <td key={key} className="px-2 py-1.5 min-w-[80px]">
                          <EditableCell value={String((p as any)[key] ?? "")} onChange={v => updatePlayer(i, key as keyof AiSeedPlayer, v === "" ? null : Number(v))} placeholder="—" />
                        </td>
                      ))}
                      <td className="px-2 py-1.5"><button onClick={() => setPlayers(ps => ps.filter((_, idx) => idx !== i))} className="text-muted-foreground hover:text-red-400 transition-colors"><Trash2 className="w-3.5 h-3.5" /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Games */}
          <div className="bg-card border border-border rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/20">
              <h4 className="text-sm font-semibold text-foreground flex items-center gap-2"><Activity className="w-4 h-4 text-violet-400" />Games ({games.length})</h4>
              <Button size="sm" variant="ghost" className="h-7 text-xs gap-1" onClick={() => setGames(gs => [...gs, { date: new Date().toISOString().split("T")[0], homeTeam: teamNames[0] ?? "", awayTeam: teamNames[1] ?? "" }])}>
                <Plus className="w-3 h-3" />Add
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="border-b border-border/50 bg-muted/10">
                  {["Date", "Home Team", "Away Team", "Home Score", "Away Score", ""].map(h => <th key={h} className="text-left px-3 py-2 text-muted-foreground font-medium whitespace-nowrap">{h}</th>)}
                </tr></thead>
                <tbody>
                  {games.map((g, i) => (
                    <tr key={i} className="border-b border-border/30 hover:bg-muted/10">
                      <td className="px-2 py-1.5 min-w-[120px]"><EditableCell value={g.date ?? ""} onChange={v => updateGame(i, "date", v)} placeholder="YYYY-MM-DD" /></td>
                      <td className="px-2 py-1.5 min-w-[160px]">
                        <Select value={g.homeTeam ?? ""} onValueChange={v => updateGame(i, "homeTeam", v)}>
                          <SelectTrigger className="h-7 text-xs"><SelectValue placeholder="Home" /></SelectTrigger>
                          <SelectContent>{teamNames.map(n => <SelectItem key={n} value={n} className="text-xs">{n}</SelectItem>)}</SelectContent>
                        </Select>
                      </td>
                      <td className="px-2 py-1.5 min-w-[160px]">
                        <Select value={g.awayTeam ?? ""} onValueChange={v => updateGame(i, "awayTeam", v)}>
                          <SelectTrigger className="h-7 text-xs"><SelectValue placeholder="Away" /></SelectTrigger>
                          <SelectContent>{teamNames.map(n => <SelectItem key={n} value={n} className="text-xs">{n}</SelectItem>)}</SelectContent>
                        </Select>
                      </td>
                      <td className="px-2 py-1.5 min-w-[90px]"><EditableCell value={String(g.homeScore ?? "")} onChange={v => updateGame(i, "homeScore", v === "" ? null : Number(v))} placeholder="0" /></td>
                      <td className="px-2 py-1.5 min-w-[90px]"><EditableCell value={String(g.awayScore ?? "")} onChange={v => updateGame(i, "awayScore", v === "" ? null : Number(v))} placeholder="0" /></td>
                      <td className="px-2 py-1.5"><button onClick={() => setGames(gs => gs.filter((_, idx) => idx !== i))} className="text-muted-foreground hover:text-red-400 transition-colors"><Trash2 className="w-3.5 h-3.5" /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <p className="text-xs text-muted-foreground px-1">Box score rows ({gameLogs.length} entries) are generated automatically and will be saved along with the data above.</p>
        </div>
      )}
    </div>
  );
}

// ─── ESPN Roster Tab ──────────────────────────────────────────────────────────
const ACTION_META = {
  add:         { label: "Add",          icon: UserPlus,  cls: "text-emerald-400 bg-emerald-500/10" },
  update_team: { label: "Update player", icon: UserCheck, cls: "text-sky-400 bg-sky-500/10" },
  none:        { label: "Already correct", icon: CheckCircle2, cls: "text-muted-foreground bg-muted/20" },
  duplicate:   { label: "Review duplicate", icon: GitMerge, cls: "text-amber-300 bg-amber-500/10" },
} as const;

function getRosterDuplicateGroups(entries: EspnRosterEntry[]) {
  const groups = new Map<string, { key: string; names: string[]; candidates: NonNullable<EspnRosterEntry["duplicateCandidates"]> }>();
  for (const entry of entries.filter(p => p.action === "duplicate")) {
    const candidates = entry.duplicateCandidates ?? [];
    const key = candidates.map(p => p.id).sort((a, b) => a - b).join(",");
    if (!key) continue;
    const group = groups.get(key) ?? { key, names: [], candidates };
    if (!group.names.includes(entry.name)) group.names.push(entry.name);
    groups.set(key, group);
  }
  return [...groups.values()];
}

function EspnRosterTab({ onReviewDuplicates }: { onReviewDuplicates: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [url, setUrl] = useState("");
  const [dbTeamName, setDbTeamName] = useState("");
  const [moveRemovedToFreeAgent, setMoveRemovedToFreeAgent] = useState(true);
  const [updateExistingOnly, setUpdateExistingOnly] = useState(false);
  const [preview, setPreview] = useState<EspnRosterPreviewData | null>(null);
  const [duplicateKeepers, setDuplicateKeepers] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState<"all" | "add" | "update_team" | "none" | "duplicate" | "deactivate">("all");

  const { mutateAsync: fetchPreview, isPending: previewing } = useAdminEspnRosterPreview();
  const { mutateAsync: commit, isPending: committing } = useAdminEspnRosterCommit();
  const { mutateAsync: mergePlayers } = useAdminMergePlayers();

  const handlePreview = async () => {
    if (!url.trim()) return;
    setPreview(null);
    setMoveRemovedToFreeAgent(true);
    setUpdateExistingOnly(false);
    try {
      const data = await fetchPreview({ data: { url: url.trim() } }) as EspnRosterPreviewData;
      setPreview(data);
      setDuplicateKeepers({});
      setDbTeamName(data.teamName);
    } catch (e: any) {
      toast({ title: "Preview failed", description: e?.message ?? String(e), variant: "destructive" });
    }
  };

  const handleCommit = async (skipRemovalConfirm = false) => {
    if (!preview) return false;
    if (!skipRemovalConfirm && moveRemovedToFreeAgent && preview.counts.deactivate > 0 && !window.confirm(`Move ${preview.counts.deactivate} players missing from ${preview.teamName}'s roster to Free Agent? Their stats and history will be preserved. Only continue if this is the complete roster.`)) return false;
    try {
      const result = await commit({ data: {
        url: url.trim(), dbTeamName: dbTeamName || null, moveRemovedToFreeAgent, updateExistingOnly,
        previewedUpdates: preview.counts.updateTeam + preview.counts.alreadyCorrect,
      } });
      toast({
        title: `Roster synced — ${preview.teamName}`,
        description: `${result.added} added · ${result.updated} updated · ${result.movedToFreeAgent} moved to Free Agent · ${result.alreadyCurrent} already current${result.duplicateSkipped ? ` · ${result.duplicateSkipped} duplicate matches skipped for review in Dedup` : ""}${result.previewedUpdates !== result.updated + result.alreadyCurrent ? ` · Preview showed ${result.previewedUpdates} updates; refresh the preview if this differs` : ""}`,
      });
      qc.invalidateQueries();
      if (!result.duplicateSkipped) setPreview(null);
      return true;
    } catch (e: any) {
      toast({ title: "Commit failed", description: e?.message ?? String(e), variant: "destructive" });
      return false;
    }
  };

  const handleMergeAndCommit = async () => {
    if (!preview) return;
    const groups = getRosterDuplicateGroups(preview.rosterPlayers).filter(group => group.candidates.length > 1);
    if (!groups.length) return;
    if (groups.some(group => !duplicateKeepers[group.key] || !group.candidates.some(p => p.id === duplicateKeepers[group.key]))) {
      toast({ title: "Choose a keeper for each duplicate group", description: "Review the candidate records in the table before approving merges.", variant: "destructive" });
      return;
    }
    const summary = groups.map(group => {
      const keeper = group.candidates.find(p => p.id === duplicateKeepers[group.key])!;
      const merged = group.candidates.filter(p => p.id !== keeper.id).map(p => `${p.name} (ID ${p.id})`).join(", ");
      return `${group.names.join("/")} → keep ${keeper.name} (ID ${keeper.id}); merge ${merged}`;
    }).join("\n");
    const freeAgentNote = moveRemovedToFreeAgent && preview.counts.deactivate > 0
      ? `\n\nAlso move ${preview.counts.deactivate} players missing from the roster to Free Agent? Only continue if this is the complete roster.`
      : "";
    if (!window.confirm(`Review these roster identity merges:\n\n${summary}\n\nGame logs, props, saved-player references, and missing player stats will be preserved where possible. Duplicate player records will be removed.${freeAgentNote}\n\nContinue?`)) return;
    try {
      for (const group of groups) {
        const keepPlayerId = duplicateKeepers[group.key];
        await mergePlayers({
          data: {
            keepPlayerId,
            mergePlayerIds: group.candidates.map(p => p.id).filter(id => id !== keepPlayerId),
            teamOverride: dbTeamName || preview.teamName,
          },
        });
      }
      const committed = await handleCommit(true);
      if (!committed) {
        setPreview(null);
        qc.invalidateQueries();
      }
    } catch (e: any) {
      setPreview(null);
      qc.invalidateQueries();
      toast({ title: "Merge needs a fresh preview", description: e?.message ?? String(e), variant: "destructive" });
    }
  };

  const visiblePlayers: EspnRosterEntry[] = preview
    ? (filter === "all" || filter === "deactivate"
        ? (filter === "deactivate" ? [] : preview.rosterPlayers)
        : preview.rosterPlayers.filter(p => p.action === filter))
    : [];
  const visibleDeactivate: EspnRosterDeactivateEntry[] = preview && (filter === "all" || filter === "deactivate")
    ? preview.toDeactivate
    : [];
  const mergeableDuplicateGroups = preview ? getRosterDuplicateGroups(preview.rosterPlayers).filter(group => group.candidates.length > 1) : [];
  const allDuplicateKeepersSelected = mergeableDuplicateGroups.length > 0 &&
    mergeableDuplicateGroups.every(group => !!duplicateKeepers[group.key] && group.candidates.some(p => p.id === duplicateKeepers[group.key]));

  return (
    <div className="space-y-4">
      {/* Header card */}
      <div className="bg-card border border-border rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-sky-500/20 flex items-center justify-center shrink-0">
            <LinkIcon className="w-5 h-5 text-sky-400" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-foreground">Update Team Rosters</h3>
            <p className="text-xs text-muted-foreground">Add new players, update existing matches in place, and move players no longer on this team to Free Agent. Duplicate matches are skipped safely while other roster updates continue.</p>
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">ESPN Roster URL</label>
          <div className="flex gap-2">
            <Input
              value={url}
              disabled={previewing || committing}
              onChange={e => { setUrl(e.target.value); setPreview(null); setDbTeamName(""); setMoveRemovedToFreeAgent(true); setUpdateExistingOnly(false); }}
              placeholder="https://www.espn.com/nba/team/roster/_/name/lal/los-angeles-lakers"
              className="flex-1 bg-muted/30 border-border/60 text-sm font-mono"
            />
            <Button onClick={handlePreview} disabled={previewing || committing || !url.trim()} className="gap-2 bg-sky-600 hover:bg-sky-700 text-white shrink-0">
              {previewing
                ? <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />Fetching…</>
                : "Preview"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Supports NBA, NFL, MLB, and WNBA roster pages.</p>
        </div>

        {preview && (
          <div className="space-y-3 pt-1 border-t border-border/50">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="w-2 h-2 rounded-full bg-emerald-500" />
              <span className="text-sm font-semibold text-foreground">{preview.teamName}</span>
              <Badge variant="outline" className="text-xs">{preview.sport}</Badge>
              <Badge variant="outline" className="text-xs border-sky-500/30 text-sky-400">{preview.teamAbbr}</Badge>
            </div>

            {/* Summary pills */}
            <div className="flex gap-2 flex-wrap">
              <button onClick={() => setFilter("all")} className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${filter === "all" ? "bg-primary/20 border-primary/40 text-primary" : "border-border/50 text-muted-foreground hover:text-foreground"}`}>
                All ({preview.rosterPlayers.length})
              </button>
              <button onClick={() => setFilter("add")} className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${filter === "add" ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-400" : "border-border/50 text-muted-foreground hover:text-foreground"}`}>
                <UserPlus className="w-3 h-3" /> {updateExistingOnly ? "Skip unmatched" : "Add"} ({preview.counts.add})
              </button>
              <button onClick={() => setFilter("update_team")} className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${filter === "update_team" ? "bg-sky-500/20 border-sky-500/40 text-sky-400" : "border-border/50 text-muted-foreground hover:text-foreground"}`}>
                <UserCheck className="w-3 h-3" /> Update player ({preview.counts.updateTeam})
              </button>
              <button onClick={() => setFilter("none")} className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${filter === "none" ? "bg-muted border-border text-foreground" : "border-border/50 text-muted-foreground hover:text-foreground"}`}>
                <CheckCircle2 className="w-3 h-3" /> Correct ({preview.counts.alreadyCorrect})
              </button>
              {preview.counts.duplicateSkipped > 0 && (
                <button onClick={() => setFilter("duplicate")} className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${filter === "duplicate" ? "bg-amber-500/20 border-amber-500/40 text-amber-300" : "border-amber-500/30 text-amber-300 hover:text-amber-200"}`}>
                  <GitMerge className="w-3 h-3" /> Review duplicate ({preview.counts.duplicateSkipped})
                </button>
              )}
              {preview.counts.deactivate > 0 && (
                <button onClick={() => setFilter("deactivate")} className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${filter === "deactivate" ? "bg-red-500/20 border-red-500/40 text-red-400" : "border-border/50 text-muted-foreground hover:text-foreground"}`}>
                  <UserMinus className="w-3 h-3" /> Move to Free Agent ({preview.counts.deactivate})
                </button>
              )}
            </div>

            {/* Options row */}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!updateExistingOnly} disabled={committing}
                onChange={e => setUpdateExistingOnly(!e.target.checked)} />
              Add players missing from the database
            </label>
            <p className="text-xs text-amber-400">Review the Add, duplicate, and Move lists before applying. Duplicate rows are left unchanged and protected from being moved to Free Agent.</p>
            {preview.counts.duplicateSkipped > 0 && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 flex items-center justify-between gap-3 flex-wrap">
                <p className="text-xs text-amber-200">
                  {preview.counts.duplicateSkipped} roster name{preview.counts.duplicateSkipped === 1 ? "" : "s"} match multiple saved records or need identity review. These names will be skipped; other safe changes can still apply.
                </p>
                <Button variant="outline" size="sm" onClick={onReviewDuplicates} className="gap-2 shrink-0">
                  <GitMerge className="w-3.5 h-3.5" /> Review in Dedup
                </Button>
              </div>
            )}
            <div className="flex items-center gap-4 flex-wrap">
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground">Store as team name:</span>
                <Input
                  value={dbTeamName}
                  disabled={committing}
                  onChange={e => setDbTeamName(e.target.value)}
                  placeholder={preview.teamName}
                  className="h-7 w-52 text-xs bg-muted/30 border-border/50"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <button
                  role="switch"
                  aria-label="Move players missing from roster to Free Agent"
                  aria-checked={moveRemovedToFreeAgent}
                  disabled={committing}
                  onClick={() => setMoveRemovedToFreeAgent(v => !v)}
                  className={`w-8 h-4 rounded-full transition-colors flex items-center px-0.5 ${moveRemovedToFreeAgent ? "bg-primary" : "bg-muted/60"}`}
                >
                  <span className={`w-3 h-3 rounded-full bg-white shadow transition-transform ${moveRemovedToFreeAgent ? "translate-x-4" : "translate-x-0"}`} />
                </button>
                <span className="text-xs text-muted-foreground">Move players missing from this roster to Free Agent ({preview.counts.deactivate})</span>
              </label>
            </div>

            <Button
              onClick={() => handleCommit()}
              disabled={committing}
              className="gap-2 bg-emerald-700 hover:bg-emerald-600 text-white"
            >
              {committing
                ? <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />Syncing…</>
                : <><LinkIcon className="w-4 h-4" />Apply Roster Updates</>}
            </Button>
            {mergeableDuplicateGroups.length > 0 && (
              <Button
                onClick={handleMergeAndCommit}
                disabled={committing || !allDuplicateKeepersSelected}
                className="ml-2 gap-2 bg-amber-600 hover:bg-amber-700 text-white"
              >
                <GitMerge className="w-4 h-4" />
                Review and merge selected duplicates
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Preview table */}
      {preview && (
        <div className="bg-card border border-border rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-muted/20">
            <h4 className="text-sm font-semibold text-foreground">
              {filter === "deactivate" ? `Players to move to Free Agent (${preview.toDeactivate.length})` : filter === "duplicate" ? `Duplicate matches (${visiblePlayers.length})` : `Roster (${visiblePlayers.length} players${filter !== "all" ? ` · filtered` : ""})`}
            </h4>
          </div>

          {filter !== "deactivate" && visiblePlayers.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border/50 bg-muted/10">
                    {["Status", "Name", "#", "Pos", "Current team in DB"].map(h => (
                      <th key={h} className="text-left px-3 py-2 text-muted-foreground font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visiblePlayers.map((p, i) => {
                    const meta = p.action === "add" && updateExistingOnly
                      ? { ...ACTION_META.add, label: "Skip unmatched", cls: "text-muted-foreground bg-muted/20" }
                      : ACTION_META[p.action as keyof typeof ACTION_META] ?? ACTION_META["none"];
                    const Icon = meta.icon;
                    return (
                      <tr key={i} className="border-b border-border/30 hover:bg-muted/10">
                        <td className="px-3 py-2">
                          <span className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium w-fit ${meta.cls}`}>
                            <Icon className="w-3 h-3" />{meta.label}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-medium text-foreground">
                          {p.name}
                          {!!p.duplicateCandidates?.length && (
                            <div className="mt-1 space-y-0.5 text-[11px] font-normal text-amber-300">
                              {p.duplicateCandidates.map(candidate => (
                                <div key={candidate.id}>Saved: {candidate.name} · {candidate.team} · ID {candidate.id}</div>
                              ))}
                              {p.duplicateCandidates.length > 1 && (
                                <label className="mt-1 flex items-center gap-2 text-foreground">
                                  Keeper:
                                  <select
                                    value={duplicateKeepers[p.duplicateCandidates.map(c => c.id).sort((a, b) => a - b).join(",")] ?? ""}
                                    onChange={e => setDuplicateKeepers(current => ({
                                      ...current,
                                      [p.duplicateCandidates!.map(c => c.id).sort((a, b) => a - b).join(",")]: Number(e.target.value),
                                    }))}
                                    disabled={committing}
                                    className="rounded border border-border bg-background px-2 py-1 text-xs"
                                  >
                                    <option value="">Choose record to keep</option>
                                    {p.duplicateCandidates.map(candidate => (
                                      <option key={candidate.id} value={candidate.id}>{candidate.name} · {candidate.team} · ID {candidate.id}</option>
                                    ))}
                                  </select>
                                </label>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">{p.jersey || "—"}</td>
                        <td className="px-3 py-2 text-muted-foreground">{p.position || "—"}</td>
                        <td className="px-3 py-2 text-muted-foreground">
                          {p.existingTeam
                            ? <span className={p.action === "update_team" ? "text-sky-400 line-through" : ""}>{p.existingTeam}</span>
                            : <span className="text-muted-foreground/40 italic">new player</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {(filter === "deactivate" || filter === "all") && visibleDeactivate.length > 0 && (
            <div>
              {filter === "all" && <div className="px-4 py-2 bg-red-500/5 border-t border-red-500/20 text-xs font-semibold text-red-400 flex items-center gap-2"><UserMinus className="w-3.5 h-3.5" />Players to move to Free Agent ({visibleDeactivate.length})</div>}
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  {filter === "deactivate" && (
                    <thead>
                      <tr className="border-b border-border/50 bg-muted/10">
                        {["Name", "Team", "Pos"].map(h => <th key={h} className="text-left px-3 py-2 text-muted-foreground font-medium">{h}</th>)}
                      </tr>
                    </thead>
                  )}
                  <tbody>
                    {visibleDeactivate.map(p => (
                      <tr key={p.id} className="border-b border-border/20 bg-red-500/5 hover:bg-red-500/10">
                        <td className="px-3 py-2 font-medium text-red-300 flex items-center gap-1.5"><UserMinus className="w-3 h-3" />{p.name}</td>
                        <td className="px-3 py-2 text-muted-foreground">{p.team}</td>
                        <td className="px-3 py-2 text-muted-foreground">{p.position}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {visiblePlayers.length === 0 && visibleDeactivate.length === 0 && (
            <div className="p-8 text-center text-muted-foreground text-sm">No players match this filter.</div>
          )}

          {!preview && (
            <div className="p-8 text-center">
              <AlertCircle className="w-8 h-8 text-muted-foreground/40 mx-auto mb-2" />
              <p className="text-sm text-muted-foreground">Paste an ESPN roster URL above and click Preview.</p>
            </div>
          )}
        </div>
      )}

      {!preview && !previewing && (
        <div className="bg-card border border-dashed border-border/50 rounded-xl p-8 text-center space-y-2">
          <LinkIcon className="w-8 h-8 text-sky-400/40 mx-auto" />
          <p className="text-sm text-muted-foreground">Example URLs:</p>
          <div className="space-y-1">
            {[
              "https://www.espn.com/nba/team/roster/_/name/lal/los-angeles-lakers",
              "https://www.espn.com/nfl/team/roster/_/id/12/kansas-city-chiefs",
              "https://www.espn.com/mlb/team/roster/_/id/15/kansas-city-royals",
              "https://www.espn.com/wnba/team/roster/_/id/14/las-vegas-aces",
            ].map(ex => (
              <button key={ex} onClick={() => setUrl(ex)} className="block mx-auto text-xs text-sky-400/70 hover:text-sky-400 font-mono transition-colors truncate max-w-full px-4">
                {ex}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground/60 pt-1">Click any example to load it into the URL field.</p>
        </div>
      )}
    </div>
  );
}

// ─── Dedup Tab ────────────────────────────────────────────────────────────────
function DedupTab() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: groups = [], isLoading, refetch } = useAdminGetDuplicatePlayers() as { data: DuplicatePlayerGroup[]; isLoading: boolean; refetch: () => void };
  const { mutateAsync: merge } = useAdminMergePlayers();

  // Per-group state: which player is the keeper + optional team override
  const [keepers, setKeepers] = useState<Record<string, number>>({});
  const [teamOverrides, setTeamOverrides] = useState<Record<string, string>>({});
  const [merging, setMerging] = useState<Record<string, boolean>>({});

  const handleMerge = async (group: DuplicatePlayerGroup) => {
    const groupKey = `${group.players[0]?.sport ?? ""}:${group.name}:${group.players[0]?.position ?? ""}`;
    const keepId = keepers[groupKey] ?? group.players[0]?.id;
    if (!keepId) return;
    const mergeIds = group.players.map(p => p.id).filter(id => id !== keepId);
    if (!mergeIds.length) { toast({ title: "Nothing to merge", description: "Select a different keeper", variant: "destructive" }); return; }
    const keeperName = group.players.find(p => p.id === keepId)?.name ?? group.name;
    const mergingNames = group.players.filter(p => p.id !== keepId).map(p => p.name).join(", ");
    if (!window.confirm(`Merge ${mergingNames} into ${keeperName}? Their game logs, props, and saved-player references will be reassigned, and the duplicate player records will be removed.`)) return;

    setMerging(m => ({ ...m, [groupKey]: true }));
    try {
      const res = await merge({ data: { keepPlayerId: keepId, mergePlayerIds: mergeIds, teamOverride: teamOverrides[groupKey] || null } }) as any;
      toast({ title: `Merged "${group.name}"`, description: `${res.deleted} duplicate(s) removed · ${res.logsReassigned} logs · ${res.propsReassigned} props reassigned` });
      qc.invalidateQueries();
      refetch();
    } catch (e: any) {
      toast({ title: "Merge failed", description: e?.message, variant: "destructive" });
    } finally {
      setMerging(m => ({ ...m, [groupKey]: false }));
    }
  };

  if (isLoading) return <div className="flex items-center justify-center h-40"><div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>;

  return (
    <div className="space-y-4">
      <div className="bg-card border border-border rounded-xl p-5">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-500/20 flex items-center justify-center shrink-0">
              <GitMerge className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-foreground">Player Deduplication</h3>
              <p className="text-xs text-muted-foreground">
                {groups.length === 0 ? "No duplicates found — your player table is clean." : `${groups.length} duplicate group${groups.length === 1 ? "" : "s"} found. Pick the keeper for each group and merge.`}
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => refetch()} className="gap-2">
            <RefreshCw className="w-4 h-4" />Refresh
          </Button>
        </div>
      </div>

      {groups.length === 0 && (
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-6 text-center">
          <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto mb-2" />
          <p className="text-sm font-medium text-emerald-300">All clear — no duplicate players detected.</p>
        </div>
      )}

      {groups.map(group => {
        const groupKey = `${group.players[0]?.sport ?? ""}:${group.name}:${group.players[0]?.position ?? ""}`;
        const keepId = keepers[groupKey] ?? group.players[0]?.id;
        const isBusy = merging[groupKey] ?? false;
        return (
          <div key={groupKey} className="bg-card border border-border rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/20 flex-wrap gap-2">
              <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <GitMerge className="w-4 h-4 text-amber-400" />
                <span className="text-amber-300">"{group.name}"</span>
                <Badge variant="outline" className="text-xs border-amber-500/30 text-amber-400">{group.players.length} copies</Badge>
              </h4>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">Override team:</span>
                  <Input
                    value={teamOverrides[groupKey] ?? ""}
                    onChange={e => setTeamOverrides(o => ({ ...o, [groupKey]: e.target.value }))}
                    placeholder={group.players.find(p => p.id === keepId)?.team ?? "Same as keeper"}
                    className="h-7 w-44 text-xs bg-muted/30 border-border/50"
                  />
                </div>
                <Button
                  size="sm"
                  onClick={() => handleMerge(group)}
                  disabled={isBusy}
                  className="gap-2 bg-amber-600 hover:bg-amber-700 text-white h-7 text-xs"
                >
                  {isBusy
                    ? <><div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />Merging…</>
                    : <><GitMerge className="w-3.5 h-3.5" />Merge into keeper</>}
                </Button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border/50 bg-muted/10">
                    <th className="text-left px-3 py-2 text-muted-foreground font-medium w-10">Keeper</th>
                    <th className="text-left px-3 py-2 text-muted-foreground font-medium">Name</th>
                    <th className="text-left px-3 py-2 text-muted-foreground font-medium">Team</th>
                    <th className="text-left px-3 py-2 text-muted-foreground font-medium">Sport</th>
                    <th className="text-left px-3 py-2 text-muted-foreground font-medium">Pos</th>
                    <th className="text-left px-3 py-2 text-muted-foreground font-medium">GP</th>
                    <th className="text-left px-3 py-2 text-muted-foreground font-medium">Active</th>
                    <th className="text-left px-3 py-2 text-muted-foreground font-medium">ID</th>
                  </tr>
                </thead>
                <tbody>
                  {group.players.map(p => {
                    const isKeeper = p.id === keepId;
                    return (
                      <tr
                        key={p.id}
                        className={`border-b border-border/30 cursor-pointer transition-colors ${isKeeper ? "bg-emerald-500/10" : "hover:bg-muted/10"}`}
                        onClick={() => setKeepers(k => ({ ...k, [groupKey]: p.id }))}
                      >
                        <td className="px-3 py-2 text-center">
                          <div className={`w-4 h-4 rounded-full border-2 mx-auto flex items-center justify-center ${isKeeper ? "border-emerald-500 bg-emerald-500" : "border-border"}`}>
                            {isKeeper && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                          </div>
                        </td>
                        <td className="px-3 py-2 font-medium text-foreground">{p.name}</td>
                        <td className="px-3 py-2 text-muted-foreground">{p.team}</td>
                        <td className="px-3 py-2"><Badge variant="outline" className="text-xs">{p.sport}</Badge></td>
                        <td className="px-3 py-2 text-muted-foreground">{p.position}</td>
                        <td className="px-3 py-2 text-muted-foreground">{p.gamesPlayed ?? 0}</td>
                        <td className="px-3 py-2">
                          <span className={`text-xs font-medium ${p.activeStatus ? "text-emerald-400" : "text-muted-foreground"}`}>
                            {p.activeStatus ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-muted-foreground/60 font-mono">#{p.id}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-4 py-2 bg-muted/5 text-xs text-muted-foreground">
              Click any row to select it as the keeper. All game logs, prop lines, and saved records from the other copies will be merged into the keeper, then the duplicates will be deleted.
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── Tools Tab ────────────────────────────────────────────────────────────────
function ToolsTab() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { mutateAsync: recalcProps, isPending: recalcPending } = useAdminRecalcProps();
  const { mutateAsync: refreshOdds, isPending: oddsPending } = useRefreshOdds();

  const {
    data: wnbaDiff,
    isFetching: wnbaFetching,
    isError: wnbaError,
    refetch: runWnbaDiff,
    isFetched: wnbaRan,
  } = useAdminWnbaTeamDiff({ query: { enabled: false, queryKey: getAdminWnbaTeamDiffQueryKey() } });

  const handleRecalc = async () => {
    try {
      const result = await recalcProps() as any;
      toast({ title: `Recalculated ${result.updated} prop lines` });
    } catch (e: any) { toast({ title: "Failed", description: e?.message, variant: "destructive" }); }
  };

  const handleRefreshOdds = async () => {
    try {
      const result = await refreshOdds() as any;
      await queryClient.invalidateQueries({ queryKey: ["/api/odds/capture-health"] });
      toast({ title: `Odds refresh: ${result.recordsFetched} records fetched` });
    } catch (e: any) { toast({ title: "Failed", description: e?.message, variant: "destructive" }); }
  };

  const handleWnbaDiff = () => { runWnbaDiff(); };

  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="bg-card border border-border rounded-xl p-4 space-y-2">
          <h4 className="text-sm font-semibold text-foreground flex items-center gap-2"><RefreshCw className="w-4 h-4 text-primary" />Recalculate Props</h4>
          <p className="text-xs text-muted-foreground">Recalculates over probabilities, hit rates, and confidence ratings for all active prop lines based on current game log data.</p>
          <Button onClick={handleRecalc} disabled={recalcPending} size="sm" variant="outline" className="gap-2 mt-2">
            <RefreshCw className={`w-4 h-4 ${recalcPending ? "animate-spin" : ""}`} />
            {recalcPending ? "Recalculating..." : "Run Recalc"}
          </Button>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 space-y-2">
          <h4 className="text-sm font-semibold text-foreground flex items-center gap-2"><Activity className="w-4 h-4 text-emerald-400" />Refresh Live Odds</h4>
          <p className="text-xs text-muted-foreground">Runs the pre-game capture scheduler across NBA, WNBA, NFL, and MLB. Manual runs respect the same cadence, budgets, and provider backoff as scheduled runs. See capture health below for skipped games.</p>
          <Button onClick={handleRefreshOdds} disabled={oddsPending} size="sm" variant="outline" className="gap-2 mt-2">
            <RefreshCw className={`w-4 h-4 ${oddsPending ? "animate-spin" : ""}`} />
            {oddsPending ? "Refreshing..." : "Refresh Now"}
          </Button>
        </div>
      </div>

      <CaptureHealth />

      {/* WNBA Team Diff */}
      <div className="bg-card border border-border rounded-xl p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <BarChart2 className="w-4 h-4 text-pink-400" />
              WNBA Team Diff
            </h4>
            <p className="text-xs text-muted-foreground">
              Compares Sleeper WNBA team codes against the local mapping. Flags any codes missing a full-name entry so they can be patched before they surface as raw abbreviations.
            </p>
          </div>
          <Button onClick={handleWnbaDiff} disabled={wnbaFetching} size="sm" variant="outline" className="gap-2 shrink-0">
            {wnbaFetching
              ? <><Loader2 className="w-4 h-4 animate-spin" />Checking…</>
              : <><RefreshCw className="w-4 h-4" />Run Check</>
            }
          </Button>
        </div>

        {wnbaError && (
          <div className="flex items-center gap-2 rounded-lg bg-destructive/10 border border-destructive/30 px-3 py-2">
            <AlertCircle className="w-4 h-4 text-destructive shrink-0" />
            <p className="text-xs text-destructive">Failed to reach Sleeper API. Check server logs for details.</p>
          </div>
        )}

        {wnbaRan && !wnbaFetching && !wnbaError && wnbaDiff && (
          <div className="space-y-2">
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span>{wnbaDiff.knownCodeCount} known</span>
              <span className="text-border">·</span>
              <span>{wnbaDiff.totalSleeperCodes} total Sleeper codes</span>
            </div>

            {wnbaDiff.unknownCodes.length === 0 ? (
              <div className="flex items-center gap-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-3 py-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <p className="text-xs text-emerald-400 font-medium">All team codes are mapped — no unknown codes found.</p>
              </div>
            ) : (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-amber-400 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5" />
                  {wnbaDiff.unknownCodes.length} unknown code{wnbaDiff.unknownCodes.length !== 1 ? "s" : ""} — missing from WNBA_TEAM_FULL_NAMES
                </p>
                <div className="rounded-lg border border-border overflow-hidden">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-border bg-muted/20">
                        <th className="text-left px-3 py-2 text-muted-foreground font-medium">Code</th>
                        <th className="text-left px-3 py-2 text-muted-foreground font-medium">Display Name</th>
                        <th className="text-right px-3 py-2 text-muted-foreground font-medium">Players</th>
                        <th className="text-left px-3 py-2 text-muted-foreground font-medium">Sample Players</th>
                      </tr>
                    </thead>
                    <tbody>
                      {wnbaDiff.unknownCodes.map((row) => (
                        <tr key={row.code} className="border-b border-border/40 last:border-0 hover:bg-muted/10">
                          <td className="px-3 py-2 font-mono font-semibold text-amber-400">{row.code}</td>
                          <td className="px-3 py-2 text-foreground">{row.displayName}</td>
                          <td className="px-3 py-2 text-right text-muted-foreground">{row.playerCount}</td>
                          <td className="px-3 py-2 text-muted-foreground truncate max-w-[200px]">
                            {row.samplePlayers.join(", ") || "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Error Boundary ───────────────────────────────────────────────────────────
interface EBState { error: Error | null }
class AdminErrorBoundary extends React.Component<{ children: React.ReactNode }, EBState> {
  state: EBState = { error: null };
  static getDerivedStateFromError(error: Error): EBState { return { error }; }
  render() {
    if (this.state.error) {
      return (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-8 text-center space-y-3">
          <AlertCircle className="w-10 h-10 text-destructive mx-auto" />
          <p className="text-sm font-semibold text-destructive">Something went wrong in the admin panel</p>
          <p className="text-xs text-muted-foreground font-mono break-all">{this.state.error.message}</p>
          <button
            onClick={() => this.setState({ error: null })}
            className="text-xs text-primary underline underline-offset-2"
          >Try again</button>
        </div>
      );
    }
    return this.props.children;
  }
}

// ─── Admin Page ───────────────────────────────────────────────────────────────
export default function AdminPanel() {
  const { tier, isLoading: roleLoading } = useMyRole();
  const [activeTab, setActiveTab] = useState<AdminTab>("users");

  if (roleLoading) return <div className="flex items-center justify-center h-64"><div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>;

  return (
    <TierGate required="admin" currentTier={tier}>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold text-foreground flex items-center gap-3">
            <Shield className="w-8 h-8 text-violet-400" />
            Admin Panel
          </h1>
          <p className="text-muted-foreground mt-1">Manage users, players, data imports, and system tools</p>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 flex-wrap border-b border-border pb-1">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`flex items-center gap-2 px-4 py-2 rounded-t-md text-sm font-medium transition-colors ${
                  activeTab === tab.key
                    ? "bg-primary/10 text-primary border border-primary/20 border-b-background -mb-px"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Content */}
        <AdminErrorBoundary>
        <div>
          {activeTab === "live-import" && <LiveImportTab />}
          {activeTab === "schedule"    && <ScheduleTab />}
          {activeTab === "ai-seed" && <AiSeedTab />}
          {activeTab === "espn-roster" && <EspnRosterTab onReviewDuplicates={() => setActiveTab("dedup")} />}
          {activeTab === "dedup" && <DedupTab />}
          {activeTab === "users" && <UsersTab />}
          {activeTab === "players" && <PlayersTab />}
          {activeTab === "leagues" && <LeaguesTab />}
          {activeTab === "teams" && <TeamsTab />}
          {activeTab === "import" && <ImportTab />}
          {activeTab === "tools" && <ToolsTab />}
        </div>
        </AdminErrorBoundary>
      </div>
    </TierGate>
  );
}
