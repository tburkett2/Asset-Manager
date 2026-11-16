import { db, gamesTable, playersTable, mergedGameAliasesTable } from "@workspace/db";
import { and, eq, sql } from "drizzle-orm";
import { mergeFeedFields, type FeedBaseline, type parseFeedGame, type parseFeedPlayer } from "./leagueFeedParsing";

// Separate provenance: legacy and manual rows have no baseline and are never adopted.
export async function ensureLeagueFeedSchema(database = db) {
  await database.execute(sql`CREATE TABLE IF NOT EXISTS league_feed_baselines (
    external_id text PRIMARY KEY, entity text NOT NULL, row_id integer NOT NULL, baseline jsonb NOT NULL
  )`);
}

export async function saveLeagueFeedRows(
  games: NonNullable<ReturnType<typeof parseFeedGame>>[],
  players: NonNullable<ReturnType<typeof parseFeedPlayer>>[],
  database = db,
) {
  await ensureLeagueFeedSchema(database);
  let synced = 0, protectedRows = 0, conflicts = 0;
  await database.transaction(async tx => {
    // Shared across imports; row locks also serialize against ordinary admin updates.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(91043)`);
    for (const [entity, rows] of [["game", games], ["player", players]] as const) {
      const table = entity === "game" ? gamesTable : playersTable;
      const unique = [...new Map(rows.map(row => [row.externalId, row])).values()];
      for (const incoming of unique) {
        let [existing] = await tx.select().from(table).where(eq(table.externalId, incoming.externalId)).for("update");
        if (!existing && entity === "game") {
          const [alias] = await tx.select().from(mergedGameAliasesTable)
            .where(eq(mergedGameAliasesTable.externalId, incoming.externalId));
          if (alias) {
            [existing] = await tx.select().from(gamesTable)
              .where(eq(gamesTable.id, alias.gameId)).for("update");
          }
        }
        const { externalId, sport, ...values } = incoming;
        if (existing) {
          const result = await tx.execute(sql`SELECT baseline FROM league_feed_baselines
            WHERE external_id = ${externalId} AND entity = ${entity} AND row_id = ${existing.id}`);
          const baseline = result.rows[0]?.baseline as FeedBaseline | undefined;
          if (!baseline || existing.sport !== sport) { protectedRows++; continue; }
          const verifiedScheduleFields = entity === "game" &&
            (existing as typeof gamesTable.$inferSelect).adminVerified
            ? ["date", "startTime", "homeTeam", "awayTeam"]
            : [];
          const merged = mergeFeedFields(existing, values, baseline, verifiedScheduleFields);
          if (Object.keys(merged.patch).length) await tx.update(table).set(merged.patch).where(eq(table.id, existing.id));
          await tx.execute(sql`UPDATE league_feed_baselines SET baseline = ${JSON.stringify(merged.baseline)}::jsonb WHERE external_id = ${externalId}`);
          if (merged.baseline.protectedFields.length) protectedRows++;
          synced++;
        } else {
          if (entity === "player") {
            const row = incoming as typeof players[number];
            // A matching name is not proof of provider identity. Do not claim or duplicate manual records.
            const [match] = await tx.select({ id: playersTable.id }).from(playersTable)
              .where(and(eq(playersTable.sport, sport), eq(playersTable.name, row.name)));
            if (match) { conflicts++; continue; }
          }
          const inserted = entity === "game"
            ? await tx.insert(gamesTable).values(incoming as typeof games[number]).onConflictDoNothing().returning({ id: gamesTable.id })
            : await tx.insert(playersTable).values(incoming as typeof players[number]).onConflictDoNothing().returning({ id: playersTable.id });
          // This also protects manual schedules and the existing same-day matchup constraint.
          if (!inserted.length) { conflicts++; continue; }
          const baseline: FeedBaseline = { values, protectedFields: [] };
          await tx.execute(sql`INSERT INTO league_feed_baselines (external_id, entity, row_id, baseline)
            VALUES (${externalId}, ${entity}, ${inserted[0].id}, ${JSON.stringify(baseline)}::jsonb)
            ON CONFLICT (external_id) DO UPDATE SET row_id = excluded.row_id, baseline = excluded.baseline`);
          synced++;
        }
      }
    }
  });
  return { synced, protectedRows, conflicts };
}
