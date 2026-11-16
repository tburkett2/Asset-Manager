import test from "node:test";
import assert from "node:assert/strict";
import { feedCompetitions, feedId, importDates, isFeedLeague, mergeFeedFields, parseFeedGame, parseFeedPlayer } from "./leagueFeedParsing";
import { currentSeason } from "./seasons";

const event = { id: "tournament-2026", season: { year: 2026, type: 2 } };
const competition = {
  id: "match-1", date: "2026-05-15T20:00:00Z", status: { type: { name: "STATUS_FINAL", state: "post" } },
  competitors: [
    { id: "1", homeAway: "home", team: { displayName: "Home Team" }, athlete: { displayName: "Player One" }, score: "3" },
    { id: "2", homeAway: "away", team: { displayName: "Away Team" }, athlete: { displayName: "Player Two" }, score: "2" },
  ],
};
test("seven-day UTC windows validate real dates and span year boundaries", () => {
  assert.deepEqual(importDates("2026-12-29"), ["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04"]);
  for (const date of ["2026-02-30", "bad", "2026-2-01", ""]) assert.throws(() => importDates(date));
  assert.equal(isFeedLeague("toString"), false);
});
test("tennis filters both tours and doubles before mapping individual matches", () => {
  const data = { events: [{ ...event, groupings: [
    { grouping: { slug: "mens-singles" }, competitions: [competition] },
    { grouping: { slug: "womens-singles" }, competitions: [{ ...competition, id: "women" }] },
    { grouping: { slug: "mens-doubles" }, competitions: [competition] },
  ] }] };
  assert.equal(feedCompetitions("ATP", data).length, 1);
  assert.equal(feedCompetitions("WTA", data)[0].competition.id, "women");
  const game = parseFeedGame("ATP", event, competition)!;
  assert.equal(game.homeTeam, "Player One");
  assert.equal(game.homeScore, null);
  assert.equal(game.phase, "unknown");
  assert.notEqual(game.externalId, parseFeedGame("WTA", event, competition)!.externalId);
  assert.notEqual(game.externalId, parseFeedGame("ATP", event, { ...competition, id: "match-2" })!.externalId);
  assert.throws(() => feedCompetitions("ATP", {}));
  assert.deepEqual(feedCompetitions("ATP", { events: [] }), []);
});
test("college metadata is event-scoped and never enables unverified standings", () => {
  assert.equal(parseFeedGame("NCAAM", event, competition)!.season, 2025);
  assert.equal(parseFeedGame("NCAAW", event, competition)!.season, 2025);
  assert.equal(parseFeedGame("NCAABB", event, competition)!.season, 2026);
  assert.equal(parseFeedGame("NCAASB", { ...event, season: { year: 2026, type: 3 } }, competition)!.phase, "postseason");
  assert.equal(parseFeedGame("NCAABB", { id: "1" }, competition)!.season, null);
  for (const sport of ["NCAAM", "NCAAW", "NCAABB", "NCAASB", "ATP", "WTA"]) assert.throws(() => currentSeason(sport));
});
test("missing competitors and invalid times are rejected; scheduled scores stay null", () => {
  assert.equal(parseFeedGame("ATP", event, { ...competition, competitors: [] }), null);
  assert.equal(parseFeedGame("NCAAM", event, { ...competition, date: "bad" }), null);
  const scheduled = parseFeedGame("NCAAM", event, { ...competition, status: { type: { name: "STATUS_SCHEDULED" } } })!;
  assert.equal(scheduled.homeScore, null);
  assert.equal(scheduled.isCompleted, false);
  const postponed = parseFeedGame("NCAAM", event, { ...competition, status: { type: { name: "STATUS_POSTPONED" } } })!;
  assert.equal(postponed.status, "postponed");
  assert.equal(postponed.isCompleted, false);
});
test("players keep provider and league namespaces", () => {
  const athlete = { id: "12", displayName: "Name", position: { abbreviation: "G" } };
  assert.notEqual(parseFeedPlayer("NCAAM", athlete, "Team")!.externalId, parseFeedPlayer("NCAAW", athlete, "Team")!.externalId);
  assert.equal(parseFeedPlayer("ATP", athlete, "Independent")!.position, "Singles");
  assert.equal(parseFeedPlayer("NCAAM", {}, "Team"), null);
  assert.equal(feedId("ATP", "player", "12"), "espn:atp:player:12");
});
test("baseline merge updates provider fields but permanently preserves manual edits and clears", () => {
  const original = { name: "Original", team: "Team", jerseyNumber: "4", startTime: "2026-05-15T20:00:00.000Z" };
  const next = { name: "Corrected", team: "Transfer", jerseyNumber: "5", startTime: new Date("2026-05-15T21:00:00Z") };
  const first = mergeFeedFields({ ...original, team: "Manual", jerseyNumber: null, startTime: new Date(original.startTime) }, next, { values: original, protectedFields: [] });
  assert.deepEqual(first.baseline.protectedFields.sort(), ["jerseyNumber", "team"]);
  assert.equal(first.patch.name, "Corrected");
  assert.equal(first.patch.team, undefined);
  assert.equal(first.patch.jerseyNumber, undefined);
  assert.ok(first.patch.startTime);
  const second = mergeFeedFields(next, { ...next, team: "Another transfer" }, first.baseline);
  assert.equal(second.patch.team, undefined, "a matching provider value must not clear protection");
});

test("admin-confirmed schedule identity stays fixed while scores refresh and can be unlocked", () => {
  const original = {
    date: "2026-11-15",
    startTime: new Date("2026-11-15T20:00:00Z"),
    homeTeam: "Home",
    awayTeam: "Away",
    status: "scheduled",
    homeScore: null,
  };
  const incoming = {
    date: "2026-11-16",
    startTime: new Date("2026-11-16T20:00:00Z"),
    homeTeam: "Corrected Home",
    awayTeam: "Corrected Away",
    status: "final",
    homeScore: 82,
  };
  const baseline = { values: original, protectedFields: [] };
  const verified = mergeFeedFields(original, incoming, baseline, ["date", "startTime", "homeTeam", "awayTeam"]);
  assert.equal(verified.patch.date, undefined);
  assert.equal(verified.patch.startTime, undefined);
  assert.equal(verified.patch.homeTeam, undefined);
  assert.equal(verified.patch.awayTeam, undefined);
  assert.equal(verified.patch.status, "final");
  assert.equal(verified.patch.homeScore, 82);
  assert.equal(verified.baseline.values.date, original.date);

  const unlocked = mergeFeedFields(original, incoming, verified.baseline);
  assert.equal(unlocked.patch.date, incoming.date);
  assert.equal(unlocked.patch.homeTeam, incoming.homeTeam);
});
