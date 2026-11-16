import assert from "node:assert/strict";
import test from "node:test";
import { findPossibleGameDuplicates } from "./gameDuplicates";
import type { Game } from "@workspace/db";

function game(id: number, overrides: Partial<Game> = {}): Game {
  return {
    id,
    externalId: null,
    sport: "NBA",
    season: 2026,
    phase: "regular",
    date: "2026-11-01",
    homeTeam: "Boston Celtics",
    awayTeam: "New York Knicks",
    homeScore: null,
    awayScore: null,
    isCompleted: false,
    adminVerified: false,
    status: "scheduled",
    venue: null,
    startTime: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

test("finds same matchup games on the same date and within two days, including reversed home-away", () => {
  const candidates = findPossibleGameDuplicates([
    game(1, { date: "2026-11-01" }),
    game(2, { date: "2026-11-03", homeTeam: "New York Knicks", awayTeam: "Boston Celtics" }),
    game(3, { date: "2026-11-04" }),
  ]);

  assert.deepEqual(candidates.map(candidate => [candidate.firstGame.id, candidate.secondGame.id, candidate.daysApart]), [
    [2, 3, 1],
    [1, 2, 2],
  ]);
});

test("does not compare different sports, different matchups, or games over two days apart", () => {
  const candidates = findPossibleGameDuplicates([
    game(1, { date: "2026-11-01" }),
    game(2, { date: "2026-11-04" }),
    game(3, { sport: "WNBA", date: "2026-11-02" }),
    game(4, { awayTeam: "Brooklyn Nets", date: "2026-11-02" }),
  ]);
  assert.deepEqual(candidates, []);
});

test("normalizes accents and punctuation in team names and flags same-day games for review", () => {
  const candidates = findPossibleGameDuplicates([
    game(1, { homeTeam: "Los Ángeles Lakers", awayTeam: "New York Knicks", date: "2026-11-01" }),
    game(2, { homeTeam: "Los Angeles Lakers", awayTeam: "New York Knicks", date: "2026-11-01" }),
  ]);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].daysApart, 0);
});

test("hides a reviewed pair but still flags a new unreviewed game against it", () => {
  const reviewedPair = findPossibleGameDuplicates([
    game(1, { date: "2026-11-01", adminVerified: true }),
    game(2, { date: "2026-11-02", adminVerified: true }),
  ]);
  assert.equal(reviewedPair.length, 0);

  const newCandidate = findPossibleGameDuplicates([
    game(1, { date: "2026-11-01", adminVerified: true }),
    game(2, { date: "2026-11-02", adminVerified: false }),
  ]);
  assert.equal(newCandidate.length, 1);
});
