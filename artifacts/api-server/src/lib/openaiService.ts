import OpenAI from "openai";
import { db, propLinesTable, playerGameLogsTable, playersTable, gamesTable } from "@workspace/db";
import { eq, and, or } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { getStatValue } from "./probEngine";

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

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
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" },
    max_tokens: 800,
  });

  const parsed = JSON.parse(response.choices[0]?.message?.content ?? "{}");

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
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" },
    max_tokens: 700,
  });

  const parsed = JSON.parse(response.choices[0]?.message?.content ?? "{}");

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
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" },
    max_tokens: 600,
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
