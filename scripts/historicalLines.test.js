import test from "node:test";
import assert from "node:assert/strict";
import { validQuote, selectHistoricalLine, settleLine, loadArchivedLines } from "./historicalLines.js";

const quote = {
  source: "the-odds-api", sport: "NBA", eventId: "provider-event",
  playerName: "Test Player", market: "player_points", statType: "points",
  bookmaker: "book-a", playerId: 1, gameId: 2, line: 20,
  overPrice: -110, underPrice: -110,
  capturedAt: "2026-10-20T18:00:00Z", commenceTime: "2026-10-20T20:00:00Z",
};
const actual = { sport: "NBA", name: "Test Player", playerId: 1, gameId: 2, gameStart: "2026-10-20T20:00:00Z" };

test("requires authentic identity, finite line/price, and strictly pre-game receipt time", () => {
  assert.ok(validQuote(quote));
  for (const patch of [
    { source: "" }, { bookmaker: "" }, { eventId: "" }, { line: null },
    { overPrice: null, underPrice: null }, { capturedAt: quote.commenceTime },
    { capturedAt: "2026-10-20T21:00:00Z" }, { capturedAt: "invalid" },
    { commenceTime: null }, { sourceUpdatedAt: "2026-10-20T19:00:00Z" },
  ]) assert.ok(!validQuote({ ...quote, ...patch }), JSON.stringify(patch));
});

test("latest eligible snapshot wins, with deterministic book ties and optional bookmaker filter", () => {
  const newer = { ...quote, capturedAt: "2026-10-20T19:00:00Z", bookmaker: "book-b", line: 21 };
  assert.equal(selectHistoricalLine([quote, newer], actual, "points"), newer);
  assert.equal(selectHistoricalLine([newer, quote], actual, "points", "book-a"), quote);
  const tied = { ...newer, bookmaker: "book-a" };
  assert.equal(selectHistoricalLine([newer, tied], actual, "points"), tied);
  assert.equal(selectHistoricalLine([tied, newer], actual, "points"), tied);
});

test("does not mix players, events, stats, sports, or post-start lines", () => {
  for (const patch of [
    { gameId: 3 }, { playerId: 4 }, { playerName: "Other Player" },
    { statType: "rebounds" }, { sport: "WNBA" }, { gameId: null },
    { capturedAt: quote.commenceTime },
  ]) assert.equal(selectHistoricalLine([{ ...quote, ...patch }], actual, "points"), undefined);
  assert.equal(selectHistoricalLine([quote], { ...actual, gameStart: quote.capturedAt }, "points"), undefined);
  assert.equal(selectHistoricalLine([quote], { ...actual, gameStart: null }, "points"), quote);
});

test("settles both sides and keeps integer pushes separate from wins/losses", () => {
  assert.equal(settleLine(20, 20, true), "pushes");
  assert.equal(settleLine(20, 20, false), "pushes");
  assert.equal(settleLine(21, 20, true), "wins");
  assert.equal(settleLine(19, 20, false), "wins");
  assert.equal(settleLine(19, 20, true), "losses");
  assert.equal(settleLine(21, 20, false), "losses");
});

test("archive loader preserves identity and rejects ambiguous local matches", async () => {
  const pool = { query: async (sql, params) => {
    assert.match(sql, /FROM odds_archive/);
    assert.doesNotMatch(sql, /odds_cache/);
    assert.deepEqual(params, ["NBA", "2026-10-01", "2026-10-30"]);
    return { rows: [
      { event_id: "provider-event", bookmaker: "book-a", player_ids: [1], game_ids: [2] },
      { event_id: "ambiguous", player_ids: [1, 3], game_ids: [2, 4] },
      { event_id: "unmatched", player_ids: null, game_ids: null },
    ] };
  } };
  const rows = await loadArchivedLines(pool, "NBA", "2026-10-01", "2026-10-30");
  assert.equal(rows[0].eventId, "provider-event");
  assert.equal(rows[0].bookmaker, "book-a");
  assert.equal(rows[0].playerId, 1);
  assert.equal(rows[0].gameId, 2);
  for (const row of rows.slice(1)) {
    assert.equal(row.playerId, null);
    assert.equal(row.gameId, null);
  }
});
