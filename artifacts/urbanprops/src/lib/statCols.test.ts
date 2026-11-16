import test from "node:test";
import assert from "node:assert/strict";
import { formatStatValue, numStat, statInputStep } from "./statCols";

test("game-log point values discard decimals without rounding", () => {
  assert.equal(formatStatValue("points", 9.1), "9");
  assert.equal(formatStatValue("points", 9.9), "9");
  assert.equal(formatStatValue("points", -9.9), "-9");
  assert.equal(formatStatValue("points", null), "—");
});

test("point inputs use whole-number steps and truncate values on save", () => {
  assert.equal(statInputStep("points"), "1");
  assert.equal(numStat("points", "9.9"), 9);
  assert.equal(statInputStep("minutesPlayed"), "0.1");
  assert.equal(numStat("minutesPlayed", "9.9"), 9.9);
});
