import OpenAI from "openai";
import { db, propLinesTable, playerGameLogsTable, playersTable, gamesTable, teamsTable, leaguesTable } from "@workspace/db";
import { eq, and, or } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { calculateHitRate, calculateOverProb, calcConfidence, getStatValue, statKeyForType } from "./probEngine";
import {
  estimateCombinedSuccessProbability,
  selectedSideHitRate,
  selectedSideProbability,
} from "./parlayMath";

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
  customLine?: boolean;
}>) {
  // Gather context for each leg
  const legData = await Promise.all(legs.map(async (leg) => {
    const [player] = await db.select().from(playersTable).where(eq(playersTable.id, leg.playerId));
    const [propLine] = await db.select().from(propLinesTable)
      .where(and(
        eq(propLinesTable.playerId, leg.playerId),
        eq(propLinesTable.statType, leg.statType),
        eq(propLinesTable.lineNumber, leg.lineNumber),
      ));

    const logs = await db.select().from(playerGameLogsTable)
      .where(eq(playerGameLogsTable.playerId, leg.playerId))
      .orderBy(sql`${playerGameLogsTable.gameDate} DESC`)
      .limit(10);

    const statKey = statKeyForType(leg.statType);

    const recentVals = logs.map((l) => getStatValue(l, statKey)).filter((v): v is number => v !== null);
    const avg = recentVals.length > 0 ? recentVals.reduce((a, b) => a + b, 0) / recentVals.length : 0;
    const overProb = propLine
      ? Number(propLine.calculatedOverProb ?? 50)
      : calculateOverProb(logs, statKey, leg.lineNumber);
    const underProb = propLine
      ? Number(propLine.calculatedUnderProb ?? 50)
      : 100 - overProb;
    const selectedProbability = selectedSideProbability(overProb, underProb, leg.pick);
    const fallbackOverHitRate = propLine
      ? Number(propLine.hitRateLast10 ?? 0.5)
      : recentVals.length
        ? calculateHitRate(logs.slice(0, 10), statKey, leg.lineNumber)
        : 0.5;
    const selectedHitRate = selectedSideHitRate(recentVals, leg.lineNumber, leg.pick, fallbackOverHitRate);

    return {
      player: player?.name ?? leg.playerName ?? `Player ${leg.playerId}`,
      team: player?.team ?? "",
      sport: player?.sport ?? "",
      statType: leg.statType,
      lineNumber: leg.lineNumber,
      pick: leg.pick,
      avg: Math.round(avg * 10) / 10,
      hitRate: selectedHitRate,
      confidence: propLine?.confidence ?? calcConfidence(fallbackOverHitRate, recentVals.length),
      overProb,
      underProb,
      selectedProbability,
      recentValues: recentVals.slice(0, 5),
    };
  }));

  const prompt = `You are an expert sports analytics AI for UrbanProps. Analyze this parlay and provide detailed insights.
Do not promise a win. The overallConfidence field is your confidence in the recommendation, not the estimated probability that the whole parlay succeeds.

Parlay Legs:
${legData.map((l, i) => `
Leg ${i + 1}: ${l.player} (${l.team} - ${l.sport})
  - Stat: ${l.statType} ${l.pick.toUpperCase()} ${l.lineNumber}
  - Season avg (L10): ${l.avg}
  - Hit rate L10: ${Math.round(l.hitRate * 100)}%
  - Over probability: ${l.overProb}%; under probability: ${l.underProb}%
  - Model probability for this pick: ${l.selectedProbability}%
  - Recent games: [${l.recentValues.join(", ")}]
  - Confidence: ${l.confidence}
`).join("")}

Respond with a JSON object:
{
  "overallConfidence": <0-100 number measuring confidence in your recommendation, not probability of winning>,
  "recommendation": "<STRONG PLAY | LEAN | SKIP | FADE>",
  "analysis": "<2-3 sentence overall parlay analysis>",
  "warnings": ["<any correlation risks or red flags>"],
  "legInsights": ["<one insight per leg, same order>"]
}`;

  const response = await openai.chat.completions.create({
    model: "gpt-5",
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" },
    max_completion_tokens: 8192,
  });

  const parsed = JSON.parse(response.choices[0]?.message?.content || "{}");
  return {
    overallConfidence: Math.max(0, Math.min(100, Number(parsed.overallConfidence ?? 50))),
    estimatedSuccessProbability: estimateCombinedSuccessProbability(legData.map(leg => leg.selectedProbability)),
    probabilityMethod: "Product of each selected-side model probability; assumes independent legs and may not reflect correlation.",
    recommendation: parsed.recommendation ?? "SKIP",
    analysis: parsed.analysis ?? "",
    warnings: parsed.warnings ?? [],
    legs: legData.map((l, i) => ({
      playerId: legs[i].playerId,
      playerName: l.player,
      statType: l.statType,
      lineNumber: l.lineNumber,
      pick: l.pick,
      estimatedHitProbability: l.selectedProbability,
      confidence: l.confidence,
      hitRate: l.hitRate,
      insight: parsed.legInsights?.[i] ?? "",
    })),
  };
}

