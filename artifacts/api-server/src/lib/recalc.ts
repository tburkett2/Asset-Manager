import { eq, inArray, notInArray, sql } from "drizzle-orm";
import { db, playersTable, playerGameLogsTable, propLinesTable } from "@workspace/db";
import { calculateHitRate, statKeyForType } from "./probEngine";
import { preparePrediction } from "./predictionService.js";

export async function recalcPlayerProps(playerId: number): Promise<number> {
  const logs = await db.select().from(playerGameLogsTable)
    .where(eq(playerGameLogsTable.playerId, playerId))
    .orderBy(sql`${playerGameLogsTable.gameDate} DESC`)
    .limit(20);

  const props = await db.select().from(propLinesTable).where(eq(propLinesTable.playerId, playerId));
  let count = 0;
  const predict = props.length ? await preparePrediction(playerId) : null;

  for (const prop of props) {
    const statKey = statKeyForType(prop.statType);
    const hr5  = calculateHitRate(logs.slice(0, 5),  statKey, prop.lineNumber);
    const hr10 = calculateHitRate(logs.slice(0, 10), statKey, prop.lineNumber);
    const hr20 = calculateHitRate(logs,              statKey, prop.lineNumber);
    const prediction = predict!(statKey, prop.lineNumber);
    const overProb = prediction.simulation?.conditionalOverProbability ?? 50;
    const confidence = prediction.confidence;
    await db.update(propLinesTable).set({
      calculatedOverProb:    overProb,
      calculatedUnderProb:   100 - overProb,
      hitRateLast5:          hr5,
      hitRateLast10:         hr10,
      hitRateLast20:         hr20,
      avgStatValue:          prediction.mean !== null ? Math.round(prediction.mean * 10) / 10 : null,
      confidence,
    }).where(eq(propLinesTable.id, prop.id));
    count++;
  }

  // Update player averages from game logs; null them out when no logs exist
  const avgUpdate = logs.length > 0
    ? (() => {
        const avg = (key: string) => {
          const vals = logs.map((l) => (l as any)[key]).filter((v: any) => typeof v === "number");
          return vals.length > 0
            ? Math.round((vals.reduce((a: number, b: number) => a + b, 0) / vals.length) * 10) / 10
            : null;
        };
        return {
          avgPoints:         avg("points"),
          avgRebounds:       avg("rebounds"),
          avgAssists:        avg("assists"),
          avgPassingYards:   avg("passingYards"),
          avgRushingYards:   avg("rushingYards"),
          avgReceivingYards: avg("receivingYards"),
          avgStrikeouts:     avg("strikeoutsAsPitcher"),
          avgHits:           avg("hits"),
          gamesPlayed:       logs.length,
        };
      })()
    : {
        // No game logs — clear any placeholder averages set without backing data
        avgPoints:         null,
        avgRebounds:       null,
        avgAssists:        null,
        avgPassingYards:   null,
        avgRushingYards:   null,
        avgReceivingYards: null,
        avgStrikeouts:     null,
        avgHits:           null,
        gamesPlayed:       0,
      };

  await db.update(playersTable).set(avgUpdate).where(eq(playersTable.id, playerId));

  return count;
}

function getPrimaryStatType(sport: string, position: string): string | null {
  switch (sport) {
    case "NBA":
    case "WNBA":
      return "points";
    case "NFL":
      if (position === "QB")                        return "passing_yards";
      if (position === "RB")                        return "rushing_yards";
      if (position === "WR" || position === "TE")   return "receiving_yards";
      return null;
    case "MLB":
      if (["SP", "RP", "P", "CP"].includes(position)) return "strikeouts";
      return "hits";
    default:
      return null;
  }
}

export async function autoCreatePropLines(playerIds: number[]): Promise<number> {
  if (!playerIds.length) return 0;

  const players = await db
    .select({ id: playersTable.id, sport: playersTable.sport, position: playersTable.position })
    .from(playersTable)
    .where(inArray(playersTable.id, playerIds));

  const existingProps = await db
    .select({ playerId: propLinesTable.playerId, statType: propLinesTable.statType })
    .from(propLinesTable)
    .where(inArray(propLinesTable.playerId, playerIds));

  const existingSet = new Set(existingProps.map((p) => `${p.playerId}:${p.statType}`));

  let created = 0;

  for (const player of players) {
    const statType = getPrimaryStatType(player.sport, player.position ?? "");
    if (!statType) continue;
    if (existingSet.has(`${player.id}:${statType}`)) continue;

    const logs = await db
      .select()
      .from(playerGameLogsTable)
      .where(eq(playerGameLogsTable.playerId, player.id))
      .orderBy(sql`${playerGameLogsTable.gameDate} DESC`)
      .limit(20);

    if (logs.length < 5) continue;

    const statKey = statKeyForType(statType);
    const vals = logs
      .map((l) => (l as any)[statKey])
      .filter((v): v is number => typeof v === "number" && v !== null);

    if (vals.length < 5) continue;

    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    if (avg < 0.5) continue;

    const predict = await preparePrediction(player.id);
    const baselinePrediction = predict(statKey, 0);
    if (baselinePrediction.mean === null || baselinePrediction.mean < 0.5) continue;
    // App-generated reference line, not a historical sportsbook quote.
    const lineNumber = Math.round(baselinePrediction.mean * 2) / 2;
    const prediction = predict(statKey, lineNumber);
    const overProb = prediction.simulation?.conditionalOverProbability ?? 50;
    const hr5        = calculateHitRate(logs.slice(0, 5),  statKey, lineNumber);
    const hr10       = calculateHitRate(logs.slice(0, 10), statKey, lineNumber);
    const hr20       = calculateHitRate(logs,              statKey, lineNumber);
    const confidence = prediction.confidence;

    await db.insert(propLinesTable).values({
      playerId:            player.id,
      statType,
      lineNumber,
      calculatedOverProb:  overProb,
      calculatedUnderProb: 100 - overProb,
      hitRateLast5:        hr5,
      hitRateLast10:       hr10,
      hitRateLast20:       hr20,
      avgStatValue:        prediction.mean !== null ? Math.round(prediction.mean * 10) / 10 : null,
      confidence,
    });

    existingSet.add(`${player.id}:${statType}`);
    created++;
  }

  return created;
}

/**
 * One-time migration helper: nulls out player averages for every player that
 * has zero game logs in the DB (i.e. placeholder averages with no backing data).
 * Call from admin "Recalculate Props" route or the import script.
 */
export async function clearStaleAverages(): Promise<number> {
  // Players that have at least one game log
  const withLogs = await db
    .selectDistinct({ playerId: playerGameLogsTable.playerId })
    .from(playerGameLogsTable);

  const withLogIds = withLogs.map((r) => r.playerId);

  // All players with NO game logs
  const noLogPlayers = withLogIds.length > 0
    ? await db.select({ id: playersTable.id }).from(playersTable)
        .where(notInArray(playersTable.id, withLogIds))
    : await db.select({ id: playersTable.id }).from(playersTable);

  if (!noLogPlayers.length) return 0;

  const ids = noLogPlayers.map((p) => p.id);
  await db.update(playersTable).set({
    avgPoints:         null,
    avgRebounds:       null,
    avgAssists:        null,
    avgPassingYards:   null,
    avgRushingYards:   null,
    avgReceivingYards: null,
    avgStrikeouts:     null,
    avgHits:           null,
    gamesPlayed:       0,
  }).where(inArray(playersTable.id, ids));

  return ids.length;
}
