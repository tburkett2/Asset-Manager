import { eq, inArray } from "drizzle-orm";
import { db, playersTable, playerGameLogsTable, propLinesTable, savedPlayersTable } from "@workspace/db";

export class PlayerMergeError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

/** Reassign related records and merge duplicate player records atomically. */
export async function mergePlayerRecords(
  keepPlayerId: number,
  requestedMergeIds: number[],
  teamOverride: string | null | undefined,
  database: typeof db = db,
) {
  const mergePlayerIds = [...new Set(requestedMergeIds)].filter(id => id !== keepPlayerId);
  if (!mergePlayerIds.length) throw new PlayerMergeError("Choose at least one different duplicate to merge.", 400);

  return database.transaction(async tx => {
    const selected = await tx.select().from(playersTable)
      .where(inArray(playersTable.id, [keepPlayerId, ...mergePlayerIds])).for("update");
    const keeper = selected.find(p => p.id === keepPlayerId);
    const losers = selected.filter(p => mergePlayerIds.includes(p.id));
    if (!keeper) throw new PlayerMergeError("Keeper player not found.", 404);
    if (losers.length !== mergePlayerIds.length) throw new PlayerMergeError("One or more duplicate players no longer exist. Refresh the Dedup list.", 409);
    if (selected.some(p => p.sport !== keeper.sport)) throw new PlayerMergeError("Players from different sports cannot be merged.", 400);

    const loserIds = losers.map(p => p.id);
    const loserLogs = await tx.select().from(playerGameLogsTable).where(inArray(playerGameLogsTable.playerId, loserIds));
    const keeperLogs = await tx.select().from(playerGameLogsTable).where(eq(playerGameLogsTable.playerId, keepPlayerId));
    const keeperLogByGame = new Map(keeperLogs.map(log => [log.gameId, log]));
    const mergeableLogFields = [
      "opponent", "homeAway", "minutesPlayed", "points", "rebounds", "assists", "steals", "blocks",
      "threePointersMade", "fieldGoalAttempts", "fieldGoalsMade", "turnovers", "threePointAttempts",
      "freeThrowsMade", "freeThrowAttempts", "offensiveRebounds", "defensiveRebounds", "personalFouls",
      "plusMinus", "passingYards", "passingTouchdowns", "rushingYards", "rushingTouchdowns",
      "receivingYards", "receptions", "receivingTouchdowns", "interceptions", "atBats", "hits",
      "homeRuns", "rbi", "strikeoutsAsHitter", "walks", "inningsPitched", "strikeoutsAsPitcher",
      "earnedRuns", "importBaseline",
    ] as const;
    for (const source of loserLogs) {
      const keeperLog = keeperLogByGame.get(source.gameId);
      if (!keeperLog) {
        await tx.update(playerGameLogsTable).set({ playerId: keepPlayerId }).where(eq(playerGameLogsTable.id, source.id));
        keeperLogByGame.set(source.gameId, { ...source, playerId: keepPlayerId });
        continue;
      }
      const fill: Record<string, unknown> = {};
      for (const field of mergeableLogFields) {
        if (keeperLog[field] == null && source[field] != null) fill[field] = source[field];
      }
      if (Object.keys(fill).length) await tx.update(playerGameLogsTable).set(fill).where(eq(playerGameLogsTable.id, keeperLog.id));
      keeperLogByGame.set(source.gameId, { ...keeperLog, ...fill });
      await tx.delete(playerGameLogsTable).where(eq(playerGameLogsTable.id, source.id));
    }

    const props = await tx.update(propLinesTable).set({ playerId: keepPlayerId })
      .where(inArray(propLinesTable.playerId, loserIds)).returning();

    const keeperSaved = await tx.select().from(savedPlayersTable).where(eq(savedPlayersTable.playerId, keepPlayerId));
    const usersSaved = new Set(keeperSaved.map(s => s.userId));
    const loserSaved = await tx.select().from(savedPlayersTable).where(inArray(savedPlayersTable.playerId, loserIds));
    let savedReassigned = 0;
    for (const saved of loserSaved) {
      if (usersSaved.has(saved.userId)) {
        await tx.delete(savedPlayersTable).where(eq(savedPlayersTable.id, saved.id));
      } else {
        await tx.update(savedPlayersTable).set({ playerId: keepPlayerId }).where(eq(savedPlayersTable.id, saved.id));
        usersSaved.add(saved.userId);
        savedReassigned++;
      }
    }

    const fallbackFields = [
      "externalId", "imageUrl", "position", "jerseyNumber", "gamesPlayed", "injuryStatus", "injuryNote",
      "avgPoints", "avgRebounds", "avgAssists", "avgPassingYards", "avgRushingYards",
      "avgReceivingYards", "avgStrikeouts", "avgHits",
    ] as const;
    const mergedPlayerFields: Record<string, unknown> = {};
    for (const field of fallbackFields) {
      if (keeper[field] == null) {
        const fallback = losers.find(p => p[field] != null)?.[field];
        if (fallback != null) mergedPlayerFields[field] = fallback;
      }
    }
    if (teamOverride?.trim()) mergedPlayerFields.team = teamOverride.trim();
    await tx.delete(playersTable).where(inArray(playersTable.id, loserIds));
    if (Object.keys(mergedPlayerFields).length) {
      await tx.update(playersTable).set(mergedPlayerFields).where(eq(playersTable.id, keepPlayerId));
    }

    return {
      kept: keepPlayerId,
      deleted: mergePlayerIds.length,
      logsReassigned: loserLogs.length,
      propsReassigned: props.length,
      savedReassigned,
    };
  });
}