export interface AutoParlayCandidate {
  id: number;
  playerId: number;
  playerName: string;
  team: string;
  sport: string;
  statType: string;
  lineNumber: number;
  calculatedOverProb: number;
  calculatedUnderProb: number;
  hitRateLast10: number;
  confidence: string;
  avgStatValue: number | null;
}

export async function selectAutoParlayLegs(
  candidates: AutoParlayCandidate[],
  legCount: number,
) {
  const candidateById = new Map(candidates.map(candidate => [candidate.id, candidate]));
  const candidateSummary = candidates.map(candidate => ({
    propLineId: candidate.id,
    playerId: candidate.playerId,
    player: candidate.playerName,
    team: candidate.team,
    sport: candidate.sport,
    stat: candidate.statType,
    line: candidate.lineNumber,
    overProbability: candidate.calculatedOverProb,
    underProbability: candidate.calculatedUnderProb,
    recentOverHitRate: candidate.hitRateLast10,
    confidence: candidate.confidence,
    recentAverage: candidate.avgStatValue,
  }));

  const response = await openai.chat.completions.create({
    model: "gpt-5",
    messages: [{
      role: "user",
      content: `Choose exactly ${legCount} player prop lines for a same-day parlay from the JSON candidates below.

Selection rules:
- Use only propLineId values in the candidate list and only choose over or under.
- Favor stronger selected-side model probabilities, supported by recent hit rates and confidence.
- Prefer different players and avoid obvious correlated picks.
- Do not invent facts or promise a successful result. Return concise reasons tied to the supplied data.

Return JSON only in this shape:
{"selections":[{"propLineId":123,"pick":"over","reason":"short evidence-based reason"}],"explanation":"brief summary"}

Candidates:
${JSON.stringify(candidateSummary)}`,
    }],
    response_format: { type: "json_object" },
    max_completion_tokens: 8192,
  });
  const parsed = JSON.parse(response.choices[0]?.message?.content || "{}");
  if (!Array.isArray(parsed.selections) || parsed.selections.length !== legCount) {
    throw new Error("AI returned an invalid number of parlay selections");
  }

  const seenLines = new Set<number>();
  const seenPlayers = new Set<number>();
  const selections = parsed.selections.map((selection: any) => {
    const propLineId = Number(selection.propLineId);
    const pick = String(selection.pick).toLowerCase();
    const candidate = candidateById.get(propLineId);
    if (!candidate || (pick !== "over" && pick !== "under") ||
        seenLines.has(propLineId) || seenPlayers.has(candidate.playerId)) {
      throw new Error("AI returned an invalid or repeated parlay selection");
    }
    seenLines.add(propLineId);
    seenPlayers.add(candidate.playerId);
    return {
      propLineId,
      playerId: candidate.playerId,
      playerName: candidate.playerName,
      team: candidate.team,
      sport: candidate.sport,
      statType: candidate.statType,
      lineNumber: candidate.lineNumber,
      pick,
      reason: String(selection.reason ?? ""),
    };
  });

  return {
    selections,
    explanation: String(parsed.explanation ?? ""),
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
    model: "gpt-5",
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
  teamCount?: number | null;
  playersPerTeam?: number | null;
}

// ── Sport metadata ────────────────────────────────────────────────────────────
const SPORT_META: Record<string, { playerStats: string; logStats: string }> = {
  NBA:  { playerStats: `"avgPoints": <number>, "avgRebounds": <number>, "avgAssists": <number>`, logStats: `"minutesPlayed": <22-40>, "points": <int>, "rebounds": <int>, "assists": <int>, "steals": <0-4>, "blocks": <0-3>, "threePointersMade": <0-6>, "fieldGoalAttempts": <8-25>, "fieldGoalsMade": <3-15>, "turnovers": <0-5>` },
  WNBA: { playerStats: `"avgPoints": <number>, "avgRebounds": <number>, "avgAssists": <number>`, logStats: `"minutesPlayed": <20-35>, "points": <int>, "rebounds": <int>, "assists": <int>, "steals": <0-3>, "blocks": <0-2>, "threePointersMade": <0-4>, "fieldGoalAttempts": <6-18>, "fieldGoalsMade": <2-10>, "turnovers": <0-4>` },
  NFL:  { playerStats: `"avgPassingYards": <number or null>, "avgRushingYards": <number or null>, "avgReceivingYards": <number or null>`, logStats: `"passingYards": <int or null>, "passingTouchdowns": <int or null>, "rushingYards": <int or null>, "rushingTouchdowns": <int or null>, "receivingYards": <int or null>, "receptions": <int or null>, "receivingTouchdowns": <int or null>, "interceptions": <int or null>` },
  MLB:  { playerStats: `"avgStrikeouts": <number or null>, "avgHits": <number or null>`, logStats: `"atBats": <int or null>, "hits": <int or null>, "homeRuns": <int or null>, "rbi": <int or null>, "strikeoutsAsHitter": <int or null>, "walks": <int or null>, "inningsPitched": <number or null>, "strikeoutsAsPitcher": <int or null>, "earnedRuns": <int or null>` },
};

// ── Shared GPT JSON wrapper ───────────────────────────────────────────────────
async function gptJson<T>(prompt: string, maxTokens = 8192): Promise<T> {
  const response = await openai.chat.completions.create({
    model: "gpt-5",
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" },
    max_completion_tokens: maxTokens,
  });
  const content = response.choices[0]?.message?.content;
  if (!content) throw new Error("OpenAI returned empty content — please try again");
  if (!content.trimEnd().endsWith("}")) throw new Error("OpenAI response was truncated — try fewer teams/players or uncheck Box Scores");
  return JSON.parse(content) as T;
}

// ── Phase helpers ─────────────────────────────────────────────────────────────

async function gptGenerateTeams(sport: string, count: number, customNote: string): Promise<SeedTeam[]> {
  const data = await gptJson<{ teams: SeedTeam[] }>(
    `You are a sports data generator. Return JSON with key "teams" containing exactly ${count} real, currently active ${sport} teams. No duplicates.

Each team object: {"name": "Full Team Name", "city": "City", "abbreviation": "ABV", "conference": "East|West|NL|AL|etc", "division": "Division Name"}${customNote}`,
    4096,
  );
  return data.teams ?? [];
}

async function gptGeneratePlayersForTeam(sport: string, teamName: string, count: number, meta: { playerStats: string }): Promise<SeedPlayer[]> {
  const data = await gptJson<{ players: SeedPlayer[] }>(
    `You are a sports data generator. Return JSON with key "players" containing exactly ${count} real active ${sport} players currently on the ${teamName} roster.

Each player: {"name": "First Last", "team": "${teamName}", "position": "POS", "jerseyNumber": "00", "gamesPlayed": <int>, "activeStatus": true, ${meta.playerStats}}

Use real player names with realistic positions and stats for ${sport}. All players must be from the current ${teamName} active roster.`,
    4096,
  );
  return (data.players ?? []).map(p => ({ ...p, team: teamName }));
}

async function gptGenerateSchedule(sport: string, teamNames: string[], startDate: string, endDate: string): Promise<SeedGame[]> {
  const gameCount = Math.min(Math.max(teamNames.length * 2, 5), 30);
  const data = await gptJson<{ games: SeedGame[] }>(
    `You are a sports data generator. Return JSON with key "games" containing ${gameCount} completed ${sport} games.

Available teams: ${teamNames.join(", ")}

Each game: {"date": "YYYY-MM-DD", "homeTeam": "Full Team Name", "awayTeam": "Full Team Name", "homeScore": <int>, "awayScore": <int>, "isCompleted": true}

Rules: dates between ${startDate} and ${endDate} · both teams from the list above · no team plays itself · each team appears in multiple games`,
    4096,
  );
  return data.games ?? [];
}

async function gptGenerateBoxScores(sport: string, players: SeedPlayer[], games: SeedGame[], meta: { logStats: string }): Promise<SeedGameLog[]> {
  const teamPlayers: Record<string, string[]> = {};
  for (const p of players) {
    if (!teamPlayers[p.team]) teamPlayers[p.team] = [];
    teamPlayers[p.team].push(p.name);
  }

  const allLogs: SeedGameLog[] = [];
  const BATCH = 5;
  for (let i = 0; i < games.length; i += BATCH) {
    const batch = games.slice(i, i + BATCH);
    const gamesList = batch.map(g => {
      const homePl = (teamPlayers[g.homeTeam] ?? []).slice(0, 6).join(", ") || "no players found";
      const awayPl = (teamPlayers[g.awayTeam] ?? []).slice(0, 6).join(", ") || "no players found";
      return `${g.date} | ${g.homeTeam} (home: ${homePl}) vs ${g.awayTeam} (away: ${awayPl})`;
    }).join("\n");

    const data = await gptJson<{ gameLogs: SeedGameLog[] }>(
      `You are a sports data generator. Return JSON with key "gameLogs" containing realistic ${sport} box scores for these games:

${gamesList}

Generate one log entry per listed player per game. Use exact player names and team names as given above.

Each log: {"playerName": "First Last", "playerTeam": "Full Team Name", "gameDate": "YYYY-MM-DD", "homeTeam": "Full Team Name", "awayTeam": "Full Team Name", "homeAway": "home|away", ${meta.logStats}}

Rules: homeAway matches the player's team role · for NFL/MLB set null for inapplicable stats`,
      8192,
    );
    allLogs.push(...(data.gameLogs ?? []));
  }
  return allLogs;
}

// ── Main orchestrator ─────────────────────────────────────────────────────────
export async function generateSportData(sport: string, opts: SeedOptions = {}): Promise<SeedPreviewData> {
  const withTeams   = opts.includeTeams    !== false;
  const withPlayers = opts.includePlayers  !== false;
  const withGames   = opts.includeGames    !== false;
  const withLogs    = opts.includeBoxScores !== false && withPlayers && withGames;

  if (!withTeams && !withPlayers && !withGames) {
    return { sport, teams: [], players: [], games: [], gameLogs: [] };
  }

  const teamCount      = Math.min(Math.max(opts.teamCount      ?? 4,  1), 32);
  const playersPerTeam = Math.min(Math.max(opts.playersPerTeam ?? 5,  1), 15);
  const meta           = SPORT_META[sport] ?? SPORT_META.NBA!;

  const today = new Date();
  const dates = Array.from({ length: 21 }, (_, i) => {
    const d = new Date(today);
    d.setDate(d.getDate() - i - 1);
    return d.toISOString().split("T")[0]!;
  });
  const startDate = dates[dates.length - 1]!;
  const endDate   = dates[0]!;

  const customNote = opts.customInstructions?.trim()
    ? `\n\nADDITIONAL INSTRUCTIONS (follow exactly):\n${opts.customInstructions.trim()}`
    : "";

  // Phase 1: teams (single call)
  let teams: SeedTeam[] = [];
  if (withTeams) {
    teams = await gptGenerateTeams(sport, teamCount, customNote);
  }

  // Phase 2: players — one call per team, processed in parallel batches of 5
  let players: SeedPlayer[] = [];
  if (withPlayers && teams.length > 0) {
    const BATCH = 5;
    for (let i = 0; i < teams.length; i += BATCH) {
      const batch = teams.slice(i, i + BATCH);
      const rosters = await Promise.all(
        batch.map(t => gptGeneratePlayersForTeam(sport, t.name, playersPerTeam, meta))
      );
      players.push(...rosters.flat());
    }
  }

  // Phase 3: schedule (single call)
  let games: SeedGame[] = [];
  if (withGames && teams.length > 0) {
    games = await gptGenerateSchedule(sport, teams.map(t => t.name), startDate, endDate);
  }

  // Phase 4: box scores (batched by game)
  let gameLogs: SeedGameLog[] = [];
  if (withLogs && players.length > 0 && games.length > 0) {
    gameLogs = await gptGenerateBoxScores(sport, players, games, meta);
  }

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
      points: log.points == null ? null : Math.trunc(log.points),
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
    model: "gpt-5",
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
