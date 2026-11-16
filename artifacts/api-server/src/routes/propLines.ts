import { Router, type IRouter } from "express";
import { eq, and, gte, inArray, ne, sql } from "drizzle-orm";
import { db, propLinesTable, playersTable, gamesTable } from "@workspace/db";
import { ListPropLinesQueryParams } from "@workspace/api-zod";
import { teamFilter } from "../lib/teamNames";
import { scheduledPlayerIdsForGames } from "../lib/propLineSchedule";

const router: IRouter = Router();

router.get("/prop-lines", async (req, res): Promise<void> => {
  const parsed = ListPropLinesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { sport, team, statType, gameDate, minOverProb, limit = 50, offset = 0 } = parsed.data;

  const conditions = [];
  if (statType) conditions.push(eq(propLinesTable.statType, statType));
  if (minOverProb != null) conditions.push(gte(propLinesTable.calculatedOverProb, minOverProb));

  // Player-level filters — need a join
  const playerConditions = [];
  if (sport) playerConditions.push(eq(playersTable.sport, sport));
  if (team) playerConditions.push(teamFilter(playersTable.team, playersTable.sport, team));
  if (gameDate) {
    const parsedDate = new Date(`${gameDate}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(gameDate) ||
        Number.isNaN(parsedDate.getTime()) ||
        parsedDate.toISOString().slice(0, 10) !== gameDate) {
      res.status(400).json({ error: "gameDate must use YYYY-MM-DD format" });
      return;
    }
    const games = await db.select({
      sport: gamesTable.sport,
      homeTeam: gamesTable.homeTeam,
      awayTeam: gamesTable.awayTeam,
    }).from(gamesTable).where(and(
      eq(gamesTable.date, gameDate),
      eq(gamesTable.isCompleted, false),
      ne(gamesTable.status, "final"),
    ));
    const sports = [...new Set(games.map(game => game.sport))];
    if (!sports.length) {
      res.json([]);
      return;
    }
    const playerTeams = await db.select({
      id: playersTable.id,
      sport: playersTable.sport,
      team: playersTable.team,
    }).from(playersTable).where(inArray(playersTable.sport, sports));
    const eligiblePlayerIds = scheduledPlayerIdsForGames(games, playerTeams);
    if (!eligiblePlayerIds.length) {
      res.json([]);
      return;
    }
    playerConditions.push(inArray(playersTable.id, eligiblePlayerIds));
  }

  const rows = await db
    .selectDistinct({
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
        ...(playerConditions.length > 0 ? playerConditions : [sql`1=1`]),
      )
    )
    .orderBy(sql`${propLinesTable.calculatedOverProb} DESC`)
    .limit(limit ?? 50)
    .offset(offset ?? 0);

  res.json(rows);
});

export default router;
