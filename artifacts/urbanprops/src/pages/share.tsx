import { useParams } from "wouter";
import { useGetSharedStats } from "@workspace/api-client-react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, ReferenceLine, Cell } from "recharts";
import { cn } from "@/lib/utils";
import { Activity, Trophy, TrendingUp, Target, DollarSign } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function SharedStats() {
  const params = useParams<{ token: string }>();
  const token = params.token ?? "";

  const { data, isLoading, error } = useGetSharedStats(token, {
    query: { queryKey: ["/api/bets/share", token], enabled: !!token }
  });

  const s = data as any;

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !s) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4">
        <h2 className="text-2xl font-bold text-foreground">Stats not found</h2>
        <p className="text-muted-foreground">This share link may have expired or doesn't exist.</p>
        <Button asChild><a href="/">Go to UrbanProps</a></Button>
      </div>
    );
  }

  const net = s.netProfit ?? 0;
  const roi = s.roi ?? 0;

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-2xl mx-auto px-4 py-10 space-y-8">
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="flex items-center justify-center gap-2 mb-4">
            <div className="w-8 h-8 rounded-lg bg-primary/20 flex items-center justify-center border border-primary/30">
              <Activity className="w-5 h-5 text-primary" />
            </div>
            <span className="font-bold text-xl tracking-tight text-white">urbanprops</span>
          </div>
          <h1 className="text-3xl font-black text-foreground">Shared Bet Stats</h1>
          <p className="text-muted-foreground text-sm">Verified results powered by UrbanProps</p>
        </div>

        {/* Summary cards */}
        <div className="grid grid-cols-2 gap-4">
          <div className="bg-card border border-border rounded-xl p-5 col-span-2 flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">Net Profit</p>
              <p className={cn("text-5xl font-black tabular-nums mt-1", net >= 0 ? "text-emerald-400" : "text-rose-400")}>
                {net >= 0 ? "+" : ""}${Math.abs(net).toFixed(2)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-sm text-muted-foreground">ROI</p>
              <p className={cn("text-3xl font-black tabular-nums mt-1", roi >= 0 ? "text-emerald-400" : "text-rose-400")}>
                {roi >= 0 ? "+" : ""}{roi.toFixed(1)}%
              </p>
            </div>
          </div>

          <div className="bg-card border border-border rounded-xl p-4">
            <p className="text-xs text-muted-foreground mb-1">Record</p>
            <p className="text-2xl font-black text-foreground">{s.wins}W – {s.losses}L</p>
            {s.pushes > 0 && <p className="text-xs text-muted-foreground">{s.pushes} push</p>}
          </div>

          <div className="bg-card border border-border rounded-xl p-4">
            <p className="text-xs text-muted-foreground mb-1">Win Rate</p>
            <p className={cn("text-2xl font-black", s.winRate >= 52.4 ? "text-emerald-400" : "text-foreground")}>{s.winRate.toFixed(1)}%</p>
            <p className="text-xs text-muted-foreground">of {s.totalBets} total bets</p>
          </div>
        </div>

        {/* P&L chart */}
        {s.byDate?.length > 0 && (
          <div className="bg-card border border-border rounded-xl p-4">
            <h3 className="text-sm font-semibold text-foreground mb-3">Daily P&L</h3>
            <ResponsiveContainer width="100%" height={130}>
              <BarChart data={s.byDate} barCategoryGap="20%">
                <XAxis dataKey="date" tickFormatter={(d: string) => d.slice(5)} tick={{ fontSize: 10 }} stroke="transparent" />
                <YAxis hide />
                <Tooltip
                  formatter={(v: any) => [`$${parseFloat(v).toFixed(2)}`, "Net P&L"]}
                  contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8 }}
                />
                <ReferenceLine y={0} stroke="hsl(var(--border))" />
                <Bar dataKey="netProfit" radius={[2, 2, 0, 0]}>
                  {s.byDate.map((d: any, i: number) => (
                    <Cell key={i} fill={d.netProfit >= 0 ? "#34d399" : "#f87171"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* By sport */}
        {s.bySport?.length > 0 && (
          <div className="bg-card border border-border rounded-xl p-4">
            <h3 className="text-sm font-semibold text-foreground mb-3">By Sport</h3>
            <div className="space-y-3">
              {(s.bySport as any[]).map((sp: any) => (
                <div key={sp.sport} className="flex items-center gap-3">
                  <span className="text-sm font-medium text-muted-foreground w-14">{sp.sport}</span>
                  <div className="flex-1 bg-muted rounded-full h-1.5 overflow-hidden">
                    <div className={cn("h-full rounded-full", sp.netProfit >= 0 ? "bg-emerald-500" : "bg-rose-500")}
                      style={{ width: `${Math.min(sp.wins / Math.max(sp.bets, 1) * 100, 100)}%` }} />
                  </div>
                  <span className="text-xs text-muted-foreground">{sp.bets} bets</span>
                  <span className={cn("text-sm font-bold w-20 text-right tabular-nums", sp.netProfit >= 0 ? "text-emerald-400" : "text-rose-400")}>
                    {sp.netProfit >= 0 ? "+" : ""}${sp.netProfit.toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="text-center pt-4">
          <p className="text-xs text-muted-foreground mb-3">Want to track your own bets?</p>
          <Button asChild>
            <a href="/">Start tracking on UrbanProps →</a>
          </Button>
        </div>
      </div>
    </div>
  );
}
