import type {
  BoxScoreBackfillError,
  BoxScoreBackfillJob,
  BoxScoreBackfillProviderResult,
  BoxScoreBackfillSport,
  BoxScoreBackfillSportPreview,
  BoxScoreBackfillTargetMap,
} from "@workspace/db";
import type { SportImportResult } from "./dataImport";

const MESSAGE_LIMIT = 2000;
export const SPORT_ORDER: BoxScoreBackfillSport[] = ["NBA", "WNBA", "NFL", "MLB"];

export type BoxScoreBackfillJobView = {
  id: number;
  status: "queued" | "running" | "completed" | "failed";
  totalGames: number;
  processedGames: number;
  progressPercent: number;
  currentSport: string | null;
  initialFractionalPointRows: number;
  initialLogsWithMissingStats: number;
  initialMissingValues: number;
  initialBySport: BoxScoreBackfillSportPreview[];
  fractionalPointsNormalized: number;
  providerResults: BoxScoreBackfillProviderResult[];
  errors: BoxScoreBackfillError[];
  remainingFractionalPointRows: number | null;
  remainingLogsWithMissingStats: number | null;
  remainingBySport: BoxScoreBackfillSportPreview[];
  message: string | null;
  failureMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  sportProgress: Array<{ sport: BoxScoreBackfillSport; games: number; processedGames: number }>;
};

export function scopeBackfillTargets(
  targets: BoxScoreBackfillTargetMap,
  scopeSport: BoxScoreBackfillSport | "all",
): BoxScoreBackfillTargetMap {
  if (scopeSport === "all") return { ...targets };
  return Object.hasOwn(targets, scopeSport) ? { [scopeSport]: targets[scopeSport] } : {};
}

export function toBoxScoreBackfillJobView(job: BoxScoreBackfillJob): BoxScoreBackfillJobView {
  const targets = job.targetGameIds ?? {};
  const completed = job.completedGameIds ?? {};
  const sportProgress = SPORT_ORDER.flatMap((sport) => {
    const games = targets[sport] ?? [];
    if (!games.length) return [];
    const completedIds = new Set(completed[sport] ?? []);
    return [{ sport, games: games.length, processedGames: games.filter((id) => completedIds.has(id)).length }];
  });
  const processedGames = sportProgress.reduce((sum, item) => sum + item.processedGames, 0);

  return {
    id: job.id,
    status: job.status,
    totalGames: job.totalGames,
    processedGames,
    progressPercent: job.totalGames ? Math.floor((processedGames / job.totalGames) * 100) : 100,
    currentSport: job.currentSport,
    initialFractionalPointRows: job.initialFractionalPointRows,
    initialLogsWithMissingStats: job.initialLogsWithMissingStats,
    initialMissingValues: job.initialMissingValues,
    initialBySport: job.initialBySport ?? [],
    fractionalPointsNormalized: job.fractionalPointsNormalized,
    providerResults: (job.providerResults ?? []).map((result) => ({
      ...result,
      addedValues: result.addedValues ?? null,
      addedByStat: result.addedByStat ?? null,
    })),
    errors: job.errors ?? [],
    remainingFractionalPointRows: job.remainingFractionalPointRows,
    remainingLogsWithMissingStats: job.remainingLogsWithMissingStats,
    remainingBySport: job.remainingBySport ?? [],
    message: job.message,
    failureMessage: job.failureMessage,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
    sportProgress,
  };
}

export function getPendingGameBatches(
  targetIds: number[],
  completedIds: number[],
  batchSize = 10,
): number[][] {
  if (!Number.isInteger(batchSize) || batchSize < 1) throw new RangeError("batchSize must be a positive integer");
  const completed = new Set(completedIds);
  const batches: number[][] = [];
  for (let index = 0; index < targetIds.length; index += batchSize) {
    const pendingBatch = targetIds.slice(index, index + batchSize).filter((id) => !completed.has(id));
    if (pendingBatch.length) batches.push(pendingBatch);
  }
  return batches;
}

export function mergeProviderResult(
  providerResults: BoxScoreBackfillProviderResult[],
  result: SportImportResult,
): BoxScoreBackfillProviderResult[] {
  const existing = providerResults.find((item) => item.sport === result.sport);
  const messageParts = [existing?.message, result.message].filter(Boolean) as string[];
  const message = messageParts.join("\n").slice(0, MESSAGE_LIMIT) || undefined;
  const countsKnown = (!existing || (existing.addedValues != null && existing.addedByStat != null)) &&
    result.addedValues != null && result.addedByStat != null;
  const addedByStat = { ...(existing?.addedByStat ?? {}) };
  for (const [stat, count] of Object.entries(result.addedByStat ?? {})) {
    addedByStat[stat] = (addedByStat[stat] ?? 0) + count;
  }
  const sortedAddedByStat = Object.fromEntries(Object.entries(addedByStat).sort(([a], [b]) => a.localeCompare(b)));
  const next: BoxScoreBackfillProviderResult = {
    sport: result.sport as BoxScoreBackfillSport,
    type: "boxscores",
    synced: (existing?.synced ?? 0) + result.synced,
    errors: (existing?.errors ?? 0) + result.errors,
    addedValues: countsKnown ? Object.values(sortedAddedByStat).reduce((sum, count) => sum + count, 0) : null,
    addedByStat: countsKnown ? sortedAddedByStat : null,
    ...(message ? { message } : {}),
  };
  return [...providerResults.filter((item) => item.sport !== result.sport), next]
    .sort((a, b) => SPORT_ORDER.indexOf(a.sport) - SPORT_ORDER.indexOf(b.sport));
}
