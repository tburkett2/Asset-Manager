import { LEAGUE_CODES, leagueLabel } from "@/lib/leagues";
import { useState } from "react";
import { useListBets, useCreateBet, useUpdateBet, useDeleteBet, useGetBetSummary, useCreateShareToken } from "@workspace/api-client-react";
import { useMyRole } from "@/hooks/useMyRole";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  Plus, Trash2, Edit2, TrendingUp, TrendingDown, DollarSign,
  Trophy, Target, Share2, CheckCircle, XCircle, MinusCircle, Clock
} from "lucide-react";

const SPORTS = LEAGUE_CODES;
const BET_TYPES = ["moneyline", "spread", "over", "under", "prop"];
const RESULTS = ["pending", "win", "loss", "push"];

function StatCard({ label, value, sub, positive }: { label: string; value: string; sub?: string; positive?: boolean }) {
  return (
    <div className="bg-card border border-border rounded-xl p-4">
      <p className="text-xs text-muted-foreground mb-1">{label}</p>
      <p className={cn("text-2xl font-black tabular-nums", positive === true ? "text-emerald-400" : positive === false ? "text-rose-400" : "text-foreground")}>
        {value}
      </p>
      {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
    </div>
  );
}

interface BetForm {
  sport: string;
  homeTeam: string;
  awayTeam: string;
  betType: string;
  description: string;
  line: string;
  odds: string;
  stake: string;
  betDate: string;
  notes: string;
  result: string;
  payout: string;
}

const emptyForm: BetForm = {
  sport: "NBA", homeTeam: "", awayTeam: "", betType: "moneyline",
  description: "", line: "", odds: "-110", stake: "",
  betDate: new Date().toISOString().slice(0, 10), notes: "", result: "pending", payout: "",
};

function computePayout(stake: string, odds: string): string {
  const s = parseFloat(stake);
  const o = parseInt(odds);
  if (isNaN(s) || isNaN(o)) return "";
  if (o > 0) return ((s * o) / 100 + s).toFixed(2);
  return ((s / Math.abs(o)) * 100 + s).toFixed(2);
}

export default function BetTracker() {
  const { tier } = useMyRole();
  const { toast } = useToast();
  const [sportFilter, setSportFilter] = useState("all");
  const [resultFilter, setResultFilter] = useState("all");
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [form, setForm] = useState<BetForm>(emptyForm);

  const { data: bets = [], refetch: refetchBets } = useListBets(
    { sport: sportFilter === "all" ? undefined : sportFilter, result: resultFilter === "all" ? undefined : resultFilter },
    { query: { queryKey: ["/api/bets", sportFilter, resultFilter] } }
  );
  const { data: summary } = useGetBetSummary({ query: { queryKey: ["/api/bets/summary"] } });
  const { mutateAsync: createBet, isPending: creating } = useCreateBet();
  const { mutateAsync: updateBet, isPending: updating } = useUpdateBet();
  const { mutateAsync: deleteBet } = useDeleteBet();
  const { mutateAsync: createShare } = useCreateShareToken();

  const s = summary as any;

  const handleSubmit = async () => {
    if (!form.homeTeam || !form.awayTeam || !form.description || !form.odds || !form.stake) {
      toast({ title: "Fill in all required fields", variant: "destructive" });
      return;
    }
    try {
      if (editId !== null) {
        await updateBet({ id: editId, data: { result: form.result, payout: form.payout || undefined, notes: form.notes || undefined, odds: form.odds, stake: form.stake, description: form.description } });
        toast({ title: "Bet updated" });
      } else {
        await createBet({ data: { ...form, payout: form.payout || undefined, line: form.line || undefined, notes: form.notes || undefined } });
        toast({ title: "Bet added!" });
      }
      refetchBets();
      setOpen(false);
      setForm(emptyForm);
      setEditId(null);
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    }
  };

  const handleDelete = async (id: number) => {
    await deleteBet({ id });
    refetchBets();
    toast({ title: "Bet deleted" });
  };

  const handleEdit = (bet: any) => {
    setForm({
      sport: bet.sport, homeTeam: bet.homeTeam, awayTeam: bet.awayTeam,
      betType: bet.betType, description: bet.description, line: bet.line ?? "",
      odds: bet.odds, stake: bet.stake, betDate: bet.betDate, notes: bet.notes ?? "",
      result: bet.result, payout: bet.payout ?? "",
    });
    setEditId(bet.id);
    setOpen(true);
  };

  const handleSetResult = async (id: number, result: string, stake: string, odds: string) => {
    const payout = result === "win" ? computePayout(stake, odds) : result === "push" ? stake : "0";
    await updateBet({ id, data: { result, payout } });
    refetchBets();
  };

  const handleShare = async () => {
    try {
      const data = await createShare() as any;
      await navigator.clipboard.writeText(data.url);
      toast({ title: "Share link copied!", description: data.url });
    } catch {
      toast({ title: "Could not copy link", variant: "destructive" });
    }
  };

  const resultIcon = (r: string) => {
    if (r === "win") return <CheckCircle className="w-4 h-4 text-emerald-400" />;
    if (r === "loss") return <XCircle className="w-4 h-4 text-rose-400" />;
    if (r === "push") return <MinusCircle className="w-4 h-4 text-yellow-400" />;
    return <Clock className="w-4 h-4 text-slate-400" />;
  };

  const resultBadge = (r: string) => cn(
    "text-[10px] font-bold px-1.5 py-0.5 rounded border",
    r === "win" ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
      : r === "loss" ? "bg-rose-500/10 text-rose-400 border-rose-500/20"
      : r === "push" ? "bg-yellow-500/10 text-yellow-400 border-yellow-500/20"
      : "bg-slate-700/50 text-slate-400 border-slate-600"
  );

  const net = s?.netProfit ?? 0;
  const roi = s?.roi ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold text-foreground flex items-center gap-3">
            <DollarSign className="w-8 h-8 text-emerald-400" />
            Bet Tracker
          </h1>
          <p className="text-muted-foreground mt-1">Track every wager and monitor your bankroll performance</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" className="gap-2" onClick={handleShare}>
            <Share2 className="w-4 h-4" />
            Share Stats
          </Button>
          <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) { setForm(emptyForm); setEditId(null); } }}>
            <DialogTrigger asChild>
              <Button className="gap-2"><Plus className="w-4 h-4" />Add Bet</Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{editId !== null ? "Edit Bet" : "Add New Bet"}</DialogTitle>
              </DialogHeader>
              <div className="space-y-3 mt-2">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Sport *</label>
                    <Select value={form.sport} onValueChange={(v) => setForm({ ...form, sport: v })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>{SPORTS.map((s) => <SelectItem key={s} value={s}>{leagueLabel(s)}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Bet Type *</label>
                    <Select value={form.betType} onValueChange={(v) => setForm({ ...form, betType: v })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>{BET_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Home Team *</label>
                    <Input value={form.homeTeam} onChange={(e) => setForm({ ...form, homeTeam: e.target.value })} placeholder="e.g. Lakers" />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Away Team *</label>
                    <Input value={form.awayTeam} onChange={(e) => setForm({ ...form, awayTeam: e.target.value })} placeholder="e.g. Celtics" />
                  </div>
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Description *</label>
                  <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="e.g. LeBron James Over 27.5 pts" />
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Line</label>
                    <Input value={form.line} onChange={(e) => setForm({ ...form, line: e.target.value })} placeholder="e.g. 27.5" />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Odds (American) *</label>
                    <Input value={form.odds} onChange={(e) => setForm({ ...form, odds: e.target.value })} placeholder="-110" />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Stake ($) *</label>
                    <Input type="number" value={form.stake} onChange={(e) => setForm({ ...form, stake: e.target.value, payout: computePayout(e.target.value, form.odds) })} placeholder="25.00" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Bet Date *</label>
                    <Input type="date" value={form.betDate} onChange={(e) => setForm({ ...form, betDate: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Result</label>
                    <Select value={form.result} onValueChange={(v) => setForm({ ...form, result: v, payout: v === "win" ? computePayout(form.stake, form.odds) : v === "push" ? form.stake : v === "loss" ? "0" : "" })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>{RESULTS.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                </div>
                {form.result === "win" && (
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Payout ($)</label>
                    <Input type="number" value={form.payout} onChange={(e) => setForm({ ...form, payout: e.target.value })} placeholder="Auto-calculated" />
                    {form.payout && <p className="text-xs text-emerald-400 mt-0.5">Profit: +${(parseFloat(form.payout) - parseFloat(form.stake || "0")).toFixed(2)}</p>}
                  </div>
                )}
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Notes</label>
                  <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Optional notes..." className="h-16 resize-none" />
                </div>
                <Button onClick={handleSubmit} disabled={creating || updating} className="w-full">
                  {editId !== null ? "Update Bet" : "Add Bet"}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Summary cards */}
      {s && (
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
          <StatCard label="Total Bets" value={String(s.totalBets)} sub={`${s.pending} pending`} />
          <StatCard label="Record" value={`${s.wins}W-${s.losses}L`} sub={`${s.pushes} push`} />
          <StatCard label="Win Rate" value={`${s.winRate}%`} positive={s.winRate >= 52.4} />
          <StatCard label="Net Profit" value={`${net >= 0 ? "+" : ""}$${net.toFixed(2)}`} positive={net >= 0} />
          <StatCard label="ROI" value={`${roi >= 0 ? "+" : ""}${roi.toFixed(1)}%`} positive={roi >= 0} />
          <StatCard label="Streak" value={s.currentStreak > 0 ? `+${s.currentStreak}W` : s.currentStreak < 0 ? `${s.currentStreak}L` : "–"} sub={`Best: ${s.longestWinStreak}W`} positive={s.currentStreak > 0} />
        </div>
      )}

      {/* Filters */}
      <div className="flex gap-2 flex-wrap">
        <Select value={sportFilter} onValueChange={setSportFilter}>
          <SelectTrigger className="w-36"><SelectValue placeholder="All Sports" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Sports</SelectItem>
            {SPORTS.map((s) => <SelectItem key={s} value={s}>{leagueLabel(s)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={resultFilter} onValueChange={setResultFilter}>
          <SelectTrigger className="w-36"><SelectValue placeholder="All Results" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Results</SelectItem>
            {RESULTS.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {/* Bet list */}
      {(bets as any[]).length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 gap-4 text-center">
          <DollarSign className="w-12 h-12 text-muted-foreground/30" />
          <p className="text-muted-foreground">No bets yet. Add your first bet to start tracking.</p>
          <Button onClick={() => setOpen(true)} className="gap-2"><Plus className="w-4 h-4" />Add Bet</Button>
        </div>
      ) : (
        <div className="space-y-2">
          {(bets as any[]).map((bet: any) => {
            const profit = bet.result === "win" ? parseFloat(bet.payout ?? "0") - parseFloat(bet.stake ?? "0")
              : bet.result === "loss" ? -parseFloat(bet.stake ?? "0")
              : 0;
            return (
              <div key={bet.id} className="bg-card border border-border rounded-xl px-4 py-3 flex items-center gap-3 flex-wrap">
                <div className="flex items-center gap-2 shrink-0">
                  {resultIcon(bet.result)}
                  <span className={resultBadge(bet.result)}>{bet.result.toUpperCase()}</span>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-foreground text-sm truncate">{bet.description}</p>
                  <p className="text-xs text-muted-foreground">{bet.homeTeam} vs {bet.awayTeam} · {bet.sport} · {bet.betDate}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-bold text-foreground">{bet.odds}</p>
                  <p className="text-xs text-muted-foreground">${parseFloat(bet.stake).toFixed(2)} stake</p>
                </div>
                {bet.result !== "pending" && (
                  <div className={cn("text-right shrink-0", profit >= 0 ? "text-emerald-400" : "text-rose-400")}>
                    <p className="text-sm font-bold">{profit >= 0 ? "+" : ""}${profit.toFixed(2)}</p>
                  </div>
                )}
                {bet.result === "pending" && (
                  <div className="flex gap-1 shrink-0">
                    <button onClick={() => handleSetResult(bet.id, "win", bet.stake, bet.odds)}
                      className="text-[10px] font-bold px-2 py-1 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20">W</button>
                    <button onClick={() => handleSetResult(bet.id, "loss", bet.stake, bet.odds)}
                      className="text-[10px] font-bold px-2 py-1 rounded bg-rose-500/10 text-rose-400 border border-rose-500/20 hover:bg-rose-500/20">L</button>
                    <button onClick={() => handleSetResult(bet.id, "push", bet.stake, bet.odds)}
                      className="text-[10px] font-bold px-2 py-1 rounded bg-yellow-500/10 text-yellow-400 border border-yellow-500/20 hover:bg-yellow-500/20">P</button>
                  </div>
                )}
                <div className="flex gap-1 shrink-0">
                  <button onClick={() => handleEdit(bet)} className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground">
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={() => handleDelete(bet.id)} className="p-1.5 rounded hover:bg-rose-500/10 text-muted-foreground hover:text-rose-400">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
