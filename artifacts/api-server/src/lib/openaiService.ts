import OpenAI from "openai";
import { db, propLinesTable, playerGameLogsTable, playersTable, gamesTable, teamsTable, leaguesTable } from "@workspace/db";
import { eq, and, or } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { getStatValue } from "./probEngine";

const openai = new OpenAI({
  apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY ?? process.env.OPENAI_API_KEY,
  baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
});

export async function buildParlayAnalysis(legs: Array<{
  playerId: number;
  playerName?: string;
  statType: string;
  lineNumber: number;
  pick: string;
}>) {
  // Gather context for each leg
  const legData = await Promise.all(legs.map(async (leg) => {
    const [player] = await db.select().from(playersTable).where(eq(playersTable.id, leg.playerId));
    const [propLine] = await db.select().from(propLinesTable)
      .where(and(eq(propLinesTable.playerId, leg.playerId), eq(propLinesTable.statType, leg.statType)));

    const logs = await db.select().from(playerGameLogsTable)
      .where(eq(playerGameLogsTable.playerId, leg.playerId))
      .orderBy(sql`${playerGameLogsTable.gameDate} DESC`)
      .limit(10);

    const statKey = leg.statType === "threes" ? "threePointersMade"
      : leg.statType === "passing_yards" ? "passingYards"
      : leg.statType === "rushing_yards" ? "rushingYards"
      : leg.statType === "receiving_yards" ? "receivingYards"
      : leg.statType === "strikeouts" ? "strikeoutsAsPitcher"
      : leg.statType;

    const recentVals = logs.map((l) => getStatValue(l, statKey)).filter((v): v is number => v !== null);
    const avg = recentVals.length > 0 ? recentVals.reduce((a, b) => a + b, 0) / recentVals.length : 0;
    const hitRate = propLine?.hitRateLast10 ?? 0.5;

    return {
      player: player?.name ?? leg.playerName ?? `Player ${leg.playerId}`,
      team: player?.team ?? "",
      sport: player?.sport ?? "",
      statType: leg.statType,
      lineNumber: leg.lineNumber,
      pick: leg.pick,
      avg: Math.round(avg * 10) / 10,
      hitRate,
      confidence: propLine?.confidence ?? "MEDIUM",
      overProb: propLine?.calculatedOverProb ?? 50,
      recentValues: recentVals.slice(0, 5),
    };
  }));

  const prompt = `You are an expert sports analytics AI for UrbanProps. Analyze this parlay and provide detailed insights.

Parlay Legs:
${legData.map((l, i) => `
Leg ${i + 1}: ${l.player} (${l.team} - ${l.sport})
  - Stat: ${l.statType} ${l.pick.toUpperCase()} ${l.lineNumber}
  - Season avg (L10): ${l.avg}
  - Hit rate L10: ${Math.round(l.hitRate * 100)}%
  - Over probability: ${l.overProb}%
  - Recent games: [${l.recentValues.join(", ")}]
  - Confidence: ${l.confidence}
`).join("")}

Respond with a JSON object:
{
  "overallConfidence": <0-100 number>,
  "recommendation": "<STRONG PLAY | LEAN | SKIP | FADE>",
  "analysis": "<2-3 sentence overall parlay analysis>",
  "warnings": ["<any correlation risks or red flags>"],
  "legInsights": ["<one insight per leg, same order>"]
}`;

  const response = await openai.chat.completions.create({
    model: "gpt-5-mini",
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" },
    max_completion_tokens: 8192,
  });

  const parsed = JSON.parse(response.choices[0]?.message?.content || "{}");

  return {
    overallConfidence: parsed.overallConfidence ?? 50,
    recommendation: parsed.recommendation ?? "SKIP",
    analysis: parsed.analysis ?? "",
    warnings: parsed.warnings ?? [],
    legs: legData.map((l, i) => ({
      playerId: legs[i].playerId,
      playerName: l.player,
      statType: l.statType,
      lineNumber: l.lineNumber,
      pick: l.pick,
      confidence: l.overProb,
      hitRate: l.hitRate,
      insight: parsed.legInsights?.[i] ?? "",
    })),
  };
}

