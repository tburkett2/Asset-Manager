import { and, eq, inArray, sql } from "drizzle-orm";
import {
  db, gamesTable, mergedGameAliasesTable, playerGameLogsTable,
} from "@workspace/db";
import { areSameGameMatchup, gameDateDistance, gameSidesReversed } from "./gameDuplicates";

export class GameMergeError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

const logFieldsToFill = [
  "minutesPlayed", "points", "rebounds", "assists", "steals", "blocks", "turnovers",
  "threePointersMade", "threePointAttempts", "fieldGoalsMade", "fieldGoalAttempts",
  "freeThrowsMade", "freeThrowAttempts", "offensiveRebounds", "defensiveRebounds",
  "personalFouls", "plusMinus", "passingYards", "passingTouchdowns", "rushingYards",
  "rushingTouchdowns", "receivingYards", "receptions", "receivingTouchdowns", "interceptions",
  "atBats", "hits", "homeRuns", "rbi", "strikeoutsAsHitter", "walks", "inningsPitched",
  "strikeoutsAsPitcher", "earnedRuns", "importBaseline",
] as const;

/** Merge one duplicate game into a keeper, preserving and combining its player logs. */
export async function mergeGameRecords(
  keepGameId: number,
  mergeGameId: number,
  database: typeof db = db,
) {
  if (keepGameId === mergeGameId) throw new GameMergeError("Choose two different game records.", 400);

  return database.transaction(async tx => {
    const gameIds = [keepGameId, mergeGameId].sort((a, b) => a - b);
    for (const id of gameIds) await tx.execute(sql`SELECT pg_advisory_xact_lock(91042, ${id})`);

    const selected = await tx.select().from(gamesTable)
      .where(inArray(gamesTable.id, gameIds))
      .orderBy(gamesTable.id)
      .for("update");
    const keeper = selected.find(game => game.id === keepGameId);
    const duplicate = selected.find(game => game.id === mergeGameId);
    if (!keeper) throw new GameMergeError("The game to keep was not found.", 404);
    if (!duplicate) throw new GameMergeError("The duplicate game no longer exists. Refresh the schedule.", 409);
    if (!areSameGameMatchup(keeper, duplicate)) {
      throw new GameMergeError("Only games with the same sport and teams can be merged.", 400);
    }
    if (gameDateDistance(keeper.date, duplicate.date) > 2) {
      throw new GameMergeError("These games are more than two days apart. Review them again before merging.", 400);
    }

    const reverseSides = gameSidesReversed(keeper, duplicate);
    const duplicateLogs = await tx.select().from(playerGameLogsTable)
      .where(eq(playerGameLogsTable.gameId, duplicate.id));
    const keeperLogs = await tx.select().from(playerGameLogsTable)
      .where(eq(playerGameLogsTable.gameId, keeper.id));
    const keeperLogByPlayer = new Map(keeperLogs.map(log => [log.playerId, log]));
    let logsMoved = 0;
    let logsCombined = 0;
    const affectedPlayerIds = new Set<number>();

    for (const source of duplicateLogs) {
      affectedPlayerIds.add(source.playerId);
      const target = keeperLogByPlayer.get(source.playerId);
      if (!target) {
        await tx.update(playerGameLogsTable).set({
          gameId: keeper.id,
          gameDate: keeper.date,
          ...(reverseSides ? { homeAway: source.homeAway === "home" ? "away" : "home" } : {}),
        }).where(eq(playerGameLogsTable.id, source.id));
        logsMoved++;
        keeperLogByPlayer.set(source.playerId, {
          ...source,
          gameId: keeper.id,
          gameDate: keeper.date,
          homeAway: reverseSides ? (source.homeAway === "home" ? "away" : "home") : source.homeAway,
        });
        continue;
      }

      const fill: Record<string, unknown> = { gameDate: keeper.date };
      for (const field of logFieldsToFill) {
        if (target[field] == null && source[field] != null) fill[field] = source[field];
      }
      if (Object.keys(fill).length) {
        await tx.update(playerGameLogsTable).set(fill as any).where(eq(playerGameLogsTable.id, target.id));
      }
      keeperLogByPlayer.set(source.playerId, { ...target, ...fill } as typeof target);
      await tx.delete(playerGameLogsTable).where(eq(playerGameLogsTable.id, source.id));
      logsCombined++;
    }

    await tx.update(playerGameLogsTable).set({ gameDate: keeper.date })
      .where(eq(playerGameLogsTable.gameId, keeper.id));
    await tx.update(gamesTable).set({ adminVerified: true }).where(eq(gamesTable.id, keeper.id));

    await tx.update(mergedGameAliasesTable)
      .set({ gameId: keeper.id })
      .where(eq(mergedGameAliasesTable.gameId, duplicate.id));
    if (duplicate.externalId) {
      await tx.insert(mergedGameAliasesTable)
        .values({ externalId: duplicate.externalId, gameId: keeper.id })
        .onConflictDoUpdate({
          target: mergedGameAliasesTable.externalId,
          set: { gameId: keeper.id },
        });
    }

    const baselineTable = await tx.execute(sql`SELECT to_regclass('league_feed_baselines') IS NOT NULL AS exists`);
    if (baselineTable.rows[0]?.exists) {
      await tx.execute(sql`UPDATE league_feed_baselines SET row_id = ${keeper.id}
        WHERE entity = 'game' AND row_id = ${duplicate.id}`);
    }

    await tx.delete(gamesTable).where(eq(gamesTable.id, duplicate.id));
    return {
      keptGameId: keeper.id,
      removedGameId: duplicate.id,
      logsMoved,
      logsCombined,
      affectedPlayerIds: [...affectedPlayerIds],
    };
  });
}
