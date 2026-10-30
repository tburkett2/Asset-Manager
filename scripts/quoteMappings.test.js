import test from "node:test";
import assert from "node:assert/strict";
import { validateMappings, summarizeReconciliation } from "./quoteMappings.js";
import { loadArchivedLines, selectHistoricalLine } from "./historicalLines.js";

// Synthetic evidence for regression tests only, not real historical mappings.
const provenance = { source: "provider-a", sport: "MLB", eventId: "provider-game",
  evidence: "Synthetic fixture: verified box score and provider event payload",
  verifiedBy: "fixture-reviewer", verifiedAt: "2026-10-30T12:00:00Z" };
const player = { ...provenance, id: "player-map", playerName: "Jose Test",
  localName: "José Test", localId: 10 };
const event = { ...provenance, id: "event-map", localId: 20,
  homeTeam: "Old Home", awayTeam: "Away", commenceTime: "2026-10-21T00:30:00Z",
  localHomeTeam: "Renamed Home", localAwayTeam: "Away", localDate: "2026-10-20",
  localStartTime: "2026-10-21T00:30:00Z" };
const row = { id: 5, source: provenance.source, sport: provenance.sport, event_id: provenance.eventId,
  player_name: player.playerName, home_team: event.homeTeam, away_team: event.awayTeam,
  commence_time: event.commenceTime, captured_at: "2026-10-20T23:00:00Z",
  market: "batter_hits", stat_type: "hits", line_number: 1.5, over_price: -110, under_price: -110,
  bookmaker: "fixture-book", player_ids: null, game_ids: null };
const localPlayer = { id: 10, sport: "MLB", name: player.localName };
const localGame = { id: 20, sport: "MLB", home_team: event.localHomeTeam, away_team: event.localAwayTeam,
  date: event.localDate, start_time: new Date(event.localStartTime) };
const manifest = (players = [player], events = [event]) => ({ version: 1, players, events });
async function load(m = manifest(), rows = [row], players = [localPlayer], events = [localGame]) {
  const pool = { query: async (sql) => {
    if (sql.includes("FROM odds_archive")) return { rows };
    if (sql.includes("FROM players")) return { rows: players };
    if (sql.includes("FROM games")) return { rows: events };
    throw new Error("Unexpected query");
  } };
  return loadArchivedLines(pool, "MLB", "2026-10-20", "2026-10-21", m);
}

test("verified spelling, renamed team and UTC boundary reconcile without changing archive identity", async () => {
  const [line] = await load();
  assert.equal(line.playerName, "Jose Test");
  assert.equal(line.eventId, "provider-game");
  assert.equal(line.homeTeam, "Old Home");
  assert.equal(line.commenceTime, row.commence_time);
  assert.equal(line.playerId, 10);
  assert.equal(line.gameId, 20);
  assert.equal(line.reconciliation.player.reason, "verified_mapping");
  assert.equal(line.reconciliation.event.reason, "verified_mapping");
  const actual = { sport: "MLB", name: "José Test", playerId: 10, gameId: 20, gameStart: event.localStartTime };
  assert.equal(selectHistoricalLine([line], actual, "hits"), line);
  assert.equal(selectHistoricalLine([line], { ...actual, playerId: 11 }, "hits"), undefined);
  assert.equal(selectHistoricalLine([line], { ...actual, gameStart: row.captured_at }, "hits"), undefined);
  assert.deepEqual(summarizeReconciliation([line]), { total: 1, before: 0, after: 1, gained: 1, lost: 0,
    reasons: { "player:verified_mapping": 1, "event:verified_mapping": 1 } });
});

test("duplicate names remain ambiguous without an event-scoped verified mapping", async () => {
  const duplicate = { ...row, player_ids: [10, 11], game_ids: [20] };
  const [unmapped] = await load(manifest([], []), [duplicate]);
  assert.equal(unmapped.playerId, null);
  assert.equal(unmapped.reconciliation.player.reason, "ambiguous_exact");
  const [mapped] = await load(manifest([player], []), [duplicate]);
  assert.equal(mapped.playerId, 10);
  const [otherEvent] = await load(manifest(), [{ ...duplicate, event_id: "different-game" }]);
  assert.equal(otherEvent.playerId, null);
  const [surname] = await load(manifest(), [{ ...row, player_name: "Another Test" }]);
  assert.equal(surname.playerId, null);
});

