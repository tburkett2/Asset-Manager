import test from "node:test";
import assert from "node:assert/strict";
// @ts-ignore -- native Node TypeScript test runner
import { budgetReason, DAY, dueReason, emptyCaptureState, eventKey, fairEvents, LIMITS, MINUTE } from "./oddsCapturePolicy.ts";

const now = Date.parse("2026-10-30T23:30:00Z");
const event = (id: string, hours = 1, sport = "NBA") => ({
  id, sport, commence_time: new Date(now + hours * 60 * MINUTE).toISOString(), home_team: "Home", away_team: "Away",
});
test("full slate rotates past ten events across sports with persisted attempts", () => {
  const state = emptyCaptureState();
  const events = Array.from({ length: 32 }, (_, i) => event(String(i), 1, i < 16 ? "NBA" : "MLB"));
  const first = fairEvents(events, state).slice(0, 12);
  for (const e of first) state.attempts[eventKey(e)] = { at: now, count: 1, start: Date.parse(e.commence_time) };
  const restored = JSON.parse(JSON.stringify(state));
  const next = fairEvents(events, restored).slice(0, 12);
  assert.equal(next.some(e => first.some(f => eventKey(e) === eventKey(f))), false);
  assert.equal(fairEvents(events, restored).length, 32);
});
test("rolling window includes next UTC day, excludes live and invalid starts", () => {
  const state = emptyCaptureState();
  assert.equal(dueReason(event("tomorrow", 2), state, now), null);
  assert.equal(dueReason(event("later", 25), state, now), "outside_24h_window");
  assert.equal(dueReason(event("live", 0), state, now), "already_started");
  assert.equal(dueReason({ ...event("bad"), commence_time: "bad" }, state, now), "invalid_event");
});
test("late props get repeated pre-start opportunities even after empty/error attempts", () => {
  const state = emptyCaptureState();
  const e = event("late", 0.9);
  state.attempts[eventKey(e)] = { at: now, count: 1, start: Date.parse(e.commence_time) };
  assert.equal(dueReason(e, state, now + 14 * MINUTE), "not_due");
  assert.equal(dueReason(e, state, now + 15 * MINUTE), null);
  assert.equal(dueReason(e, state, now + 55 * MINUTE), "already_started");
});
test("cadence tightens from six hours to hourly to fifteen minutes", () => {
  const state = emptyCaptureState();
  const e = event("future", 7);
  state.attempts[eventKey(e)] = { at: now, count: 1, start: Date.parse(e.commence_time) };
  assert.equal(dueReason(e, state, now + 30 * MINUTE), "not_due");
  assert.equal(dueReason(e, state, now + 60 * MINUTE), null);
});
test("budgets survive serialization and fail closed at daily/monthly/provider boundaries", () => {
  const state = emptyCaptureState();
  assert.equal(budgetReason(state, 4, 48, now), "tick_budget");
  state.charges = [{ at: now, credits: LIMITS.dayCredits - 3 }];
  assert.equal(budgetReason(JSON.parse(JSON.stringify(state)), 4, 0, now), "daily_budget");
  state.charges = [{ at: now - 2 * DAY, credits: LIMITS.monthCredits - 3 }];
  assert.equal(budgetReason(state, 4, 0, now), "monthly_budget");
  state.charges = [{ at: now - 31 * DAY, credits: 9999 }];
  state.remaining = LIMITS.reserve + 3;
  assert.equal(budgetReason(state, 4, 0, now), "provider_quota_reserve");
  state.remaining = LIMITS.reserve + 4;
  assert.equal(budgetReason(state, 4, 0, now), null);
  state.blockedUntil = now + MINUTE;
  assert.equal(budgetReason(state, 4, 0, now), "provider_backoff");
});
test("early captures cannot spend the budget reserved for late props", () => {
  const state = emptyCaptureState();
  state.charges = [{ at: now, credits: LIMITS.earlyCredits, early: true }];
  assert.equal(budgetReason(state, 4, 0, now, true), "reserved_for_final_hour");
  assert.equal(budgetReason(state, 4, 0, now, false), null);
});
