import test from "node:test";
import assert from "node:assert/strict";
import { parseCsvRows } from "./parseCsvRows";

test("parses quoted commas, escaped quotes, newlines and CRLF", () => {
  assert.deepEqual(
    parseCsvRows('\uFEFFplayer_name,team,pts\r\n"Jordan, Jr.","New York, NY",9\r\n"A ""Ace"" Player",Away,12'),
    [
      ["player_name", "team", "pts"],
      ["Jordan, Jr.", "New York, NY", "9"],
      ['A "Ace" Player', "Away", "12"],
    ],
  );
});

test("keeps line breaks inside quoted fields in one logical row", () => {
  assert.deepEqual(
    parseCsvRows('player_name,team,pts\n"Player\nName",Home,8'),
    [["player_name", "team", "pts"], ["Player\nName", "Home", "8"]],
  );
});

test("rejects unclosed or malformed quoted values before rows can be imported", () => {
  assert.throws(() => parseCsvRows('player_name,pts\n"Player,9'), /closed/);
  assert.throws(() => parseCsvRows('player_name,pts\nPlayer" Jr.,9'), /Unexpected quote/);
});

test("accepts ordinary unquoted CSV and blank lines", () => {
  assert.deepEqual(
    parseCsvRows("player_name,pts\nPlayer One,9\n\nPlayer Two,10\n"),
    [["player_name", "pts"], ["Player One", "9"], [""], ["Player Two", "10"]],
  );
});
