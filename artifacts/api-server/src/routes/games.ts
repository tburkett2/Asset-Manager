import { Router, type IRouter } from "express";
import { eq, and, or, ilike, gte, lte, sql } from "drizzle-orm";
import { db, gamesTable } from "@workspace/db";
import { ListGamesQueryParams } from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/games", async (req, res): Promise<void> => {
  const parsed = ListGamesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { sport, team, dateFrom, dateTo, limit = 20 } = parsed.data;

  const conditions = [];
  if (sport) conditions.push(eq(gamesTable.sport, sport));
  if (team) {
    conditions.push(
      or(
        ilike(gamesTable.homeTeam, `%${team}%`),
        ilike(gamesTable.awayTeam, `%${team}%`),
      )
    );
  }
  if (dateFrom) conditions.push(gte(gamesTable.date, dateFrom));
  if (dateTo) conditions.push(lte(gamesTable.date, dateTo));

  const games = await db
    .select()
    .from(gamesTable)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(sql`${gamesTable.date} DESC`)
    .limit(limit ?? 20);

  res.json(games);
});

export default router;
