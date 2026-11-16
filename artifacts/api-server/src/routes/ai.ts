import { Router, type IRouter } from "express";
import { requirePremium } from "../lib/roleAuth";
import { and, eq, inArray } from "drizzle-orm";
import { AutoSelectParlayBody, AutoSelectParlayResponse, BuildParlayBody, PredictMatchupBody } from "@workspace/api-zod";
import { db, playersTable, propLinesTable } from "@workspace/db";
import { getPlayerIdsWithGamesOnDate } from "../lib/propLineSchedule";
import { buildParlayAnalysis, predictMatchup, selectAutoParlayLegs } from "../lib/openaiService";
import { isValidCustomParlayLine } from "../lib/parlayMath";

const router: IRouter = Router();

router.post("/ai/parlay", requirePremium, async (req, res): Promise<void> => {
  const parsed = BuildParlayBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  if (parsed.data.legs.length < 2 || parsed.data.legs.length > 6) {
    res.status(400).json({ error: "Parlay must have 2-6 legs" });
    return;
  }

  const { gameDate, legs } = parsed.data;
  const parsedDate = new Date(`${gameDate}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(gameDate) ||
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== gameDate) {
    res.status(400).json({ error: "gameDate must use YYYY-MM-DD format" });
    return;
  }

  if (legs.some(leg => leg.customLine && !isValidCustomParlayLine(leg.lineNumber))) {
    res.status(400).json({ error: "Manual lines must be from 1 to 75 in 0.5 increments." });
    return;
  }

  const eligiblePlayerIds = new Set(await getPlayerIdsWithGamesOnDate(gameDate));
  if (legs.some(leg => !eligiblePlayerIds.has(leg.playerId))) {
    res.status(400).json({ error: "Every player must have an unfinished game on the selected date." });
    return;
  }

  const result = await buildParlayAnalysis(legs);
  res.json(result);
});

router.post("/ai/parlay/auto-select", requirePremium, async (req, res): Promise<void> => {
  const parsed = AutoSelectParlayBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { gameDate, sport, legCount } = parsed.data;
  const parsedDate = new Date(`${gameDate}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(gameDate) ||
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== gameDate) {
    res.status(400).json({ error: "gameDate must use YYYY-MM-DD format" });
    return;
  }

  const eligiblePlayerIds = await getPlayerIdsWithGamesOnDate(gameDate, sport);
  if (!eligiblePlayerIds.length) {
    res.status(400).json({ error: "No eligible players have unfinished games on that date." });
    return;
  }
  const rows = await db.select({
    id: propLinesTable.id,
    playerId: propLinesTable.playerId,
    statType: propLinesTable.statType,
    lineNumber: propLinesTable.lineNumber,
    calculatedOverProb: propLinesTable.calculatedOverProb,
    calculatedUnderProb: propLinesTable.calculatedUnderProb,
    hitRateLast10: propLinesTable.hitRateLast10,
    confidence: propLinesTable.confidence,
    avgStatValue: propLinesTable.avgStatValue,
    playerName: playersTable.name,
    team: playersTable.team,
    playerSport: playersTable.sport,
  }).from(propLinesTable)
    .innerJoin(playersTable, eq(propLinesTable.playerId, playersTable.id))
    .where(and(
      inArray(playersTable.id, eligiblePlayerIds),
      sport === "ALL" ? undefined : eq(playersTable.sport, sport),
    ));

  const candidates = rows.map(row => ({
    ...row,
    calculatedOverProb: Number(row.calculatedOverProb ?? 50),
    calculatedUnderProb: Number(row.calculatedUnderProb ?? 50),
    hitRateLast10: Number(row.hitRateLast10 ?? 0.5),
    avgStatValue: row.avgStatValue == null ? null : Number(row.avgStatValue),
    playerName: row.playerName,
    sport: row.playerSport,
  }));
  const uniquePlayerCount = new Set(candidates.map(candidate => candidate.playerId)).size;
  if (uniquePlayerCount < legCount) {
    res.status(400).json({
      error: `Only ${uniquePlayerCount} different players have prop lines for that date. Choose fewer legs or another sport.`,
    });
    return;
  }

  const result = await selectAutoParlayLegs(candidates, legCount);
  res.json(AutoSelectParlayResponse.parse(result));
});

router.post("/ai/predict", requirePremium, async (req, res): Promise<void> => {
  const parsed = PredictMatchupBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const result = await predictMatchup(parsed.data);
  res.json(result);
});

export default router;
