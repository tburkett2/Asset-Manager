import { Router, type IRouter } from "express";
import { eq, and, or, ilike, gte, lte, sql } from "drizzle-orm";
import { db, gamesTable, playerGameLogsTable, playersTable } from "@workspace/db";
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

router.get("/games/:id/box-score", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] as string, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid game id" });
    return;
  }

  const [game] = await db.select().from(gamesTable).where(eq(gamesTable.id, id)).limit(1);
  if (!game) {
    res.status(404).json({ error: "Game not found" });
    return;
  }

  const logs = await db
    .select({
      playerId: playerGameLogsTable.playerId,
      homeAway: playerGameLogsTable.homeAway,
      points: playerGameLogsTable.points,
      rebounds: playerGameLogsTable.rebounds,
      assists: playerGameLogsTable.assists,
      steals: playerGameLogsTable.steals,
      blocks: playerGameLogsTable.blocks,
      threePointersMade: playerGameLogsTable.threePointersMade,
      turnovers: playerGameLogsTable.turnovers,
      passingYards: playerGameLogsTable.passingYards,
      rushingYards: playerGameLogsTable.rushingYards,
      receivingYards: playerGameLogsTable.receivingYards,
      receptions: playerGameLogsTable.receptions,
      hits: playerGameLogsTable.hits,
      homeRuns: playerGameLogsTable.homeRuns,
      rbi: playerGameLogsTable.rbi,
      strikeoutsAsPitcher: playerGameLogsTable.strikeoutsAsPitcher,
      playerName: playersTable.name,
      team: playersTable.team,
      position: playersTable.position,
    })
    .from(playerGameLogsTable)
    .innerJoin(playersTable, eq(playerGameLogsTable.playerId, playersTable.id))
    .where(eq(playerGameLogsTable.gameId, id))
    .orderBy(sql`${playerGameLogsTable.points} DESC NULLS LAST`);

  const toPlayer = (row: typeof logs[0]) => ({
    playerId: row.playerId,
    playerName: row.playerName,
    team: row.team,
    position: row.position,
    points: row.points,
    rebounds: row.rebounds,
    assists: row.assists,
    steals: row.steals,
    blocks: row.blocks,
    threePointersMade: row.threePointersMade,
    turnovers: row.turnovers,
    passingYards: row.passingYards,
    rushingYards: row.rushingYards,
    receivingYards: row.receivingYards,
    receptions: row.receptions,
    hits: row.hits,
    homeRuns: row.homeRuns,
    rbi: row.rbi,
    strikeoutsAsPitcher: row.strikeoutsAsPitcher,
  });

  res.json({
    game,
    homePlayers: logs.filter((l) => l.homeAway === "home").map(toPlayer),
    awayPlayers: logs.filter((l) => l.homeAway === "away").map(toPlayer),
  });
});

export default router;
