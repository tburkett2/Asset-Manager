import { useState } from "react";
import { trackEvent } from "@/lib/analytics";
import { usePredictTeamMatchup } from "@workspace/api-client-react";
import { useMyRole } from "@/hooks/useMyRole";
import { TierGate } from "@/components/tier-gate";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Swords, Shield, Zap, TrendingUp, TrendingDown, Trophy, ArrowRight, Home, Plane } from "lucide-react";

const SPORTS = ["NBA", "WNBA", "NFL", "MLB"];

function RatingBar({ label, home, away, homeTeam, awayTeam, lowerIsBetter = false }: {
  label: string; home: number; away: number; homeTeam: string; awayTeam: string; lowerIsBetter?: boolean;
}) {
  const total = home + away || 1;
  const homeWidth = (home / total) * 100;
  const homeWins = lowerIsBetter ? home <= away : home >= away;
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-xs">
        <span className={cn("font-medium", homeWins ? "text-primary" : "text-muted-foreground")}>{home.toFixed(1)}</span>
        <span className="text-muted-foreground">{label}</span>
        <span className={cn("font-medium", !homeWins ? "text-primary" : "text-muted-foreground")}>{away.toFixed(1)}</span>
      </div>
      <div className="h-2 bg-muted rounded-full overflow-hidden flex">
        <div className="bg-primary rounded-l-full transition-all" style={{ width: `${homeWidth}%` }} />
        <div className="bg-violet-500 rounded-r-full transition-all" style={{ width: `${100 - homeWidth}%` }} />
      </div>
      <div className="flex justify-between text-[10px] text-muted-foreground">
        <span>{homeTeam}</span>
        <span>{awayTeam}</span>
      </div>
    </div>
  );
}

function FormBadge({ result }: { result: string }) {
  return (
    <span className={cn(
      "text-[10px] font-black w-5 h-5 rounded-sm flex items-center justify-center",
      result === "W" ? "bg-emerald-500/20 text-emerald-400" : result === "L" ? "bg-rose-500/20 text-rose-400" : "bg-muted text-muted-foreground"
    )}>{result}</span>
  );
}

