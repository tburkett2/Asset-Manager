import assert from "node:assert/strict";
import test from "node:test";
import {
  estimateCombinedSuccessProbability,
  isValidCustomParlayLine,
  selectedSideHitRate,
  selectedSideProbability,
} from "./parlayMath";

test("uses the requested side probability for over and under", () => {
  assert.equal(selectedSideProbability(63, 37, "over"), 63);
  assert.equal(selectedSideProbability(63, 37, "under"), 37);
});

test("calculates combined parlay probability as an independent-leg product", () => {
  assert.equal(estimateCombinedSuccessProbability([60, 50]), 30);
  assert.equal(estimateCombinedSuccessProbability([60, 50, 40]), 12);
});

test("custom parlay lines allow half-point values from 1 through 75 only", () => {
  assert.equal(isValidCustomParlayLine(1), true);
  assert.equal(isValidCustomParlayLine(1.5), true);
  assert.equal(isValidCustomParlayLine(75), true);
  assert.equal(isValidCustomParlayLine(0.5), false);
  assert.equal(isValidCustomParlayLine(75.5), false);
  assert.equal(isValidCustomParlayLine(1.25), false);
});

test("calculates recent hit rate for the selected side", () => {
  assert.equal(selectedSideHitRate([10, 12, 8, 14], 10, "over", 0.5), 0.5);
  assert.equal(selectedSideHitRate([10, 12, 8, 14], 10, "under", 0.5), 0.25);
  assert.equal(selectedSideHitRate([], 10, "under", 0.6), 0.4);
});
