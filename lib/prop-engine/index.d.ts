export type Context = { sport?: string; gameDate?: string; homeAway?: string; daysRest?: number; paceFactor?: number; defenseFactor?: number };
export type Prediction = {
  status: string; sampleSize: number; effectiveSampleSize?: number; baseline?: number;
  mean: number | null; stdDev: number | null; warnings: string[];
  confidence: "HIGH" | "MEDIUM" | "LOW"; modelVersion: string;
  simulation: null | { iterations: number; expectedValue: number; overProbability: number; underProbability: number; pushProbability: number; conditionalOverProbability: number; conditionalUnderProbability: number };
};
export function statKeyForType(type: string): string;
export function predictProp(logs: unknown[], statKey: string, line: number, context?: Context): Prediction;
export function weightedProjection(logs: unknown[], statKey: string, context?: Context): Omit<Prediction, "simulation" | "confidence" | "modelVersion">;
export function buildContext(input: { player: any; game?: any; logs?: any[]; leagueLogs?: any[] }, statKey: string): Context;
export function runPropSimulations(input?: any): Prediction["simulation"];
export function seededRandom(seed?: number): () => number;
export function validLogs(logs: unknown[], statKey: string, beforeDate?: string): any[];
export const MODEL_VERSION: string;
