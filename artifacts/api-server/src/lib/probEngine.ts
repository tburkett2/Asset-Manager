import { PlayerGameLog } from "@workspace/db";
import { predictProp } from "@workspace/prop-engine";

export type StatKey =
  | "points" | "rebounds" | "assists" | "steals" | "blocks"
  | "threePointersMade" | "turnovers"
  | "passingYards" | "passingTouchdowns" | "rushingYards"
  | "receivingYards" | "receptions"
  | "hits" | "homeRuns" | "rbi" | "strikeoutsAsPitcher" | "strikeoutsAsHitter"
  | "inningsPitched";

export function getStatValue(log: PlayerGameLog, statKey: string): number | null {
  const key = statKey as keyof PlayerGameLog;
  const val = log[key];
  if (typeof val === "number") return val;
  return null;
}

export function calculateHitRate(logs: PlayerGameLog[], statKey: string, lineNumber: number): number {
  const valid = logs.filter((log) => Number.isFinite(getStatValue(log, statKey)));
  if (valid.length === 0) return 0;
  const hits = valid.filter((log) => {
    const val = getStatValue(log, statKey);
    return val !== null && val > lineNumber;
  });
  return hits.length / valid.length;
}

export function calculateOverProb(logs: PlayerGameLog[], statKey: string, lineNumber: number): number {
  return predictProp(logs, statKey, lineNumber).simulation?.conditionalOverProbability ?? 50;
}

export function calcConfidence(hitRate10: number, logsCount: number): "HIGH" | "MEDIUM" | "LOW" {
  if (logsCount < 5) return "LOW";
  if (hitRate10 >= 0.7 || hitRate10 <= 0.3) return "HIGH";
  if (hitRate10 >= 0.6 || hitRate10 <= 0.4) return "MEDIUM";
  return "LOW";
}

export function statKeyForType(statType: string): string {
  const map: Record<string, string> = {
    points: "points",
    rebounds: "rebounds",
    assists: "assists",
    steals: "steals",
    blocks: "blocks",
    threes: "threePointersMade",
    three_pointers: "threePointersMade",
    turnovers: "turnovers",
    passing_yards: "passingYards",
    rushing_yards: "rushingYards",
    rushing_touchdowns: "rushingTouchdowns",
    receiving_yards: "receivingYards",
    receiving_touchdowns: "receivingTouchdowns",
    receptions: "receptions",
    passing_touchdowns: "passingTouchdowns",
    hits: "hits",
    home_runs: "homeRuns",
    rbi: "rbi",
    strikeouts: "strikeoutsAsPitcher",
    strikeouts_pitcher: "strikeoutsAsPitcher",
    strikeouts_hitter: "strikeoutsAsHitter",
    innings_pitched: "inningsPitched",
  };
  return map[statType] ?? statType;
}
