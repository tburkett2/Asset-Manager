import { Router, type IRouter } from "express";
import { eq, and, isNotNull, gte, lt, lte } from "drizzle-orm";
import { fullTeamName, leagueTeams } from "../lib/teamNames";
import { resolveSeason, availableSeasons, countsInStandings } from "../lib/seasons";
import { db, gamesTable } from "@workspace/db";
import { GetSeasonStandingsParams, GetSeasonStandingsResponse, GetStandingSeasonsResponse } from "@workspace/api-zod";

const router: IRouter = Router();

// Canonical full team names keyed by every known abbreviation/alias per sport.
// Both the abbreviation AND the full name must map to the same canonical string
// so that seeded data (full names) and live-imported data (abbreviations) merge.
const TEAM_ALIASES: Record<string, Record<string, string>> = {
  NBA: {
    // Eastern
    "BOS": "Boston Celtics",           "Boston Celtics": "Boston Celtics",
    "BKN": "Brooklyn Nets",            "Brooklyn Nets": "Brooklyn Nets",
    "NYK": "New York Knicks",          "New York Knicks": "New York Knicks",
    "PHI": "Philadelphia 76ers",       "Philadelphia 76ers": "Philadelphia 76ers",
    "TOR": "Toronto Raptors",          "Toronto Raptors": "Toronto Raptors",
    "CHI": "Chicago Bulls",            "Chicago Bulls": "Chicago Bulls",
    "CLE": "Cleveland Cavaliers",      "Cleveland Cavaliers": "Cleveland Cavaliers",
    "DET": "Detroit Pistons",          "Detroit Pistons": "Detroit Pistons",
    "IND": "Indiana Pacers",           "Indiana Pacers": "Indiana Pacers",
    "MIL": "Milwaukee Bucks",          "Milwaukee Bucks": "Milwaukee Bucks",
    "ATL": "Atlanta Hawks",            "Atlanta Hawks": "Atlanta Hawks",
    "CHA": "Charlotte Hornets",        "Charlotte Hornets": "Charlotte Hornets",
    "MIA": "Miami Heat",               "Miami Heat": "Miami Heat",
    "ORL": "Orlando Magic",            "Orlando Magic": "Orlando Magic",
    "WAS": "Washington Wizards",       "Washington Wizards": "Washington Wizards",
    // Western
    "DEN": "Denver Nuggets",           "Denver Nuggets": "Denver Nuggets",
    "MIN": "Minnesota Timberwolves",   "Minnesota Timberwolves": "Minnesota Timberwolves",
    "OKC": "Oklahoma City Thunder",    "Oklahoma City Thunder": "Oklahoma City Thunder",
    "POR": "Portland Trail Blazers",   "Portland Trail Blazers": "Portland Trail Blazers",
    "UTA": "Utah Jazz",                "Utah Jazz": "Utah Jazz",
    "GSW": "Golden State Warriors",    "GS": "Golden State Warriors", "Golden State Warriors": "Golden State Warriors",
    "LAC": "LA Clippers",              "LA Clippers": "LA Clippers",
    "LAL": "Los Angeles Lakers",       "Los Angeles Lakers": "Los Angeles Lakers",
    "PHX": "Phoenix Suns",             "PHO": "Phoenix Suns", "Phoenix Suns": "Phoenix Suns",
    "SAC": "Sacramento Kings",         "Sacramento Kings": "Sacramento Kings",
    "DAL": "Dallas Mavericks",         "Dallas Mavericks": "Dallas Mavericks",
    "HOU": "Houston Rockets",          "Houston Rockets": "Houston Rockets",
    "MEM": "Memphis Grizzlies",        "Memphis Grizzlies": "Memphis Grizzlies",
    "NOP": "New Orleans Pelicans",     "New Orleans Pelicans": "New Orleans Pelicans",
    "SAS": "San Antonio Spurs",        "San Antonio Spurs": "San Antonio Spurs",
  },
  NFL: {
    "BUF": "Buffalo Bills",            "Buffalo Bills": "Buffalo Bills",
    "MIA": "Miami Dolphins",           "Miami Dolphins": "Miami Dolphins",
    "NE":  "New England Patriots",     "New England Patriots": "New England Patriots",
    "NYJ": "New York Jets",            "New York Jets": "New York Jets",
    "BAL": "Baltimore Ravens",         "Baltimore Ravens": "Baltimore Ravens",
    "CIN": "Cincinnati Bengals",       "Cincinnati Bengals": "Cincinnati Bengals",
    "CLE": "Cleveland Browns",         "Cleveland Browns": "Cleveland Browns",
    "PIT": "Pittsburgh Steelers",      "Pittsburgh Steelers": "Pittsburgh Steelers",
    "HOU": "Houston Texans",           "Houston Texans": "Houston Texans",
    "IND": "Indianapolis Colts",       "Indianapolis Colts": "Indianapolis Colts",
    "JAX": "Jacksonville Jaguars",     "Jacksonville Jaguars": "Jacksonville Jaguars",
    "TEN": "Tennessee Titans",         "Tennessee Titans": "Tennessee Titans",
    "DEN": "Denver Broncos",           "Denver Broncos": "Denver Broncos",
    "KC":  "Kansas City Chiefs",       "Kansas City Chiefs": "Kansas City Chiefs",
    "LV":  "Las Vegas Raiders",        "Las Vegas Raiders": "Las Vegas Raiders",
    "LAC": "Los Angeles Chargers",     "Los Angeles Chargers": "Los Angeles Chargers",
    "DAL": "Dallas Cowboys",           "Dallas Cowboys": "Dallas Cowboys",
    "NYG": "New York Giants",          "New York Giants": "New York Giants",
    "PHI": "Philadelphia Eagles",      "Philadelphia Eagles": "Philadelphia Eagles",
    "WSH": "Washington Commanders",    "Washington Commanders": "Washington Commanders",
    "CHI": "Chicago Bears",            "Chicago Bears": "Chicago Bears",
    "DET": "Detroit Lions",            "Detroit Lions": "Detroit Lions",
    "GB":  "Green Bay Packers",        "Green Bay Packers": "Green Bay Packers",
    "MIN": "Minnesota Vikings",        "Minnesota Vikings": "Minnesota Vikings",
    "ATL": "Atlanta Falcons",          "Atlanta Falcons": "Atlanta Falcons",
    "CAR": "Carolina Panthers",        "Carolina Panthers": "Carolina Panthers",
    "NO":  "New Orleans Saints",       "New Orleans Saints": "New Orleans Saints",
    "TB":  "Tampa Bay Buccaneers",     "Tampa Bay Buccaneers": "Tampa Bay Buccaneers",
    "ARI": "Arizona Cardinals",        "Arizona Cardinals": "Arizona Cardinals",
    "LAR": "Los Angeles Rams",         "Los Angeles Rams": "Los Angeles Rams",
    "SF":  "San Francisco 49ers",      "San Francisco 49ers": "San Francisco 49ers",
    "SEA": "Seattle Seahawks",         "Seattle Seahawks": "Seattle Seahawks",
  },
  MLB: {
    "BAL": "Baltimore Orioles",        "Baltimore Orioles": "Baltimore Orioles",
    "BOS": "Boston Red Sox",           "Boston Red Sox": "Boston Red Sox",
    "NYY": "New York Yankees",         "New York Yankees": "New York Yankees",
    "TB":  "Tampa Bay Rays",           "Tampa Bay Rays": "Tampa Bay Rays",
    "TOR": "Toronto Blue Jays",        "Toronto Blue Jays": "Toronto Blue Jays",
    "CWS": "Chicago White Sox",        "Chicago White Sox": "Chicago White Sox",
    "CLE": "Cleveland Guardians",      "Cleveland Guardians": "Cleveland Guardians",
    "DET": "Detroit Tigers",           "Detroit Tigers": "Detroit Tigers",
    "KC":  "Kansas City Royals",       "Kansas City Royals": "Kansas City Royals",
    "MIN": "Minnesota Twins",          "Minnesota Twins": "Minnesota Twins",
    "HOU": "Houston Astros",           "Houston Astros": "Houston Astros",
    "LAA": "Los Angeles Angels",       "Los Angeles Angels": "Los Angeles Angels",
    "OAK": "Oakland Athletics",        "Oakland Athletics": "Oakland Athletics",
    "SEA": "Seattle Mariners",         "Seattle Mariners": "Seattle Mariners",
    "TEX": "Texas Rangers",            "Texas Rangers": "Texas Rangers",
    "ATL": "Atlanta Braves",           "Atlanta Braves": "Atlanta Braves",
    "MIA": "Miami Marlins",            "Miami Marlins": "Miami Marlins",
    "NYM": "New York Mets",            "New York Mets": "New York Mets",
    "PHI": "Philadelphia Phillies",    "Philadelphia Phillies": "Philadelphia Phillies",
    "WSH": "Washington Nationals",     "Washington Nationals": "Washington Nationals",
    "CHC": "Chicago Cubs",             "Chicago Cubs": "Chicago Cubs",
    "CIN": "Cincinnati Reds",          "Cincinnati Reds": "Cincinnati Reds",
    "MIL": "Milwaukee Brewers",        "Milwaukee Brewers": "Milwaukee Brewers",
    "PIT": "Pittsburgh Pirates",       "Pittsburgh Pirates": "Pittsburgh Pirates",
    "STL": "St. Louis Cardinals",      "St. Louis Cardinals": "St. Louis Cardinals",
    "ARI": "Arizona Diamondbacks",     "Arizona Diamondbacks": "Arizona Diamondbacks",
    "COL": "Colorado Rockies",         "Colorado Rockies": "Colorado Rockies",
    "LAD": "Los Angeles Dodgers",      "Los Angeles Dodgers": "Los Angeles Dodgers",
    "SD":  "San Diego Padres",         "San Diego Padres": "San Diego Padres",
    "SF":  "San Francisco Giants",     "San Francisco Giants": "San Francisco Giants",
  },
  WNBA: {
    "ATL": "Atlanta Dream",            "Atlanta Dream": "Atlanta Dream",
    "CHI": "Chicago Sky",              "Chicago Sky": "Chicago Sky",
    "CON": "Connecticut Sun",          "Connecticut Sun": "Connecticut Sun",
    "DAL": "Dallas Wings",             "Dallas Wings": "Dallas Wings",
    "GV":  "Golden State Valkyries",   "GS": "Golden State Valkyries", "Golden State Valkyries": "Golden State Valkyries",
    "IND": "Indiana Fever",            "Indiana Fever": "Indiana Fever",
    "LA":  "Los Angeles Sparks",       "Los Angeles Sparks": "Los Angeles Sparks",
    "LV":  "Las Vegas Aces",           "Las Vegas Aces": "Las Vegas Aces",
    "MIN": "Minnesota Lynx",           "Minnesota Lynx": "Minnesota Lynx",
    "NY":  "New York Liberty",         "New York Liberty": "New York Liberty",
    "PHX": "Phoenix Mercury",          "Phoenix Mercury": "Phoenix Mercury",
    "POR": "Portland Fire",            "Portland Fire": "Portland Fire",
    "SEA": "Seattle Storm",            "Seattle Storm": "Seattle Storm",
    "TOR": "Toronto Tempo",            "Toronto Tempo": "Toronto Tempo",
    "WSH": "Washington Mystics",       "Washington Mystics": "Washington Mystics",
  },
};

