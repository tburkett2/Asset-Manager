import { db, oddsCacheTable, oddsRefreshLogTable, propLinesTable, playersTable, playerGameLogsTable } from "@workspace/db";
import { eq, and, ilike, sql } from "drizzle-orm";
import { logger } from "./logger";
import { calculateHitRate, calculateOverProb, calcConfidence, statKeyForType } from "./probEngine";

const ODDS_API_KEY = process.env.ODDS_API_KEY!;
const BASE_URL = "https://api.the-odds-api.com/v4";

const SPORT_KEYS: Record<string, string> = {
  NBA: "basketball_nba",
  WNBA: "basketball_wnba",
  NFL: "americanfootball_nfl",
  MLB: "baseball_mlb",
};

// Inclusive month ranges (1=Jan … 12=Dec). Ranges that wrap the year-end
// (e.g. NFL Sep–Feb) are expressed as two separate spans.
const SEASON_MONTHS: Record<string, number[][]> = {
  NBA:  [[10, 12], [1, 6]],  // Oct–Jun
  WNBA: [[5, 10]],            // May–Oct
  NFL:  [[9, 12], [1, 2]],   // Sep–Feb
  MLB:  [[4, 10]],            // Apr–Oct
};

function isInSeason(sport: string): boolean {
  const spans = SEASON_MONTHS[sport];
  if (!spans) return true; // unknown sport — attempt anyway
  const month = new Date().getMonth() + 1; // 1-based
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
    logger.debug({ status: resp.status, url }, "Odds API non-OK response");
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
    // Step 1: fetch upcoming events for this sport
    const events = await fetchJson<any[]>(
      `${BASE_URL}/sports/${sportKey}/events?apiKey=${ODDS_API_KEY}`
    );

    if (!events || events.length === 0) {
      logger.info({ sport }, "Odds refresh: no upcoming events");
      await db.insert(oddsRefreshLogTable).values({
        sport, status: "success", recordsFetched: 0, triggeredBy,
      });
      return 0;
    }

    logger.info({ sport, eventCount: events.length }, "Odds refresh: fetching props for events");

    // Step 2: for each event fetch player props (cap at 10 events to save quota)
    const eventsToFetch = events.slice(0, 10);

    for (const event of eventsToFetch) {
      // Batch all markets into one request using comma-separated list
      const marketsParam = markets.join(",");
      const url = `${BASE_URL}/sports/${sportKey}/events/${event.id}/odds?apiKey=${ODDS_API_KEY}&regions=us&markets=${marketsParam}&oddsFormat=american`;
      const eventOdds = await fetchJson<any>(url);
      if (!eventOdds) continue;

      for (const bookmaker of (eventOdds.bookmakers ?? [])) {
        for (const mkt of (bookmaker.markets ?? [])) {
          for (const outcome of (mkt.outcomes ?? [])) {
            if (!outcome.description) continue;
            const line = outcome.point;
            if (line == null) continue;

            await db.insert(oddsCacheTable).values({
              sport,
              eventId: event.id,
              homeTeam: event.home_team,
              awayTeam: event.away_team,
              commenceTime: event.commence_time ? new Date(event.commence_time) : null,
              playerName: outcome.description,
              market: mkt.key,
              statType: MARKET_TO_STAT[mkt.key] ?? mkt.key,
              lineNumber: line,
              overPrice: outcome.name === "Over" ? outcome.price : null,
              underPrice: outcome.name === "Under" ? outcome.price : null,
              bookmaker: bookmaker.key,
              rawData: outcome,
            }).onConflictDoNothing();
            totalFetched++;

            await syncPropLineFromOdds(sport, outcome.description, MARKET_TO_STAT[mkt.key] ?? mkt.key, line);
          }
        }
      }
    }

    await db.insert(oddsRefreshLogTable).values({
      sport, status: "success", recordsFetched: totalFetched, triggeredBy,
    });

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
  const hr5 = calculateHitRate(logs, statKey, lineNumber);
  const hr10 = calculateHitRate(logs.slice(0, 10), statKey, lineNumber);
  const hr20 = calculateHitRate(logs, statKey, lineNumber);
  const overProb = calculateOverProb(logs, statKey, lineNumber);
  const confidence = calcConfidence(hr10, logs.length);

  const vals = logs.map((l: any) => {
    const v = l[statKey as keyof typeof l];
    return typeof v === "number" ? v : null;
  }).filter((v: any) => v !== null) as number[];
  const avg = vals.length > 0 ? vals.reduce((a: number, b: number) => a + b, 0) / vals.length : null;

  const [existing] = await db
    .select()
    .from(propLinesTable)
    .where(and(eq(propLinesTable.playerId, player.id), eq(propLinesTable.statType, statType)));

  if (existing) {
    await db.update(propLinesTable).set({
      lineNumber,
      calculatedOverProb: overProb,
      calculatedUnderProb: 100 - overProb,
      hitRateLast5: hr5,
      hitRateLast10: hr10,
      hitRateLast20: hr20,
      avgStatValue: avg ? Math.round(avg * 10) / 10 : null,
      confidence,
    }).where(eq(propLinesTable.id, existing.id));
  } else {
    await db.insert(propLinesTable).values({
      playerId: player.id,
      statType,
      lineNumber,
      calculatedOverProb: overProb,
      calculatedUnderProb: 100 - overProb,
      hitRateLast5: hr5,
      hitRateLast10: hr10,
      hitRateLast20: hr20,
      avgStatValue: avg ? Math.round(avg * 10) / 10 : null,
      confidence,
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