export async function predictTeamMatchup(input: {
  sport: string;
  homeTeam: string;
  awayTeam: string;
}) {
  // Get all completed games for these two teams
  const allGames = await db.select().from(gamesTable)
    .where(
      and(
        eq(gamesTable.sport, input.sport),
        eq(gamesTable.isCompleted, true)
      )
    )
    .orderBy(sql`${gamesTable.date} DESC`)
    .limit(200);

  const homeTeam = input.homeTeam;
  const awayTeam = input.awayTeam;

  // Head-to-head games
  const h2h = allGames.filter(
    (g) => (g.homeTeam === homeTeam && g.awayTeam === awayTeam) ||
            (g.homeTeam === awayTeam && g.awayTeam === homeTeam)
  );

  // Recent form — last 10 games for each team
  const homeGames = allGames.filter(
    (g) => g.homeTeam === homeTeam || g.awayTeam === homeTeam
  ).slice(0, 10);
  const awayGames = allGames.filter(
    (g) => g.homeTeam === awayTeam || g.awayTeam === awayTeam
  ).slice(0, 10);

  // Compute offensive/defensive ratings (points scored/allowed per game)
  function teamRatings(games: typeof allGames, team: string) {
    if (!games.length) return { offRating: 0, defRating: 0, wins: 0, losses: 0 };
    let totalScored = 0, totalAllowed = 0, wins = 0, losses = 0;
    for (const g of games) {
      const isHome = g.homeTeam === team;
      const scored = isHome ? (g.homeScore ?? 0) : (g.awayScore ?? 0);
      const allowed = isHome ? (g.awayScore ?? 0) : (g.homeScore ?? 0);
      totalScored += scored;
      totalAllowed += allowed;
      if (scored > allowed) wins++;
      else if (scored < allowed) losses++;
    }
    return {
      offRating: Math.round((totalScored / games.length) * 10) / 10,
      defRating: Math.round((totalAllowed / games.length) * 10) / 10,
      wins,
      losses,
    };
  }

  const homeRatings = teamRatings(homeGames, homeTeam);
  const awayRatings = teamRatings(awayGames, awayTeam);

  // H2H record
  let homeH2HWins = 0, awayH2HWins = 0;
  for (const g of h2h) {
    if (!g.homeScore || !g.awayScore) continue;
    if (g.homeTeam === homeTeam) {
      if (g.homeScore > g.awayScore) homeH2HWins++;
      else awayH2HWins++;
    } else {
      if (g.awayScore > g.homeScore) homeH2HWins++;
      else awayH2HWins++;
    }
  }

  const recentFormHome = homeGames.slice(0, 5).map((g) => {
    const isHome = g.homeTeam === homeTeam;
    const scored = isHome ? g.homeScore : g.awayScore;
    const allowed = isHome ? g.awayScore : g.homeScore;
    const opp = isHome ? g.awayTeam : g.homeTeam;
    const result = scored != null && allowed != null
      ? scored > allowed ? "W" : scored < allowed ? "L" : "T"
      : "?";
    return { date: g.date, opponent: opp, scored, allowed, result };
  });

  const recentFormAway = awayGames.slice(0, 5).map((g) => {
    const isHome = g.homeTeam === awayTeam;
    const scored = isHome ? g.homeScore : g.awayScore;
    const allowed = isHome ? g.awayScore : g.homeScore;
    const opp = isHome ? g.awayTeam : g.homeTeam;
    const result = scored != null && allowed != null
      ? scored > allowed ? "W" : scored < allowed ? "L" : "T"
      : "?";
    return { date: g.date, opponent: opp, scored, allowed, result };
  });

  const prompt = `You are an expert ${input.sport} analyst. Predict the winner of this matchup using the data below.

MATCHUP: ${homeTeam} (home) vs ${awayTeam} (away)
SPORT: ${input.sport}

${homeTeam} STATS (last ${homeGames.length} games):
  - Offensive Rating (avg pts scored): ${homeRatings.offRating}
  - Defensive Rating (avg pts allowed): ${homeRatings.defRating}
  - Record: ${homeRatings.wins}W-${homeRatings.losses}L
  - Recent form (last 5): ${recentFormHome.map((g) => `${g.result} vs ${g.opponent} (${g.scored}-${g.allowed})`).join(", ") || "No data"}

${awayTeam} STATS (last ${awayGames.length} games):
  - Offensive Rating (avg pts scored): ${awayRatings.offRating}
  - Defensive Rating (avg pts allowed): ${awayRatings.defRating}
  - Record: ${awayRatings.wins}W-${awayRatings.losses}L
  - Recent form (last 5): ${recentFormAway.map((g) => `${g.result} vs ${g.opponent} (${g.scored}-${g.allowed})`).join(", ") || "No data"}

HEAD-TO-HEAD (${h2h.length} games found):
  - ${homeTeam}: ${homeH2HWins} wins, ${awayTeam}: ${awayH2HWins} wins

Analyze offensive efficiency, defensive strength, home court advantage, recent momentum, and head-to-head history.

Respond with JSON:
{
  "predictedWinner": "<team name>",
  "confidence": <50-95 number>,
  "homeOdds": "<e.g. -120>",
  "awayOdds": "<e.g. +100>",
  "reasoning": "<2-3 sentence analysis of why this team wins>",
  "keyFactors": ["<factor 1>", "<factor 2>", "<factor 3>"]
}`;

  const response = await openai.chat.completions.create({
    model: "gpt-5-mini",
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" },
    max_completion_tokens: 8192,
  });

  const parsed = JSON.parse(response.choices[0]?.message?.content || "{}");

  return {
    predictedWinner: parsed.predictedWinner ?? homeTeam,
    confidence: parsed.confidence ?? 55,
    homeTeam,
    awayTeam,
    homeOdds: parsed.homeOdds ?? "-110",
    awayOdds: parsed.awayOdds ?? "-110",
    offensiveRatingHome: homeRatings.offRating,
    defensiveRatingHome: homeRatings.defRating,
    offensiveRatingAway: awayRatings.offRating,
    defensiveRatingAway: awayRatings.defRating,
    headToHead: { homeWins: homeH2HWins, awayWins: awayH2HWins, total: h2h.length },
    recentFormHome,
    recentFormAway,
    reasoning: parsed.reasoning ?? "",
    keyFactors: parsed.keyFactors ?? [],
  };
}

