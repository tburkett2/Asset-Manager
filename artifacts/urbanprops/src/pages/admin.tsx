import { useState } from "react";
import {
  useAdminListUsers, useAdminUpdateUserTier,
  useAdminListLeagues, useAdminCreateLeague, useAdminDeleteLeague,
  useAdminListTeams, useAdminCreateTeam, useAdminDeleteTeam,
  useAdminCreatePlayer, useAdminDeletePlayer,
  useAdminImportPlayersCsv, useAdminImportBoxScoresCsv,
  useAdminRecalcProps, useRefreshOdds, useAdminAiSeed,
} from "@workspace/api-client-react";
import { useListPlayers } from "@workspace/api-client-react";
import { useMyRole } from "@/hooks/useMyRole";
import { TierGate } from "@/components/tier-gate";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import {
  Shield, Users, Building2, Trophy, Upload, RefreshCw,
  Trash2, Plus, ChevronDown, Database, Activity, Sparkles, CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";

type AdminTab = "users" | "players" | "leagues" | "teams" | "import" | "tools" | "ai-seed";

const TABS: { key: AdminTab; label: string; icon: any }[] = [
  { key: "ai-seed", label: "AI Seed", icon: Sparkles },
  { key: "users", label: "Users", icon: Users },
  { key: "players", label: "Players", icon: Activity },
  { key: "leagues", label: "Leagues", icon: Trophy },
  { key: "teams", label: "Teams", icon: Building2 },
  { key: "import", label: "CSV Import", icon: Upload },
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

// ─── Players Tab ──────────────────────────────────────────────────────────────
function PlayersTab() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: players = [], isLoading } = useListPlayers({});
  const { mutateAsync: createPlayer, isPending: creating } = useAdminCreatePlayer();
  const { mutateAsync: deletePlayer } = useAdminDeletePlayer();
  const [form, setForm] = useState({ name: "", team: "", sport: "NBA", position: "" });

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

  return (
    <div className="space-y-4">
      <div className="bg-card border border-border rounded-xl p-4 space-y-3">
        <h4 className="text-sm font-semibold text-foreground">Add Player</h4>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Input placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input placeholder="Team" value={form.team} onChange={(e) => setForm({ ...form, team: e.target.value })} />
          <Select value={form.sport} onValueChange={(v) => setForm({ ...form, sport: v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {["NBA", "WNBA", "NFL", "MLB"].map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
            </SelectContent>
          </Select>
          <Input placeholder="Position" value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })} />
        </div>
        <Button onClick={handleCreate} disabled={creating} size="sm" className="gap-2">
          <Plus className="w-4 h-4" />{creating ? "Creating..." : "Add Player"}
        </Button>
      </div>

      {isLoading ? (
        <div className="space-y-2">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-12 bg-muted/30 rounded animate-pulse" />)}</div>
      ) : (
        <div className="space-y-1 max-h-96 overflow-y-auto">
          {(players as any[]).map((p: any) => (
            <div key={p.id} className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-muted/30 group">
              <div className="flex-1 min-w-0">
                <span className="text-sm font-medium text-foreground">{p.name}</span>
                <span className="text-xs text-muted-foreground ml-2">{p.team} · {p.sport} · {p.position}</span>
              </div>
              <button onClick={() => handleDelete(p.id, p.name)} className="opacity-0 group-hover:opacity-100 text-rose-400 hover:text-rose-300 transition-all">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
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
            <SelectContent>{["NBA", "WNBA", "NFL", "MLB"].map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <Button onClick={handleCreate} disabled={isPending} size="sm" className="gap-2"><Plus className="w-4 h-4" />{isPending ? "Creating..." : "Add League"}</Button>
      </div>
      {isLoading ? <div className="h-32 bg-muted/30 rounded animate-pulse" /> : (
        <div className="space-y-1">
          {(leagues as any[]).map((l: any) => (
            <div key={l.id} className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-muted/30 group">
              <div className="flex-1"><span className="text-sm font-medium text-foreground">{l.name}</span><span className="text-xs text-muted-foreground ml-2">{l.sport}</span></div>
              <button onClick={() => handleDelete(l.id, l.name)} className="opacity-0 group-hover:opacity-100 text-rose-400 transition-all"><Trash2 className="w-4 h-4" /></button>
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
            <SelectContent>{["NBA", "WNBA", "NFL", "MLB"].map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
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
          {(teams as any[]).map((t: any) => (
            <div key={t.id} className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-muted/30 group">
              <div className="flex-1"><span className="text-sm font-medium text-foreground">{t.name}</span><span className="text-xs text-muted-foreground ml-2">{t.city} · {t.sport} · {t.abbreviation}</span></div>
              <button onClick={() => handleDelete(t.id, t.name)} className="opacity-0 group-hover:opacity-100 text-rose-400 transition-all"><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
          {teams.length === 0 && <p className="text-sm text-muted-foreground text-center py-6">No teams yet</p>}
        </div>
      )}
    </div>
  );
}

// ─── CSV Import Tab ───────────────────────────────────────────────────────────
function ImportTab() {
  const { toast } = useToast();
  const [playersCsv, setPlayersCsv] = useState("");
  const [boxScoresCsv, setBoxScoresCsv] = useState("");
  const { mutateAsync: importPlayers, isPending: importingPlayers } = useAdminImportPlayersCsv();
  const { mutateAsync: importBoxScores, isPending: importingBoxScores } = useAdminImportBoxScoresCsv();

  const handleImportPlayers = async () => {
    if (!playersCsv.trim()) { toast({ title: "Paste CSV data first", variant: "destructive" }); return; }
    try {
      const result = await importPlayers({ data: { csvData: playersCsv } }) as any;
      toast({ title: `Imported: ${result.inserted} players, ${result.errors} errors` });
      if (result.messages?.length) console.log(result.messages);
    } catch (e: any) { toast({ title: "Import failed", description: e?.message, variant: "destructive" }); }
  };

  const handleImportBoxScores = async () => {
    if (!boxScoresCsv.trim()) { toast({ title: "Paste CSV data first", variant: "destructive" }); return; }
    try {
      const result = await importBoxScores({ data: { csvData: boxScoresCsv } }) as any;
      toast({ title: `Imported: ${result.inserted} box scores, ${result.errors} errors` });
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
      </div>

      <div className="bg-card border border-border rounded-xl p-4 space-y-3">
        <h4 className="text-sm font-semibold text-foreground">Import Box Scores (CSV)</h4>
        <p className="text-xs text-muted-foreground">Required columns: playerId, gameDate, opponent · Optional: gameId, homeAway, points, rebounds, assists, steals, blocks, threes, turnovers, passingYards, rushingYards, receivingYards, receptions, hits, homeRuns, rbi, strikeouts</p>
        <Textarea
          placeholder={"playerId,gameDate,opponent,points,rebounds,assists\n1,2025-01-15,GSW,28,7,5"}
          value={boxScoresCsv}
          onChange={(e) => setBoxScoresCsv(e.target.value)}
          className="font-mono text-xs h-36 resize-none"
        />
        <Button onClick={handleImportBoxScores} disabled={importingBoxScores} size="sm" className="gap-2">
          <Upload className="w-4 h-4" />{importingBoxScores ? "Importing..." : "Import Box Scores"}
        </Button>
      </div>
    </div>
  );
}

// ─── AI Seed Tab ──────────────────────────────────────────────────────────────
function AiSeedTab() {
  const { toast } = useToast();
  const [sport, setSport] = useState<string>("NBA");
  const [lastResult, setLastResult] = useState<null | {
    teamsInserted: number; playersInserted: number;
    gamesInserted: number; gameLogsInserted: number; message: string;
  }>(null);
  const { mutateAsync: aiSeed, isPending } = useAdminAiSeed();

  const handleSeed = async () => {
    try {
      toast({ title: `Generating ${sport} data…`, description: "This may take 15–30 seconds while GPT-4o builds the dataset." });
      const result = await aiSeed({ data: { sport: sport as any } }) as any;
      setLastResult(result);
      toast({ title: "Seed complete!", description: result.message });
    } catch (e: any) {
      toast({ title: "Seed failed", description: e?.message, variant: "destructive" });
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-card border border-border rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-violet-500/20 flex items-center justify-center">
            <Sparkles className="w-5 h-5 text-violet-400" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-foreground">AI Data Seeder</h3>
            <p className="text-xs text-muted-foreground">Uses GPT-4o to generate real teams, rosters, schedules, and box scores</p>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4 text-sm text-muted-foreground bg-muted/20 rounded-lg p-4">
          <div>✦ 5 real teams with correct abbreviations</div>
          <div>✦ 25 players with realistic position stats</div>
          <div>✦ 8 completed games with scores</div>
          <div>✦ Full box scores per player per game</div>
        </div>

        <div className="flex items-end gap-3">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Sport</label>
            <Select value={sport} onValueChange={setSport}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                {["NBA", "WNBA", "NFL", "MLB"].map((s) => (
                  <SelectItem key={s} value={s}>{s}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={handleSeed} disabled={isPending} className="gap-2 bg-violet-600 hover:bg-violet-700 text-white">
            <Sparkles className={`w-4 h-4 ${isPending ? "animate-pulse" : ""}`} />
            {isPending ? "Generating…" : `Seed ${sport} Data`}
          </Button>
        </div>

        {isPending && (
          <div className="rounded-lg bg-violet-500/10 border border-violet-500/20 p-4">
            <div className="flex items-center gap-3">
              <div className="w-5 h-5 border-2 border-violet-400 border-t-transparent rounded-full animate-spin shrink-0" />
              <div>
                <p className="text-sm font-medium text-violet-300">GPT-4o is building your {sport} dataset…</p>
                <p className="text-xs text-muted-foreground mt-0.5">Generating teams → players → schedule → box scores. Please wait.</p>
              </div>
            </div>
          </div>
        )}

        {lastResult && !isPending && (
          <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 p-4 space-y-3">
            <div className="flex items-center gap-2 text-emerald-400 font-semibold text-sm">
              <CheckCircle2 className="w-4 h-4" />
              Seed successful
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: "Teams", value: lastResult.teamsInserted },
                { label: "Players", value: lastResult.playersInserted },
                { label: "Games", value: lastResult.gamesInserted },
                { label: "Box Score Rows", value: lastResult.gameLogsInserted },
              ].map(({ label, value }) => (
                <div key={label} className="bg-muted/30 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-foreground">{value}</div>
                  <div className="text-xs text-muted-foreground mt-0.5">{label}</div>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">You can run it again to add more teams. Existing players/games won't be duplicated.</p>
          </div>
        )}
      </div>

      <div className="bg-muted/10 border border-border/50 rounded-xl p-4">
        <p className="text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Note:</span> The AI generates realistic but fictional players using real team names. Run "Recalculate Props" in the Tools tab after seeding to generate prop lines from the new game logs.
        </p>
      </div>
    </div>
  );
}

// ─── Tools Tab ────────────────────────────────────────────────────────────────
function ToolsTab() {
  const { toast } = useToast();
  const { mutateAsync: recalcProps, isPending: recalcPending } = useAdminRecalcProps();
  const { mutateAsync: refreshOdds, isPending: oddsPending } = useRefreshOdds();

  const handleRecalc = async () => {
    try {
      const result = await recalcProps() as any;
      toast({ title: `Recalculated ${result.updated} prop lines` });
    } catch (e: any) { toast({ title: "Failed", description: e?.message, variant: "destructive" }); }
  };

  const handleRefreshOdds = async () => {
    try {
      const result = await refreshOdds() as any;
      toast({ title: `Odds refresh: ${result.recordsFetched} records fetched` });
    } catch (e: any) { toast({ title: "Failed", description: e?.message, variant: "destructive" }); }
  };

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
          <p className="text-xs text-muted-foreground">Manually triggers an odds refresh from The Odds API across all sports (NBA, WNBA, NFL, MLB). Auto-runs every 2 hours.</p>
          <Button onClick={handleRefreshOdds} disabled={oddsPending} size="sm" variant="outline" className="gap-2 mt-2">
            <RefreshCw className={`w-4 h-4 ${oddsPending ? "animate-spin" : ""}`} />
            {oddsPending ? "Refreshing..." : "Refresh Now"}
          </Button>
        </div>
      </div>
    </div>
  );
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
        <div>
          {activeTab === "ai-seed" && <AiSeedTab />}
          {activeTab === "users" && <UsersTab />}
          {activeTab === "players" && <PlayersTab />}
          {activeTab === "leagues" && <LeaguesTab />}
          {activeTab === "teams" && <TeamsTab />}
          {activeTab === "import" && <ImportTab />}
          {activeTab === "tools" && <ToolsTab />}
        </div>
      </div>
    </TierGate>
  );
}
