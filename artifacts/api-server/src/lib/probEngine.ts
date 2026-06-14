import { PlayerGameLog } from "@workspace/db";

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
  if (logs.length === 0) return 0;
  const hits = logs.filter((log) => {
    const val = getStatValue(log, statKey);
    return val !== null && val > lineNumber;
  });
  return hits.length / logs.length;
}

export function calculateOverProb(logs: PlayerGameLog[], statKey: string, lineNumber: number): number {
  if (logs.length === 0) return 50;

  const values = logs
    .map((log) => getStatValue(log, statKey))
    .filter((v): v is number => v !== null);

  if (values.length === 0) return 50;

  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + Math.pow(v - avg, 2), 0) / values.length;
  const stdDev = Math.sqrt(variance) || 1;

  // Use normal distribution approximation
  const z = (avg - lineNumber) / stdDev;
  const prob = normalCDF(z);
  return Math.round(Math.min(Math.max(prob * 100, 5), 95));
}

function normalCDF(z: number): number {
  const a1 = 0.31938153, a2 = -0.356563782, a3 = 1.781477937;
  const a4 = -1.821255978, a5 = 1.330274429;
  const L = Math.abs(z);
  const K = 1.0 / (1.0 + 0.2316419 * L);
  const w = 1.0 - (1.0 / Math.sqrt(2 * Math.PI)) * Math.exp(-L * L / 2) *
    (a1 * K + a2 * K * K + a3 * K ** 3 + a4 * K ** 4 + a5 * K ** 5);
  return z < 0 ? 1 - w : w;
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
    receiving_yards: "receivingYards",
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
