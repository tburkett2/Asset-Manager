import test from "node:test";
import assert from "node:assert/strict";
import { readBoxscoreSpreadsheet, spreadsheetRowsToCsv } from "./boxscoreSpreadsheet";

test("converts a valid sheet with supported header variants to import CSV", () => {
  const result = spreadsheetRowsToCsv([
    ["Player Name", "Team", "PTS", "3PA", "O Reb"],
    ["Jordan, Jr.", "New York, NY", 9.8, 4, 2],
  ]);
  assert.equal(result.rowCount, 1);
  assert.equal(
    result.csvData,
    'Player Name,Team,PTS,3PA,O Reb\n"Jordan, Jr.","New York, NY",9.8,4,2',
  );
});

test("ignores trailing blank rows and preserves quotes in values", () => {
  const result = spreadsheetRowsToCsv([
    ["player_name", "team", "points"],
    ['A "Ace" Player', "Home", 12],
    ["", "", ""],
  ]);
  assert.equal(result.rowCount, 1);
  assert.equal(result.csvData, 'player_name,team,points\n"A ""Ace"" Player",Home,12');
});

test("rejects missing headers, player names, stats, or player data", () => {
  assert.throws(() => spreadsheetRowsToCsv([]), /header row/);
  assert.throws(() => spreadsheetRowsToCsv([["team", "pts"], ["Home", 9]]), /player_name/);
  assert.throws(() => spreadsheetRowsToCsv([["player_name", "team"], ["Player", "Home"]]), /stat columns/);
  assert.throws(() => spreadsheetRowsToCsv([["player_name", "pts"], ["", ""]]), /no player rows/);
  assert.throws(
    () => spreadsheetRowsToCsv([["player_name", "pts"], ["Player", "=SUM(A1:A2)"]]),
    /contains formulas/,
  );
  assert.throws(
    () => spreadsheetRowsToCsv([["player_name", "pts"], ["Player", "x".repeat(41 * 1024)]]),
    /too large to import/,
  );
});

test("reads a real ODS workbook through the upload parser", async () => {
  const ods = Buffer.from(
    "UEsDBAoAAAAAAHsrfF2FbDmKLgAAAC4AAAAIABwAbWltZXR5cGVVVAkAA1pmCmtaZgprdXgLAAEE6AMAAAToAwAAYXBwbGljYXRpb24vdm5kLm9hc2lzLm9wZW5kb2N1bWVudC5zcHJlYWRzaGVldFBLAwQUAAAACAB7K3xd9OJxdRABAAD9AwAACwAcAGNvbnRlbnQueG1sVVQJAANaZgprWmYKa3V4CwABBOgDAAAE6AMAAK1TTU/DMAy971dUuZcCJxa1nbQD4shhnFGWulApjaPYhfbfk7bbaBFMY+olH7bfe/GTk27a2kQf4KlCm4m7m1sRgdVYVPYtEy+7x/hBbPJVimVZaZAF6qYGy7FGy2GPAtqSHLOZaLyVqKgiaVUNJFlLdGCPKDmtloPWGGG1NxfDh+IZGlq+GBxqR+zhFZPW70V+7HOPRXe6kPOgCnoH4Dwd1Yc1Gs+9XCa22JJGD2JWEnv8nAc0GHPSVqaBmDsX8MQ+WN6j+xe63BnVgX/tydPkEAuHH0zXcTOoenFSx3SWMzlry9U+7YA4eh7MWrylJ1zA/NKgYjHLZGL9LbL+p2vTSLj9NqPJbIqTP/5uvvoCUEsBAh4DCgAAAAAAeyt8XYVsOYouAAAALgAAAAgAGAAAAAAAAAAAAKSBAAAAAG1pbWV0eXBlVVQFAANaZgprdXgLAAEE6AMAAAToAwAAUEsBAh4DFAAAAAgAeyt8XfTicXUQAQAA/QMAAAsAGAAAAAAAAQAAAKSBcAAAAGNvbnRlbnQueG1sVVQFAANaZgprdXgLAAEE6AMAAAToAwAAUEsFBgAAAAACAAIAnwAAAMUBAAAAAA==",
    "base64",
  );
  const result = await readBoxscoreSpreadsheet(new File([ods], "boxscore.ods"));
  assert.equal(result.worksheetName, "Boxscore");
  assert.equal(result.rowCount, 1);
  assert.equal(result.csvData, "player_name,team,pts\nTest Player,Home,9");
});

test("reads CSV files and retains the existing player/stat headers", async () => {
  const csv = new File(["player_name,team,pts\nTest Player,Home,9"], "boxscore.csv", { type: "text/csv" });
  const result = await readBoxscoreSpreadsheet(csv);
  assert.equal(result.rowCount, 1);
  assert.equal(result.csvData, "player_name,team,pts\nTest Player,Home,9");
});

test("rejects unsupported and unreadable files before import", async () => {
  await assert.rejects(
    readBoxscoreSpreadsheet(new File(["not a workbook"], "boxscore.xlsx")),
    /xlsx files are not supported/,
  );
  await assert.rejects(
    readBoxscoreSpreadsheet(new File([new Uint8Array([1, 2, 3])], "broken.xls")),
    /Could not read this \.XLS file/,
  );
});
