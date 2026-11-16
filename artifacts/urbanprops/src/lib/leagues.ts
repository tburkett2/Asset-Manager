export const LEAGUES = [
  { code: "NBA", label: "NBA" },
  { code: "WNBA", label: "WNBA" },
  { code: "NFL", label: "NFL" },
  { code: "MLB", label: "MLB" },
  { code: "NCAAM", label: "Men's College Basketball" },
  { code: "NCAAW", label: "Women's College Basketball" },
  { code: "WTA", label: "Women's Tennis" },
  { code: "ATP", label: "Men's Tennis" },
  { code: "NCAASB", label: "College Softball" },
  { code: "NCAABB", label: "College Baseball" },
] as const;

export const LEAGUE_CODES = LEAGUES.map(({ code }) => code);
export const leagueLabel = (code: string) => LEAGUES.find(l => l.code === code)?.label ?? code;
export const isBasketballLeague = (code: string) => ["NBA", "WNBA", "NCAAM", "NCAAW"].includes(code);
export const isBaseballLeague = (code: string) => ["MLB", "NCAABB", "NCAASB"].includes(code);
export const isTennisLeague = (code: string) => ["ATP", "WTA"].includes(code);
