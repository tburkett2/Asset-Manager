import { fullTeamName } from "./teamNames";

export const STAT_FIELDS = [
  "minutesPlayed", "points", "rebounds", "assists", "steals", "blocks", "turnovers",
  "threePointersMade", "threePointAttempts", "fieldGoalsMade", "fieldGoalAttempts",
  "freeThrowsMade", "freeThrowAttempts", "offensiveRebounds", "defensiveRebounds",
  "personalFouls", "plusMinus", "passingYards", "passingTouchdowns", "rushingYards",
  "rushingTouchdowns", "receivingYards", "receptions", "receivingTouchdowns",
  "interceptions", "atBats", "hits", "homeRuns", "rbi", "strikeoutsAsHitter",
  "walks", "inningsPitched", "strikeoutsAsPitcher", "earnedRuns",
] as const;
export const numeric = (value: unknown): number | null => {
  if (value === null || value === undefined || String(value).trim() === "" || String(value) === "--") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};
export const wholeNumber = (value: unknown): number | null => {
  const number = numeric(value);
  return number === null ? null : Math.trunc(number);
};
export function basketballStats(s: Record<string, unknown>) {
  return {
    threePointAttempts: numeric(s.threePointersAttempted),
    freeThrowsMade: numeric(s.freeThrowsMade), freeThrowAttempts: numeric(s.freeThrowsAttempted),
    offensiveRebounds: numeric(s.reboundsOffensive), defensiveRebounds: numeric(s.reboundsDefensive),
    personalFouls: numeric(s.foulsPersonal), plusMinus: numeric(s.plusMinusPoints ?? s.plusMinus),
  };
}
export function espnBasketballStats(keys: string[], values: string[]) {
  const get = (...names: string[]) => names.map(n => values[keys.indexOf(n)]).find(v => v !== undefined);
  const fraction = (v: unknown) => String(v ?? "").split(/[-/]/).map(numeric);
  const three = fraction(get("threePointFieldGoalsMade-threePointFieldGoalsAttempted"));
  const free = fraction(get("freeThrowsMade-freeThrowsAttempted"));
  return {
    threePointAttempts: three[1] ?? null, freeThrowsMade: free[0] ?? null, freeThrowAttempts: free[1] ?? null,
    offensiveRebounds: numeric(get("offensiveRebounds")), defensiveRebounds: numeric(get("defensiveRebounds")),
    personalFouls: numeric(get("fouls", "personalFouls")), plusMinus: numeric(get("plusMinus")),
  };
}
const nameKey = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "")
  .toLowerCase().replace(/[^a-z0-9]/g, "");
/** Never equate an NBA person ID with an ESPN ID; refuse ambiguous names. */
export function playerResolver(players: { id: number; name: string; externalId?: string | null; team?: string }[], sport: string) {
  return (name: string, providerId?: string, team?: string): number | undefined => {
    const exact = providerId ? players.filter(p => p.externalId === providerId) : [];
    if (exact.length === 1) return exact[0].id;
    const matches = players.filter(p => nameKey(p.name) === nameKey(name));
    if (matches.length === 1) return matches[0].id;
    const sameTeam = matches.filter(p => team && p.team && fullTeamName(sport, p.team) === fullTeamName(sport, team));
    return sameTeam.length === 1 ? sameTeam[0].id : undefined;
  };
}
export function teamSide(sport: string, name: string, home: string, away: string) {
  const canonical = fullTeamName(sport, name);
  if (canonical === fullTeamName(sport, home)) return "home";
  if (canonical === fullTeamName(sport, away)) return "away";
  throw new Error(`Provider team ${name} does not match this game`);
}
/** Automatic corrections can change only fields still equal to our previous import. */
export function mergeImportedStats(existing: any, incoming: any, source: string, checkedAt: string) {
  const baseline = existing?.importBaseline;
  const protectedFields = new Set<string>(baseline?.protectedFields ?? []);
  const values: Record<string, number> = { ...baseline?.values };
  const updates: Partial<Record<typeof STAT_FIELDS[number], number>> = {};
  for (const field of STAT_FIELDS) {
    const parsed = numeric(incoming[field]);
    const next = field === "points" && parsed !== null ? Math.trunc(parsed) : parsed;
    if (next === null) continue; // Missing provider values never erase recorded data.
    const current = existing?.[field];
    if (existing && ((field in (baseline?.values ?? {}) && current !== baseline.values[field]) ||
      (!(field in (baseline?.values ?? {})) && current != null))) protectedFields.add(field);
    if (!protectedFields.has(field)) updates[field] = next;
    values[field] = next;
  }
  return { ...updates, importBaseline: { source, checkedAt, values, protectedFields: [...protectedFields] } };
}
export function validateBasketballRows(rows: any[], homeScore: number | null, awayScore: number | null) {
  for (const side of ["home", "away"]) {
    const players = rows.filter(r => r.homeAway === side);
    if (players.length < 5) throw new Error(`${side}: fewer than five matched players`);
    const expected = side === "home" ? homeScore : awayScore;
    if (expected === null || players.some(p => numeric(p.points) === null) ||
        players.reduce((sum, p) => sum + Number(p.points), 0) !== expected) {
      throw new Error(`${side}: player points do not match the recorded final score; refresh the schedule`);
    }
    for (const p of players) {
      for (const [made, attempted] of [["fieldGoalsMade", "fieldGoalAttempts"], ["threePointersMade", "threePointAttempts"], ["freeThrowsMade", "freeThrowAttempts"]]) {
        if (p[made] != null && p[attempted] != null && Number(p[made]) > Number(p[attempted])) throw new Error("Made shots exceed attempts");
      }
      if (p.offensiveRebounds != null && p.defensiveRebounds != null && p.rebounds != null &&
        Number(p.offensiveRebounds) + Number(p.defensiveRebounds) !== Number(p.rebounds)) throw new Error("Rebound totals do not reconcile");
      for (const field of STAT_FIELDS) {
        if (p[field] != null && (numeric(p[field]) === null || (field !== "plusMinus" && Number(p[field]) < 0))) throw new Error(`Invalid ${field}`);
      }
    }
  }
}
