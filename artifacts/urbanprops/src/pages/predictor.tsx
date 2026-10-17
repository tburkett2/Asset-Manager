import { useState } from "react";
import { trackEvent } from "@/lib/analytics";
import { usePredictMatchup } from "@workspace/api-client-react";
import { useListPlayers } from "@workspace/api-client-react";
import { useMyRole } from "@/hooks/useMyRole";
import { TierGate } from "@/components/tier-gate";
import { Brain, ArrowRight, Swords } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";

const SPORTS = ["NBA", "WNBA", "NFL", "MLB"];

export default function MatchupPredictor() {
  const { tier, isLoading: roleLoading } = useMyRole();
  const { toast } = useToast();
  const [sport, setSport] = useState("NBA");
  const [homePlayerId, setHomePlayerId] = useState("");
  const [awayPlayerId, setAwayPlayerId] = useState("");
  const [context, setContext] = useState("");
  const [result, setResult] = useState<any>(null);

  const { data: allPlayers = [] } = useListPlayers({});
  const sportPlayers = (allPlayers as any[]).filter((p: any) => p.sport === sport);

  const { mutateAsync: predict, isPending } = usePredictMatchup();

  const handlePredict = async () => {
    if (!homePlayerId && !awayPlayerId) {
      toast({ title: "Select at least one player", variant: "destructive" });
      return;
    }
    try {
      const data = await predict({
        data: {
          sport,
          homePlayerId: homePlayerId ? parseInt(homePlayerId) : undefined,
          awayPlayerId: awayPlayerId ? parseInt(awayPlayerId) : undefined,
          context: context || undefined,
        },
      });
      setResult(data);
      trackEvent("matchup_prediction_completed", { sport, matchup_type: "player" });
    } catch (e: any) {
      toast({ title: "Prediction failed", description: e?.message, variant: "destructive" });
    }
  };

  if (roleLoading) return <div className="flex items-center justify-center h-64"><div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>;

  const confColor = result?.confidence > 70 ? "text-emerald-400" : result?.confidence > 45 ? "text-yellow-400" : "text-rose-400";

  return (
    <TierGate required="premium" currentTier={tier}>
      <div className="space-y-6 max-w-2xl">
        <div>
          <h1 className="text-3xl font-bold text-foreground flex items-center gap-3">
            <Brain className="w-8 h-8 text-violet-400" />
            Matchup Predictor
          </h1>
          <p className="text-muted-foreground mt-1">Select two players to get an AI-powered head-to-head analysis</p>
        </div>

        <div className="bg-card border border-border rounded-xl p-5 space-y-4">
          {/* Sport */}
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Sport</label>
            <div className="flex gap-2">
              {SPORTS.map((s) => (
                <button
                  key={s}
                  onClick={() => { setSport(s); setHomePlayerId(""); setAwayPlayerId(""); }}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    sport === s ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-muted/80"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {/* Player Selects */}
          <div className="grid grid-cols-[1fr,auto,1fr] gap-3 items-center">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Home / Player A</label>
              <Select value={homePlayerId} onValueChange={setHomePlayerId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select player..." />
                </SelectTrigger>
                <SelectContent>
                  {sportPlayers.map((p: any) => (
                    <SelectItem key={p.id} value={String(p.id)} disabled={String(p.id) === awayPlayerId}>
                      {p.name} ({p.team})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-end pb-1">
              <Swords className="w-5 h-5 text-muted-foreground" />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Away / Player B</label>
              <Select value={awayPlayerId} onValueChange={setAwayPlayerId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select player..." />
                </SelectTrigger>
                <SelectContent>
                  {sportPlayers.map((p: any) => (
                    <SelectItem key={p.id} value={String(p.id)} disabled={String(p.id) === homePlayerId}>
                      {p.name} ({p.team})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Context */}
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
              Additional context <span className="text-muted-foreground/60">(optional)</span>
            </label>
            <Textarea
              placeholder="e.g. Player A is on a back-to-back, Player B is playing against a weak defense..."
              value={context}
              onChange={(e) => setContext(e.target.value)}
              className="h-20 resize-none"
            />
          </div>

          <Button onClick={handlePredict} disabled={isPending} className="w-full gap-2">
            {isPending ? (
              <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Analyzing...</>
            ) : (
              <><Brain className="w-4 h-4" />Predict Matchup</>
            )}
          </Button>
        </div>

        {/* Result */}
        {result && (
          <div className="space-y-4">
            <div className="bg-card border border-border rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="font-bold text-foreground text-lg">{result.prediction}</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">AI Confidence</p>
                </div>
                <div className="text-right">
                  <span className={`text-4xl font-black tabular-nums ${confColor}`}>{result.confidence}%</span>
                </div>
              </div>

              <p className="text-sm text-muted-foreground leading-relaxed mb-4">{result.analysis}</p>

              {result.edge && (
                <div className="bg-violet-500/10 border border-violet-500/20 rounded-lg p-3">
                  <p className="text-xs font-medium text-violet-400 mb-0.5">Betting Edge</p>
                  <p className="text-sm text-foreground">{result.edge}</p>
                </div>
              )}
            </div>

            {result.keyFactors?.length > 0 && (
              <div className="bg-card border border-border rounded-xl p-4">
                <h4 className="font-semibold text-foreground text-sm mb-3">Key Factors</h4>
                <ul className="space-y-2">
                  {result.keyFactors.map((f: string, i: number) => (
                    <li key={i} className="flex items-start gap-2 text-sm text-muted-foreground">
                      <ArrowRight className="w-4 h-4 text-primary mt-0.5 shrink-0" />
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