function normalizeTeam(sport: string, name: string): string {
  return fullTeamName(sport, name);
}

router.get("/standings/:sport/seasons", (req, res): void => {
  const sport = (req.params["sport"] as string).toUpperCase();
  if (!leagueTeams(sport).length) { res.status(400).json({ error: "Unsupported sport" }); return; }
  res.json(GetStandingSeasonsResponse.parse(availableSeasons(sport)));
});

router.get(["/standings/:sport", "/standings/:sport/seasons/:season"], async (req, res): Promise<void> => {
  const parsed = GetSeasonStandingsParams.safeParse({ ...req.params, season: req.params["season"] ?? "current" });
  if (!parsed.success) { res.status(400).json({ error: "Invalid sport or season" }); return; }
  const sport = (req.params["sport"] as string).toUpperCase();
  if (!leagueTeams(sport).length) { res.status(400).json({ error: "Unsupported sport" }); return; }
  let season;
  try { season = resolveSeason(sport, req.params["season"] as string | undefined); }
  catch (error) { res.status(error instanceof RangeError ? 400 : 503).json({ error: (error as Error).message }); return; }

  const games = await db
    .select()
    .from(gamesTable)
    .where(and(eq(gamesTable.sport, sport), gte(gamesTable.date, season.start),
      lt(gamesTable.date, season.end), lte(gamesTable.date, season.today),
      isNotNull(gamesTable.homeScore), isNotNull(gamesTable.awayScore)))
    .orderBy(gamesTable.date);

  type TeamStats = {
    team: string;
    sport: string;
    wins: number;
    losses: number;
    gamesPlayed: number;
    pointsFor: number;
    pointsAgainst: number;
    results: ("W" | "L" | "T")[];
  };

  const map = new Map<string, TeamStats>();

  const ensure = (rawTeam: string) => {
    const team = normalizeTeam(sport, rawTeam);
    if (!map.has(team)) {
      map.set(team, { team, sport: sport.toUpperCase(), wins: 0, losses: 0, gamesPlayed: 0, pointsFor: 0, pointsAgainst: 0, results: [] });
    }
    return map.get(team)!;
  };

  // Conference/All-Star placeholder entries — skip them
  const actualTeams = new Set(leagueTeams(sport));
  // Keep the current-season zero-record view; historical tables show participants only.
  if (season.today < season.end) for (const team of actualTeams) ensure(team);
  const SKIP_TEAMS = new Set(["AFC", "NFC", "AL", "NL", "American League", "National League", "TBD", "tbd", "TBA", "tba"]);

  for (const g of games) {
    if (!countsInStandings(g, season, sport)) continue;
    if (!actualTeams.has(normalizeTeam(sport, g.homeTeam)) || !actualTeams.has(normalizeTeam(sport, g.awayTeam))) continue;
    if (SKIP_TEAMS.has(g.homeTeam) || SKIP_TEAMS.has(g.awayTeam)) continue;
    if (g.homeScore === null || g.homeScore === undefined || g.awayScore === null || g.awayScore === undefined) continue;
    if (g.homeScore === g.awayScore && sport !== "NFL") continue;
    const home = ensure(g.homeTeam);
    const away = ensure(g.awayTeam);
    home.gamesPlayed++;
    away.gamesPlayed++;
    home.pointsFor += g.homeScore;
    home.pointsAgainst += g.awayScore;
    away.pointsFor += g.awayScore;
    away.pointsAgainst += g.homeScore;
    if (g.homeScore > g.awayScore) {
      home.wins++;
      home.results.push("W");
      away.losses++;
      away.results.push("L");
    } else if (g.homeScore < g.awayScore) {
      home.losses++;
      home.results.push("L");
      away.wins++;
      away.results.push("W");
    } else {
      home.results.push("T");
      away.results.push("T");
    }
  }

  const standings = Array.from(map.values())
    .map((s) => {
      const last5 = s.results.slice(-5);
      const streakChar = last5[last5.length - 1] ?? "—";
      let count = 0;
      for (let i = last5.length - 1; i >= 0; i--) {
        if (last5[i] === streakChar) count++;
        else break;
      }
      return {
        team: s.team,
        sport: s.sport,
        wins: s.wins,
        losses: s.losses,
        gamesPlayed: s.gamesPlayed,
        winPct: s.gamesPlayed > 0 ? parseFloat(((s.wins + (s.gamesPlayed - s.wins - s.losses) * 0.5) / s.gamesPlayed).toFixed(3)) : 0,
        pointsFor: s.gamesPlayed > 0 ? parseFloat((s.pointsFor / s.gamesPlayed).toFixed(1)) : 0,
        pointsAgainst: s.gamesPlayed > 0 ? parseFloat((s.pointsAgainst / s.gamesPlayed).toFixed(1)) : 0,
        streak: count ? `${streakChar}${count}` : "—",
      };
    })
    .sort((a, b) => b.winPct - a.winPct || b.wins - a.wins);

  res.json(GetSeasonStandingsResponse.parse(standings));
});

export default router;
