import { and, eq, isNotNull, sql } from "drizzle-orm";
import { db, gamesTable, playerGameLogsTable } from "@workspace/db";
import { recalcPlayerProps } from "./recalc";
import {
  importMlbBoxScores,
  importNflBoxScores,
  importNbaBoxScores,
  importWnbaBoxScores,
  type SportImportResult,
} from "./dataImport";

const FORMAT_FIELDS_BY_SPORT = {
  NBA: [
  "minutesPlayed", "points", "rebounds", "assists", "steals", "blocks", "turnovers",
  "threePointersMade", "threePointAttempts", "fieldGoalsMade", "fieldGoalAttempts",
  "freeThrowsMade", "freeThrowAttempts", "offensiveRebounds", "defensiveRebounds",
  "personalFouls", "plusMinus",
  ],
  WNBA: [
    "minutesPlayed", "points", "rebounds", "assists", "steals", "blocks", "turnovers",
    "threePointersMade", "threePointAttempts", "fieldGoalsMade", "fieldGoalAttempts",
    "freeThrowsMade", "freeThrowAttempts", "offensiveRebounds", "defensiveRebounds",
    "personalFouls", "plusMinus",
  ],
  NFL: [
    "passingYards", "passingTouchdowns", "rushingYards", "rushingTouchdowns",
    "receivingYards", "receptions", "receivingTouchdowns", "interceptions",
  ],
  MLB: [
    "atBats", "hits", "homeRuns", "rbi", "strikeoutsAsHitter", "walks",
    "inningsPitched", "strikeoutsAsPitcher", "earnedRuns",
  ],
} as const;

type BackfillSport = keyof typeof FORMAT_FIELDS_BY_SPORT;

type MissingSportData = {
  gameIds: Set<number>;
  logRows: number;
  missingValues: number;
};

async function getBackfillSnapshot() {
  const rows = await db.select({
    gameId: playerGameLogsTable.gameId,
    playerId: playerGameLogsTable.playerId,
    points: playerGameLogsTable.points,
    passingYards: playerGameLogsTable.passingYards,
    passingTouchdowns: playerGameLogsTable.passingTouchdowns,
    rushingYards: playerGameLogsTable.rushingYards,
    rushingTouchdowns: playerGameLogsTable.rushingTouchdowns,
    receivingYards: playerGameLogsTable.receivingYards,
    receptions: playerGameLogsTable.receptions,
    receivingTouchdowns: playerGameLogsTable.receivingTouchdowns,
    interceptions: playerGameLogsTable.interceptions,
    atBats: playerGameLogsTable.atBats,
    hits: playerGameLogsTable.hits,
    homeRuns: playerGameLogsTable.homeRuns,
    rbi: playerGameLogsTable.rbi,
    strikeoutsAsHitter: playerGameLogsTable.strikeoutsAsHitter,
    walks: playerGameLogsTable.walks,
    inningsPitched: playerGameLogsTable.inningsPitched,
    strikeoutsAsPitcher: playerGameLogsTable.strikeoutsAsPitcher,
    earnedRuns: playerGameLogsTable.earnedRuns,
    sport: gamesTable.sport,
    status: gamesTable.status,
    minutesPlayed: playerGameLogsTable.minutesPlayed,
    rebounds: playerGameLogsTable.rebounds,
    assists: playerGameLogsTable.assists,
    steals: playerGameLogsTable.steals,
    blocks: playerGameLogsTable.blocks,
    turnovers: playerGameLogsTable.turnovers,
    threePointersMade: playerGameLogsTable.threePointersMade,
    threePointAttempts: playerGameLogsTable.threePointAttempts,
    fieldGoalsMade: playerGameLogsTable.fieldGoalsMade,
    fieldGoalAttempts: playerGameLogsTable.fieldGoalAttempts,
    freeThrowsMade: playerGameLogsTable.freeThrowsMade,
    freeThrowAttempts: playerGameLogsTable.freeThrowAttempts,
    offensiveRebounds: playerGameLogsTable.offensiveRebounds,
    defensiveRebounds: playerGameLogsTable.defensiveRebounds,
    personalFouls: playerGameLogsTable.personalFouls,
    plusMinus: playerGameLogsTable.plusMinus,
  }).from(playerGameLogsTable)
    .innerJoin(gamesTable, eq(playerGameLogsTable.gameId, gamesTable.id));

  const fractionalPointRows = rows.filter(row =>
    row.points !== null && !Number.isInteger(Number(row.points)),
  ).length;
  const bySport = new Map<BackfillSport, MissingSportData>();

  for (const row of rows) {
    if (!(row.sport in FORMAT_FIELDS_BY_SPORT) || row.status !== "final") continue;
    const sport = row.sport as BackfillSport;
    const missingValues = FORMAT_FIELDS_BY_SPORT[sport].filter(
      field => row[field as keyof typeof row] === null,
    ).length;
    if (!missingValues) continue;

    const data = bySport.get(sport) ?? { gameIds: new Set<number>(), logRows: 0, missingValues: 0 };
    data.gameIds.add(row.gameId);
    data.logRows++;
    data.missingValues += missingValues;
    bySport.set(sport, data);
  }

  const basketballBySport = [...bySport.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([sport, data]) => ({
      sport,
      games: data.gameIds.size,
      logRows: data.logRows,
      missingValues: data.missingValues,
    }));

  return {
    fractionalPointRows,
    logsWithMissingStats: basketballBySport.reduce((sum, item) => sum + item.logRows, 0),
    gamesNeedingRefresh: basketballBySport.reduce((sum, item) => sum + item.games, 0),
    bySport: basketballBySport,
    targets: bySport,
  };
}

