export const GAME_PHASES = ["preseason", "regular", "postseason", "exhibition", "unknown"] as const;
export type GamePhase = typeof GAME_PHASES[number];
export function seasonYear(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const year = Number(value);
  return Number.isInteger(year) && year >= 1900 && year <= 2200 ? year : null;
}
export function espnMetadata(sport: string, season: { year?: unknown; type?: unknown } = {}) {
  const year = seasonYear(season.year);
  return { season: year === null ? null : sport === "NBA" ? year - 1 : year,
    phase: ({ 1: "preseason", 2: "regular", 3: "postseason", 4: "exhibition" } as Record<string, GamePhase>)[String(season.type)] ?? "unknown" };
}
export function officialBasketballMetadata(id: unknown, season: unknown) {
  const prefix = String(id).padStart(10, "0").slice(0, 3);
  return { season: seasonYear(String(season ?? "").slice(0, 4)),
    phase: ({ "001": "preseason", "002": "regular", "003": "exhibition", "004": "postseason",
      "005": "postseason", "006": "exhibition", "101": "preseason", "102": "regular",
      "103": "exhibition", "104": "postseason" } as Record<string, GamePhase>)[prefix] ?? "unknown" };
}
export function mlbMetadata(season: unknown, type: unknown) {
  return { season: seasonYear(season), phase: ({ S: "preseason", E: "exhibition", A: "exhibition",
    R: "regular", F: "postseason", D: "postseason", L: "postseason", W: "postseason", P: "postseason" } as Record<string, GamePhase>)[String(type)] ?? "unknown" };
}
export function nflverseMetadata(season: unknown, type: unknown) {
  return { season: seasonYear(season), phase: ({ PRE: "preseason", REG: "regular", WC: "postseason",
    DIV: "postseason", CON: "postseason", SB: "postseason" } as Record<string, GamePhase>)[String(type)] ?? "unknown" };
}
