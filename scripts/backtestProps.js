import pg from "pg";
import { readFile, writeFile } from "node:fs/promises";
import { buildContext, predictProp, statKeyForType, MODEL_VERSION } from "@workspace/prop-engine";
import { loadHistory } from "@workspace/prop-engine/repository";
import { loadArchivedLines, validQuote, selectHistoricalLine, settleLine } from "./historicalLines.js";
import { summarizeReconciliation } from "./quoteMappings.js";

const option = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const sport = option("sport", "WNBA");
const days = Number(option("days", "30"));
const end = option("end", new Date().toISOString().slice(0, 10));
const stats = option("stats", ["NBA", "WNBA"].includes(sport) ? "points,rebounds,assists" : sport === "MLB" ? "hits,strikeouts" : "passing_yards,rushing_yards,receiving_yards").split(",");
const linesFile = option("lines");
const bookmaker = option("bookmaker");
const mappingsFile = option("mappings");
const reconciliationFile = option("reconciliation-report");
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  if (!Number.isInteger(days) || days < 1 || days > 365 || !/^\d{4}-\d{2}-\d{2}$/.test(end) || !Number.isFinite(Date.parse(end))) throw new Error("Use valid --end YYYY-MM-DD and --days 1..365");
  const start = new Date(Date.parse(end) - (days - 1) * 86400000).toISOString().slice(0, 10);
  const logs = await loadHistory(pool, sport, end, days + 180);
  if (linesFile && (mappingsFile || reconciliationFile)) throw new Error("--mappings and --reconciliation-report apply only to the permanent archive, not --lines");
  const mappings = mappingsFile ? JSON.parse(await readFile(mappingsFile, "utf8")) : undefined;
  const lines = linesFile ? JSON.parse(await readFile(linesFile, "utf8")) :
    await loadArchivedLines(pool, sport, start, end, mappings);
  if (!Array.isArray(lines)) throw new Error("Historical lines file must be a JSON array");
  if (linesFile && lines.some((l) => !l || !validQuote(l) || !Number.isInteger(l.playerId) || !Number.isInteger(l.gameId))) {
    throw new Error("Historical lines require authentic source/event/player/market/bookmaker identity, prices, local playerId/gameId, and pre-game capturedAt/commenceTime timestamps. See prop-engine README.");
  }
  const inScope = lines.filter((l) => l.sport === sport && (!bookmaker || l.bookmaker === bookmaker));
  console.log(`Quote source: ${linesFile ?? "permanent odds_archive"}; bookmaker: ${bookmaker ?? "all (latest quote; bookmaker name breaks ties)"}`);
  console.log(`Quotes: ${inScope.length}; invalid/non-pregame: ${inScope.filter((l) => !validQuote(l)).length}; unmatched/ambiguous: ${inScope.filter((l) => !l.playerId || !l.gameId).length}`);
  if (!linesFile) {
    const coverage = summarizeReconciliation(inScope);
    console.log(`Quote identity coverage (snapshots, not graded outcomes): before ${coverage.before}/${coverage.total}; after ${coverage.after}/${coverage.total}; gained ${coverage.gained}; lost ${coverage.lost}`);
    console.table(coverage.reasons);
    if (reconciliationFile) await writeFile(reconciliationFile, JSON.stringify({
      coverage, mappings: mappings ?? { version: 1, players: [], events: [] }, quotes: inScope,
    }, null, 2));
  }
  const summaries = [];
  for (const stat of stats) {
    const key = statKeyForType(stat);
    let n = 0, error = 0, baselineError = 0, noLine = 0, skipped = 0, unavailableSide = 0;
    const outcomes = { wins: 0, losses: 0, pushes: 0 };
    for (const actual of logs.filter((l) => l.gameDate >= start && Number.isFinite(l[key]))) {
      const prior = logs.filter((l) => l.playerId === actual.playerId && l.gameDate < actual.gameDate);
      if (prior.filter((l) => Number.isFinite(l[key])).length < 5) { skipped++; continue; }
      // Use historical membership from the log, not the player's current team.
      const game = { date: actual.gameDate, homeTeam: actual.homeAway === "home" ? actual.team : actual.opponent,
        awayTeam: actual.homeAway === "away" ? actual.team : actual.opponent };
      const context = buildContext({ player: actual, game, logs: prior, leagueLogs: logs }, key);
      const historical = selectHistoricalLine(inScope, actual, stat, bookmaker);
      const prediction = predictProp(prior, key, historical?.line ?? 0, context);
      if (prediction.mean === null) { skipped++; continue; }
      n++;
      error += Math.abs(prediction.mean - actual[key]);
      const baseline = prior.filter((l) => Number.isFinite(l[key])).slice(0, 20);
      baselineError += Math.abs(baseline.reduce((s, l) => s + l[key], 0) / baseline.length - actual[key]);
      if (!historical) { noLine++; continue; }
      const pickOver = prediction.simulation.conditionalOverProbability >= 50;
      if (!Number.isFinite(pickOver ? historical.overPrice : historical.underPrice)) { unavailableSide++; continue; }
      outcomes[settleLine(actual[key], historical.line, pickOver)]++;
    }
    const { wins, losses, pushes } = outcomes;
    summaries.push({ stat, games: n, MAE: n ? (error / n).toFixed(2) : "N/A",
      baselineMAE: n ? (baselineError / n).toFixed(2) : "N/A",
      wins, losses, pushes, winRate: wins + losses ? `${(100 * wins / (wins + losses)).toFixed(1)}%` : "N/A",
      lineCoverage: n ? `${(100 * (n - noLine) / n).toFixed(1)}%` : "N/A",
      graded: wins + losses + pushes, missingLines: noLine, unavailableSide, insufficientHistory: skipped });
  }
  console.log(`\n${MODEL_VERSION} | ${sport} | ${start} through ${end} | 10,000 simulations per projection`);
  console.table(summaries);
  console.log("Walk-forward: only earlier dates enter each projection. Pushes excluded from win rate.");
  console.log("Missing historical sportsbook lines produce N/A, never synthetic win rates. Current prop_lines are not historical odds.");
  console.log("Pace/defense use qualifying prior basketball box scores; unavailable factors stay neutral. Results are not calibrated guarantees.");
}
try { await main(); } catch (error) {
  console.error(`Backtest failed: ${error instanceof Error ? error.message : "Unknown error"}`);
  process.exitCode = 1;
} finally { await pool.end(); }
