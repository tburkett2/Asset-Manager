import test from "node:test";
import assert from "node:assert/strict";
import { importLeagueFeed } from "./leagueFeedImport";
import { saveLeagueFeedRows } from "./leagueFeedStore";

const event = {
  id: "1", season: { year: 2027, type: 2 }, competitions: [{
    id: "1", date: "2026-11-15T20:00:00Z",
    competitors: [
      { homeAway: "home", team: { displayName: "Home" } },
      { homeAway: "away", team: { displayName: "Away" } },
    ], status: { type: { name: "STATUS_SCHEDULED" } },
  }],
};
test("import orchestration reports blocked, malformed, empty and partial provider responses", async t => {
  const original = globalThis.fetch;
  let savedGames: unknown[] = [];
  const save: typeof saveLeagueFeedRows = async (games, players) => {
    savedGames = games;
    return { synced: new Set(games.map(g => g.externalId)).size + players.length, protectedRows: 0, conflicts: 0 };
  };
  try {
    await t.test("a blocked provider stops after one request and reports failure", async () => {
      let calls = 0;
      globalThis.fetch = async () => { calls++; return new Response("blocked", { status: 403 }); };
      const result = await importLeagueFeed("NCAAM", "schedule", "2026-11-15", save);
      assert.equal(calls, 1);
      assert.equal(result.synced, 0);
      assert.equal(result.errors, 1);
      assert.match(result.message!, /HTTP 403/);
    });
    await t.test("HTML challenges and malformed objects are errors, not successful empties", async () => {
      for (const response of [() => new Response("<html>challenge</html>"), () => Response.json({})]) {
        globalThis.fetch = async () => response();
        assert.equal((await importLeagueFeed("NCAAM", "schedule", "2026-11-15", save)).errors, 1);
      }
    });
    await t.test("an empty week is explicitly reported without deleting anything", async () => {
      globalThis.fetch = async () => Response.json({ events: [] });
      const result = await importLeagueFeed("NCAABB", "schedule", "2026-11-15", save);
      assert.equal(result.errors, 0);
      assert.equal(result.synced, 0);
      assert.match(result.message!, /No records available/);
    });
    await t.test("partial schedules retain verified earlier days and show the failed date", async () => {
      let calls = 0;
      globalThis.fetch = async () => ++calls === 1 ? Response.json({ events: [event] }) : new Response("", { status: 503 });
      const result = await importLeagueFeed("NCAAM", "schedule", "2026-11-15", save);
      assert.equal(result.synced, 1);
      assert.equal(savedGames.length, 1);
      assert.equal(result.errors, 1);
      assert.match(result.message!, /2026-11-16.*HTTP 503/);
    });
    await t.test("unsupported rosters and invalid dates never call the provider", async () => {
      globalThis.fetch = async () => { throw new Error("must not fetch"); };
      for (const sport of ["NCAABB", "NCAASB"] as const) {
        const result = await importLeagueFeed(sport, "players", undefined, save);
        assert.equal(result.errors, 1);
        assert.match(result.message!, /not verified/);
      }
      assert.match((await importLeagueFeed("ATP", "schedule", "2026-02-30", save)).message!, /real date/);
    });
  } finally { globalThis.fetch = original; }
});
