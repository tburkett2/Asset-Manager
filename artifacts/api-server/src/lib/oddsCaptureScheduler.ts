import { pool } from "@workspace/db";
import { logger } from "./logger";
import { DETAIL_LIMIT, persistCaptureRun, type CaptureRun } from "./oddsCaptureHealth";
import { budgetReason, DAY, dueReason, emptyCaptureState, eventKey, fairEvents, MINUTE, type CaptureEvent, type CaptureState } from "./oddsCapturePolicy";

const BASE_URL = "https://api.the-odds-api.com/v4";
const SPORTS: Record<string, { key: string; markets: string[] }> = {
  NBA: { key: "basketball_nba", markets: ["player_points", "player_rebounds", "player_assists", "player_threes"] },
  WNBA: { key: "basketball_wnba", markets: ["player_points", "player_rebounds", "player_assists"] },
  NFL: { key: "americanfootball_nfl", markets: ["player_pass_yds", "player_rush_yds", "player_reception_yds", "player_receptions"] },
  MLB: { key: "baseball_mlb", markets: ["batter_hits", "pitcher_strikeouts", "batter_home_runs"] },
};

export async function runOddsCapture(
  triggeredBy: string,
  consume: (event: CaptureEvent, odds: any, capturedAt: Date) => Promise<number>,
  onlySport?: string,
): Promise<number> {
  const startedAt = new Date().toISOString();
  const client = await pool.connect();
  let locked = false;
  let total = 0;
  const reasons: Record<string, number> = {};
  let tickCredits = 0;
  const skippedEvents: CaptureRun["skippedEvents"] = [];
  let omittedEvents = 0;
  const skip = (reason: string, event?: CaptureEvent) => {
    reasons[reason] = (reasons[reason] ?? 0) + 1;
    if (event) {
      if (skippedEvents.length < DETAIL_LIMIT) skippedEvents.push({
        sport: event.sport, eventId: event.id, homeTeam: event.home_team ?? "",
        awayTeam: event.away_team ?? "", commenceTime: event.commence_time, reason,
      });
      else omittedEvents++;
    }
    logger.info({ reason, sport: event?.sport, eventId: event?.id, triggeredBy }, "Odds capture skipped");
  };
  try {
    if (!process.env.ODDS_API_KEY) { skip("missing_api_key"); return 0; }
    // Session lock covers reservation, HTTP and checkpoint; another instance or
    // manual refresh cannot spend the same budget. Released on connection loss.
    locked = (await client.query("SELECT pg_try_advisory_lock(73429001) AS locked")).rows[0].locked;
    if (!locked) { skip("refresh_in_progress"); return 0; }
    const saved = await client.query("SELECT state FROM odds_capture_state WHERE key = 'scheduler'");
    const state: CaptureState = saved.rows[0]?.state ?? emptyCaptureState();
    const save = async () => {
      await client.query(`INSERT INTO odds_capture_state (key, state) VALUES ('scheduler', $1)
        ON CONFLICT (key) DO UPDATE SET state = EXCLUDED.state`, [JSON.stringify(state)]);
    };
    const now = Date.now();
    state.charges = state.charges.filter(c => c.at > now - 30 * DAY);
    for (const [key, attempt] of Object.entries(state.attempts)) {
      if (attempt.start < now - DAY) delete state.attempts[key];
    }
    if ((state.blockedUntil ?? 0) > now) {
      skip("provider_backoff");
      for (const event of state.events) {
        if (!onlySport || event.sport === onlySport) skip(dueReason(event, state, now) ?? "provider_backoff", event);
      }
      return 0;
    }

    const request = async (path: string, event?: CaptureEvent): Promise<any | null> => {
      try {
        const response = await fetch(`${BASE_URL}${path}${path.includes("?") ? "&" : "?"}apiKey=${process.env.ODDS_API_KEY}`, {
          signal: AbortSignal.timeout(15_000),
        });
        const remaining = response.headers.get("x-requests-remaining");
        if (remaining !== null && Number.isFinite(Number(remaining)) && Number(remaining) >= 0) {
          state.remaining = Number(remaining);
        }
        if (response.status === 429 || response.status === 401 || response.status === 403) {
          const retry = response.headers.get("retry-after");
          const delay = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : (retry ? Date.parse(retry) - Date.now() : 0);
          state.blockedUntil = Date.now() + Math.max(15 * MINUTE, Number.isFinite(delay) ? delay : 0);
        }
        await save();
        if (!response.ok) {
          // Never log the URL (it contains a credential).
          skip(`provider_http_${response.status}`, event);
          return null;
        }
        return await response.json();
      } catch {
        skip("provider_request_failed", event);
        return null;
      }
    };

    // /events is quota-free. No seasonal month guesses: discover all four sports
    // including unusual postseason schedules. Persist cooldown before HTTP.
    if (!state.discoveryAt || now - state.discoveryAt >= 5 * MINUTE) {
      state.discoveryAt = now;
      await save();
      for (const [sport, config] of Object.entries(SPORTS)) {
        if ((state.blockedUntil ?? 0) > Date.now()) { skip("provider_backoff"); break; }
        const events = await request(`/sports/${config.key}/events?`);
        if (Array.isArray(events)) {
          state.events = state.events.filter(e => e.sport !== sport);
          for (const e of events) {
            if (!e || typeof e.id !== "string" || typeof e.commence_time !== "string") {
              skip("invalid_event");
              continue;
            }
            state.events.push({ ...e, sport });
          }
        } else skip("discovery_failed");
      }
      await save();
    }

    const seen = new Set<string>();
    for (const event of fairEvents(state.events, state)) {
      if (onlySport && event.sport !== onlySport) continue;
      if (seen.has(eventKey(event))) continue;
      seen.add(eventKey(event));
      const reason = dueReason(event, state, Date.now());
      if (reason) { skip(reason, event); continue; }
      const config = SPORTS[event.sport];
      if (!config) { skip("unsupported_sport", event); continue; }
      const cost = config.markets.length; // US only; no multiplied region cost
      const early = Date.parse(event.commence_time) - Date.now() > 60 * MINUTE;
      const budget = budgetReason(state, cost, tickCredits, Date.now(), early);
      if (budget) { skip(budget, event); continue; }
      // Persist the full worst-case cost BEFORE dispatch, even if the process
      // dies or the provider times out after billing the request.
      state.charges.push({ at: Date.now(), credits: cost, early });
      state.attempts[eventKey(event)] = {
        at: Date.now(), count: (state.attempts[eventKey(event)]?.count ?? 0) + 1,
        start: Date.parse(event.commence_time),
      };
      if (state.remaining !== undefined) state.remaining = Math.max(0, state.remaining - cost);
      tickCredits += cost;
      await save();
      // Check again after DB work, before dispatch, to avoid intentionally live requests.
      if (Date.parse(event.commence_time) <= Date.now()) { skip("started_before_dispatch", event); continue; }
      const odds = await request(`/sports/${config.key}/events/${encodeURIComponent(event.id)}/odds?regions=us&markets=${config.markets.join(",")}&oddsFormat=american`, event);
      const capturedAt = new Date(); // receipt time, never provider update time
      if (!odds) { skip("event_fetch_failed", event); continue; }
      if (Date.parse(event.commence_time) <= capturedAt.getTime()) { skip("started_before_receipt", event); continue; }
      try {
        const count = await consume(event, odds, capturedAt);
        total += count;
        if (!count) skip("no_eligible_quotes", event);
      } catch {
        skip("event_processing_failed", event);
      }
    }
    logger.info({ triggeredBy, total, tickCredits, remaining: state.remaining, reasons }, "Odds capture complete");
    return total;
  } catch (error) {
    skip("capture_run_failed");
    throw error;
  } finally {
    try {
      await persistCaptureRun(client, {
        startedAt, finishedAt: new Date().toISOString(), triggeredBy, sport: onlySport ?? null,
        recordsFetched: total, tickCredits, reasons, skippedEvents, omittedEvents,
      });
    } catch {
      logger.warn({ reason: "capture_health_persistence_failed" }, "Could not save capture health");
    }
    let destroy = false;
    if (locked) {
      try { await client.query("SELECT pg_advisory_unlock(73429001)"); }
      catch { destroy = true; }
    }
    client.release(destroy);
  }
}
