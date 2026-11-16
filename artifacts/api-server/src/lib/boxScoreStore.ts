import { db, gamesTable, playerGameLogsTable } from "@workspace/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { mergeImportedStats, validateBasketballRows, wholeNumber } from "./boxScoreQuality";

export async function ensureBoxScoreImportSchema() {
  await db.execute(sql`ALTER TABLE player_game_logs ADD COLUMN IF NOT EXISTS import_baseline jsonb`);
}
export async function saveImportedBoxScores(rows: any[], rejectedGames = new Map<number, string>(), database = db) {
  if (!rows.length) return { synced: 0, rejected: rejectedGames.size, message: "No complete matched box scores were available. Existing records were not changed. " +
    [...rejectedGames].map(([id, reason]) => `${id}: ${reason}`).join("; ") };
  const games = await database.select().from(gamesTable).where(inArray(gamesTable.id, [...new Set(rows.map(r => r.gameId as number))]));
  let synced = 0, protectedCount = 0;
  const sources = new Set<string>();
  const checkedAt = new Date().toISOString();
  for (const game of games) {
    if (rejectedGames.has(game.id)) continue;
    const logs = rows.filter(r => r.gameId === game.id)
      .map(row => ({ ...row, points: wholeNumber(row.points) }));
    try {
      if (game.status !== "final") throw new Error("Game is not final");
      if (new Set(logs.map(r => r.playerId)).size !== logs.length) throw new Error("Duplicate player mapping");
      if (!logs.some(r => r.homeAway === "home") || !logs.some(r => r.homeAway === "away")) throw new Error("Missing one team's box score");
      if (["NBA", "WNBA"].includes(game.sport)) validateBasketballRows(logs, game.homeScore, game.awayScore);
      const source = logs[0]?._source ?? (game.sport === "MLB" ? "MLB Stats API"
        : game.externalId?.startsWith("nba-00") ? "NBA official CDN"
        : game.externalId?.startsWith("wnba-stats-") ? "WNBA official stats" : "ESPN");
      let protectedInGame = 0;
      await database.transaction(async tx => {
        // Serialize repeat imports. Row locks also prevent overwriting concurrent manual edits.
        await tx.execute(sql`select pg_advisory_xact_lock(91042, ${game.id})`);
        for (const row of logs) {
          const [existing] = await tx.select().from(playerGameLogsTable).where(and(
            eq(playerGameLogsTable.gameId, game.id), eq(playerGameLogsTable.playerId, row.playerId))).for("update");
          const stats = mergeImportedStats(existing, row, source, checkedAt);
          protectedInGame += stats.importBaseline.protectedFields.length;
          if (existing) {
            await tx.update(playerGameLogsTable).set(stats).where(eq(playerGameLogsTable.id, existing.id));
          } else {
            // A concurrent manual insert wins. Never replace it.
            await tx.insert(playerGameLogsTable).values({
              playerId: row.playerId, gameId: game.id, gameDate: game.date,
              opponent: row.opponent, homeAway: row.homeAway, ...stats,
            }).onConflictDoNothing({ target: [playerGameLogsTable.playerId, playerGameLogsTable.gameId] });
          }
        }
      });
      synced += logs.length;
      protectedCount += protectedInGame;
      sources.add(source);
    } catch (error) {
      rejectedGames.set(game.id, error instanceof Error ? error.message : "Could not save box score");
    }
  }
  return {
    synced, rejected: rejectedGames.size,
    message: `Checked ${checkedAt}. Sources: ${[...sources].join(", ") || "none saved"}. ${protectedCount} existing/manual fields protected. ` +
      (rejectedGames.size ? `Incomplete/rejected games: ${[...rejectedGames].map(([id, reason]) => `${id}: ${reason}`).join("; ")}` : "Imported games passed completeness checks."),
  };
}
