import test from "node:test";
import assert from "node:assert/strict";
// @ts-ignore Node native TS tests require explicit extensions.
import { currentSeason, countsInStandings, OPENING_DAYS, resolveSeason, availableSeasons } from "./seasons.ts";
// @ts-ignore Node native TS tests require explicit extensions.
import { espnMetadata, officialBasketballMetadata, mlbMetadata, nflverseMetadata, seasonYear } from "./gameSeasonMetadata.ts";
import { AdminCreateGameBody, AdminUpdateGameBody } from "@workspace/api-zod";

test("historical seasons use verified sport boundaries and reject unavailable years", () => {
  const now = new Date("2026-11-01T12:00:00Z");
  for (const sport of Object.keys(OPENING_DAYS)) {
    const historical = resolveSeason(sport, "2024", now);
    assert.equal(historical.start, OPENING_DAYS[sport][2024]);
    assert.equal(historical.end, OPENING_DAYS[sport][2025]);
    assert.deepEqual(resolveSeason(sport, undefined, now), currentSeason(sport, now));
    assert.deepEqual(availableSeasons(sport, now).map(s => s.year), [2026, 2025, 2024]);
    assert.equal(availableSeasons(sport, now).filter(s => s.current).length, 1);
    const game = { season: 2024, phase: "regular", status: "final",
      date: historical.start, homeScore: 10, awayScore: 7 };
    assert.equal(countsInStandings(game, historical, sport), true);
    assert.equal(countsInStandings(game, currentSeason(sport, now), sport), false);
    assert.equal(countsInStandings({ ...game, date: historical.end }, historical, sport), false);
    for (const invalid of ["2023", "2027", "2024junk", "2024.5", ""])
      assert.throws(() => resolveSeason(sport, invalid, now), RangeError);
  }
});

test("completed historical seasons remain accessible after calendar expiry", () => {
  assert.equal(resolveSeason("NBA", "2024", new Date("2028-11-01")).year, 2024);
  assert.throws(() => resolveSeason("NBA", "2026", new Date("2028-11-01")));
  assert.deepEqual(availableSeasons("NBA", new Date("2026-10-19")).map(s => s.year), [2025, 2024]);
  for (const sport of ["NBA", "NFL"]) {
    const season = resolveSeason(sport, "2024", new Date("2026-11-01"));
    assert.equal(countsInStandings({ season: 2024, phase: "regular", status: "final",
      date: "2025-01-05", homeScore: 10, awayScore: 7 }, season, sport), true);
  }
});

test("official opening days reset all leagues at Eastern midnight, not the first of the month", () => {
  for (const [sport, dates] of Object.entries(OPENING_DAYS)) {
    const opening = dates[2026];
    const boundary = new Date(`${opening}T04:00:00Z`);
    assert.equal(currentSeason(sport, new Date(boundary.getTime() - 1)).year, 2025);
    assert.equal(currentSeason(sport, boundary).year, 2026);
    assert.equal(currentSeason(sport, boundary).start, opening);
    const previous = { season: 2025, phase: "regular", status: "final",
      date: dates[2025], homeScore: 100, awayScore: 90 };
    assert.equal(countsInStandings(previous, currentSeason(sport, new Date(boundary.getTime() - 1)), sport), true);
    assert.equal(countsInStandings(previous, currentSeason(sport, boundary), sport), false);
  }
});

test("NBA and NFL keep the starting season year across January", () => {
  for (const sport of ["NBA", "NFL"]) {
    const season = currentSeason(sport, new Date("2027-01-10T12:00:00Z"));
    assert.equal(season.year, 2026);
    assert.equal(countsInStandings({ season: 2026, phase: "regular", status: "final",
      date: "2027-01-05", homeScore: 10, awayScore: 7 }, season, sport), true);
  }
});