// ── Shared type for preview/commit data ──────────────────────────────────────
export interface SeedTeam { name: string; city?: string | null; abbreviation?: string | null; conference?: string | null; division?: string | null; }
export interface SeedPlayer { name: string; team: string; position?: string | null; jerseyNumber?: string | null; gamesPlayed?: number | null; activeStatus?: boolean | null; avgPoints?: number | null; avgRebounds?: number | null; avgAssists?: number | null; avgPassingYards?: number | null; avgRushingYards?: number | null; avgReceivingYards?: number | null; avgStrikeouts?: number | null; avgHits?: number | null; }
export interface SeedGame { date: string; homeTeam: string; awayTeam: string; homeScore?: number | null; awayScore?: number | null; }
export interface SeedGameLog { playerName: string; playerTeam: string; gameDate: string; homeTeam: string; awayTeam: string; homeAway: string; minutesPlayed?: number | null; points?: number | null; rebounds?: number | null; assists?: number | null; steals?: number | null; blocks?: number | null; threePointersMade?: number | null; fieldGoalAttempts?: number | null; fieldGoalsMade?: number | null; turnovers?: number | null; passingYards?: number | null; passingTouchdowns?: number | null; rushingYards?: number | null; rushingTouchdowns?: number | null; receivingYards?: number | null; receptions?: number | null; receivingTouchdowns?: number | null; interceptions?: number | null; atBats?: number | null; hits?: number | null; homeRuns?: number | null; rbi?: number | null; strikeoutsAsHitter?: number | null; walks?: number | null; inningsPitched?: number | null; strikeoutsAsPitcher?: number | null; earnedRuns?: number | null; }
export interface SeedPreviewData { sport: string; teams: SeedTeam[]; players: SeedPlayer[]; games: SeedGame[]; gameLogs: SeedGameLog[]; }

