import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { loadArchivedLines } from "./historicalLines.js";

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