test("only final classified regular games count, independently of box score completion", () => {
  const season = currentSeason("NBA", new Date("2026-11-01T12:00:00Z"));
  const game = { season: 2026, phase: "regular", status: "final", date: "2026-10-20",
    homeScore: 100, awayScore: 90, isCompleted: false };
  assert.equal(countsInStandings(game, season, "NBA"), true);
  for (const phase of ["preseason", "postseason", "exhibition", "unknown"])
    assert.equal(countsInStandings({ ...game, phase, isCompleted: true }, season, "NBA"), false);
  for (const status of ["live", "scheduled", "postponed"])
    assert.equal(countsInStandings({ ...game, status }, season, "NBA"), false);
  assert.equal(countsInStandings({ ...game, season: null }, season, "NBA"), false);
  assert.equal(countsInStandings({ ...game, season: 2025 }, season, "NBA"), false);
  assert.equal(countsInStandings({ ...game, date: "2026-11-02" }, season, "NBA"), false);
  assert.equal(countsInStandings({ ...game, date: "2026-10-19" }, season, "NBA"), false);
  assert.equal(countsInStandings({ ...game, homeScore: null }, season, "NBA"), false);
  assert.equal(countsInStandings({ ...game, awayScore: 100 }, season, "NBA"), false);
  assert.equal(countsInStandings({ ...game, awayScore: 100 }, season, "NFL"), true);
});

test("provider metadata uses explicit season types, including NBA ending-year conversion", () => {
  assert.deepEqual(espnMetadata("NBA", { year: 2027, type: 2 }), { season: 2026, phase: "regular" });
  assert.deepEqual(espnMetadata("NFL", { year: 2026, type: 3 }), { season: 2026, phase: "postseason" });
  assert.deepEqual(espnMetadata("WNBA", { year: 2026, type: 1 }), { season: 2026, phase: "preseason" });
  assert.deepEqual(espnMetadata("NBA"), { season: null, phase: "unknown" });
  assert.deepEqual(officialBasketballMetadata("0022600001", "2026-27"), { season: 2026, phase: "regular" });
  assert.equal(officialBasketballMetadata("0012600001", "2026-27").phase, "preseason");
  assert.equal(officialBasketballMetadata("0062600001", "2026-27").phase, "exhibition");
  assert.equal(officialBasketballMetadata("0052600001", "2026-27").phase, "postseason");
  assert.equal(officialBasketballMetadata("1022600001", "2026").phase, "regular");
  assert.equal(officialBasketballMetadata("1042600001", "2026").phase, "postseason");
  assert.equal(mlbMetadata("2026", "S").phase, "preseason");
  assert.equal(mlbMetadata("2026", "R").phase, "regular");
  assert.equal(mlbMetadata("2026", "W").phase, "postseason");
  assert.equal(mlbMetadata("2026", "?").phase, "unknown");
  assert.equal(nflverseMetadata("2026", "REG").phase, "regular");
  assert.equal(nflverseMetadata("2026", "SB").phase, "postseason");
  assert.equal(seasonYear("2026-27"), null);
  assert.equal(seasonYear(2026.5), null);
});

test("admin create and partial edits validate metadata and support explicit clearing", () => {
  const base = { sport: "NBA", date: "2026-10-20", homeTeam: "BOS", awayTeam: "NYK" };
  assert.equal(AdminCreateGameBody.safeParse({ ...base, season: 2026, phase: "regular" }).success, true);
  for (const bad of [{ season: 2026.5 }, { season: "2026" }, { season: 1800 }, { phase: "playoffs" }, { phase: null }]) {
    assert.equal(AdminCreateGameBody.safeParse({ ...base, ...bad }).success, false);
    assert.equal(AdminUpdateGameBody.safeParse(bad).success, false);
  }
  assert.deepEqual(AdminUpdateGameBody.parse({ homeScore: 10 }), { homeScore: 10 });
  assert.deepEqual(AdminUpdateGameBody.parse({ season: null, phase: "unknown" }), { season: null, phase: "unknown" });
});

test("unsupported and expired calendars fail instead of inventing future opening dates", () => {
  assert.throws(() => currentSeason("NHL"));
  assert.throws(() => currentSeason("NBA", new Date("2028-10-01")));
});