export async function previewBoxScoreFormatBackfill() {
  const { targets: _targets, ...preview } = await getBackfillSnapshot();
  return preview;
}

export async function applyBoxScoreFormatBackfill() {
  const initial = await getBackfillSnapshot();
  const normalizedRows = await db.update(playerGameLogsTable)
    .set({ points: sql`trunc(${playerGameLogsTable.points})` })
    .where(and(
      isNotNull(playerGameLogsTable.points),
      sql`${playerGameLogsTable.points} <> trunc(${playerGameLogsTable.points})`,
    ))
    .returning({ playerId: playerGameLogsTable.playerId });

  const affectedPlayerIds = [...new Set(normalizedRows.map(row => row.playerId))];
  for (const playerId of affectedPlayerIds) await recalcPlayerProps(playerId);

  const providerResults: SportImportResult[] = [];
  for (const sport of ["NBA", "WNBA", "NFL", "MLB"] as const) {
    const target = initial.targets.get(sport);
    if (!target?.gameIds.size) continue;
    const gameIds = [...target.gameIds];
    const chunks: number[][] = [];
    for (let index = 0; index < gameIds.length; index += 1000) {
      chunks.push(gameIds.slice(index, index + 1000));
    }
    const importSport = {
      NBA: importNbaBoxScores,
      WNBA: importWnbaBoxScores,
      NFL: importNflBoxScores,
      MLB: importMlbBoxScores,
    }[sport];
    let synced = 0;
    let errors = 0;
    const messages: string[] = [];
    for (const chunk of chunks) {
      try {
        const result = await importSport(undefined, 1000, chunk);
        synced += result.synced;
        errors += result.errors;
        if (result.message) messages.push(result.message);
      } catch (error) {
        errors++;
        messages.push(error instanceof Error ? error.message : "Box-score provider failed");
      }
    }
    providerResults.push({
      sport,
      type: "boxscores",
      synced,
      errors,
      message: messages.length ? messages.join("; ") : undefined,
    });
  }

  const remaining = await getBackfillSnapshot();
  return {
    fractionalPointsNormalized: normalizedRows.length,
    providerResults,
    remainingFractionalPointRows: remaining.fractionalPointRows,
    remainingLogsWithMissingStats: remaining.logsWithMissingStats,
    message: "Fractional points were truncated toward zero. Available MLB, NFL, NBA, and WNBA feeds filled only missing stats; existing non-null and manually edited values were preserved. Unsupported leagues and unavailable provider data remain unchanged.",
  };
}
