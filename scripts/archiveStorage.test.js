import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { loadArchivedLines, selectHistoricalLine } from "./historicalLines.js";
import { summarizeReconciliation } from "./quoteMappings.js";

test("reviewed mappings resolve duplicate names and renamed UTC-boundary events against real local records", async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  const key = `fixture-${randomUUID()}`;
  try {
    await client.query("BEGIN");
    const name = `${key} Player`;
    const home = `${key} New Home`;
    const away = `${key} Away`;
    const players = (await client.query(`INSERT INTO players (name,team,sport,position)
      VALUES ($1,$2,'MLB','P'),($1,$2,'MLB','P') RETURNING id`, [name, home])).rows;
    const game = (await client.query(`INSERT INTO games (sport,date,home_team,away_team,start_time)
      VALUES ('MLB','2026-10-20',$1,$2,'2026-10-21T00:30:00Z') RETURNING id`, [home, away])).rows[0];
    await client.query(`INSERT INTO odds_archive
      (source,sport,event_id,home_team,away_team,commence_time,player_name,market,stat_type,line_number,over_price,bookmaker,captured_at)
      VALUES ('test-only','MLB',$1,$2,$3,'2026-10-21T00:30:00Z',$4,'batter_hits','hits',1.5,-110,'fixture-book','2026-10-20T23:00:00Z')`,
    [key, `${key} Old Home`, away, name]);
    const verified = { source: "test-only", sport: "MLB", eventId: key,
      evidence: "Synthetic transaction-local fixture, not historical evidence",
      verifiedBy: "test", verifiedAt: "2026-10-30T12:00:00Z" };
    const mappings = { version: 1,
      players: [{ ...verified, id: "p", localId: players[0].id, playerName: name, localName: name }],
      events: [{ ...verified, id: "g", localId: game.id,
        homeTeam: `${key} Old Home`, awayTeam: away, commenceTime: "2026-10-21T00:30:00Z",
        localHomeTeam: home, localAwayTeam: away, localDate: "2026-10-20", localStartTime: "2026-10-21T00:30:00Z" }] };
    // A one-day backtest selects logs by LOCAL gameDate October 20, even though
    // the provider's event starts on October 21 UTC.
    const lines = (await loadArchivedLines(client, "MLB", "2026-10-20", "2026-10-20", mappings))
      .filter((r) => r.eventId === key);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].reconciliation.player.before.reason, "ambiguous_exact");
    assert.equal(lines[0].reconciliation.event.before.reason, "unmatched");
    assert.equal(lines[0].playerId, players[0].id);
    assert.equal(lines[0].gameId, game.id);
    assert.equal(summarizeReconciliation(lines).gained, 1);
    assert.equal(selectHistoricalLine(lines, {
      sport: "MLB", name, playerId: players[0].id, gameId: game.id,
      gameDate: "2026-10-20", gameStart: "2026-10-21T00:30:00Z",
    }, "hits"), lines[0]);
    const nextDay = (await loadArchivedLines(client, "MLB", "2026-10-21", "2026-10-21", mappings))
      .filter((r) => r.eventId === key);
    assert.equal(nextDay.length, 0, "mapped previous-day games must not inflate next-day coverage");
    const raw = (await client.query("SELECT home_team, player_name FROM odds_archive WHERE event_id=$1", [key])).rows[0];
    assert.equal(raw.home_team, `${key} Old Home`);
    assert.equal(raw.player_name, name);
  } finally {
    await client.query("ROLLBACK");
    client.release();
    await pool.end();
  }
});

test("archive survives cache deletion, deduplicates replay, retains later observations, and enforces pregame capture", async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  const event = `test-only-${randomUUID()}`;
  try {
    await client.query("BEGIN");
    // Synthetic fixtures are transaction-local and ALWAYS rolled back, never historical evidence.
    const insert = `INSERT INTO odds_archive
      (source,sport,event_id,home_team,away_team,commence_time,player_name,market,stat_type,line_number,over_price,bookmaker,captured_at)
      VALUES ('test-only','NBA',$1,'Test Home','Test Away','2026-10-20T20:00:00Z',
        'Test Player','player_points','points',20,-110,'test-book',$2)
      ON CONFLICT DO NOTHING RETURNING id`;
    assert.equal((await client.query(insert, [event, "2026-10-20T18:00:00Z"])).rowCount, 1);
    assert.equal((await client.query(insert, [event, "2026-10-20T18:00:00Z"])).rowCount, 0);
    assert.equal((await client.query(insert, [event, "2026-10-20T19:00:00Z"])).rowCount, 1);
    await client.query(`INSERT INTO odds_cache (sport,event_id,home_team,away_team,fetched_at)
      VALUES ('NBA',$1,'Test Home','Test Away',NOW() - INTERVAL '13 hours')`, [event]);
    await client.query(`DELETE FROM odds_cache WHERE event_id=$1 AND fetched_at < NOW() - INTERVAL '12 hours'`, [event]);
    const archived = (await loadArchivedLines(client, "NBA", "2026-10-20", "2026-10-20"))
      .filter((r) => r.eventId === event);
    assert.equal(archived.length, 2);
    assert.equal(archived[0].bookmaker, "test-book");
    assert.equal(archived[0].gameId, null);
    await client.query("SAVEPOINT invalid_capture");
    await assert.rejects(client.query(insert, [event, "2026-10-20T20:00:00Z"]), /odds_archive_pregame/);
    await client.query("ROLLBACK TO SAVEPOINT invalid_capture");
  } finally {
    await client.query("ROLLBACK");
    client.release();
    await pool.end();
  }
});
