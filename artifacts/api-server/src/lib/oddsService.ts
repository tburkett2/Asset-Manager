import { db, oddsArchiveTable, oddsCacheTable, oddsRefreshLogTable, propLinesTable, playersTable, playerGameLogsTable } from "@workspace/db";
import { eq, and, ilike, sql } from "drizzle-orm";
import { logger } from "./logger";
import { calculateHitRate, statKeyForType } from "./probEngine";
import { preparePrediction } from "./predictionService.js";
import { archiveQuotes } from "./archiveQuotes";

const ODDS_API_KEY = process.env.ODDS_API_KEY!;
const BASE_URL = "https://api.the-odds-api.com/v4";

const SPORT_KEYS: Record<string, string> = {
  NBA: "basketball_nba",
  WNBA: "basketball_wnba",
  NFL: "americanfootball_nfl",
  MLB: "baseball_mlb",
};

// Inclusive month ranges (1=Jan … 12=Dec).
const SEASON_MONTHS: Record<string, number[][]> = {
  NBA:  [[10, 12], [1, 6]],
  WNBA: [[5, 10]],
  NFL:  [[9, 12], [1, 2]],
  MLB:  [[4, 10]],
};

function isInSeason(sport: string): boolean {
  const spans = SEASON_MONTHS[sport];
  if (!spans) return true;
  const month = new Date().getMonth() + 1;
  return spans.some(([start, end]) => month >= start && month <= end);
}

const PLAYER_MARKETS: Record<string, string[]> = {
  NBA: ["player_points", "player_rebounds", "player_assists", "player_threes"],
  WNBA: ["player_points", "player_rebounds", "player_assists"],
  NFL: ["player_pass_yds", "player_rush_yds", "player_reception_yds", "player_receptions"],
  MLB: ["batter_hits", "pitcher_strikeouts", "batter_home_runs"],
};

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

async function fetchJson<T>(url: string): Promise<T | null> {
  const resp = await fetch(url);
  if (!resp.ok) {
    logger.debug({ status: resp.status }, "Odds API non-OK response");
    return null;
  }
  return resp.json() as Promise<T>;
}

export async function refreshOddsForSport(sport: string, triggeredBy = "cron"): Promise<number> {
  const sportKey = SPORT_KEYS[sport];
  if (!sportKey) return 0;

  if (!isInSeason(sport)) {
    logger.info({ sport }, "Odds refresh: skipping off-season sport");
    return 0;
  }

  const markets = PLAYER_MARKETS[sport] ?? [];
  let totalFetched = 0;

  try {
    const events = await fetchJson<any[]>(
      `${BASE_URL}/sports/${sportKey}/events?apiKey=${ODDS_API_KEY}`
    );

    if (!events || events.length === 0) {
      logger.info({ sport }, "Odds refresh: no upcoming events");
      await db.insert(oddsRefreshLogTable).values({ sport, status: "success", recordsFetched: 0, triggeredBy });
      return 0;
    }

    // Keep only today's games (UTC date prefix match, e.g. "2025-07-12")
    const todayUtc = new Date().toISOString().slice(0, 10);
    const todayEvents = events.filter((e) => {
      if (!e.commence_time) return false;
      // commence_time is ISO UTC — keep if it starts today or within a 5-hour
      // lookahead to cover late US games that tip off close to midnight UTC
      const t = new Date(e.commence_time);
      const diffHours = (t.getTime() - Date.now()) / 36e5;
      return (e.commence_time as string).startsWith(todayUtc) || (diffHours >= 0 && diffHours <= 5);
    });

    logger.info({ sport, eventCount: events.length, todayCount: todayEvents.length }, "Odds refresh: fetching props for today's events");

    if (todayEvents.length === 0) {
      logger.info({ sport }, "Odds refresh: no games today");
      await db.insert(oddsRefreshLogTable).values({ sport, status: "success", recordsFetched: 0, triggeredBy });
      return 0;
    }

    // Clear stale rows for this sport (older than 12h) before inserting fresh data
    await db.delete(oddsCacheTable).where(
      and(
        eq(oddsCacheTable.sport, sport),
        sql`${oddsCacheTable.fetchedAt} < NOW() - INTERVAL '12 hours'`
      )
    );

    const eventsToFetch = todayEvents.slice(0, 10);

    for (const event of eventsToFetch) {
      const marketsParam = markets.join(",");
      const url = `${BASE_URL}/sports/${sportKey}/events/${event.id}/odds?apiKey=${ODDS_API_KEY}&regions=us&markets=${marketsParam}&oddsFormat=american`;
      const eventOdds = await fetchJson<any>(url);
      if (!eventOdds) continue;
      // Receipt time, never the provider's older update time, determines pre-game eligibility.
      const capturedAt = new Date();
      // Archive the entire response before updating disposable cache/model data.
      const archiveRows = archiveQuotes(sport, event.id, eventOdds, capturedAt, MARKET_TO_STAT);
      if (archiveRows.length) await db.insert(oddsArchiveTable).values(archiveRows).onConflictDoNothing();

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
  let total = 0;
  for (const sport of Object.keys(SPORT_KEYS)) {
    total += await refreshOddsForSport(sport, triggeredBy);
  }
  return total;
}
