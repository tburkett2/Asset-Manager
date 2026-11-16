import test from "node:test";
import assert from "node:assert/strict";
import {
  getPendingGameBatches,
  mergeProviderResult,
  toBoxScoreBackfillJobView,
} from "./boxScoreBackfillJobUtils";

test("resumed batches skip game IDs already saved in the job checkpoint", () => {
  const targetIds = Array.from({ length: 12 }, (_, index) => index + 1);
  assert.deepEqual(
    getPendingGameBatches(targetIds, [2, 5, 12], 5),
    [[1, 3, 4], [6, 7, 8, 9, 10], [11]],
  );
  assert.deepEqual(getPendingGameBatches(targetIds, targetIds, 5), []);
  assert.throws(() => getPendingGameBatches(targetIds, [], 0), /positive integer/);
});

test("job view reports saved game progress by sport for a returning admin", () => {
  const now = new Date("2026-11-16T18:00:00.000Z");
  const job = {
    id: 17,
    status: "running",
    totalGames: 5,
    processedGames: 99,
    currentSport: "NFL",
    initialFractionalPointRows: 60,
    initialLogsWithMissingStats: 25,
    initialMissingValues: 150,
    initialBySport: [],
    fractionalPointsNormalized: 60,
    providerResults: [],
    errors: [],
    remainingFractionalPointRows: null,
    remainingLogsWithMissingStats: null,
    remainingBySport: [],
    message: null,
    failureMessage: null,
    createdAt: now,
    updatedAt: now,
    startedAt: now,
    completedAt: null,
    targetGameIds: { NBA: [101, 102, 103], NFL: [201, 202] },
    completedGameIds: { NBA: [101, 103], NFL: [201] },
  } as any;

  assert.deepEqual(toBoxScoreBackfillJobView(job), {
    id: 17,
    status: "running",
    totalGames: 5,
    processedGames: 3,
    progressPercent: 60,
    currentSport: "NFL",
    initialFractionalPointRows: 60,
    initialLogsWithMissingStats: 25,
    initialMissingValues: 150,
    initialBySport: [],
    fractionalPointsNormalized: 60,
    providerResults: [],
    errors: [],
    remainingFractionalPointRows: null,
    remainingLogsWithMissingStats: null,
    remainingBySport: [],
    message: null,
    failureMessage: null,
    createdAt: now,
    updatedAt: now,
    startedAt: now,
    completedAt: null,
    sportProgress: [
      { sport: "NBA", games: 3, processedGames: 2 },
      { sport: "NFL", games: 2, processedGames: 1 },
    ],
  });
});

test("provider errors and results accumulate across saved batches", () => {
  const first = mergeProviderResult([], {
    sport: "NBA",
    type: "boxscores",
    synced: 12,
    errors: 1,
    message: "One game was unavailable",
  });
  const next = mergeProviderResult(first, {
    sport: "NBA",
    type: "boxscores",
    synced: 7,
    errors: 2,
    message: "Two more games were unavailable",
  });

  assert.deepEqual(next, [{
    sport: "NBA",
    type: "boxscores",
    synced: 19,
    errors: 3,
    message: "One game was unavailable\nTwo more games were unavailable",
  }]);
});
