import { and, eq, isNotNull, sql } from "drizzle-orm";
import { db, gamesTable, playerGameLogsTable } from "@workspace/db";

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

export type BackfillSport = keyof typeof FORMAT_FIELDS_BY_SPORT;

export type MissingSportData = {
  gameIds: Set<number>;
  logRows: number;
  missingValues: number;
};

export async function getBackfillSnapshot() {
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

  const bySportEntries = [...bySport.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([sport, data]) => ({
      sport,
      games: data.gameIds.size,
      logRows: data.logRows,
      missingValues: data.missingValues,
    }));

  return {
    fractionalPointRows,
    logsWithMissingStats: bySportEntries.reduce((sum, item) => sum + item.logRows, 0),
    gamesNeedingRefresh: bySportEntries.reduce((sum, item) => sum + item.games, 0),
    bySport: bySportEntries,
    targets: bySport,
  };
}

export async function previewBoxScoreFormatBackfill() {
  const { targets: _targets, ...preview } = await getBackfillSnapshot();
  return preview;
}
