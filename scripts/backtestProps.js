import pg from "pg";
import { readFile } from "node:fs/promises";
import { buildContext, predictProp, statKeyForType, MODEL_VERSION } from "@workspace/prop-engine";
import { loadHistory } from "@workspace/prop-engine/repository";

const option = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const sport = option("sport", "WNBA");
const days = Number(option("days", "30"));
const end = option("end", new Date().toISOString().slice(0, 10));
const stats = option("stats", ["NBA", "WNBA"].includes(sport) ? "points,rebounds,assists" : sport === "MLB" ? "hits,strikeouts" : "passing_yards,rushing_yards,receiving_yards").split(",");
const linesFile = option("lines");
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  if (!Number.isInteger(days) || days < 1 || days > 365 || !/^\d{4}-\d{2}-\d{2}$/.test(end) || !Number.isFinite(Date.parse(end))) throw new Error("Use valid --end YYYY-MM-DD and --days 1..365");
  const start = new Date(Date.parse(end) - (days - 1) * 86400000).toISOString().slice(0, 10);
  const logs = await loadHistory(pool, sport, end, days + 180);
  const { rows: cached } = await pool.query(`
    SELECT o.*, p.id AS player_id, g.id AS game_id,
      to_char(g.date, 'YYYY-MM-DD') AS game_date
    FROM odds_cache o JOIN players p ON p.name = o.player_name AND p.sport = o.sport
    JOIN games g ON g.sport = o.sport AND
      (g.external_id = o.event_id OR
       (g.home_team = o.home_team AND g.away_team = o.away_team AND g.date = o.commence_time::date))
    WHERE o.sport = $1 AND g.date BETWEEN $2::date AND $3::date
      AND o.fetched_at < COALESCE(g.start_time, g.date::timestamp)
    ORDER BY o.fetched_at DESC`, [sport, start, end]);
  const lines = linesFile ? JSON.parse(await readFile(linesFile, "utf8")) : cached.map((r) => ({
    playerId: r.player_id, gameId: r.game_id, statType: r.stat_type,
    line: r.line_number, capturedAt: r.fetched_at, gameDate: r.game_date,
  }));
  if (!Array.isArray(lines)) throw new Error("Historical lines file must be a JSON array");
  const summaries = [];
  for (const stat of stats) {
    const key = statKeyForType(stat);
    let n = 0, error = 0, baselineError = 0, wins = 0, losses = 0, pushes = 0, noLine = 0, skipped = 0;
    for (const actual of logs.filter((l) => l.gameDate >= start && Number.isFinite(l[key]))) {
      const prior = logs.filter((l) => l.playerId === actual.playerId && l.gameDate < actual.gameDate);
      if (prior.filter((l) => Number.isFinite(l[key])).length < 5) { skipped++; continue; }
      // Use historical membership from the log, not the player's current team.
      const game = { date: actual.gameDate, homeTeam: actual.homeAway === "home" ? actual.team : actual.opponent,
        awayTeam: actual.homeAway === "away" ? actual.team : actual.opponent };
      const context = buildContext({ player: actual, game, logs: prior, leagueLogs: logs }, key);
      const historical = lines.filter((l) => l.playerId === actual.playerId && l.gameId === actual.gameId &&
        statKeyForType(l.statType) === key && Number.isFinite(l.line) &&
        Date.parse(l.capturedAt) < new Date(actual.gameStart ?? actual.gameDate).getTime())
        .sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt))[0];
      const prediction = predictProp(prior, key, historical?.line ?? 0, context);
      if (prediction.mean === null) { skipped++; continue; }
      n++;
      error += Math.abs(prediction.mean - actual[key]);
      const baseline = prior.filter((l) => Number.isFinite(l[key])).slice(0, 20);
      baselineError += Math.abs(baseline.reduce((s, l) => s + l[key], 0) / baseline.length - actual[key]);
      if (!historical) { noLine++; continue; }
      if (actual[key] === historical.line) { pushes++; continue; }
      const pickOver = prediction.simulation.conditionalOverProbability >= 50;
      if (pickOver === (actual[key] > historical.line)) wins++; else losses++;
    }
    summaries.push({ stat, games: n, MAE: n ? (error / n).toFixed(2) : "N/A",
      baselineMAE: n ? (baselineError / n).toFixed(2) : "N/A",
      wins, losses, pushes, winRate: wins + losses ? `${(100 * wins / (wins + losses)).toFixed(1)}%` : "N/A",
      missingLines: noLine, insufficientHistory: skipped });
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
