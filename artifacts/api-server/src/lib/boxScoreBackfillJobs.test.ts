import test from "node:test";
import assert from "node:assert/strict";
import {
  getPendingGameBatches,
  mergeProviderResult,
  scopeBackfillTargets,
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

test("sport-specific updates keep other leagues out of the job", () => {
  const targets = { MLB: [1, 2], NBA: [3], NFL: [4] };
  assert.deepEqual(scopeBackfillTargets(targets, "NBA"), { NBA: [3] });
  assert.deepEqual(scopeBackfillTargets(targets, "all"), targets);
  assert.deepEqual(scopeBackfillTargets(targets, "WNBA"), {});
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
    providerResults: [{ sport: "NBA", type: "boxscores", synced: 12, errors: 1 }],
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
    providerResults: [{
      sport: "NBA",
      type: "boxscores",
      synced: 12,
      errors: 1,
      addedValues: null,
      addedByStat: null,
    }],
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
    addedValues: 2,
    addedByStat: { points: 1, threePointAttempts: 1 },
    message: "One game was unavailable",
  });
  const next = mergeProviderResult(first, {
    sport: "NBA",
    type: "boxscores",
    synced: 7,
    errors: 2,
    addedValues: 1,
    addedByStat: { points: 1 },
    message: "Two more games were unavailable",
  });

  assert.deepEqual(next, [{
    sport: "NBA",
    type: "boxscores",
    synced: 19,
    errors: 3,
    addedValues: 3,
    addedByStat: { points: 2, threePointAttempts: 1 },
    message: "One game was unavailable\nTwo more games were unavailable",
  }]);
});

test("legacy jobs keep added-stat counts unknown instead of reporting a false zero", () => {
  const legacy = [{
    sport: "NBA" as const,
    type: "boxscores" as const,
    synced: 12,
    errors: 1,
  }];
  const resumed = mergeProviderResult(legacy, {
    sport: "NBA",
    type: "boxscores",
    synced: 5,
    errors: 0,
    addedValues: 2,
    addedByStat: { points: 2 },
  });

  assert.equal(resumed[0].addedValues, null);
  assert.equal(resumed[0].addedByStat, null);
});
