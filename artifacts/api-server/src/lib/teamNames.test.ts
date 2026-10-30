import test from "node:test";
import assert from "node:assert/strict";
import { fullTeamName, fullTeamNamesInResponse, leagueTeams } from "./teamNames";
import { currentSeason, OPENING_DAYS } from "./seasons";

test("aliases are sport-scoped, trimmed and case insensitive", () => {
  assert.equal(fullTeamName("NBA", " atl "), "Atlanta Hawks");
  assert.equal(fullTeamName("WNBA", "ATL"), "Atlanta Dream");
  assert.equal(fullTeamName("NBA", "LA Clippers"), "Los Angeles Clippers");
  assert.equal(fullTeamName("WNBA", "LAS"), "Los Angeles Sparks");
  assert.equal(fullTeamName("WNBA", "LVA"), "Las Vegas Aces");
  assert.equal(fullTeamName("MLB", "CHW"), "Chicago White Sox");
  assert.equal(fullTeamName("NFL", "JAC"), "Jacksonville Jaguars");
  assert.equal(fullTeamName("NBA", "Unknown Team"), "Unknown Team");
});
test("known full names are idempotent and rosters contain no placeholders", () => {
  for (const sport of ["NBA", "WNBA", "NFL", "MLB"]) {
    for (const name of leagueTeams(sport)) assert.equal(fullTeamName(sport, fullTeamName(sport, name)), name);
    assert.ok(!leagueTeams(sport).includes("TBD"));
  }
  assert.equal(leagueTeams("NBA").length, 30);
  assert.equal(leagueTeams("NFL").length, 32);
});
test("response normalization preserves IDs, dates, player names and raw provider data", () => {
  const date = new Date();
  const response = fullTeamNamesInResponse({
    game: { id: 1, sport: "NBA", homeTeam: "LAC", awayTeam: "ATL", date },
    homePlayers: [{ playerId: 2, playerName: "Example Player", team: "LA Clippers" }],
    rawData: { homeTeam: "LAC" },
  }) as any;
  assert.equal(response.game.homeTeam, "Los Angeles Clippers");
  assert.equal(response.homePlayers[0].team, "Los Angeles Clippers");
  assert.equal(response.homePlayers[0].playerName, "Example Player");
  assert.equal(response.game.id, 1);
  assert.equal(response.game.date, date);
  assert.equal(response.rawData.homeTeam, "LAC");
});
test("each league resets at its season window boundary, not New Year", () => {
  for (const [sport, dates] of Object.entries(OPENING_DAYS)) {
    const date = new Date(`${dates[2026]}T12:00:00Z`);
    assert.equal(currentSeason(sport, date).start, dates[2026]);
    assert.equal(currentSeason(sport, new Date(date.getTime() - 86400000)).start, dates[2025]);
  }
  assert.equal(currentSeason("NBA", new Date("2027-01-01T12:00:00Z")).start, "2026-10-20");
  assert.equal(currentSeason("NFL", new Date("2027-02-01T12:00:00Z")).start, "2026-09-09");
});
test("rollover uses the league timezone and rejects unsupported sports", () => {
  assert.equal(currentSeason("NBA", new Date("2026-10-20T01:00:00Z")).start, "2025-10-21");
  assert.throws(() => currentSeason("UNKNOWN"));
});
