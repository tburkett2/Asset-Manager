import { db, gamesTable, playerGameLogsTable } from "@workspace/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { mergeImportedStats, STAT_FIELDS, validateBasketballRows, wholeNumber } from "./boxScoreQuality";

export type AddedStatsBySport = {
  sport: string;
  addedValues: number;
  addedByStat: Record<string, number>;
};

function recordNewStats(before: any, after: any, counts: Map<string, number>) {
  for (const field of STAT_FIELDS) {
    if (before?.[field] == null && after?.[field] != null) {
      counts.set(field, (counts.get(field) ?? 0) + 1);
    }
  }
}

export async function ensureBoxScoreImportSchema() {
  await db.execute(sql`ALTER TABLE player_game_logs ADD COLUMN IF NOT EXISTS import_baseline jsonb`);
}
export async function saveImportedBoxScores(rows: any[], rejectedGames = new Map<number, string>(), database = db) {
  if (!rows.length) return { synced: 0, rejected: rejectedGames.size, addedBySport: [] as AddedStatsBySport[], message: "No complete matched box scores were available. Existing records were not changed. " +
    [...rejectedGames].map(([id, reason]) => `${id}: ${reason}`).join("; ") };
  const games = await database.select().from(gamesTable).where(inArray(gamesTable.id, [...new Set(rows.map(r => r.gameId as number))]));
  let synced = 0, protectedCount = 0;
  const sources = new Set<string>();
  const addedBySport = new Map<string, Map<string, number>>();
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
      const addedInGame = new Map<string, number>();
      await database.transaction(async tx => {
        // Serialize repeat imports. Row locks also prevent overwriting concurrent manual edits.
        await tx.execute(sql`select pg_advisory_xact_lock(91042, ${game.id})`);
        for (const row of logs) {
          const [existing] = await tx.select().from(playerGameLogsTable).where(and(
            eq(playerGameLogsTable.gameId, game.id), eq(playerGameLogsTable.playerId, row.playerId))).for("update");
          const normalizedExisting = existing?.points == null
            ? existing
            : { ...existing, points: wholeNumber(existing.points) };
          const stats = mergeImportedStats(normalizedExisting, row, source, checkedAt);
          // Fractional legacy/manual point values are invalid for a single-game box score.
          // Normalize them even when the import-baseline rules protect other manual fields.
          const normalizedPoints = existing?.points == null ? null : wholeNumber(existing.points);
          if (normalizedPoints !== null && existing?.points !== normalizedPoints) {
            stats.points = normalizedPoints;
          }
          protectedInGame += stats.importBaseline.protectedFields.length;
          if (existing) {
            const [saved] = await tx.update(playerGameLogsTable).set(stats)
              .where(eq(playerGameLogsTable.id, existing.id)).returning();
            if (saved) recordNewStats(existing, saved, addedInGame);
          } else {
            // A concurrent manual insert wins. Never replace it.
            const [inserted] = await tx.insert(playerGameLogsTable).values({
              playerId: row.playerId, gameId: game.id, gameDate: game.date,
              opponent: row.opponent, homeAway: row.homeAway, ...stats,
            }).onConflictDoNothing({ target: [playerGameLogsTable.playerId, playerGameLogsTable.gameId] }).returning();
            if (inserted) recordNewStats(undefined, inserted, addedInGame);
          }
        }
      });
      if (addedInGame.size) {
        const sportCounts = addedBySport.get(game.sport) ?? new Map<string, number>();
        for (const [field, count] of addedInGame) {
          sportCounts.set(field, (sportCounts.get(field) ?? 0) + count);
        }
        addedBySport.set(game.sport, sportCounts);
      }
      synced += logs.length;
      protectedCount += protectedInGame;
      sources.add(source);
    } catch (error) {
      rejectedGames.set(game.id, error instanceof Error ? error.message : "Could not save box score");
    }
  }
  const addedBySportResult = [...addedBySport.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([sport, counts]) => {
    const addedByStat = Object.fromEntries([...counts.entries()].sort(([a], [b]) => a.localeCompare(b)));
    return {
      sport,
      addedValues: Object.values(addedByStat).reduce((sum, count) => sum + count, 0),
      addedByStat,
    };
  });
  return {
    synced, rejected: rejectedGames.size, addedBySport: addedBySportResult,
    message: `Checked ${checkedAt}. Sources: ${[...sources].join(", ") || "none saved"}. ${protectedCount} existing/manual fields protected. ` +
      (rejectedGames.size ? `Incomplete/rejected games: ${[...rejectedGames].map(([id, reason]) => `${id}: ${reason}`).join("; ")}` : "Imported games passed completeness checks."),
  };
}