export default function TeamMatchup() {
  const { tier, isLoading: roleLoading } = useMyRole();
  const { toast } = useToast();
  const [sport, setSport] = useState("NBA");
  const [homeTeam, setHomeTeam] = useState("");
  const [awayTeam, setAwayTeam] = useState("");
  const [result, setResult] = useState<any>(null);

  const { mutateAsync: predict, isPending } = usePredictTeamMatchup();

  const handlePredict = async () => {
    if (!homeTeam.trim() || !awayTeam.trim()) {
      toast({ title: "Enter both team names", variant: "destructive" });
      return;
    }
    try {
      const data = await predict({ data: { sport, homeTeam: homeTeam.trim(), awayTeam: awayTeam.trim() } });
      setResult(data);
      trackEvent("matchup_prediction_completed", { sport, matchup_type: "team" });
    } catch (e: any) {
      toast({ title: "Prediction failed", description: e?.message, variant: "destructive" });
    }
  };

  if (roleLoading) return <div className="flex items-center justify-center h-64"><div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>;

  const r = result as any;
  const winnerIsHome = r?.predictedWinner === homeTeam;
  const confColor = r?.confidence > 70 ? "text-emerald-400" : r?.confidence > 55 ? "text-yellow-400" : "text-rose-400";

  return (
    <TierGate required="premium" currentTier={tier}>
      <div className="space-y-6 max-w-3xl">
        <div>
          <h1 className="text-3xl font-bold text-foreground flex items-center gap-3">
            <Swords className="w-8 h-8 text-amber-400" />
            Team Matchup Predictor
          </h1>
          <p className="text-muted-foreground mt-1">AI-powered win prediction based on offensive/defensive ratings, head-to-head history, and recent form</p>
        </div>

        {/* Input */}
        <div className="bg-card border border-border rounded-xl p-5 space-y-4">
          {/* Sport tabs */}
          <div className="flex gap-2">
            {SPORTS.map((s) => (
              <button key={s} onClick={() => setSport(s)}
                className={cn("px-3 py-1.5 rounded-md text-xs font-medium transition-colors",
                  sport === s ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-muted/80"
                )}>{s}</button>
            ))}
          </div>

          <div className="grid grid-cols-[1fr,auto,1fr] gap-4 items-end">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block flex items-center gap-1">
                <Home className="w-3 h-3" /> Home Team
              </label>
              <Input value={homeTeam} onChange={(e) => setHomeTeam(e.target.value)} placeholder="e.g. Los Angeles Lakers" />
            </div>
            <div className="pb-1">
              <Swords className="w-5 h-5 text-muted-foreground" />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block flex items-center gap-1">
                <Plane className="w-3 h-3" /> Away Team
              </label>
              <Input value={awayTeam} onChange={(e) => setAwayTeam(e.target.value)} placeholder="e.g. Boston Celtics" />
            </div>
          </div>

          <Button onClick={handlePredict} disabled={isPending} className="w-full gap-2">
            {isPending ? (
              <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Analyzing matchup…</>
            ) : (
              <><Swords className="w-4 h-4" />Predict Winner</>
            )}
          </Button>
        </div>

        {/* Result */}
        {r && (
          <div className="space-y-4">
            {/* Winner card */}
            <div className="bg-gradient-to-br from-amber-500/10 to-amber-600/5 border border-amber-500/20 rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <p className="text-xs text-muted-foreground mb-1">Predicted Winner</p>
                  <h2 className="text-2xl font-black text-foreground flex items-center gap-2">
                    <Trophy className="w-6 h-6 text-amber-400" />
                    {r.predictedWinner}
                  </h2>
                </div>
                <div className="text-right">
                  <p className="text-xs text-muted-foreground mb-1">Confidence</p>
                  <span className={cn("text-4xl font-black tabular-nums", confColor)}>{r.confidence}%</span>
                </div>
              </div>

              {/* Odds row */}
              <div className="flex gap-4 mb-4">
                <div className={cn("flex-1 rounded-lg p-3 text-center", winnerIsHome ? "bg-primary/10 border border-primary/20" : "bg-muted")}>
                  <p className="text-xs text-muted-foreground">Home — {r.homeTeam}</p>
                  <p className={cn("text-lg font-bold", winnerIsHome ? "text-primary" : "text-foreground")}>{r.homeOdds}</p>
                </div>
                <div className={cn("flex-1 rounded-lg p-3 text-center", !winnerIsHome ? "bg-violet-500/10 border border-violet-500/20" : "bg-muted")}>
                  <p className="text-xs text-muted-foreground">Away — {r.awayTeam}</p>
                  <p className={cn("text-lg font-bold", !winnerIsHome ? "text-violet-400" : "text-foreground")}>{r.awayOdds}</p>
                </div>
              </div>

              <p className="text-sm text-muted-foreground leading-relaxed">{r.reasoning}</p>
            </div>

            {/* Rating comparison */}
            {(r.offensiveRatingHome > 0 || r.offensiveRatingAway > 0) && (
              <div className="bg-card border border-border rounded-xl p-5 space-y-4">
                <h3 className="font-semibold text-foreground text-sm flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-primary" />
                  Team Ratings Comparison
                </h3>
                <RatingBar label="Offensive Rating (pts/game)" home={r.offensiveRatingHome} away={r.offensiveRatingAway} homeTeam={r.homeTeam} awayTeam={r.awayTeam} />
                <RatingBar label="Defensive Rating (allowed/game)" home={r.defensiveRatingHome} away={r.defensiveRatingAway} homeTeam={r.homeTeam} awayTeam={r.awayTeam} lowerIsBetter />
              </div>
            )}

            {/* Head-to-head + recent form */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {r.headToHead?.total > 0 && (
                <div className="bg-card border border-border rounded-xl p-4">
                  <h4 className="font-semibold text-foreground text-xs mb-3 uppercase tracking-wide">Head-to-Head</h4>
                  <div className="flex items-center justify-around">
                    <div className="text-center">
                      <p className="text-2xl font-black text-primary">{r.headToHead.homeWins}</p>
                      <p className="text-[10px] text-muted-foreground truncate max-w-[70px]">{r.homeTeam}</p>
                    </div>
                    <div className="text-muted-foreground text-xs font-medium">{r.headToHead.total} games</div>
                    <div className="text-center">
                      <p className="text-2xl font-black text-violet-400">{r.headToHead.awayWins}</p>
                      <p className="text-[10px] text-muted-foreground truncate max-w-[70px]">{r.awayTeam}</p>
                    </div>
                  </div>
                </div>
              )}

              {r.recentFormHome?.length > 0 && (
                <div className="bg-card border border-border rounded-xl p-4">
                  <h4 className="font-semibold text-foreground text-xs mb-2 uppercase tracking-wide">{r.homeTeam} — Last 5</h4>
                  <div className="flex gap-1">
                    {(r.recentFormHome as any[]).map((g: any, i: number) => <FormBadge key={i} result={g.result} />)}
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">Avg: {(r.recentFormHome.reduce((s: number, g: any) => s + (g.scored ?? 0), 0) / r.recentFormHome.length).toFixed(1)} pts</p>
                </div>
              )}

              {r.recentFormAway?.length > 0 && (
                <div className="bg-card border border-border rounded-xl p-4">
                  <h4 className="font-semibold text-foreground text-xs mb-2 uppercase tracking-wide">{r.awayTeam} — Last 5</h4>
                  <div className="flex gap-1">
                    {(r.recentFormAway as any[]).map((g: any, i: number) => <FormBadge key={i} result={g.result} />)}
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">Avg: {(r.recentFormAway.reduce((s: number, g: any) => s + (g.scored ?? 0), 0) / r.recentFormAway.length).toFixed(1)} pts</p>
                </div>
              )}
            </div>

            {/* Key factors */}
            {r.keyFactors?.length > 0 && (
              <div className="bg-card border border-border rounded-xl p-4">
                <h4 className="font-semibold text-foreground text-sm mb-3">Key Factors</h4>
                <ul className="space-y-2">
                  {(r.keyFactors as string[]).map((f, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm text-muted-foreground">
                      <ArrowRight className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
                      {f}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </TierGate>
  );
}
