import OpenAI from "openai";
import { db, propLinesTable, playerGameLogsTable, playersTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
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
