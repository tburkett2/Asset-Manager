import test from "node:test";
import assert from "node:assert/strict";
// Node's native TypeScript runner requires the extension here.
// @ts-ignore -- test-only import; not included in the server bundle.
import { archiveQuotes } from "./archiveQuotes.ts";

const captured = new Date("2026-10-20T18:00:00Z");
const markets = { player_points: "points" };
const event = {
  id: "provider-id", commence_time: "2026-10-20T20:00:00Z",
  home_team: "Home", away_team: "Away",
  bookmakers: [{
    key: "book-a", last_update: "2026-10-20T17:00:00Z",
    markets: [{ key: "player_points", outcomes: [
      { description: "Player One", point: 20, name: "Over", price: -110 },
      { description: "Player One", point: 20, name: "Under", price: -105 },
      { description: "Player One", point: 21, name: "Over", price: 110 },
      { description: "Player Two", point: 20, name: "Under", price: -120 },
      { description: "Invalid", point: null, name: "Over", price: -110 },
      { description: "Invalid", point: 20, name: "Yes", price: -110 },
    ] }],
  }],
};
test("preserves provider identity, separate lines/players, prices, and receipt/update clocks", () => {
  const rows = archiveQuotes("NBA", event.id, event, captured, markets);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], {
    source: "the-odds-api", sport: "NBA", eventId: event.id,
    homeTeam: "Home", awayTeam: "Away", playerName: "Player One",
    market: "player_points", statType: "points", bookmaker: "book-a",
    lineNumber: 20, overPrice: -110, underPrice: -105,
    capturedAt: captured, commenceTime: new Date(event.commence_time),
    sourceUpdatedAt: new Date("2026-10-20T17:00:00Z"),
  });
  assert.equal(rows[1].underPrice, null);
  assert.equal(rows[2].playerName, "Player Two");
});
test("never backdates receipt time to archive a live or completed game", () => {
  for (const at of ["2026-10-20T20:00:00Z", "2026-10-21T18:00:00Z"]) {
    assert.deepEqual(archiveQuotes("NBA", event.id, event, new Date(at), markets), []);
  }
  assert.deepEqual(archiveQuotes("NBA", "wrong-event", event, captured, markets), []);
  assert.deepEqual(archiveQuotes("NBA", event.id, { ...event, commence_time: null }, captured, markets), []);
});
test("keeps books and later observations distinct", () => {
  const rows = archiveQuotes("NBA", event.id, { ...event, bookmakers: [
    ...event.bookmakers, { ...event.bookmakers[0], key: "book-b" },
  ] }, captured, markets);
  assert.equal(rows.length, 6);
  assert.equal(rows[3].bookmaker, "book-b");
  const later = archiveQuotes("NBA", event.id, event, new Date("2026-10-20T19:00:00Z"), markets);
  assert.notEqual(later[0].capturedAt.getTime(), rows[0].capturedAt.getTime());
});