export interface SeedOptions {
  includeTeams?: boolean | null;
  includePlayers?: boolean | null;
  includeGames?: boolean | null;
  includeBoxScores?: boolean | null;
  customInstructions?: string | null;
}

// Calls GPT and returns generated data — does NOT write to the DB
export async function generateSportData(sport: string, opts: SeedOptions = {}): Promise<SeedPreviewData> {
  const withTeams    = opts.includeTeams    !== false;
  const withPlayers  = opts.includePlayers  !== false;
  const withGames    = opts.includeGames    !== false;
  const withLogs     = opts.includeBoxScores !== false && withPlayers && withGames;

  // If nothing to generate, return empty immediately
  if (!withTeams && !withPlayers && !withGames && !withLogs) {
    return { sport, teams: [], players: [], games: [], gameLogs: [] };
  }

  const today = new Date();
  const dates = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(today);
    d.setDate(d.getDate() - i - 1);
    return d.toISOString().split("T")[0];
  });
  const startDate = dates[dates.length - 1];
  const endDate = dates[0];

  const sportMeta: Record<string, { playerStats: string; logStats: string; leagueName: string; oddsKey: string }> = {
    NBA: {
      leagueName: "NBA",
      oddsKey: "basketball_nba",
      playerStats: `"avgPoints": <number>, "avgRebounds": <number>, "avgAssists": <number>`,
      logStats: `"minutesPlayed": <22-40>, "points": <int>, "rebounds": <int>, "assists": <int>, "steals": <0-4>, "blocks": <0-3>, "threePointersMade": <0-6>, "fieldGoalAttempts": <8-25>, "fieldGoalsMade": <3-15>, "turnovers": <0-5>`,
    },
    WNBA: {
      leagueName: "WNBA",
      oddsKey: "basketball_wnba",
      playerStats: `"avgPoints": <number>, "avgRebounds": <number>, "avgAssists": <number>`,
      logStats: `"minutesPlayed": <20-35>, "points": <int>, "rebounds": <int>, "assists": <int>, "steals": <0-3>, "blocks": <0-2>, "threePointersMade": <0-4>, "fieldGoalAttempts": <6-18>, "fieldGoalsMade": <2-10>, "turnovers": <0-4>`,
    },
    NFL: {
      leagueName: "NFL",
      oddsKey: "americanfootball_nfl",
      playerStats: `"avgPassingYards": <number or null>, "avgRushingYards": <number or null>, "avgReceivingYards": <number or null>`,
      logStats: `"passingYards": <int or null>, "passingTouchdowns": <int or null>, "rushingYards": <int or null>, "rushingTouchdowns": <int or null>, "receivingYards": <int or null>, "receptions": <int or null>, "receivingTouchdowns": <int or null>, "interceptions": <int or null>`,
    },
    MLB: {
      leagueName: "MLB",
      oddsKey: "baseball_mlb",
      playerStats: `"avgStrikeouts": <number or null>, "avgHits": <number or null>`,
      logStats: `"atBats": <int or null>, "hits": <int or null>, "homeRuns": <int or null>, "rbi": <int or null>, "strikeoutsAsHitter": <int or null>, "walks": <int or null>, "inningsPitched": <number or null>, "strikeoutsAsPitcher": <int or null>, "earnedRuns": <int or null>`,
    },
  };

  const meta = sportMeta[sport] ?? sportMeta.NBA;

  // Build requirements + JSON structure dynamically
  const requirements: string[] = [];
  const structureParts: string[] = [];

  if (withTeams) {
    requirements.push(`- 4 real ${sport} teams`);
    structureParts.push(`  "teams": [\n    {"name": "Team Full Name", "city": "City", "abbreviation": "ABV", "conference": "East|West|NL|AL|etc", "division": "Division Name"}\n  ]`);
  } else {
    structureParts.push(`  "teams": []`);
  }

  if (withPlayers) {
    requirements.push(`- 3 players per team (realistic positions and stats, activeStatus: true by default)`);
    structureParts.push(`  "players": [\n    {"name": "First Last", "team": "Team Full Name", "position": "POS", "jerseyNumber": "0", "gamesPlayed": 15, "activeStatus": true, ${meta.playerStats}}\n  ]`);
  } else {
    structureParts.push(`  "players": []`);
  }

  if (withGames) {
    requirements.push(`- 5 games (matchups between teams in the teams list only, dates between ${startDate} and ${endDate}, all isCompleted: true)`);
    structureParts.push(`  "games": [\n    {"date": "YYYY-MM-DD", "homeTeam": "Team Full Name", "awayTeam": "Team Full Name", "homeScore": 110, "awayScore": 105, "isCompleted": true}\n  ]`);
  } else {
    structureParts.push(`  "games": []`);
  }

  if (withLogs) {
    requirements.push(`- Box score logs: 2-3 key players per team per game (do NOT log every player — keep the array concise). homeAway must match their team's role in that game.`);
    structureParts.push(`  "gameLogs": [\n    {"playerName": "First Last", "playerTeam": "Team Full Name", "gameDate": "YYYY-MM-DD", "homeTeam": "Team Full Name", "awayTeam": "Team Full Name", "homeAway": "home|away", ${meta.logStats}}\n  ]`);
  } else {
    structureParts.push(`  "gameLogs": []`);
  }

  const customNote = opts.customInstructions?.trim()
    ? `\n\nADDITIONAL INSTRUCTIONS (follow exactly):\n${opts.customInstructions.trim()}`
    : "";

  const prompt = `You are a sports data generator for the UrbanProps analytics platform. Generate realistic ${sport} data.

Use REAL ${sport} team names and realistic player names.

Return a JSON object with EXACTLY these four keys: teams, players, games, gameLogs.

REQUIREMENTS:
${requirements.join("\n")}

JSON structure (follow exactly):
{
${structureParts.join(",\n")}
}

Use only realistic statistics for ${sport}. For NFL set null for stats that don't apply to the player's position. For MLB set null for stats that don't apply to the player's role. Every gameLog must have playerName matching exactly a name in players, and homeTeam+awayTeam+gameDate matching exactly a game.${customNote}`;

  const response = await openai.chat.completions.create({
    model: "gpt-5.4",
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" },
    max_completion_tokens: 16384,
  });

  const content = response.choices[0]?.message?.content;
  if (!content) throw new Error("OpenAI returned empty content — please try again");
  // Detect truncated JSON before attempting parse
  const trimmed = content.trimEnd();
  if (!trimmed.endsWith("}")) {
    throw new Error("OpenAI response was truncated — try unchecking Box Scores or reducing the data size in custom instructions");
  }
  const raw = JSON.parse(content);
  const { teams = [], players = [], games = [], gameLogs = [] } = raw as {
    teams: SeedTeam[];
    players: SeedPlayer[];
    games: SeedGame[];
    gameLogs: SeedGameLog[];
  };

  return { sport, teams, players, games, gameLogs };
}

