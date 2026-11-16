import { Router, type IRouter } from "express";
import { eq, and, ilike, sql, count } from "drizzle-orm";
import { db, propLinesTable, playersTable, gamesTable, playerGameLogsTable } from "@workspace/db";
import { GetTopPropsQueryParams, GetHotPlayersQueryParams } from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/dashboard/summary", async (_req, res): Promise<void> => {
  const [playerCount] = await db.select({ count: count() }).from(playersTable);
  const [gameCount] = await db.select({ count: count() }).from(gamesTable);
  const [propCount] = await db.select({ count: count() }).from(propLinesTable);
  const [highConf] = await db
    .select({ count: count() })
    .from(propLinesTable)
    .where(eq(propLinesTable.confidence, "HIGH"));

  const sports = ["NBA", "NFL", "MLB", "WNBA", "NCAAM", "NCAAW", "ATP", "WTA", "NCAASB", "NCAABB"];
  const sportBreakdown = await Promise.all(
    sports.map(async (sport) => {
      const [pc] = await db
        .select({ count: count() })
        .from(playersTable)
        .where(eq(playersTable.sport, sport));

      const propData = await db
        .select({ count: count(), avgOver: sql<number>`avg(${propLinesTable.calculatedOverProb})` })
        .from(propLinesTable)
        .innerJoin(playersTable, eq(propLinesTable.playerId, playersTable.id))
        .where(eq(playersTable.sport, sport));

      return {
        sport,
        playerCount: pc?.count ?? 0,
        propCount: propData[0]?.count ?? 0,
        avgOverProb: Math.round((propData[0]?.avgOver ?? 50) * 10) / 10,
      };
    })
  );

  const topStatTypesRows = await db
    .select({ statType: propLinesTable.statType, cnt: count() })
    .from(propLinesTable)
    .groupBy(propLinesTable.statType)
    .orderBy(sql`count(*) DESC`)
    .limit(5);

  res.json({
    totalPlayers: playerCount?.count ?? 0,
    totalGames: gameCount?.count ?? 0,
    totalProps: propCount?.count ?? 0,
    sportBreakdown,
    highConfidenceCount: highConf?.count ?? 0,
    topStatTypes: topStatTypesRows.map((r) => r.statType),
  });
});

router.get("/dashboard/top-props", async (req, res): Promise<void> => {
  const parsed = GetTopPropsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { sport, limit = 10 } = parsed.data;

  const conditions = [];
  if (sport) conditions.push(eq(playersTable.sport, sport));

  const rows = await db
    .select({
      id: propLinesTable.id,
      playerId: propLinesTable.playerId,
      statType: propLinesTable.statType,
      lineNumber: propLinesTable.lineNumber,
      calculatedOverProb: propLinesTable.calculatedOverProb,
      calculatedUnderProb: propLinesTable.calculatedUnderProb,
      hitRateLast5: propLinesTable.hitRateLast5,
      hitRateLast10: propLinesTable.hitRateLast10,
      hitRateLast20: propLinesTable.hitRateLast20,
      avgStatValue: propLinesTable.avgStatValue,
      confidence: propLinesTable.confidence,
      updatedAt: propLinesTable.updatedAt,
      player: playersTable,
    })
    .from(propLinesTable)
    .innerJoin(playersTable, eq(propLinesTable.playerId, playersTable.id))
    .where(
      and(
        ...(conditions.length > 0 ? conditions : [sql`1=1`]),
        eq(propLinesTable.confidence, "HIGH"),
      )
    )
    .orderBy(sql`${propLinesTable.calculatedOverProb} DESC`)
    .limit(limit ?? 10);

  res.json(rows);
});

router.get("/dashboard/hot-players", async (req, res): Promise<void> => {
  const parsed = GetHotPlayersQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { sport, limit = 10 } = parsed.data;

  const conditions = [];
  if (sport) conditions.push(eq(playersTable.sport, sport));

  const players = await db
    .select()
    .from(playersTable)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(sql`RANDOM()`)
    .limit(limit ?? 10);

  res.json(players);
});

export default router;
