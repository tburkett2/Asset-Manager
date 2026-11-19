import test from "node:test";
import assert from "node:assert/strict";
import { calculateTeamRatings, estimatedPossessions, type TeamRatingGame, type TeamRatingLog } from "./teamRatings";

const season = {
  year: 2026,
  label: "2026–2027",
  start: "2026-10-20",
  end: "2027-07-01",
  today: "2026-12-31",
};

test("estimated possessions use field goals, free throws, offensive rebounds, and turnovers", () => {
  assert.equal(estimatedPossessions({
    fieldGoalAttempts: 80,
    freeThrowAttempts: 20,
    offensiveRebounds: 10,
    turnovers: 12,
  }), 90.8);
});

test("team ratings use complete verified regular-season box scores and rank both sides of the ball", () => {
  const pairings = [
    ["Atlanta Hawks", "Boston Celtics", 120, 90],
    ["Atlanta Hawks", "Chicago Bulls", 120, 90],
    ["Atlanta Hawks", "Cleveland Cavaliers", 120, 90],
    ["Boston Celtics", "Chicago Bulls", 110, 100],
    ["Boston Celtics", "Cleveland Cavaliers", 110, 100],
    ["Chicago Bulls", "Cleveland Cavaliers", 110, 100],
  ] as const;
  const games: TeamRatingGame[] = [];
  const logs: TeamRatingLog[] = [];

  for (const [index, [homeTeam, awayTeam, homeScore, awayScore]] of pairings.entries()) {
    const id = index + 1;
    games.push({
      id, sport: "NBA", season: 2026, phase: "regular", date: "2026-11-01", status: "final",
      homeTeam, awayTeam, homeScore, awayScore,
    });
    for (const [side, score] of [["home", homeScore], ["away", awayScore]] as const) {
      for (let player = 0; player < 5; player++) {
        logs.push({
          gameId: id,
          homeAway: side,
          points: player === 0 ? score - 4 : 1,
          fieldGoalAttempts: 20,
          freeThrowAttempts: 2,
          offensiveRebounds: 1,
          turnovers: 1,
        });
      }
    }
  }
  // A complete-looking exhibition must not affect regular-season ratings.
  games.push({
    id: 99, sport: "NBA", season: null, phase: "unknown", date: "2026-11-02", status: "final",
    homeTeam: "Atlanta Hawks", awayTeam: "Boston Celtics", homeScore: 200, awayScore: 50,
  });
  for (const [side, score] of [["home", 200], ["away", 50]] as const) {
    for (let player = 0; player < 5; player++) {
      logs.push({
        gameId: 99,
        homeAway: side,
        points: player === 0 ? score - 4 : 1,
        fieldGoalAttempts: 20,
        freeThrowAttempts: 2,
        offensiveRebounds: 1,
        turnovers: 1,
      });
    }
  }

  const ratings = calculateTeamRatings("NBA", season, games, logs);
  const atlanta = ratings.find((team) => team.team === "Atlanta Hawks")!;
  const cleveland = ratings.find((team) => team.team === "Cleveland Cavaliers")!;

  assert.equal(ratings.length, 30);
  assert.equal(atlanta.gamesPlayed, 3);
  assert.equal(atlanta.offensiveRank, 1);
  assert.equal(atlanta.defensiveRank, 1);
  assert.equal(atlanta.grade, "A+");
  assert.equal(cleveland.offensiveRank, 4);
  assert.equal(cleveland.defensiveRank, 4);
  assert.equal(cleveland.grade, "F");
  assert.equal(ratings.find((team) => team.team === "Denver Nuggets")?.grade, null);
  assert.equal(atlanta.offensiveRating, 120 / 104.4 * 100);
});

test("incomplete box scores are excluded instead of understating possessions", () => {
  const game: TeamRatingGame = {
    id: 1, sport: "NBA", season: 2026, phase: "regular", date: "2026-11-01", status: "final",
    homeTeam: "Atlanta Hawks", awayTeam: "Boston Celtics", homeScore: 50, awayScore: 50,
  };
  const logs: TeamRatingLog[] = ["home", "away"].flatMap((homeAway) =>
    Array.from({ length: 5 }, (_, index) => ({
      gameId: 1,
      homeAway,
      points: 10,
      fieldGoalAttempts: 20,
      freeThrowAttempts: 2,
      offensiveRebounds: 1,
      turnovers: homeAway === "home" && index === 0 ? null : 1,
    }))
  );
  const ratings = calculateTeamRatings("NBA", season, [game, game, game], logs);

  assert.equal(ratings.find((team) => team.team === "Atlanta Hawks")?.gamesPlayed, 0);
  assert.equal(ratings.find((team) => team.team === "Boston Celtics")?.offensiveRating, null);
});
