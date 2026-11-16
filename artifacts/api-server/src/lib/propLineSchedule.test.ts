import test from "node:test";
import assert from "node:assert/strict";
import { scheduledPlayerIdsForGames } from "./propLineSchedule";

test("only includes players whose team has a game on the selected slate", () => {
  const eligible = scheduledPlayerIdsForGames(
    [{ sport: "NBA", homeTeam: "BOS", awayTeam: "Los Angeles Lakers" }],
    [
      { id: 1, sport: "NBA", team: "Boston Celtics" },
      { id: 2, sport: "NBA", team: "LAL" },
      { id: 3, sport: "NBA", team: "Denver Nuggets" },
      { id: 4, sport: "WNBA", team: "Boston Celtics" },
    ],
  );
  assert.deepEqual(new Set(eligible), new Set([1, 2]));
});

test("does not return duplicate players for doubleheaders or repeated roster rows", () => {
  const eligible = scheduledPlayerIdsForGames(
    [
      { sport: "NBA", homeTeam: "Boston Celtics", awayTeam: "New York Knicks" },
      { sport: "NBA", homeTeam: "Boston Celtics", awayTeam: "Brooklyn Nets" },
    ],
    [
      { id: 1, sport: "NBA", team: "BOS" },
      { id: 1, sport: "NBA", team: "Boston Celtics" },
    ],
  );
  assert.deepEqual(eligible, [1]);
});
