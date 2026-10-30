import { pool } from "@workspace/db";
import { DAY, LIMITS, type CaptureState } from "./oddsCapturePolicy";

export const RUN_LIMIT = 30;
export const DETAIL_LIMIT = 200;
export interface CaptureRun {
  startedAt: string;
  finishedAt: string;
  triggeredBy: string;
  sport: string | null;
  recordsFetched: number;
  tickCredits: number;
  reasons: Record<string, number>;
  skippedEvents: { sport: string; eventId: string; homeTeam: string; awayTeam: string; commenceTime: string; reason: string }[];
  omittedEvents: number;
}

// A separate row avoids overwriting the scheduler's quota reservations.
// The atomic upsert also retains concurrent "already running" invocations.
export async function persistCaptureRun(client: { query: Function }, run: CaptureRun) {
  await client.query(`INSERT INTO odds_capture_state (key, state) VALUES ('health', $1::jsonb)
    ON CONFLICT (key) DO UPDATE SET state = (
      SELECT COALESCE(jsonb_agg(item ORDER BY item->>'finishedAt' DESC), '[]'::jsonb)
      FROM (SELECT item FROM jsonb_array_elements(EXCLUDED.state || odds_capture_state.state) item
        ORDER BY item->>'finishedAt' DESC LIMIT ${RUN_LIMIT}) recent
    )`, [JSON.stringify([run])]);
}

export function captureBudget(state: CaptureState | undefined, now = Date.now()) {
  const charges = state?.charges ?? [];
  return {
    available: !!state,
    dailyCredits: charges.filter(c => c.at > now - DAY).reduce((sum, c) => sum + c.credits, 0),
    monthlyCredits: charges.filter(c => c.at > now - 30 * DAY).reduce((sum, c) => sum + c.credits, 0),
    earlyCredits: charges.filter(c => c.early && c.at > now - DAY).reduce((sum, c) => sum + c.credits, 0),
    providerRemaining: state?.remaining ?? null,
    blockedUntil: state?.blockedUntil && state.blockedUntil > now ? new Date(state.blockedUntil).toISOString() : null,
    dailyLimit: LIMITS.dayCredits, monthlyLimit: LIMITS.monthCredits,
    earlyLimit: LIMITS.earlyCredits, tickLimit: LIMITS.tickCredits, providerReserve: LIMITS.reserve,
  };
}

export async function getCaptureHealth() {
  const result = await pool.query("SELECT key, state FROM odds_capture_state WHERE key IN ('scheduler', 'health')");
  const state = result.rows.find(r => r.key === "scheduler")?.state as CaptureState | undefined;
  const runs = (result.rows.find(r => r.key === "health")?.state ?? []) as CaptureRun[];
  return { runs, budget: captureBudget(state), checkedAt: new Date().toISOString() };
}
