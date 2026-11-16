import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { db, pool as applicationPool, gamesTable, playersTable, mergedGameAliasesTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { parseFeedGame, parseFeedPlayer } from "./leagueFeedParsing";
import { saveLeagueFeedRows } from "./leagueFeedStore";

test("isolated PostgreSQL imports are repeatable and preserve manual data and provider identities", { timeout: 30000 }, async () => {
  const schema = `league_feed_test_${randomUUID().replaceAll("-", "")}`;
  const connection = new URL(process.env.DATABASE_URL!);
  connection.searchParams.delete("options");
  const pool = new (applicationPool.constructor as any)({
    connectionString: connection.href, max: 1, options: `-c search_path=${schema},pg_catalog`,
  });
  try {
    await pool.query(`CREATE SCHEMA "${schema}"`);
    const current = await pool.query("SELECT current_schema() AS name");
    assert.equal(current.rows[0].name, schema, "must never write to public tables");
    // Copy only structure, never application records.
    await pool.query(`CREATE TABLE "${schema}".games (LIKE public.games INCLUDING ALL);
      CREATE TABLE "${schema}".players (LIKE public.players INCLUDING ALL);
      CREATE TABLE "${schema}".merged_game_aliases (
        external_id text PRIMARY KEY,
        game_id integer NOT NULL REFERENCES "${schema}".games(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE SEQUENCE "${schema}".game_ids;
      CREATE SEQUENCE "${schema}".player_ids;
      ALTER TABLE "${schema}".games ALTER COLUMN id SET DEFAULT nextval('"${schema}".game_ids');
      ALTER TABLE "${schema}".players ALTER COLUMN id SET DEFAULT nextval('"${schema}".player_ids');`);
    const isolated = drizzle(pool) as unknown as typeof db;
    const game = parseFeedGame("NCAAM", { id: "1", season: { year: 2027, type: 2 } }, {
      id: "1", date: "2026-11-15T20:00:00Z", competitors: [
        { homeAway: "home", team: { displayName: "Home" }, score: "0" },
        { homeAway: "away", team: { displayName: "Away" }, score: "0" },
      ], status: { type: { name: "STATUS_SCHEDULED" } },
    })!;
    const player = parseFeedPlayer("NCAAM", { id: "1", displayName: "Imported", jersey: "1" }, "Home")!;
    assert.equal((await saveLeagueFeedRows([game], [player], isolated)).synced, 2);
    await saveLeagueFeedRows([game], [player], isolated);
    assert.equal((await isolated.select().from(gamesTable)).length, 1);
    assert.equal((await isolated.select().from(playersTable)).length, 1);
    const final = { ...game, status: "final", isCompleted: true, homeScore: 80, awayScore: 70 };
    await saveLeagueFeedRows([final], [{ ...player, team: "Transfer" }], isolated);
    assert.equal((await isolated.select().from(gamesTable))[0].homeScore, 80);
    assert.equal((await isolated.select().from(playersTable))[0].team, "Transfer");
    await isolated.update(gamesTable).set({ homeScore: null, venue: "Manual venue" });
    await isolated.update(playersTable).set({ team: "Manual", jerseyNumber: null });
    await saveLeagueFeedRows([{ ...final, homeScore: 81, venue: "Provider venue" }], [{ ...player, team: "New", jerseyNumber: "5" }], isolated);
    const [savedGame] = await isolated.select().from(gamesTable);
    const [savedPlayer] = await isolated.select().from(playersTable);
    assert.equal(savedGame.homeScore, null);
    assert.equal(savedGame.venue, "Manual venue");
    assert.equal(savedPlayer.team, "Manual");
    assert.equal(savedPlayer.jerseyNumber, null);

    // A distinct provider ID on the same matchup is a reported conflict, not a takeover.
    assert.equal((await saveLeagueFeedRows([{ ...game, externalId: "espn:ncaam:game:other" }], [], isolated)).conflicts, 1);
    await isolated.insert(playersTable).values({ name: "Legacy", team: "Manual team", sport: "NCAAM", position: "G" });
    const legacy = parseFeedPlayer("NCAAM", { id: "2", displayName: "Legacy" }, "Provider team")!;
    assert.equal((await saveLeagueFeedRows([], [legacy], isolated)).conflicts, 1);
    const [manual] = await isolated.select().from(playersTable).where(eq(playersTable.name, "Legacy"));
    assert.equal(manual.externalId, null);
    assert.equal(manual.team, "Manual team");

    const [beforeVerification] = await isolated.select().from(gamesTable);
    await isolated.update(gamesTable).set({ adminVerified: true }).where(eq(gamesTable.id, beforeVerification.id));
    const revisedSchedule = {
      ...final,
      date: "2026-11-16",
      startTime: new Date("2026-11-16T20:00:00Z"),
      homeTeam: "Corrected Home",
      awayTeam: "Corrected Away",
      homeScore: 82,
      awayScore: 71,
    };
    await saveLeagueFeedRows([revisedSchedule], [], isolated);
    const [verifiedGame] = await isolated.select().from(gamesTable);
    assert.equal(verifiedGame.date, game.date);
    assert.equal(verifiedGame.homeTeam, game.homeTeam);
    assert.equal(verifiedGame.awayTeam, game.awayTeam);
    assert.equal(verifiedGame.startTime?.toISOString(), game.startTime?.toISOString());
    assert.equal(verifiedGame.homeScore, null, "an earlier manual score correction stays protected");
    assert.equal(verifiedGame.awayScore, 71, "live scores continue to refresh for verified games");

    await isolated.update(gamesTable).set({ adminVerified: false }).where(eq(gamesTable.id, verifiedGame.id));
    await saveLeagueFeedRows([revisedSchedule], [], isolated);
    const [unlockedGame] = await isolated.select().from(gamesTable);
    assert.equal(unlockedGame.date, revisedSchedule.date);
    assert.equal(unlockedGame.homeTeam, revisedSchedule.homeTeam);
    assert.equal(unlockedGame.awayTeam, revisedSchedule.awayTeam);

    await isolated.update(gamesTable).set({ adminVerified: true }).where(eq(gamesTable.id, unlockedGame.id));
    const aliasGame = {
      ...revisedSchedule,
      externalId: "espn:ncaam:game:merged-alias",
      date: "2026-11-17",
      homeTeam: "Provider Home",
      awayTeam: "Provider Away",
      homeScore: 83,
    };
    await isolated.insert(mergedGameAliasesTable).values({ externalId: aliasGame.externalId, gameId: unlockedGame.id });
    const { externalId: _aliasId, sport: _sport, ...aliasBaseline } = aliasGame;
    await isolated.execute(sql`INSERT INTO league_feed_baselines (external_id, entity, row_id, baseline)
      VALUES (${aliasGame.externalId}, 'game', ${unlockedGame.id}, ${JSON.stringify({ values: aliasBaseline, protectedFields: [] })}::jsonb)`);
    await saveLeagueFeedRows([aliasGame], [], isolated);
    const mergedProviderGames = await isolated.select().from(gamesTable).where(eq(gamesTable.sport, game.sport));
    assert.equal(mergedProviderGames.length, 1, "an alternate provider ID must update the keeper instead of recreating its duplicate");
    assert.equal(mergedProviderGames[0]!.id, unlockedGame.id);
    assert.equal(mergedProviderGames[0]!.date, unlockedGame.date, "the keeper's approved schedule identity stays protected");
    assert.equal(mergedProviderGames[0]!.homeTeam, unlockedGame.homeTeam);

    // A provider-namespaced legacy record without provenance is also left alone.
    await pool.query("DELETE FROM league_feed_baselines");
    assert.equal((await saveLeagueFeedRows([game], [player], isolated)).protectedRows, 2);
    assert.equal((await isolated.select().from(gamesTable))[0].homeScore, null);
  } finally {
    await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await pool.end();
    await applicationPool.end();
  }
});