// Writes SeedPreviewData (possibly edited) to the DB
export async function commitSeedData(data: SeedPreviewData) {
  const { sport, teams, players, games, gameLogs } = data;

  const sportMeta: Record<string, { leagueName: string; oddsKey: string }> = {
    NBA: { leagueName: "NBA", oddsKey: "basketball_nba" },
    WNBA: { leagueName: "WNBA", oddsKey: "basketball_wnba" },
    NFL: { leagueName: "NFL", oddsKey: "americanfootball_nfl" },
    MLB: { leagueName: "MLB", oddsKey: "baseball_mlb" },
  };
  const meta = sportMeta[sport] ?? sportMeta.NBA;

  // ── 1. Find or create league ──────────────────────────────────────────────
  let [league] = await db.select().from(leaguesTable).where(eq(leaguesTable.sport, sport));
  if (!league) {
    [league] = await db
      .insert(leaguesTable)
      .values({ name: meta.leagueName, displayName: meta.leagueName, sport, oddsApiKey: meta.oddsKey })
      .returning();
  }

  // ── 2. Insert teams ───────────────────────────────────────────────────────
  let teamsInserted = 0;
  for (const t of teams) {
    if (!t.name) continue;
    const existing = await db.select().from(teamsTable)
      .where(and(eq(teamsTable.name, t.name), eq(teamsTable.leagueId, league.id)));
    if (!existing.length) {
      await db.insert(teamsTable).values({
        leagueId: league.id,
        name: t.name,
        abbreviation: t.abbreviation ?? null,
        city: t.city ?? null,
        conference: t.conference ?? null,
        division: t.division ?? null,
      });
      teamsInserted++;
    }
  }

  // ── 3. Insert players ─────────────────────────────────────────────────────
  let playersInserted = 0;
  const playerIdMap = new Map<string, number>();

  for (const p of players) {
    if (!p.name || !p.team) continue;
    const key = `${p.name}|${p.team}`;
    const existing = await db.select().from(playersTable)
      .where(and(eq(playersTable.name, p.name), eq(playersTable.team, p.team)));
    if (existing.length) {
      playerIdMap.set(key, existing[0].id);
    } else {
      const [ins] = await db.insert(playersTable).values({
        name: p.name,
        team: p.team,
        sport,
        position: p.position ?? "N/A",
        jerseyNumber: p.jerseyNumber ? String(p.jerseyNumber) : null,
        gamesPlayed: p.gamesPlayed ?? 0,
        activeStatus: p.activeStatus ?? true,
        avgPoints: p.avgPoints ?? null,
        avgRebounds: p.avgRebounds ?? null,
        avgAssists: p.avgAssists ?? null,
        avgPassingYards: p.avgPassingYards ?? null,
        avgRushingYards: p.avgRushingYards ?? null,
        avgReceivingYards: p.avgReceivingYards ?? null,
        avgStrikeouts: p.avgStrikeouts ?? null,
        avgHits: p.avgHits ?? null,
      }).returning();
      playerIdMap.set(key, ins.id);
      playersInserted++;
    }
  }

  // ── 4. Insert games ───────────────────────────────────────────────────────
  let gamesInserted = 0;
  const gameIdMap = new Map<string, number>();

  for (const g of games) {
    if (!g.homeTeam || !g.awayTeam || !g.date) continue;
    const key = `${g.homeTeam}|${g.awayTeam}|${g.date}`;
    const existing = await db.select().from(gamesTable).where(
      and(eq(gamesTable.homeTeam, g.homeTeam), eq(gamesTable.awayTeam, g.awayTeam), eq(gamesTable.date, g.date))
    );
    if (existing.length) {
      gameIdMap.set(key, existing[0].id);
    } else {
      const [ins] = await db.insert(gamesTable).values({
        sport,
        date: g.date,
        homeTeam: g.homeTeam,
        awayTeam: g.awayTeam,
        homeScore: g.homeScore ?? null,
        awayScore: g.awayScore ?? null,
        isCompleted: true,
      }).returning();
      gameIdMap.set(key, ins.id);
      gamesInserted++;
    }
  }

  // ── 5. Insert game logs ───────────────────────────────────────────────────
  let gameLogsInserted = 0;
  for (const log of gameLogs) {
    const playerId = playerIdMap.get(`${log.playerName}|${log.playerTeam}`);
    const gameId = gameIdMap.get(`${log.homeTeam}|${log.awayTeam}|${log.gameDate}`);
    if (!playerId || !gameId) continue;
    const opponent = log.homeAway === "home" ? log.awayTeam : log.homeTeam;
    await db.insert(playerGameLogsTable).values({
      playerId,
      gameId,
      gameDate: log.gameDate,
      opponent: opponent ?? "Unknown",
      homeAway: log.homeAway ?? "home",
      minutesPlayed: log.minutesPlayed ?? null,
      points: log.points ?? null,
      rebounds: log.rebounds ?? null,
      assists: log.assists ?? null,
      steals: log.steals ?? null,
      blocks: log.blocks ?? null,
      threePointersMade: log.threePointersMade ?? null,
      fieldGoalAttempts: log.fieldGoalAttempts ?? null,
      fieldGoalsMade: log.fieldGoalsMade ?? null,
      turnovers: log.turnovers ?? null,
      passingYards: log.passingYards ?? null,
      passingTouchdowns: log.passingTouchdowns ?? null,
      rushingYards: log.rushingYards ?? null,
      rushingTouchdowns: log.rushingTouchdowns ?? null,
      receivingYards: log.receivingYards ?? null,
      receptions: log.receptions ?? null,
      receivingTouchdowns: log.receivingTouchdowns ?? null,
      interceptions: log.interceptions ?? null,
      atBats: log.atBats ?? null,
      hits: log.hits ?? null,
      homeRuns: log.homeRuns ?? null,
      rbi: log.rbi ?? null,
      strikeoutsAsHitter: log.strikeoutsAsHitter ?? null,
      walks: log.walks ?? null,
      inningsPitched: log.inningsPitched ?? null,
      strikeoutsAsPitcher: log.strikeoutsAsPitcher ?? null,
      earnedRuns: log.earnedRuns ?? null,
    });
    gameLogsInserted++;
  }

  return {
    teamsInserted,
    playersInserted,
    gamesInserted,
    gameLogsInserted,
    message: `Seeded ${sport}: ${teamsInserted} teams, ${playersInserted} players, ${gamesInserted} games, ${gameLogsInserted} game logs`,
  };
}

