import assert from "node:assert/strict";
import test from "node:test";
import {
  AdminCreateGamePlayByPlayEventBody,
  AdminUpdateGamePlayByPlayEventBody,
} from "@workspace/api-zod";
import {
  isPlayByPlayEventInGame,
  normalizeGamePlayByPlayInput,
  orderGamePlayByPlay,
  resolveGamePlayByPlayAttribution,
  validateGamePlayByPlayText,
} from "./gamePlayByPlay";

test("game events sort by explicit play order, then stable event id", () => {
  const events = [
    { id: 8, sequence: 2 },
    { id: 10, sequence: 1 },
    { id: 4, sequence: 2 },
  ];
  assert.deepEqual(orderGamePlayByPlay(events).map(({ id }) => id), [10, 4, 8]);
  assert.deepEqual(events.map(({ id }) => id), [8, 10, 4]);
});

test("event scoping rejects an event from a different game", () => {
  assert.equal(isPlayByPlayEventInGame(12, 12), true);
  assert.equal(isPlayByPlayEventInGame(13, 12), false);
});

test("team and player attribution are optional and player teams are resolved", () => {
  const game = { sport: "NBA", homeTeam: "BOS", awayTeam: "LAL" };
  assert.deepEqual(resolveGamePlayByPlayAttribution(game, null, null), {
    team: null,
    playerId: null,
  });
  assert.deepEqual(resolveGamePlayByPlayAttribution(game, "Boston Celtics", {
    id: 30,
    sport: "NBA",
    team: "BOS",
  }), {
    team: "Boston Celtics",
    playerId: 30,
  });
});

test("cross-game player attribution is rejected", () => {
  assert.throws(() => resolveGamePlayByPlayAttribution(
    { sport: "NBA", homeTeam: "BOS", awayTeam: "LAL" },
    null,
    { id: 31, sport: "NBA", team: "NYK" },
  ), /not on either team/);
});

test("an event can still be edited after its attributed player changes teams", () => {
  assert.deepEqual(resolveGamePlayByPlayAttribution(
    { sport: "NBA", homeTeam: "BOS", awayTeam: "LAL" },
    "Boston Celtics",
    { id: 32, sport: "NBA", team: "NYK" },
    { playerId: 32, team: "BOS" },
  ), { team: "Boston Celtics", playerId: 32 });
});

test("invalid or blank event data is rejected while valid edits are accepted", () => {
  assert.equal(AdminCreateGamePlayByPlayEventBody.safeParse({
    segment: "Q1", sequence: 0, description: "Tip",
  }).success, false);
  assert.equal(AdminUpdateGamePlayByPlayEventBody.safeParse({
    segment: "Q1", sequence: 2, description: "",
  }).success, false);
  assert.equal(AdminUpdateGamePlayByPlayEventBody.safeParse({
    segment: "Q1", sequence: 2, description: "Free throw made",
  }).success, true);
  assert.equal(validateGamePlayByPlayText(normalizeGamePlayByPlayInput({
    segment: "   ", sequence: 2, description: "Play",
  })), "Period or segment is required.");
  assert.equal(validateGamePlayByPlayText(normalizeGamePlayByPlayInput({
    segment: "Q1", sequence: 2, description: "   ",
  })), "Play description is required.");
  const normalized = normalizeGamePlayByPlayInput({
    segment: "  Q1 ",
    sequence: 2,
    gameClock: " 10:21 ",
    description: "  Shot made  ",
  });
  assert.equal(normalized.segment, "Q1");
  assert.equal(normalized.gameClock, "10:21");
  assert.equal(normalized.description, "Shot made");
});
