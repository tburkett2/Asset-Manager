export const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;
// Credits: one region × requested markets. Failed/empty calls are conservatively
// charged too. These limits apply to admin, startup and cron together.
export const LIMITS = { tickCredits: 48, dayCredits: 200, earlyCredits: 100, monthCredits: 5000, reserve: 25 };

export interface CaptureEvent {
  id: string;
  sport: string;
  commence_time: string;
  home_team: string;
  away_team: string;
}
export interface CaptureState {
  discoveryAt?: number;
  events: CaptureEvent[];
  attempts: Record<string, { at: number; count: number; start: number }>;
  charges: { at: number; credits: number; early?: boolean }[];
  remaining?: number;
  blockedUntil?: number;
}
export const emptyCaptureState = (): CaptureState => ({ events: [], attempts: {}, charges: [] });
export const eventKey = (event: CaptureEvent) => `${event.sport}:${event.id}`;

export function dueReason(event: CaptureEvent, state: CaptureState, now: number): string | null {
  const start = Date.parse(event.commence_time);
  if (!event.id || !Number.isFinite(start)) return "invalid_event";
  const until = start - now;
  if (until <= 0) return "already_started";
  if (until > DAY) return "outside_24h_window";
  const last = state.attempts[eventKey(event)];
  const cadence = until <= 60 * MINUTE ? 15 * MINUTE : until <= 6 * 60 * MINUTE ? 60 * MINUTE : 6 * 60 * MINUTE;
  if (last && now - last.at < cadence) return "not_due";
  return null;
}

export function fairEvents(events: CaptureEvent[], state: CaptureState): CaptureEvent[] {
  // Fewest attempts first across ALL sports, then earliest start. Once a game
  // gets a turn it moves behind untouched games, including those beyond ten.
  return [...events].sort((a, b) =>
    (state.attempts[eventKey(a)]?.count ?? 0) - (state.attempts[eventKey(b)]?.count ?? 0)
    || Date.parse(a.commence_time) - Date.parse(b.commence_time)
    || eventKey(a).localeCompare(eventKey(b)));
}

export function budgetReason(state: CaptureState, cost: number, tickCredits: number, now: number, early = false): string | null {
  if ((state.blockedUntil ?? 0) > now) return "provider_backoff";
  if (tickCredits + cost > LIMITS.tickCredits) return "tick_budget";
  const daily = state.charges.filter(c => c.at > now - DAY).reduce((n, c) => n + c.credits, 0);
  const monthly = state.charges.filter(c => c.at > now - 30 * DAY).reduce((n, c) => n + c.credits, 0);
  if (daily + cost > LIMITS.dayCredits) return "daily_budget";
  if (monthly + cost > LIMITS.monthCredits) return "monthly_budget";
  const earlySpent = state.charges.filter(c => c.early && c.at > now - DAY).reduce((n, c) => n + c.credits, 0);
  if (early && earlySpent + cost > LIMITS.earlyCredits) return "reserved_for_final_hour";
  if (state.remaining !== undefined && state.remaining - cost < LIMITS.reserve) return "provider_quota_reserve";
  return null;
}
