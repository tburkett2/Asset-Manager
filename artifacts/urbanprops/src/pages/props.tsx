import { LEAGUES } from "@/lib/leagues";
import { useState } from "react";
import { useListPropLines } from "@workspace/api-client-react";
import { Link } from "wouter";
import { TrendingUp, TrendingDown, Activity } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const CONFIDENCE_STYLES: Record<string, string> = {
  HIGH: "bg-primary/10 text-primary border-primary/30",
  MEDIUM: "bg-yellow-500/10 text-yellow-400 border-yellow-500/30",
  LOW: "bg-muted/30 text-muted-foreground border-border",
};

const SPORT_STAT_TYPES: Record<string, string[]> = {
  ALL: ["All Types"],
  NBA: ["points", "rebounds", "assists", "threes", "steals", "blocks", "turnovers"],
  WNBA: ["points", "rebounds", "assists", "threes"],
  NFL: ["passing_yards", "rushing_yards", "receiving_yards", "receptions"],
  MLB: ["hits", "strikeouts", "home_runs", "rbi"],
  NCAAM: ["points", "rebounds", "assists", "threes", "steals", "blocks", "turnovers"],
  NCAAW: ["points", "rebounds", "assists", "threes", "steals", "blocks", "turnovers"],
  NCAABB: ["hits", "strikeouts", "home_runs", "rbi"],
  NCAASB: ["hits", "strikeouts", "home_runs", "rbi"],
  ATP: [],
  WTA: [],
};

function ProbBar({ over, under }: { over: number; under: number }) {
  const overW = Math.round(over);
  return (
    <div className="flex items-center gap-2 min-w-0">
      <span className={cn("text-xs font-mono w-8 text-right", over >= 55 ? "text-primary" : "text-muted-foreground")}>
        {overW}%
      </span>
      <div className="flex-1 h-2 rounded-full bg-muted/50 overflow-hidden min-w-[60px]">
        <div
          className={cn("h-full rounded-full transition-all", over >= 55 ? "bg-primary" : over <= 45 ? "bg-red-500/70" : "bg-muted-foreground/50")}
          style={{ width: `${overW}%` }}
        />
      </div>
      <span className={cn("text-xs font-mono w-8", under >= 55 ? "text-red-400" : "text-muted-foreground")}>
        {Math.round(under)}%
      </span>
    </div>
  );
}

export default function Props() {
  const [sport, setSport] = useState("ALL");
  const [statType, setStatType] = useState("ALL");

  const { data: props, isLoading } = useListPropLines({
    sport: sport === "ALL" ? undefined : sport,
    statType: statType === "ALL" ? undefined : statType,
    limit: 100,
    offset: 0,
  });

  const statTypes = SPORT_STAT_TYPES[sport] ?? SPORT_STAT_TYPES.ALL;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white mb-2">Prop Lines</h1>
        <p className="text-muted-foreground">All active prop lines with over/under probabilities.</p>
      </div>

      <div className="flex flex-wrap gap-3">
        <Select value={sport} onValueChange={(v) => { setSport(v); setStatType("ALL"); }}>
          <SelectTrigger className="w-36 bg-card border-border">
            <SelectValue placeholder="Sport" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Sports</SelectItem>
            {LEAGUES.map(l => <SelectItem key={l.code} value={l.code}>{l.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={statType} onValueChange={setStatType}>
          <SelectTrigger className="w-44 bg-card border-border">
            <SelectValue placeholder="Stat Type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Types</SelectItem>
            {statTypes.slice(1).map((s) => (
              <SelectItem key={s} value={s}>{s.replace(/_/g, " ")}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/30">
                <th className="text-left px-4 py-3 font-medium text-muted-foreground">Player</th>
                <th className="text-left px-4 py-3 font-medium text-muted-foreground">Stat</th>
                <th className="text-right px-4 py-3 font-medium text-muted-foreground">Line</th>
                <th className="text-right px-4 py-3 font-medium text-muted-foreground">Avg</th>
                <th className="px-4 py-3 font-medium text-muted-foreground min-w-[160px]">Over / Under</th>
                <th className="text-right px-4 py-3 font-medium text-muted-foreground">L5</th>
                <th className="text-right px-4 py-3 font-medium text-muted-foreground">L10</th>
                <th className="text-left px-4 py-3 font-medium text-muted-foreground">Conf</th>
              </tr>
            </thead>
            <tbody>
              {isLoading &&
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i} className="border-b border-border/50">
                    {Array.from({ length: 8 }).map((_, j) => (
                      <td key={j} className="px-4 py-3">
                        <Skeleton className="h-4 w-full" />
                      </td>
                    ))}
                  </tr>
                ))}
              {!isLoading && (!props || props.length === 0) && (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-muted-foreground">
                    <Activity className="w-8 h-8 mx-auto mb-3 opacity-30" />
                    No prop lines found.
                  </td>
                </tr>
              )}
              {(props ?? []).map((prop: any) => {
                const isOver = prop.calculatedOverProb >= 55;
                const isUnder = prop.calculatedUnderProb >= 55;
                return (
                  <tr
                    key={prop.id}
                    className="border-b border-border/50 hover:bg-muted/20 transition-colors group"
                  >
                    <td className="px-4 py-3">
                      <Link href={`/players/${prop.playerId}`} className="flex flex-col group-hover:text-primary transition-colors">
                        <span className="font-medium text-white group-hover:text-primary">{prop.player.name}</span>
                        <span className="text-xs text-muted-foreground">{prop.player.team} • {prop.player.sport}</span>
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground capitalize">
                      {prop.statType.replace(/_/g, " ")}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-white">{prop.lineNumber}</td>
                    <td className="px-4 py-3 text-right font-mono text-muted-foreground">
                      {prop.avgStatValue ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      <ProbBar over={prop.calculatedOverProb} under={prop.calculatedUnderProb} />
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs">
                      <span className={prop.hitRateLast5 >= 0.6 ? "text-primary" : prop.hitRateLast5 <= 0.4 ? "text-red-400" : "text-muted-foreground"}>
                        {Math.round(prop.hitRateLast5 * 100)}%
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs">
                      <span className={prop.hitRateLast10 >= 0.6 ? "text-primary" : prop.hitRateLast10 <= 0.4 ? "text-red-400" : "text-muted-foreground"}>
                        {Math.round(prop.hitRateLast10 * 100)}%
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Badge className={cn("border text-xs", CONFIDENCE_STYLES[prop.confidence] ?? "")}>
                        {prop.confidence}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!isLoading && props && props.length > 0 && (
          <div className="px-4 py-3 border-t border-border/50 text-xs text-muted-foreground">
            {props.length} prop lines
          </div>
        )}
      </div>
    </div>
  );
}
