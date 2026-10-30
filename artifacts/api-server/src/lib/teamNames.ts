import { and, eq, ilike, inArray, or, sql, type SQLWrapper } from "drizzle-orm";

const TEAMS: Record<string, Record<string, string>> = {
  NBA: {
    ATL: "Atlanta Hawks", BOS: "Boston Celtics", BKN: "Brooklyn Nets", CHA: "Charlotte Hornets",
    CHI: "Chicago Bulls", CLE: "Cleveland Cavaliers", DAL: "Dallas Mavericks", DEN: "Denver Nuggets",
    DET: "Detroit Pistons", GSW: "Golden State Warriors", HOU: "Houston Rockets", IND: "Indiana Pacers",
    LAC: "Los Angeles Clippers", LAL: "Los Angeles Lakers", MEM: "Memphis Grizzlies", MIA: "Miami Heat",
    MIL: "Milwaukee Bucks", MIN: "Minnesota Timberwolves", NOP: "New Orleans Pelicans", NYK: "New York Knicks",
    OKC: "Oklahoma City Thunder", ORL: "Orlando Magic", PHI: "Philadelphia 76ers", PHX: "Phoenix Suns",
    POR: "Portland Trail Blazers", SAC: "Sacramento Kings", SAS: "San Antonio Spurs", TOR: "Toronto Raptors",
    UTA: "Utah Jazz", WAS: "Washington Wizards",
  },
  WNBA: {
    ATL: "Atlanta Dream", CHI: "Chicago Sky", CON: "Connecticut Sun", DAL: "Dallas Wings",
    GSV: "Golden State Valkyries", IND: "Indiana Fever", LAS: "Los Angeles Sparks", LVA: "Las Vegas Aces",
    MIN: "Minnesota Lynx", NYL: "New York Liberty", PDX: "Portland Fire", PHO: "Phoenix Mercury",
    SEA: "Seattle Storm", TOR: "Toronto Tempo", WAS: "Washington Mystics",
  },
  NFL: {
    ARI: "Arizona Cardinals", ATL: "Atlanta Falcons", BAL: "Baltimore Ravens", BUF: "Buffalo Bills",
    CAR: "Carolina Panthers", CHI: "Chicago Bears", CIN: "Cincinnati Bengals", CLE: "Cleveland Browns",
    DAL: "Dallas Cowboys", DEN: "Denver Broncos", DET: "Detroit Lions", GB: "Green Bay Packers",
    HOU: "Houston Texans", IND: "Indianapolis Colts", JAX: "Jacksonville Jaguars", KC: "Kansas City Chiefs",
    LV: "Las Vegas Raiders", LAC: "Los Angeles Chargers", LAR: "Los Angeles Rams", MIA: "Miami Dolphins",
    MIN: "Minnesota Vikings", NE: "New England Patriots", NO: "New Orleans Saints", NYG: "New York Giants",
    NYJ: "New York Jets", PHI: "Philadelphia Eagles", PIT: "Pittsburgh Steelers", SEA: "Seattle Seahawks",
    SF: "San Francisco 49ers", TB: "Tampa Bay Buccaneers", TEN: "Tennessee Titans", WAS: "Washington Commanders",
  },
  MLB: {
    ARI: "Arizona Diamondbacks", ATL: "Atlanta Braves", BAL: "Baltimore Orioles", BOS: "Boston Red Sox",
    CHC: "Chicago Cubs", CWS: "Chicago White Sox", CIN: "Cincinnati Reds", CLE: "Cleveland Guardians",
    COL: "Colorado Rockies", DET: "Detroit Tigers", HOU: "Houston Astros", KC: "Kansas City Royals",
    LAA: "Los Angeles Angels", LAD: "Los Angeles Dodgers", MIA: "Miami Marlins", MIL: "Milwaukee Brewers",
    MIN: "Minnesota Twins", NYM: "New York Mets", NYY: "New York Yankees", ATH: "Athletics",
    PHI: "Philadelphia Phillies", PIT: "Pittsburgh Pirates", SD: "San Diego Padres", SEA: "Seattle Mariners",
    SF: "San Francisco Giants", STL: "St. Louis Cardinals", TB: "Tampa Bay Rays", TEX: "Texas Rangers",
    TOR: "Toronto Blue Jays", WSH: "Washington Nationals",
  },
};
const EXTRA: Record<string, Record<string, string>> = {
  NBA: { GS: "GSW", NY: "NYK", NO: "NOP", SA: "SAS", PHO: "PHX", WSH: "WAS", UTAH: "UTA", BRK: "BKN", "LA Clippers": "LAC" },
  WNBA: { CT: "CON", CONNECTICUT: "CON", GS: "GSV", GV: "GSV", LA: "LAS", LV: "LVA", NY: "NYL", PHX: "PHO", POR: "PDX", WSH: "WAS" },
  NFL: { JAC: "JAX", OAK: "LV", SD: "LAC", LA: "LAR", WSH: "WAS", "Washington Football Team": "WAS", "Washington Redskins": "WAS", "Oakland Raiders": "LV", "San Diego Chargers": "LAC", "St. Louis Rams": "LAR" },
  MLB: { OAK: "ATH", "Oakland Athletics": "ATH", "Sacramento Athletics": "ATH", "Cleveland Indians": "CLE", CHW: "CWS", KCR: "KC", SDP: "SD", SFG: "SF", TBR: "TB", WAS: "WSH", WSN: "WSH", ANA: "LAA" },
};
const key = (name: string) => name.trim().replace(/\s+/g, " ").toUpperCase();
const maps = Object.fromEntries(Object.entries(TEAMS).map(([sport, teams]) => {
  const map = new Map<string, string>();
  for (const [abbr, name] of Object.entries(teams)) {
    map.set(key(abbr), name);
    map.set(key(name), name);
    // Unique nickname aliases, e.g. "Lakers", not ambiguous city-only aliases.
    const nickname = name.split(" ").slice(name.startsWith("Los Angeles ") || name.startsWith("New York ") || name.startsWith("Golden State ") || name.startsWith("San ") ? 2 : 1).join(" ");
    if (nickname) map.set(key(nickname), name);
  }
  for (const [alias, abbr] of Object.entries(EXTRA[sport] ?? {})) map.set(key(alias), teams[abbr]);
  return [sport, map];
}));
export function fullTeamName(sport: string, name: string): string {
  return maps[sport.toUpperCase()]?.get(key(name)) ?? name.trim();
}
export function leagueTeams(sport: string): string[] {
  return Object.values(TEAMS[sport.toUpperCase()] ?? {});
}
/** Match full-name selections against legacy abbreviations without rewriting game IDs. */
export function teamFilter(column: SQLWrapper, sportColumn: SQLWrapper, search: string) {
  const clauses = Object.entries(maps).flatMap(([sport, map]) => {
    const canonical = map.get(key(search));
    if (!canonical) return [];
    const aliases = [...map].filter(([, name]) => name === canonical).map(([alias]) => alias);
    return [and(eq(sportColumn, sport), inArray(sql`upper(trim(${column}))`, aliases))];
  });
  return or(ilike(sql`${column}`, `%${search}%`), ...clauses)!;
}
const TEAM_FIELDS = new Set(["team", "homeTeam", "awayTeam", "opponent", "playerTeam", "predictedWinner"]);
/** Preserve IDs and provider/raw payloads; normalize only public team-name fields. */
export function fullTeamNamesInResponse(value: unknown, inheritedSport = ""): unknown {
  if (Array.isArray(value)) return value.map((v) => fullTeamNamesInResponse(v, inheritedSport));
  if (!value || typeof value !== "object" || value instanceof Date) return value;
  const object = value as Record<string, unknown>;
  const game = object.game as Record<string, unknown> | undefined;
  const sport = typeof object.sport === "string" ? object.sport
    : game && typeof game.sport === "string" ? game.sport : inheritedSport;
  return Object.fromEntries(Object.entries(object).map(([field, item]) => {
    if (field === "rawData") return [field, item];
    if (field === "name" && "leagueId" in object && typeof item === "string" && sport) return [field, fullTeamName(sport, item)];
    if (TEAM_FIELDS.has(field) && typeof item === "string" && sport) return [field, fullTeamName(sport, item)];
    return [field, fullTeamNamesInResponse(item, sport)];
  }));
}
