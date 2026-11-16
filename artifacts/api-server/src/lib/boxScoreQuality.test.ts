import test from "node:test";
import assert from "node:assert/strict";
import { basketballStats, espnBasketballStats, mergeImportedStats, playerResolver, teamSide, validateBasketballRows, wholeNumber } from "./boxScoreQuality";

test("official and ESPN mappings retain all requested stats, including zero and negative plus/minus", () => {
  const official = basketballStats({ threePointersAttempted: 8, reboundsOffensive: 0, reboundsDefensive: 5, foulsPersonal: 3, plusMinusPoints: -12, freeThrowsMade: 4, freeThrowsAttempted: 6 });
  const espn = espnBasketballStats(["threePointFieldGoalsMade-threePointFieldGoalsAttempted", "offensiveRebounds", "defensiveRebounds", "fouls", "plusMinus", "freeThrowsMade-freeThrowsAttempted"], ["3-8", "0", "5", "3", "-12", "4-6"]);
  assert.deepEqual(official, espn);
  assert.equal(espn.threePointAttempts, 8);
  assert.equal(espn.plusMinus, -12);
});
test("legacy/manual values survive import; missing values can be filled", () => {
  const result = mergeImportedStats({ points: 21, threePointAttempts: null }, { points: 20, threePointAttempts: 8 }, "test", "now");
  assert.equal(result.points, undefined);
  assert.equal(result.threePointAttempts, 8);
  assert.ok(result.importBaseline.protectedFields.includes("points"));
});
test("points truncate fractional values instead of rounding", () => {
  assert.equal(wholeNumber(9.1), 9);
  assert.equal(wholeNumber(9.9), 9);
  assert.equal(wholeNumber(-9.9), -9);
  assert.equal(wholeNumber(null), null);
  assert.equal(mergeImportedStats(undefined, { points: 9.9 }, "test", "now").points, 9);
});
test("provider corrections update untouched fields, not manual edits or clears", () => {
  const first = mergeImportedStats(undefined, { points: 20, rebounds: 5 }, "test", "first");
  const next = mergeImportedStats(first, { points: 21, rebounds: null }, "test", "second");
  assert.equal(next.points, 21);
  assert.equal(next.rebounds, undefined);
  const manual = mergeImportedStats({ ...first, points: 25, rebounds: null }, { points: 22, rebounds: 6 }, "test", "third");
  assert.equal(manual.points, undefined);
  assert.equal(manual.rebounds, undefined);
});
test("provider IDs do not collide and ambiguous names are rejected", () => {
  const resolve = playerResolver([{ id: 1, name: "Wrong Player", externalId: "espn-nba-42" }, { id: 2, name: "José Smith" }], "NBA");
  assert.equal(resolve("Jose Smith", "nba-42"), 2);
  assert.equal(playerResolver([{ id: 1, name: "John Smith" }, { id: 2, name: "John Smith" }], "NBA")("John Smith"), undefined);
  assert.equal(teamSide("NBA", "ATL", "Atlanta Hawks", "Boston Celtics"), "home");
  assert.throws(() => teamSide("NBA", "CHI", "Atlanta Hawks", "Boston Celtics"));
});
test("partial games, duplicate shot inconsistencies, and bad totals are rejected", () => {
  const rows = ["home", "away"].flatMap(homeAway => Array.from({ length: 5 }, () => ({ homeAway, points: 10, plusMinus: -1 })));
  assert.doesNotThrow(() => validateBasketballRows(rows, 50, 50));
  assert.throws(() => validateBasketballRows(rows.slice(1), 50, 50));
  assert.throws(() => validateBasketballRows(rows, 51, 50));
  assert.throws(() => validateBasketballRows(rows.map(r => ({ ...r, threePointersMade: 4, threePointAttempts: 3 })), 50, 50));
});
