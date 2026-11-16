import { useEffect, useState } from "react";
import { trackEvent } from "@/lib/analytics";
import { useAutoSelectParlay, useBuildParlay, useListPlayers, useListPropLines } from "@workspace/api-client-react";
import { useMyRole } from "@/hooks/useMyRole";
import { TierGate } from "@/components/tier-gate";
import { Zap, Plus, Trash2, AlertTriangle, CheckCircle, XCircle, MinusCircle, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { LEAGUES, leagueLabel } from "@/lib/leagues";

const RECS: Record<string, { icon: any; color: string; bg: string }> = {
  "STRONG PLAY": { icon: CheckCircle, color: "text-emerald-400", bg: "bg-emerald-400/10 border-emerald-400/20" },
  LEAN: { icon: CheckCircle, color: "text-blue-400", bg: "bg-blue-400/10 border-blue-400/20" },
  SKIP: { icon: MinusCircle, color: "text-yellow-400", bg: "bg-yellow-400/10 border-yellow-400/20" },
  FADE: { icon: XCircle, color: "text-rose-400", bg: "bg-rose-400/10 border-rose-400/20" },
};

interface Leg {
  source: "available" | "custom";
  propLineId: string;
  playerId: string;
  statType: string;
  lineNumber: string;
  pick: "over" | "under";
}

type PickedProp = { prop: any; pick: "over" | "under" };

const createEmptyLeg = (): Leg => ({
  source: "available",
  propLineId: "",
  playerId: "",
  statType: "",
  lineNumber: "",
  pick: "over",
});

const MANUAL_LINE_NUMBERS = Array.from({ length: 149 }, (_, index) => 1 + index * 0.5);
const MANUAL_STAT_TYPES_BY_SPORT: Record<string, string[]> = {
  NBA: ["points", "rebounds", "assists", "threes", "steals", "blocks", "turnovers"],
  WNBA: ["points", "rebounds", "assists", "threes", "steals", "blocks", "turnovers"],
  NCAAM: ["points", "rebounds", "assists", "threes", "steals", "blocks", "turnovers"],
  NCAAW: ["points", "rebounds", "assists", "threes", "steals", "blocks", "turnovers"],
  NFL: ["passing_yards", "passing_touchdowns", "rushing_yards", "rushing_touchdowns", "receiving_yards", "receiving_touchdowns", "receptions"],
  MLB: ["hits", "home_runs", "rbi", "strikeouts", "strikeouts_hitter", "innings_pitched"],
  NCAABB: ["hits", "home_runs", "rbi", "strikeouts", "strikeouts_hitter", "innings_pitched"],
  NCAASB: ["hits", "home_runs", "rbi", "strikeouts", "strikeouts_hitter", "innings_pitched"],
};

function formatStatLabel(statType: string): string {
  return statType.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function localDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function ParlayBuilder() {
  const { tier, isLoading: roleLoading } = useMyRole();
  const { toast } = useToast();
  const [gameDate, setGameDate] = useState(() => localDateKey(new Date()));
  const [sport, setSport] = useState("ALL");
  const [mode, setMode] = useState<"manual" | "ai">("manual");
  const [legCount, setLegCount] = useState("2");
  const [legs, setLegs] = useState<Leg[]>([createEmptyLeg(), createEmptyLeg()]);
  const [result, setResult] = useState<any>(null);
  const [aiSelection, setAiSelection] = useState<any>(null);

  const { data: propLines = [], isLoading: propLinesLoading, isError: propLinesError } =
    useListPropLines({ gameDate, limit: 1000, ...(sport === "ALL" ? {} : { sport }) });
  const {
    data: manualPlayers = [],
    isLoading: manualPlayersLoading,
    isError: manualPlayersError,
  } = useListPlayers({
    gameDate,
    limit: 1000,
    ...(sport === "ALL" ? {} : { sport }),
  });
  const { mutateAsync: buildParlay, isPending } = useBuildParlay();
  const { mutateAsync: autoSelectParlay, isPending: isAutoSelecting } = useAutoSelectParlay();

  useEffect(() => {
    const refreshDay = () => setGameDate(localDateKey(new Date()));
    const timer = window.setInterval(refreshDay, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const resetResults = () => {
    setResult(null);
    setAiSelection(null);
  };

  const handleSportChange = (value: string) => {
    setSport(value);
    setLegs([createEmptyLeg(), createEmptyLeg()]);
    resetResults();
  };

  const addLeg = () => {
    if (legs.length < 6) {
      setLegs([...legs, createEmptyLeg()]);
      resetResults();
    }
  };

  const removeLeg = (i: number) => {
    if (legs.length > 2) {
      setLegs(legs.filter((_, idx) => idx !== i));
      resetResults();
    }
  };

  const updateLeg = (i: number, field: keyof Leg, value: string) => {
    setLegs(legs.map((l, idx) => idx === i ? { ...l, [field]: value } : l));
    resetResults();
  };

  const changeLegPlayer = (i: number, playerId: string) => {
    setLegs(legs.map((leg, index) => index === i
      ? { ...leg, playerId, statType: "", lineNumber: "" }
      : leg));
    resetResults();
  };

  const changeLegStatType = (i: number, statType: string) => {
    setLegs(legs.map((leg, index) => index === i
      ? { ...leg, statType, lineNumber: "" }
      : leg));
    resetResults();
  };

  const changeLegSource = (i: number, source: Leg["source"]) => {
    setLegs(legs.map((leg, index) => index === i
      ? { ...createEmptyLeg(), source, pick: leg.pick }
      : leg));
    resetResults();
  };

  const analyzePickedProps = async (validLegs: PickedProp[]) => {
    try {
      const data = await buildParlay({
        data: {
          gameDate,
          legs: validLegs.map(({ prop, pick }) => ({
            playerId: prop.playerId,
            playerName: prop.player?.name ?? prop.playerName,
            statType: prop.statType,
            lineNumber: prop.lineNumber,
            pick,
            customLine: prop.customLine === true,
          })),
        },
      });
      setResult(data);
      trackEvent("parlay_analysis_completed", { leg_count: validLegs.length, mode });
    } catch (e: any) {
      toast({ title: "Analysis failed", description: e?.data?.error ?? e?.message, variant: "destructive" });
    }
  };

  const handleAnalyze = async () => {
    const linesById = new Map(propLines.map((line: any) => [String(line.id), line]));
    const validLegs = legs.flatMap(leg => {
      if (leg.source === "custom") {
        const player = manualPlayers.find((item: any) => String(item.id) === leg.playerId) as any;
        const lineNumber = Number(leg.lineNumber);
        return player && leg.statType && Number.isFinite(lineNumber)
          ? [{
              prop: {
                playerId: Number(player.id),
                playerName: player.name,
                statType: leg.statType,
                lineNumber,
                customLine: true,
              },
              pick: leg.pick,
            }]
          : [];
      }
      const prop = linesById.get(leg.propLineId) as any;
      return prop ? [{ prop, pick: leg.pick }] : [];
    });
    if (validLegs.length < 2 || validLegs.length !== legs.length) {
      toast({ title: "Complete every leg with a player, category, and line", variant: "destructive" });
      return;
    }
    await analyzePickedProps(validLegs);
  };

  const handleAutoSelect = async () => {
    resetResults();
    try {
      const selection = await autoSelectParlay({
        data: { gameDate, sport, legCount: Number(legCount) },
      });
      const linesById = new Map(propLines.map((line: any) => [String(line.id), line]));
      const picked = selection.selections.map((selected: any) => {
        const prop = linesById.get(String(selected.propLineId));
        if (!prop) throw new Error("An AI-selected prop line is no longer available. Refresh and try again.");
        return { prop, pick: selected.pick as "over" | "under" };
      });
      setLegs(picked.map(({ prop, pick }: PickedProp) => ({
        ...createEmptyLeg(),
        propLineId: String(prop.id),
        pick,
      })));
      setAiSelection(selection);
      trackEvent("parlay_auto_selection_completed", { sport, leg_count: picked.length });
      await analyzePickedProps(picked);
    } catch (e: any) {
      toast({
        title: "Could not build an AI parlay",
        description: e?.data?.error ?? e?.message,
        variant: "destructive",
      });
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
          <p className="text-muted-foreground mt-1">Choose 2–6 same-day props yourself or let AI find and analyze a set.</p>
          <p className="text-xs text-muted-foreground mt-2" data-testid="parlay-game-date">
            Showing prop lines only for unfinished games today ({gameDate})
          </p>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex-1">
            <p className="text-sm font-medium text-foreground">Sport</p>
            <p className="text-xs text-muted-foreground">Filter today’s available prop lines.</p>
          </div>
          <Select value={sport} onValueChange={handleSportChange}>
            <SelectTrigger className="w-full sm:w-64" data-testid="select-parlay-sport">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All sports</SelectItem>
              {LEAGUES.map(league => (
                <SelectItem key={league.code} value={league.code}>{leagueLabel(league.code)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="inline-flex rounded-lg bg-muted p-1" role="group" aria-label="Parlay building mode">
          <button
            type="button"
            aria-pressed={mode === "manual"}
            onClick={() => { setMode("manual"); resetResults(); }}
            className={`rounded-md px-4 py-2 text-sm font-medium transition-colors ${mode === "manual" ? "bg-background text-foreground shadow" : "text-muted-foreground hover:text-foreground"}`}
          >
            Choose lines myself
          </button>
          <button
            type="button"
            aria-pressed={mode === "ai"}
            onClick={() => { setMode("ai"); resetResults(); }}
            className={`rounded-md px-4 py-2 text-sm font-medium transition-colors ${mode === "ai" ? "bg-background text-foreground shadow" : "text-muted-foreground hover:text-foreground"}`}
          >
            Let AI choose
          </button>
        </div>

        {propLinesLoading ? (
          <p className="text-sm text-muted-foreground" data-testid="parlay-prop-lines-status">Loading today’s prop lines…</p>
        ) : (
          <p className="text-sm text-muted-foreground" data-testid="parlay-prop-lines-status">
            {propLinesError
              ? "Could not load today's prop lines."
              : propLines.length === 0
                ? `No prop lines are available for unfinished ${sport === "ALL" ? "games" : leagueLabel(sport)} today.`
                : `${propLines.length} prop lines available for today's ${sport === "ALL" ? "games" : leagueLabel(sport)}.`}
          </p>
        )}
        {manualPlayersError ? (
          <p className="text-sm text-destructive" data-testid="parlay-manual-players-status">
            Could not load today’s players for manual lines.
          </p>
        ) : !manualPlayersLoading && manualPlayers.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="parlay-manual-players-status">
            No players have an unfinished game today for manual lines.
          </p>
        ) : null}

        {mode === "manual" ? (
          <>
            <div className="space-y-3">
              {legs.map((leg, i) => {
                const usedByOtherLegs = new Set(legs
                  .filter((other, index) => index !== i && other.source === "available")
                  .map(other => other.propLineId));
                const selectedPlayer = (manualPlayers as any[]).find((player) => String(player.id) === leg.playerId);
                const playerStatTypes = Array.from(new Set(
                  [
                    ...(MANUAL_STAT_TYPES_BY_SPORT[selectedPlayer?.sport] ?? []),
                    ...(propLines as any[])
                    .filter((line) => String(line.playerId) === leg.playerId)
                    .map((line) => String(line.statType)),
                  ],
                )).sort();
                return (
                  <div key={i} className="bg-card border border-border rounded-xl p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
                      <span className="text-xs font-mono text-muted-foreground w-6">#{i + 1}</span>
                      <Select value={leg.source} onValueChange={(value) => changeLegSource(i, value as Leg["source"])}>
                        <SelectTrigger className="w-full sm:w-44" data-testid={`select-leg-source-${i}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="available">Available line</SelectItem>
                          <SelectItem value="custom">Manual line</SelectItem>
                        </SelectContent>
                      </Select>
                      {leg.source === "available" ? (
                        <Select value={leg.propLineId} onValueChange={(value) => updateLeg(i, "propLineId", value)}>
                          <SelectTrigger
                            className="flex-1 min-w-[220px]"
                            data-testid={`select-prop-line-${i}`}
                            disabled={propLinesLoading || propLines.length === 0}
                          >
                            <SelectValue placeholder={propLinesLoading ? "Loading today's props..." : "Select today's prop line..."} />
                          </SelectTrigger>
                          <SelectContent>
                            {(propLines as any[]).filter((line) => !usedByOtherLegs.has(String(line.id))).map((line) => (
                              <SelectItem key={line.id} value={String(line.id)}>
                                {line.player.name} ({line.player.team}) · {formatStatLabel(line.statType)} {line.lineNumber}
                                {" · "}O {Math.round(Number(line.calculatedOverProb ?? 50))}% / U {Math.round(Number(line.calculatedUnderProb ?? 50))}%
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <p className="flex-1 text-xs text-muted-foreground">
                          Set your own threshold; the analysis uses this player’s recent game logs.
                        </p>
                      )}
                      <Select value={leg.pick} onValueChange={(value) => updateLeg(i, "pick", value as "over" | "under")}>
                        <SelectTrigger className="w-28" data-testid={`select-pick-${i}`}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="over">Over</SelectItem>
                          <SelectItem value="under">Under</SelectItem>
                        </SelectContent>
                      </Select>
                      <button
                        onClick={() => removeLeg(i)}
                        disabled={legs.length <= 2}
                        aria-label={`Remove leg ${i + 1}`}
                        className="text-muted-foreground hover:text-rose-400 transition-colors disabled:opacity-30 shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    {leg.source === "custom" && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:pl-9">
                        <Select value={leg.playerId} onValueChange={(value) => changeLegPlayer(i, value)}>
                          <SelectTrigger data-testid={`select-custom-player-${i}`} disabled={manualPlayersLoading || manualPlayers.length === 0}>
                            <SelectValue placeholder={manualPlayersLoading ? "Loading today’s players..." : "Select today’s player..."} />
                          </SelectTrigger>
                          <SelectContent>
                            {manualPlayers.map((player: any) => (
                              <SelectItem key={player.id} value={String(player.id)}>
                                {player.name} ({player.team})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Select value={leg.statType} onValueChange={(value) => changeLegStatType(i, value)}>
                          <SelectTrigger data-testid={`select-custom-stat-${i}`} disabled={!leg.playerId || playerStatTypes.length === 0}>
                            <SelectValue placeholder="Select prop category..." />
                          </SelectTrigger>
                          <SelectContent>
                            {playerStatTypes.map((statType) => (
                              <SelectItem key={statType} value={statType}>{formatStatLabel(statType)}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Select value={leg.lineNumber} onValueChange={(value) => updateLeg(i, "lineNumber", value)}>
                          <SelectTrigger data-testid={`select-custom-line-${i}`} disabled={!leg.statType}>
                            <SelectValue placeholder="Choose line (1–75)..." />
                          </SelectTrigger>
                          <SelectContent>
                            {MANUAL_LINE_NUMBERS.map((lineNumber) => (
                              <SelectItem key={lineNumber} value={String(lineNumber)}>
                                {lineNumber.toFixed(1).replace(/\.0$/, "")}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-3">
              <Button variant="outline" onClick={addLeg} disabled={legs.length >= 6} className="gap-2">
                <Plus className="w-4 h-4" />
                Add Leg ({legs.length}/6)
              </Button>
              <Button
                onClick={handleAnalyze}
                disabled={isPending || manualPlayersLoading || manualPlayers.length === 0 ||
                  (propLinesLoading && legs.some((leg) => leg.source === "available"))}
                className="gap-2 sm:ml-auto"
              >
                {isPending ? (
                  <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Analyzing...</>
                ) : (
                  <><Zap className="w-4 h-4" />Analyze Parlay</>
                )}
              </Button>
            </div>
          </>
        ) : (
          <div className="bg-card border border-border rounded-xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <Sparkles className="w-5 h-5 text-primary mt-0.5 shrink-0" />
              <div>
                <h3 className="font-semibold text-foreground">Have AI select today’s props</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  AI compares the model probabilities, recent hit rates, and confidence, then chooses different players and analyzes the full parlay.
                </p>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="w-full sm:w-40">
                <label className="text-sm font-medium text-foreground">Number of lines</label>
                <Select value={legCount} onValueChange={(value) => { setLegCount(value); resetResults(); }}>
                  <SelectTrigger className="mt-1" data-testid="select-parlay-leg-count"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {[2, 3, 4, 5, 6].map(count => (
                      <SelectItem key={count} value={String(count)}>{count} lines</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                onClick={handleAutoSelect}
                disabled={isAutoSelecting || isPending || propLinesLoading || propLines.length === 0}
                className="gap-2 sm:ml-auto"
                data-testid="button-auto-select-parlay"
              >
                {isAutoSelecting || isPending ? (
                  <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Finding and analyzing...</>
                ) : (
                  <><Sparkles className="w-4 h-4" />Choose {legCount} lines and analyze</>
                )}
              </Button>
            </div>
          </div>
        )}

        {/* Result */}
        {result && (
          <div className="space-y-4">
            {aiSelection?.explanation && (
              <div className="bg-primary/5 border border-primary/20 rounded-xl p-4">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-primary" />Why AI chose these lines
                </h3>
                <p className="text-sm text-muted-foreground mt-2">{aiSelection.explanation}</p>
              </div>
            )}
            <div className={`border rounded-xl p-5 ${RECS[result.recommendation]?.bg ?? "bg-card border-border"}`}>
              <div className="grid sm:grid-cols-2 gap-4 mb-4">
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Estimated chance all legs hit</p>
                  <p className="text-3xl font-bold text-foreground">{Number(result.estimatedSuccessProbability).toFixed(1)}%</p>
                  <p className="text-xs text-muted-foreground mt-1">{result.probabilityMethod}</p>
                </div>
                <div className="flex items-center gap-3 sm:justify-end">
                  {(() => {
                    const rec = RECS[result.recommendation] ?? RECS.SKIP;
                    const Icon = rec.icon;
                    return <Icon className={`w-6 h-6 ${rec.color}`} />;
                  })()}
                  <div>
                    <h3 className="font-bold text-foreground text-lg">{result.recommendation}</h3>
                    <p className="text-xs text-muted-foreground">AI recommendation confidence: {result.overallConfidence}%</p>
                  </div>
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
                      <Badge variant="secondary" className="text-xs">{leg.confidence} confidence</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">{leg.insight}</p>
                    {aiSelection?.selections?.[i]?.reason && (
                      <p className="text-xs text-primary mt-1">AI pick: {aiSelection.selections[i].reason}</p>
                    )}
                    <div className="flex gap-3 mt-1">
                      <span className="text-xs text-muted-foreground">Selected-side model estimate: <span className="text-foreground">{Number(leg.estimatedHitProbability).toFixed(1)}%</span></span>
                      <span className="text-xs text-muted-foreground">Recent hit rate: <span className="text-foreground">{Math.round((leg.hitRate ?? 0) * 100)}%</span></span>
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
