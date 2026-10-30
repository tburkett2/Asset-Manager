import { db, oddsArchiveTable, oddsCacheTable, oddsRefreshLogTable, propLinesTable, playersTable, playerGameLogsTable } from "@workspace/db";
import { eq, and, ilike, sql } from "drizzle-orm";
import { logger } from "./logger";
import { calculateHitRate, statKeyForType } from "./probEngine";
import { preparePrediction } from "./predictionService.js";
import { archiveQuotes } from "./archiveQuotes";
import { runOddsCapture } from "./oddsCaptureScheduler";
import type { CaptureEvent } from "./oddsCapturePolicy";

const MARKET_TO_STAT: Record<string, string> = {
  player_points: "points",
  player_rebounds: "rebounds",
  player_assists: "assists",
  player_threes: "threes",
  player_pass_yds: "passing_yards",
  player_rush_yds: "rushing_yards",
  player_reception_yds: "receiving_yards",
  player_receptions: "receptions",
  batter_hits: "hits",
  pitcher_strikeouts: "strikeouts",
  batter_home_runs: "home_runs",
};

export async function refreshOddsForSport(sport: string, triggeredBy = "cron"): Promise<number> {
  return runOddsCapture(triggeredBy, (event, odds, capturedAt) => storeEventOdds(event, odds, capturedAt, triggeredBy), sport);
}

async function storeEventOdds(event: CaptureEvent, eventOdds: any, capturedAt: Date, triggeredBy: string): Promise<number> {
  const sport = event.sport;
  let totalFetched = 0;
  // Receipt time, never the provider's older update time, determines eligibility.
  const archiveRows = archiveQuotes(sport, event.id, eventOdds, capturedAt, MARKET_TO_STAT);
  if (!archiveRows.length) return 0;
  await db.insert(oddsArchiveTable).values(archiveRows).onConflictDoNothing();
  try {
    await db.delete(oddsCacheTable).where(
      and(
        eq(oddsCacheTable.sport, sport),
        sql`${oddsCacheTable.fetchedAt} < NOW() - INTERVAL '12 hours'`
      )
    );

      for (const bookmaker of (eventOdds.bookmakers ?? [])) {
        for (const mkt of (bookmaker.markets ?? [])) {
          // Group Over/Under outcomes by (playerName, lineNumber) → one row per player
          const playerMap = new Map<string, { over: number | null; under: number | null }>();

          for (const outcome of (mkt.outcomes ?? [])) {
            if (!outcome.description || outcome.point == null) continue;
            const key = `${outcome.description}|||${outcome.point}`;
            const entry = playerMap.get(key) ?? { over: null, under: null };
            if (outcome.name === "Over") entry.over = outcome.price;
            else if (outcome.name === "Under") entry.under = outcome.price;
            playerMap.set(key, entry);
          }

          for (const [key, prices] of playerMap) {
            const sep = key.indexOf("|||");
            const playerName = key.slice(0, sep);
            const lineNumber = parseFloat(key.slice(sep + 3));

            await db.insert(oddsCacheTable).values({
              sport,
              eventId: event.id,
              homeTeam: event.home_team,
              awayTeam: event.away_team,
              commenceTime: event.commence_time ? new Date(event.commence_time) : null,
              playerName,
              market: mkt.key,
              statType: MARKET_TO_STAT[mkt.key] ?? mkt.key,
              lineNumber,
              overPrice: prices.over,
              underPrice: prices.under,
              bookmaker: bookmaker.key,
              rawData: prices,
            }).onConflictDoNothing();
            totalFetched++;

            await syncPropLineFromOdds(sport, playerName, MARKET_TO_STAT[mkt.key] ?? mkt.key, lineNumber);
          }
        }
      }
    await db.insert(oddsRefreshLogTable).values({ sport, status: "success", recordsFetched: totalFetched, triggeredBy });
    logger.info({ sport, totalFetched }, "Odds refresh complete");
  } catch (err: any) {
    await db.insert(oddsRefreshLogTable).values({
      sport, status: "error", recordsFetched: 0, errorMessage: err?.message ?? "unknown", triggeredBy,
    });
    logger.error({ sport, err: err?.message }, "Odds refresh failed");
  }

  return totalFetched;
}

async function syncPropLineFromOdds(sport: string, playerName: string, statType: string, lineNumber: number) {
  const [player] = await db
    .select()
    .from(playersTable)
    .where(and(eq(playersTable.sport, sport), ilike(playersTable.name, `%${playerName.split(" ").pop() ?? playerName}%`)))
    .limit(1);

  if (!player) return;

  const logs = await db
    .select()
    .from(playerGameLogsTable)
    .where(eq(playerGameLogsTable.playerId, player.id))
    .orderBy(sql`${playerGameLogsTable.gameDate} DESC`)
    .limit(20);

  const statKey = statKeyForType(statType);
  const hr5 = calculateHitRate(logs.slice(0, 5), statKey, lineNumber);
  const hr10 = calculateHitRate(logs.slice(0, 10), statKey, lineNumber);
  const hr20 = calculateHitRate(logs, statKey, lineNumber);
  const predict = await preparePrediction(player.id);
  const prediction = predict(statKey, lineNumber);
  const overProb = prediction.simulation?.conditionalOverProbability ?? 50;
  const confidence = prediction.confidence;

  const [existing] = await db
    .select()
    .from(propLinesTable)
    .where(and(eq(propLinesTable.playerId, player.id), eq(propLinesTable.statType, statType)));

  if (existing) {
    await db.update(propLinesTable).set({
      lineNumber, calculatedOverProb: overProb, calculatedUnderProb: 100 - overProb,
      hitRateLast5: hr5, hitRateLast10: hr10, hitRateLast20: hr20,
      avgStatValue: prediction.mean !== null ? Math.round(prediction.mean * 10) / 10 : null, confidence,
    }).where(eq(propLinesTable.id, existing.id));
  } else {
    await db.insert(propLinesTable).values({
      playerId: player.id, statType, lineNumber,
      calculatedOverProb: overProb, calculatedUnderProb: 100 - overProb,
      hitRateLast5: hr5, hitRateLast10: hr10, hitRateLast20: hr20,
      avgStatValue: prediction.mean !== null ? Math.round(prediction.mean * 10) / 10 : null, confidence,
    });
  }
}

export async function refreshAllOdds(triggeredBy = "cron"): Promise<number> {
  return runOddsCapture(triggeredBy, (event, odds, capturedAt) => storeEventOdds(event, odds, capturedAt, triggeredBy));
}
