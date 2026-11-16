import { espnMetadata } from "./gameSeasonMetadata";

export const LEAGUE_FEEDS = {
  NCAAM: { path: "basketball/mens-college-basketball", roster: true, singles: "" },
  NCAAW: { path: "basketball/womens-college-basketball", roster: true, singles: "" },
  NCAABB: { path: "baseball/college-baseball", roster: false, singles: "" },
  NCAASB: { path: "baseball/college-softball", roster: false, singles: "" },
  ATP: { path: "tennis/atp", roster: true, singles: "mens-singles" },
  WTA: { path: "tennis/wta", roster: true, singles: "womens-singles" },
} as const;
export type FeedLeague = keyof typeof LEAGUE_FEEDS;
export function isFeedLeague(sport: string): sport is FeedLeague {
  return Object.hasOwn(LEAGUE_FEEDS, sport);
}
export function feedId(sport: FeedLeague, kind: string, id: string) {
  return `espn:${sport.toLowerCase()}:${kind}:${id}`;
}
export function importDates(fromDate?: string, now = new Date()) {
  const from = fromDate ?? now.toISOString().slice(0, 10);
  const date = new Date(`${from}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== from) throw new Error("fromDate must be a real date (YYYY-MM-DD)");
  return Array.from({ length: 7 }, (_, i) => new Date(date.getTime() + i * 86400000).toISOString().slice(0, 10));
}

function score(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/** ESPN tennis scoreboards include both tours and doubles, even on /wta. */
export function feedCompetitions(sport: FeedLeague, data: any) {
  if (!Array.isArray(data?.events)) throw new Error("ESPN response has no events array");
  return data.events.flatMap((event: any) => {
    if (LEAGUE_FEEDS[sport].singles) {
      return (event.groupings ?? [])
        .filter((g: any) => g.grouping?.slug === LEAGUE_FEEDS[sport].singles)
        .flatMap((g: any) => (g.competitions ?? []).map((competition: any) => ({ event, competition })));
    }
    return (event.competitions ?? []).map((competition: any) => ({ event, competition }));
  }) as Array<{ event: any; competition: any }>;
}

export function parseFeedGame(sport: FeedLeague, event: any, c: any) {
  const tennis = !!LEAGUE_FEEDS[sport].singles;
  const home = c.competitors?.find((x: any) => x.homeAway === "home");
  const away = c.competitors?.find((x: any) => x.homeAway === "away");
  const homeTeam = tennis ? home?.athlete?.displayName : home?.team?.displayName;
  const awayTeam = tennis ? away?.athlete?.displayName : away?.team?.displayName;
  const startTime = new Date(c.date ?? event.date);
  if (!event.id || !c.id || !homeTeam || !awayTeam || !Number.isFinite(startTime.getTime())) return null;
  const type = c.status?.type ?? event.status?.type;
  // Retirements, walkovers, postponements and cancellations must not become ordinary finals.
  const status = type?.name === "STATUS_FINAL" ? "final" :
    type?.state === "in" ? "live" :
    /CANCEL|POSTPON|SUSPEND|RETIR|WALKOVER/.test(type?.name ?? "") ? String(type.name).replace("STATUS_", "").toLowerCase() : "scheduled";
  const metadata = espnMetadata(sport, event.season);
  return {
    externalId: feedId(sport, "game", `${event.id}:${c.id}`), sport,
    ...metadata,
    // College basketball uses ESPN's ending year; baseball/softball use the playing year.
    season: metadata.season !== null && ["NCAAM", "NCAAW"].includes(sport) ? metadata.season - 1 : metadata.season,
    // Tour rankings are not team standings; no regular-season classification for tennis.
    phase: tennis ? "unknown" as const : metadata.phase,
    date: startTime.toISOString().slice(0, 10), startTime: c.timeValid === false ? null : startTime,
    homeTeam, awayTeam, status, isCompleted: status === "final",
    // Tennis set scores belong to the tennis statistics model, not team scores.
    homeScore: tennis ? null : status === "final" || status === "live" ? score(home.score) : null,
    awayScore: tennis ? null : status === "final" || status === "live" ? score(away.score) : null,
    venue: c.venue?.fullName ?? null,
  };
}

export function parseFeedPlayer(sport: FeedLeague, athlete: any, team: string, id = athlete?.id) {
  if (!id || !athlete?.displayName || !team) return null;
  return { externalId: feedId(sport, "player", String(id)), sport,
    name: athlete.displayName as string, team,
    position: LEAGUE_FEEDS[sport].singles ? "Singles" : String(athlete.position?.abbreviation ?? "Unknown"),
    jerseyNumber: athlete.jersey == null ? null : String(athlete.jersey),
    activeStatus: true };
}

export type FeedBaseline = { values: Record<string, unknown>; protectedFields: string[] };
const comparable = (value: unknown) => value instanceof Date ? value.toISOString() : value;
/** Once a field is manually changed (including cleared), later imports cannot reclaim it. */
export function mergeFeedFields(
  current: Record<string, unknown>,
  incoming: Record<string, unknown>,
  baseline: FeedBaseline,
  forceProtectedFields: string[] = [],
) {
  const protectedFields = new Set(baseline.protectedFields);
  const forceProtected = new Set(forceProtectedFields);
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(incoming)) {
    if (!(key in baseline.values) || comparable(current[key]) !== comparable(baseline.values[key])) protectedFields.add(key);
    if (!protectedFields.has(key) && !forceProtected.has(key)) patch[key] = incoming[key];
  }
  const nextBaselineValues = { ...incoming };
  for (const key of forceProtected) {
    if (key in baseline.values) nextBaselineValues[key] = baseline.values[key];
  }
  return { patch, baseline: { values: nextBaselineValues, protectedFields: [...protectedFields] } };
}
