import { logger } from "./logger";

export const WNBA_TEAM_FULL_NAMES: Record<string, string> = {
  ATL: "Atlanta Dream",
  CHI: "Chicago Sky",
  CON: "Connecticut Sun",
  DAL: "Dallas Wings",
  GSV: "Golden State Valkyries",
  IND: "Indiana Fever",
  LAS: "Los Angeles Sparks",
  LVA: "Las Vegas Aces",
  MIN: "Minnesota Lynx",
  NYL: "New York Liberty",
  PDX: "Portland Fire",
  PHO: "Phoenix Mercury",
  SEA: "Seattle Storm",
  TOR: "Toronto Tempo",
  WAS: "Washington Mystics",
};

export function resolveWnbaTeamName(abbr: string): string {
  const key = abbr.toUpperCase();
  if (!(key in WNBA_TEAM_FULL_NAMES)) {
    logger.warn(
      { wnbaTeamCode: key },
      `Unknown WNBA team code "${key}" — add it to WNBA_TEAM_FULL_NAMES in lib/wnbaTeams.ts`,
    );
  }
  return WNBA_TEAM_FULL_NAMES[key] ?? abbr;
}
