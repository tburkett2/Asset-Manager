import test from "node:test";
import assert from "node:assert/strict";
import { weightedProjection, runPropSimulations, predictProp, buildContext } from "./index.js";

const logs = Array.from({ length: 20 }, (_, i) => ({
  gameDate: `2026-06-${String(20 - i).padStart(2, "0")}`,
  points: i < 5 ? 30 : 10, minutesPlayed: 30, homeAway: i % 2 ? "away" : "home",
}));
test("recent form receives greater weight than old games", () => {
  assert.ok(weightedProjection(logs, "points").mean > 15);
});
test("missing, null, nonfinite and empty stats stay explicitly unavailable", () => {
  for (const input of [null, [], [null], [{ points: null }], [{ points: NaN }], [{ points: Infinity }]]) {
    const result = predictProp(input, "points", 20);
    assert.equal(result.mean, null);
    assert.equal(result.simulation, null);
    assert.equal(result.confidence, "LOW");
  }
});
test("short-minute outliers are downweighted without erasing true zeros", () => {
  const normal = logs.map((l) => ({ ...l, points: 20 }));
  normal[0] = { ...normal[0], points: 0, minutesPlayed: 5 };
  const adjusted = weightedProjection(normal, "points").mean;
  const unadjusted = weightedProjection(normal.map((l) => ({ ...l, minutesPlayed: 30 })), "points").mean;
  assert.ok(adjusted > unadjusted);
  assert.equal(weightedProjection([{ points: 0 }], "points").mean, 0);
});
test("context changes projections and invalid divisors stay neutral", () => {
  const baseline = weightedProjection(logs, "points");
  const context = weightedProjection(logs, "points", { sport: "NBA", paceFactor: 1.1, defenseFactor: 1.1, daysRest: 0 });
  assert.ok(Math.abs(context.mean / baseline.mean - 1.1 * 1.1 * 0.95) < 1e-9);
  assert.equal(weightedProjection(logs, "points", { paceFactor: 0, defenseFactor: NaN }).mean, baseline.mean);
});
test("simulations are reproducible, approximately normal and total 100 percent", () => {
  const args = { mean: 20, stdDev: 5, line: 19.5 };
  const result = runPropSimulations(args);
  assert.deepEqual(result, runPropSimulations(args));
  assert.equal(result.iterations, 10000);
  assert.ok(result.overProbability > 48 && result.overProbability < 60);
  assert.ok(Math.abs(result.overProbability + result.underProbability + result.pushProbability - 100) < 1e-8);
});
test("zero variance, integer pushes, invalid input and negative plus/minus", () => {
  assert.equal(runPropSimulations({ mean: 5, stdDev: 0, line: 5 }).pushProbability, 100);
  assert.equal(runPropSimulations({ mean: 5, stdDev: 0, line: 4.5 }).overProbability, 100);
  assert.equal(runPropSimulations({ mean: null, stdDev: 0, line: 5 }), null);
  assert.equal(runPropSimulations({ mean: -5, stdDev: 0, line: 0, nonNegative: false }).underProbability, 100);
});
test("future and target-game logs cannot leak into forecasts", () => {
  const context = { gameDate: "2026-06-21" };
  const clean = predictProp(logs, "points", 22.5, context);
  const contaminated = predictProp([...logs, { gameDate: "2026-06-21", points: 1000 }, { gameDate: "2026-07-01", points: 9999 }], "points", 22.5, context);
  assert.deepEqual(clean, contaminated);
});
test("context derives rest and venue, and missing defense/pace remains neutral", () => {
  const context = buildContext({
    player: { sport: "WNBA", team: "A", position: "G" },
    game: { date: "2026-06-21", homeTeam: "A", awayTeam: "B" }, logs, leagueLogs: [],
  }, "points");
  assert.equal(context.daysRest, 0);
  assert.equal(context.homeAway, "home");
  const result = weightedProjection(logs, "points", context);
  assert.equal(result.factors.pace, 1);
  assert.equal(result.factors.defense, 1);
});
test("positional defense uses actual prior per-minute observations", () => {
  const leagueLogs = Array.from({ length: 40 }, (_, i) => ({
    gameDate: "2026-06-01", minutesPlayed: 30, points: i < 10 ? 30 : 10,
    position: "G", opponent: i < 10 ? "B" : "C",
  }));
  const context = buildContext({ player: { sport: "NBA", team: "A", position: "G" },
    game: { date: "2026-06-21", homeTeam: "A", awayTeam: "B" }, logs, leagueLogs }, "points");
  assert.ok(context.defenseFactor > 1);
});
