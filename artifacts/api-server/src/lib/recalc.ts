import { eq, inArray, sql } from "drizzle-orm";
import { db, playersTable, playerGameLogsTable, propLinesTable } from "@workspace/db";
import { calculateHitRate, calculateOverProb, calcConfidence, statKeyForType } from "./probEngine";

export async function recalcPlayerProps(playerId: number): Promise<number> {
  const logs = await db.select().from(playerGameLogsTable)
    .where(eq(playerGameLogsTable.playerId, playerId))
    .orderBy(sql`${playerGameLogsTable.gameDate} DESC`)
    .limit(20);

  const props = await db.select().from(propLinesTable).where(eq(propLinesTable.playerId, playerId));
  let count = 0;

  for (const prop of props) {
    const statKey = statKeyForType(prop.statType);
    const hr5  = calculateHitRate(logs.slice(0, 5),  statKey, prop.lineNumber);
    const hr10 = calculateHitRate(logs.slice(0, 10), statKey, prop.lineNumber);
    const hr20 = calculateHitRate(logs,              statKey, prop.lineNumber);
    const overProb = calculateOverProb(logs, statKey, prop.lineNumber);
    const confidence = calcConfidence(hr10, logs.length);
    const vals = logs.map((l) => {
      const v = (l as any)[statKey];
      return typeof v === "number" ? v : null;
    }).filter((v): v is number => v !== null);
    const avg = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;

    await db.update(propLinesTable).set({
      calculatedOverProb:    overProb,
      calculatedUnderProb:   100 - overProb,
      hitRateLast5:          hr5,
      hitRateLast10:         hr10,
      hitRateLast20:         hr20,
      avgStatValue:          avg !== null ? Math.round(avg * 10) / 10 : null,
      confidence,
    }).where(eq(propLinesTable.id, prop.id));
    count++;
  }

  // Update player averages
  if (logs.length > 0) {
    const avg = (key: string) => {
      const vals = logs.map((l) => (l as any)[key]).filter((v: any) => typeof v === "number");
      return vals.length > 0 ? Math.round((vals.reduce((a: number, b: number) => a + b, 0) / vals.length) * 10) / 10 : null;
    };
    await db.update(playersTable).set({
      avgPoints:         avg("points"),
      avgRebounds:       avg("rebounds"),
      avgAssists:        avg("assists"),
      avgPassingYards:   avg("passingYards"),
      avgRushingYards:   avg("rushingYards"),
      avgReceivingYards: avg("receivingYards"),
      avgStrikeouts:     avg("strikeoutsAsPitcher"),
      avgHits:           avg("hits"),
      gamesPlayed:       logs.length,
    }).where(eq(playersTable.id, playerId));
  }

  return count;
}

function getPrimaryStatTypes(sport: string, position: string): string[] {
  switch (sport) {
    case "NBA":
    case "WNBA":
      return ["points", "rebounds", "assists"];
    case "NFL":
      if (position === "QB")             return ["passing_yards", "passing_touchdowns"];
      if (position === "RB")             return ["rushing_yards"];
      if (position === "WR" || position === "TE") return ["receiving_yards", "receptions"];
      return [];
    case "MLB":
      if (["SP", "RP", "P", "CP"].includes(position)) return ["strikeouts"];
      return ["hits"];
    default:
      return [];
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
    const primaryStats = getPrimaryStatTypes(player.sport, player.position);
    if (!primaryStats.length) continue;

    const logs = await db
      .select()
      .from(playerGameLogsTable)
      .where(eq(playerGameLogsTable.playerId, player.id))
      .orderBy(sql`${playerGameLogsTable.gameDate} DESC`)
      .limit(20);

    if (logs.length < 5) continue;

    for (const statType of primaryStats) {
      if (existingSet.has(`${player.id}:${statType}`)) continue;

      const statKey = statKeyForType(statType);
      const vals = logs
        .map((l) => (l as any)[statKey])
        .filter((v): v is number => typeof v === "number" && v !== null);

      if (vals.length < 5) continue;

      const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
      if (avg < 0.5) continue;

      // Line = average rounded to nearest 0.5
      const lineNumber = Math.round(avg * 2) / 2;

      const overProb   = calculateOverProb(logs, statKey, lineNumber);
      const hr5        = calculateHitRate(logs.slice(0, 5),  statKey, lineNumber);
      const hr10       = calculateHitRate(logs.slice(0, 10), statKey, lineNumber);
      const hr20       = calculateHitRate(logs,              statKey, lineNumber);
      const confidence = calcConfidence(hr10, logs.length);

      await db.insert(propLinesTable).values({
        playerId:            player.id,
        statType,
        lineNumber,
        calculatedOverProb:  overProb,
        calculatedUnderProb: 100 - overProb,
        hitRateLast5:        hr5,
        hitRateLast10:       hr10,
        hitRateLast20:       hr20,
        avgStatValue:        Math.round(avg * 10) / 10,
        confidence,
      });

      existingSet.add(`${player.id}:${statType}`);
      created++;
    }
  }

  return created;
}
