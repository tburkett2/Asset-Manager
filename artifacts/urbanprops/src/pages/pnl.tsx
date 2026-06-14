import { useState } from "react";
import { useGetBetSummary, useCreateShareToken } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, ReferenceLine, Cell } from "recharts";
import { cn } from "@/lib/utils";
import { CalendarDays, Share2, TrendingUp, TrendingDown, Target, Trophy } from "lucide-react";
import { Link } from "wouter";

function pad(n: number) { return String(n).padStart(2, "0"); }
function getDaysInMonth(year: number, month: number) { return new Date(year, month + 1, 0).getDate(); }
function getFirstDayOfWeek(year: number, month: number) { return new Date(year, month, 1).getDay(); }

export default function PnlCalendar() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [selected, setSelected] = useState<string | null>(null);
  const { toast } = useToast();

  const { data: summary } = useGetBetSummary({ query: { queryKey: ["/api/bets/summary"] } });
  const { mutateAsync: createShare } = useCreateShareToken();
  const s = summary as any;

  const byDate: Record<string, { netProfit: number; bets: number; wins: number }> =
    Object.fromEntries((s?.byDate ?? []).map((d: any) => [d.date, d]));

  const days = getDaysInMonth(year, month);
  const firstDay = getFirstDayOfWeek(year, month);
  const cells: Array<{ date: string | null; data?: { netProfit: number; bets: number; wins: number } }> = [];

  for (let i = 0; i < firstDay; i++) cells.push({ date: null });
  for (let d = 1; d <= days; d++) {
    const date = `${year}-${pad(month + 1)}-${pad(d)}`;
    cells.push({ date, data: byDate[date] });
  }

  const prevMonth = () => { if (month === 0) { setMonth(11); setYear(y => y - 1); } else setMonth(m => m - 1); };
  const nextMonth = () => { if (month === 11) { setMonth(0); setYear(y => y + 1); } else setMonth(m => m + 1); };

  const net = s?.netProfit ?? 0;
  const roi = s?.roi ?? 0;

  const handleShare = async () => {
    try {
      const data = await createShare() as any;
      await navigator.clipboard.writeText(data.url);
      toast({ title: "Share link copied!", description: "Anyone with the link can view your stats" });
    } catch {
      toast({ title: "Could not copy link", variant: "destructive" });
    }
  };

  // Chart data for visible month
  const chartData = (s?.byDate ?? []).filter((d: any) =>
    d.date.startsWith(`${year}-${pad(month + 1)}`)
  );

  const selectedData = selected ? byDate[selected] : null;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold text-foreground flex items-center gap-3">
            <CalendarDays className="w-8 h-8 text-violet-400" />
            P&L Calendar
          </h1>
          <p className="text-muted-foreground mt-1">Your profit & loss visualized by day</p>
        </div>
        <Button variant="outline" className="gap-2" onClick={handleShare}>
          <Share2 className="w-4 h-4" />
          Share My Stats
        </Button>
      </div>

      {/* Summary stats */}
      {s && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-card border border-border rounded-xl p-4">
            <p className="text-xs text-muted-foreground mb-1">Net Profit</p>
            <p className={cn("text-2xl font-black tabular-nums", net >= 0 ? "text-emerald-400" : "text-rose-400")}>
              {net >= 0 ? "+" : ""}${net.toFixed(2)}
            </p>
          </div>
          <div className="bg-card border border-border rounded-xl p-4">
            <p className="text-xs text-muted-foreground mb-1">ROI</p>
            <p className={cn("text-2xl font-black tabular-nums", roi >= 0 ? "text-emerald-400" : "text-rose-400")}>
              {roi >= 0 ? "+" : ""}{roi.toFixed(1)}%
            </p>
          </div>
          <div className="bg-card border border-border rounded-xl p-4">
            <p className="text-xs text-muted-foreground mb-1">Win Rate</p>
            <p className={cn("text-2xl font-black", s.winRate >= 52.4 ? "text-emerald-400" : "text-foreground")}>
              {s.winRate}%
            </p>
          </div>
          <div className="bg-card border border-border rounded-xl p-4">
            <p className="text-xs text-muted-foreground mb-1">Best Streak</p>
            <p className="text-2xl font-black text-amber-400">{s.longestWinStreak}W</p>
          </div>
        </div>
      )}

      {/* P&L Bar Chart */}
      {chartData.length > 0 && (
        <div className="bg-card border border-border rounded-xl p-4">
          <h3 className="text-sm font-semibold text-foreground mb-3">Daily P&L — {new Date(year, month).toLocaleString("default", { month: "long", year: "numeric" })}</h3>
          <ResponsiveContainer width="100%" height={120}>
            <BarChart data={chartData} barCategoryGap="20%">
              <XAxis dataKey="date" tickFormatter={(d) => String(parseInt(d.split("-")[2]))} tick={{ fontSize: 10 }} stroke="transparent" />
              <YAxis hide />
              <Tooltip
                formatter={(v: any) => [`$${parseFloat(v).toFixed(2)}`, "Net P&L"]}
                labelFormatter={(l) => l}
                contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8 }}
              />
              <ReferenceLine y={0} stroke="hsl(var(--border))" />
              <Bar dataKey="netProfit" radius={[2, 2, 0, 0]}>
                {chartData.map((d: any, i: number) => (
                  <Cell key={i} fill={d.netProfit >= 0 ? "#34d399" : "#f87171"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Calendar */}
      <div className="bg-card border border-border rounded-xl p-4">
        <div className="flex items-center justify-between mb-4">
          <Button variant="ghost" size="sm" onClick={prevMonth}>←</Button>
          <h3 className="font-semibold text-foreground text-sm">
            {new Date(year, month).toLocaleString("default", { month: "long", year: "numeric" })}
          </h3>
          <Button variant="ghost" size="sm" onClick={nextMonth}>→</Button>
        </div>

        <div className="grid grid-cols-7 gap-1 mb-2">
          {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
            <div key={d} className="text-center text-[10px] font-medium text-muted-foreground py-1">{d}</div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {cells.map((cell, i) => {
            if (!cell.date) return <div key={i} />;
            const day = parseInt(cell.date.split("-")[2]);
            const isToday = cell.date === now.toISOString().slice(0, 10);
            const isSelected = cell.date === selected;
            const d = cell.data;
            const hasData = !!d && d.bets > 0;
            const isProfit = d && d.netProfit >= 0;

            return (
              <button
                key={cell.date}
                onClick={() => setSelected(isSelected ? null : cell.date)}
                className={cn(
                  "aspect-square rounded-md flex flex-col items-center justify-center text-xs font-medium transition-all relative",
                  hasData && isProfit ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/20 hover:bg-emerald-500/25"
                    : hasData ? "bg-rose-500/15 text-rose-300 border border-rose-500/20 hover:bg-rose-500/25"
                    : "text-muted-foreground hover:bg-muted",
                  isToday && "ring-1 ring-primary",
                  isSelected && "ring-2 ring-violet-400"
                )}
              >
                <span>{day}</span>
                {hasData && (
                  <span className={cn("text-[8px] font-bold", isProfit ? "text-emerald-400" : "text-rose-400")}>
                    {isProfit ? "+" : ""}{d.netProfit.toFixed(0)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected day detail */}
      {selected && selectedData && (
        <div className="bg-card border border-border rounded-xl p-4">
          <h4 className="font-semibold text-foreground text-sm mb-2">{selected}</h4>
          <div className="flex gap-6">
            <div><p className="text-xs text-muted-foreground">Bets</p><p className="font-bold text-foreground">{selectedData.bets}</p></div>
            <div><p className="text-xs text-muted-foreground">Wins</p><p className="font-bold text-emerald-400">{selectedData.wins}</p></div>
            <div><p className="text-xs text-muted-foreground">Net P&L</p>
              <p className={cn("font-bold", selectedData.netProfit >= 0 ? "text-emerald-400" : "text-rose-400")}>
                {selectedData.netProfit >= 0 ? "+" : ""}${selectedData.netProfit.toFixed(2)}
              </p>
            </div>
          </div>
          <Button asChild variant="outline" size="sm" className="mt-3">
            <Link href="/bets">View bets for this day →</Link>
          </Button>
        </div>
      )}

      {/* By sport breakdown */}
      {s?.bySport?.length > 0 && (
        <div className="bg-card border border-border rounded-xl p-4">
          <h3 className="text-sm font-semibold text-foreground mb-3">By Sport</h3>
          <div className="space-y-2">
            {(s.bySport as any[]).map((sp: any) => (
              <div key={sp.sport} className="flex items-center gap-3">
                <span className="text-xs font-medium text-muted-foreground w-12">{sp.sport}</span>
                <div className="flex-1 bg-muted rounded-full h-1.5 overflow-hidden">
                  <div
                    className={cn("h-full rounded-full", sp.netProfit >= 0 ? "bg-emerald-500" : "bg-rose-500")}
                    style={{ width: `${Math.min(Math.abs(sp.wins / Math.max(sp.bets, 1)) * 100, 100)}%` }}
                  />
                </div>
                <span className="text-xs text-muted-foreground w-16 text-right">{sp.bets} bets</span>
                <span className={cn("text-xs font-bold w-20 text-right tabular-nums", sp.netProfit >= 0 ? "text-emerald-400" : "text-rose-400")}>
                  {sp.netProfit >= 0 ? "+" : ""}${sp.netProfit.toFixed(2)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {!s && (
        <div className="flex flex-col items-center justify-center py-20 gap-4 text-center">
          <CalendarDays className="w-12 h-12 text-muted-foreground/30" />
          <p className="text-muted-foreground">No bets tracked yet.</p>
          <Button asChild><Link href="/bets">Go to Bet Tracker</Link></Button>
        </div>
      )}
    </div>
  );
}