test("provider IDs are namespaced and never interpreted as local IDs", async () => {
  for (const patch of [{ source: "provider-b" }, { sport: "NBA" }, { event_id: "20" }]) {
    const [line] = await load(manifest(), [{ ...row, ...patch }]);
    assert.equal(line.playerId, null);
    assert.equal(line.gameId, null);
  }
});

test("doubleheaders require distinct provider events and cannot reuse a start-time mapping", async () => {
  const ambiguous = { ...row, player_ids: [10], game_ids: [20, 21] };
  const [before] = await load(manifest([], []), [ambiguous]);
  assert.equal(before.gameId, null);
  const [after] = await load(manifest(), [ambiguous]);
  assert.equal(after.gameId, 20);
  const [otherGame] = await load(manifest(), [{ ...ambiguous, event_id: "second-game" }]);
  assert.equal(otherGame.gameId, null);
  const [changedStart] = await load(manifest(), [{ ...ambiguous, commence_time: "2026-10-21T04:30:00Z" }]);
  assert.equal(changedStart.gameId, null);
  assert.equal(changedStart.reconciliation.event.reason, "archived_identity_conflict");
});

test("duplicate mappings fail closed regardless of order, even with an exact fallback", async () => {
  const conflict = { ...player, id: "conflict", localId: 11 };
  for (const players of [[player, conflict], [conflict, player]]) {
    const [line] = await load(manifest(players, []), [{ ...row, player_ids: [10], game_ids: [20] }]);
    assert.equal(line.playerId, null);
    assert.equal(line.reconciliation.player.reason, "ambiguous_mapping");
    assert.equal(summarizeReconciliation([line]).lost, 1);
  }
  const [line] = await load(manifest([], [event, { ...event, id: "event-conflict" }]));
  assert.equal(line.reconciliation.event.reason, "ambiguous_mapping");
});

test("missing, stale, wrong-sport and contradictory targets are not silently accepted", async () => {
  const cases = [
    { players: [], reason: "missing_mapping_target", kind: "player" },
    { players: [{ ...localPlayer, sport: "NBA" }], reason: "missing_mapping_target", kind: "player" },
    { players: [{ ...localPlayer, name: "Different Person" }], reason: "stale_mapping_target", kind: "player" },
    { events: [{ ...localGame, date: "2026-10-22" }], reason: "stale_mapping_target", kind: "event" },
    { events: [{ ...localGame, start_time: null }], reason: "stale_mapping_target", kind: "event" },
    { rows: [{ ...row, player_ids: [11] }], reason: "exact_mapping_conflict", kind: "player" },
    { rows: [{ ...row, game_ids: [21] }], reason: "exact_mapping_conflict", kind: "event" },
    { rows: [{ ...row, home_team: "Different Home" }], reason: "archived_identity_conflict", kind: "event" },
  ];
  for (const c of cases) {
    const [line] = await load(manifest(), c.rows, c.players, c.events);
    assert.equal(line.reconciliation[c.kind].reason, c.reason);
    assert.equal(line.reconciliation[c.kind].id, null);
  }
});

test("review evidence and complete target snapshots are mandatory", () => {
  assert.equal(validateMappings(manifest()).version, 1);
  for (const patch of [{ evidence: "" }, { verifiedBy: "" }, { verifiedAt: "no" },
    { localId: "10" }, { eventId: "" }, { localName: "" }]) {
    assert.throws(() => validateMappings(manifest([{ ...player, ...patch }])));
  }
  assert.throws(() => validateMappings(manifest([], [{ ...event, localStartTime: undefined }])));
  assert.throws(() => validateMappings(manifest([player, player])));
  assert.deepEqual(summarizeReconciliation([]), { total: 0, before: 0, after: 0, gained: 0, lost: 0, reasons: {} });
});