export async function predictMatchup(input: {
  sport: string;
  homeTeam?: string;
  awayTeam?: string;
  homePlayerId?: number;
  awayPlayerId?: number;
  context?: string;
}) {
  let homeStats: any = {};
  let awayStats: any = {};
  let homePlayerName = input.homeTeam ?? "Home";
  let awayPlayerName = input.awayTeam ?? "Away";

  if (input.homePlayerId) {
    const [p] = await db.select().from(playersTable).where(eq(playersTable.id, input.homePlayerId));
    const logs = await db.select().from(playerGameLogsTable)
      .where(eq(playerGameLogsTable.playerId, input.homePlayerId))
      .orderBy(sql`${playerGameLogsTable.gameDate} DESC`).limit(10);
    if (p) {
      homePlayerName = `${p.name} (${p.team})`;
      homeStats = { avgPoints: p.avgPoints, avgRebounds: p.avgRebounds, avgAssists: p.avgAssists, avgPassingYards: p.avgPassingYards, avgRushingYards: p.avgRushingYards, recentGames: logs.length };
    }
  }

  if (input.awayPlayerId) {
    const [p] = await db.select().from(playersTable).where(eq(playersTable.id, input.awayPlayerId));
    const logs = await db.select().from(playerGameLogsTable)
      .where(eq(playerGameLogsTable.playerId, input.awayPlayerId))
      .orderBy(sql`${playerGameLogsTable.gameDate} DESC`).limit(10);
    if (p) {
      awayPlayerName = `${p.name} (${p.team})`;
      awayStats = { avgPoints: p.avgPoints, avgRebounds: p.avgRebounds, avgAssists: p.avgAssists, avgPassingYards: p.avgPassingYards, avgRushingYards: p.avgRushingYards, recentGames: logs.length };
    }
  }

  const prompt = `You are an expert ${input.sport} analyst for UrbanProps. Predict this matchup.

${input.homeTeam || input.homePlayerId ? `Home: ${homePlayerName}\nStats: ${JSON.stringify(homeStats)}` : ""}
${input.awayTeam || input.awayPlayerId ? `Away: ${awayPlayerName}\nStats: ${JSON.stringify(awayStats)}` : ""}
Sport: ${input.sport}
${input.context ? `Additional context: ${input.context}` : ""}

Respond with JSON:
{
  "prediction": "<who wins or which side performs better>",
  "confidence": <0-100>,
  "analysis": "<2-4 sentence analysis>",
  "keyFactors": ["<factor 1>", "<factor 2>", "<factor 3>"],
  "homeAdvantage": <true|false>,
  "edge": "<which side has the betting edge and why, one sentence>"
}`;

  const response = await openai.chat.completions.create({
    model: "gpt-5-mini",
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" },
    max_completion_tokens: 8192,
  });

  const parsed = JSON.parse(response.choices[0]?.message?.content ?? "{}");

  return {
    prediction: parsed.prediction ?? "Insufficient data",
    confidence: parsed.confidence ?? 50,
    analysis: parsed.analysis ?? "",
    keyFactors: parsed.keyFactors ?? [],
    homeStats,
    awayStats,
    edge: parsed.edge,
    homeAdvantage: parsed.homeAdvantage,
  };
}
