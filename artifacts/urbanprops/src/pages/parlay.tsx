import { useState } from "react";
import { trackEvent } from "@/lib/analytics";
import { useBuildParlay } from "@workspace/api-client-react";
import { useListPlayers } from "@workspace/api-client-react";
import { useMyRole } from "@/hooks/useMyRole";
import { TierGate } from "@/components/tier-gate";
import { Zap, Plus, Trash2, ChevronDown, AlertTriangle, CheckCircle, XCircle, MinusCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

const STAT_OPTIONS: Record<string, string[]> = {
  NBA: ["points", "rebounds", "assists", "threes", "steals", "blocks"],
  WNBA: ["points", "rebounds", "assists"],
  NFL: ["passing_yards", "rushing_yards", "receiving_yards", "receptions"],
  MLB: ["hits", "home_runs", "rbi", "strikeouts"],
};

const RECS: Record<string, { icon: any; color: string; bg: string }> = {
  "STRONG PLAY": { icon: CheckCircle, color: "text-emerald-400", bg: "bg-emerald-400/10 border-emerald-400/20" },
  LEAN: { icon: CheckCircle, color: "text-blue-400", bg: "bg-blue-400/10 border-blue-400/20" },
  SKIP: { icon: MinusCircle, color: "text-yellow-400", bg: "bg-yellow-400/10 border-yellow-400/20" },
  FADE: { icon: XCircle, color: "text-rose-400", bg: "bg-rose-400/10 border-rose-400/20" },
};

interface Leg {
  playerId: string;
  statType: string;
  lineNumber: string;
  pick: "over" | "under";
}

export default function ParlayBuilder() {
  const { tier, isLoading: roleLoading } = useMyRole();
  const { toast } = useToast();
  const [legs, setLegs] = useState<Leg[]>([
    { playerId: "", statType: "points", lineNumber: "", pick: "over" },
    { playerId: "", statType: "points", lineNumber: "", pick: "over" },
  ]);
  const [result, setResult] = useState<any>(null);

  const { data: allPlayers = [] } = useListPlayers({});
  const { mutateAsync: buildParlay, isPending } = useBuildParlay();

  const addLeg = () => {
    if (legs.length < 8) {
      setLegs([...legs, { playerId: "", statType: "points", lineNumber: "", pick: "over" }]);
    }
  };

  const removeLeg = (i: number) => {
    if (legs.length > 2) setLegs(legs.filter((_, idx) => idx !== i));
  };

  const updateLeg = (i: number, field: keyof Leg, value: string) => {
    setLegs(legs.map((l, idx) => idx === i ? { ...l, [field]: value } : l));
  };

  const getPlayerSport = (playerId: string) => {
    const p = allPlayers.find((p: any) => String(p.id) === playerId);
    return p?.sport ?? "NBA";
  };

  const handleAnalyze = async () => {
    const validLegs = legs.filter((l) => l.playerId && l.lineNumber && parseFloat(l.lineNumber) > 0);
    if (validLegs.length < 2) {
      toast({ title: "Add at least 2 complete legs", variant: "destructive" });
      return;
    }
    try {
      const data = await buildParlay({
        data: {
          legs: validLegs.map((l) => ({
            playerId: parseInt(l.playerId),
            statType: l.statType,
            lineNumber: parseFloat(l.lineNumber),
            pick: l.pick,
          })),
        },
      });
      setResult(data);
      trackEvent("parlay_analysis_completed", { leg_count: validLegs.length });
    } catch (e: any) {
      toast({ title: "Analysis failed", description: e?.message, variant: "destructive" });
    }
  };

  if (roleLoading) return <div className="flex items-center justify-center h-64"><div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>;

  return (
    <TierGate required="premium" currentTier={tier}>
      <div className="space-y-6 max-w-3xl">
        <div>
          <h1 className="text-3xl font-bold text-foreground flex items-center gap-3">
            <Zap className="w-8 h-8 text-primary" />
            AI Parlay Builder
          </h1>
          <p className="text-muted-foreground mt-1">Build a parlay and get AI-powered analysis on correlation risk and confidence</p>
        </div>

        {/* Legs */}
        <div className="space-y-3">
          {legs.map((leg, i) => {
            const sport = getPlayerSport(leg.playerId);
            const stats = STAT_OPTIONS[sport] ?? STAT_OPTIONS.NBA;
            return (
              <div key={i} className="bg-card border border-border rounded-xl p-4 flex flex-col sm:flex-row gap-3 items-start sm:items-center">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono text-muted-foreground w-6">#{i + 1}</span>
                </div>

                <Select value={leg.playerId} onValueChange={(v) => updateLeg(i, "playerId", v)}>
                  <SelectTrigger className="flex-1 min-w-[160px]">
                    <SelectValue placeholder="Select player..." />
                  </SelectTrigger>
                  <SelectContent>
                    {allPlayers.map((p: any) => (
                      <SelectItem key={p.id} value={String(p.id)}>
                        {p.name} ({p.team})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select value={leg.statType} onValueChange={(v) => updateLeg(i, "statType", v)}>
                  <SelectTrigger className="w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {stats.map((s) => (
                      <SelectItem key={s} value={s}>{s.replace(/_/g, " ")}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select value={leg.pick} onValueChange={(v) => updateLeg(i, "pick", v as "over" | "under")}>
                  <SelectTrigger className="w-28">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="over">Over</SelectItem>
                    <SelectItem value="under">Under</SelectItem>
                  </SelectContent>
                </Select>

                <Input
                  type="number"
                  placeholder="Line"
                  value={leg.lineNumber}
                  onChange={(e) => updateLeg(i, "lineNumber", e.target.value)}
                  className="w-24"
                  min="0"
                  step="0.5"
                />

                <button
                  onClick={() => removeLeg(i)}
                  disabled={legs.length <= 2}
                  className="text-muted-foreground hover:text-rose-400 transition-colors disabled:opacity-30 shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex gap-3">
          <Button variant="outline" onClick={addLeg} disabled={legs.length >= 8} className="gap-2">
            <Plus className="w-4 h-4" />
            Add Leg ({legs.length}/8)
          </Button>
          <Button onClick={handleAnalyze} disabled={isPending} className="gap-2 ml-auto">
            {isPending ? (
              <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Analyzing...</>
            ) : (
              <><Zap className="w-4 h-4" />Analyze Parlay</>
            )}
          </Button>
        </div>

        {/* Result */}
        {result && (
          <div className="space-y-4">
            <div className={`border rounded-xl p-5 ${RECS[result.recommendation]?.bg ?? "bg-card border-border"}`}>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  {(() => {
                    const rec = RECS[result.recommendation] ?? RECS.SKIP;
                    const Icon = rec.icon;
                    return <Icon className={`w-6 h-6 ${rec.color}`} />;
                  })()}
                  <div>
                    <h3 className="font-bold text-foreground text-lg">{result.recommendation}</h3>
                    <p className="text-xs text-muted-foreground">AI Confidence: {result.overallConfidence}%</p>
                  </div>
                </div>
                <div className="text-right">
                  <div className="w-14 h-14 rounded-full border-4 border-current flex items-center justify-center"
                    style={{ borderColor: result.overallConfidence > 60 ? "#34d399" : result.overallConfidence > 40 ? "#facc15" : "#f87171" }}>
                    <span className="text-sm font-bold text-foreground">{result.overallConfidence}%</span>
                  </div>
                </div>
              </div>
              <p className="text-sm text-muted-foreground">{result.analysis}</p>

              {result.warnings?.length > 0 && (
                <div className="mt-3 space-y-1">
                  {result.warnings.map((w: string, i: number) => (
                    <div key={i} className="flex items-start gap-2 text-xs text-amber-400">
                      <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      {w}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Leg Breakdown */}
            <div className="bg-card border border-border rounded-xl p-4 space-y-3">
              <h4 className="font-semibold text-foreground text-sm">Leg Breakdown</h4>
              {result.legs?.map((leg: any, i: number) => (
                <div key={i} className="flex items-start gap-3 py-2 border-b border-border last:border-0">
                  <span className="text-xs font-mono text-muted-foreground w-5 mt-0.5">#{i + 1}</span>
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-sm font-medium text-foreground">{leg.playerName}</span>
                      <Badge variant="outline" className="text-xs capitalize">{leg.pick} {leg.lineNumber} {leg.statType?.replace(/_/g, " ")}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">{leg.insight}</p>
                    <div className="flex gap-3 mt-1">
                      <span className="text-xs text-muted-foreground">Prob: <span className="text-foreground">{leg.confidence}%</span></span>
                      <span className="text-xs text-muted-foreground">Hit Rate L10: <span className="text-foreground">{Math.round((leg.hitRate ?? 0) * 100)}%</span></span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </TierGate>
  );
}
