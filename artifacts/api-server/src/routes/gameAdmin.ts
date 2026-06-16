import { Router, type IRouter } from "express";
import { eq, and, gte, lte, desc, sql } from "drizzle-orm";
import { db, gamesTable, playerGameLogsTable, playersTable } from "@workspace/db";
import { requireAdmin } from "../lib/roleAuth";
import { AdminUpdateGameBody, AdminUpdateGameLogBody } from "@workspace/api-zod";

const router: IRouter = Router();

const LOG_SELECT = {
  id:                  playerGameLogsTable.id,
  playerId:            playerGameLogsTable.playerId,
  playerName:          playersTable.name,
  playerTeam:          playersTable.team,
  gameId:              playerGameLogsTable.gameId,
  gameDate:            playerGameLogsTable.gameDate,
  opponent:            playerGameLogsTable.opponent,
  homeAway:            playerGameLogsTable.homeAway,
  minutesPlayed:       playerGameLogsTable.minutesPlayed,
  points:              playerGameLogsTable.points,
  rebounds:            playerGameLogsTable.rebounds,
  assists:             playerGameLogsTable.assists,
  steals:              playerGameLogsTable.steals,
  blocks:              playerGameLogsTable.blocks,
  turnovers:           playerGameLogsTable.turnovers,
  threePointersMade:   playerGameLogsTable.threePointersMade,
  fieldGoalsMade:      playerGameLogsTable.fieldGoalsMade,
  fieldGoalAttempts:   playerGameLogsTable.fieldGoalAttempts,
  passingYards:        playerGameLogsTable.passingYards,
  passingTouchdowns:   playerGameLogsTable.passingTouchdowns,
  rushingYards:        playerGameLogsTable.rushingYards,
  rushingTouchdowns:   playerGameLogsTable.rushingTouchdowns,
  receivingYards:      playerGameLogsTable.receivingYards,
  receptions:          playerGameLogsTable.receptions,
  receivingTouchdowns: playerGameLogsTable.receivingTouchdowns,
  interceptions:       playerGameLogsTable.interceptions,
  hits:                playerGameLogsTable.hits,
  homeRuns:            playerGameLogsTable.homeRuns,
  rbi:                 playerGameLogsTable.rbi,
  strikeoutsAsPitcher: playerGameLogsTable.strikeoutsAsPitcher,
  atBats:              playerGameLogsTable.atBats,
} as const;

router.get("/admin/games", requireAdmin, async (req, res): Promise<void> => {
  const { sport, dateFrom, dateTo, limit = "100" } = req.query as Record<string, string>;
  const conditions = [];
  if (sport) conditions.push(eq(gamesTable.sport, sport.toUpperCase()));
  if (dateFrom) conditions.push(gte(gamesTable.date, dateFrom));
  if (dateTo) conditions.push(lte(gamesTable.date, dateTo));
  const games = await db
    .select()
    .from(gamesTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(gamesTable.date))
    .limit(Math.min(parseInt(limit, 10) || 100, 500));
  res.json(games);
});

router.patch("/admin/games/:gameId", requireAdmin, async (req, res): Promise<void> => {
  const gameId = parseInt(req.params["gameId"] as string, 10);
  if (isNaN(gameId)) { res.status(400).json({ error: "Invalid gameId" }); return; }
  const parsed = AdminUpdateGameBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [updated] = await db
    .update(gamesTable)
    .set(parsed.data as any)
    .where(eq(gamesTable.id, gameId))
    .returning();
  if (!updated) { res.status(404).json({ error: "Game not found" }); return; }
  res.json(updated);
});

router.delete("/admin/games/:gameId", requireAdmin, async (req, res): Promise<void> => {
  const gameId = parseInt(req.params["gameId"] as string, 10);
  if (isNaN(gameId)) { res.status(400).json({ error: "Invalid gameId" }); return; }
  await db.delete(playerGameLogsTable).where(eq(playerGameLogsTable.gameId, gameId));
  await db.delete(gamesTable).where(eq(gamesTable.id, gameId));
  res.status(204).end();
});

router.get("/admin/games/:gameId/logs", requireAdmin, async (req, res): Promise<void> => {
  const gameId = parseInt(req.params["gameId"] as string, 10);
  if (isNaN(gameId)) { res.status(400).json({ error: "Invalid gameId" }); return; }
  const logs = await db
    .select(LOG_SELECT)
    .from(playerGameLogsTable)
    .innerJoin(playersTable, eq(playerGameLogsTable.playerId, playersTable.id))
    .where(eq(playerGameLogsTable.gameId, gameId))
    .orderBy(sql`${playersTable.name} ASC`);
  res.json(logs);
});

router.patch("/admin/game-logs/:logId", requireAdmin, async (req, res): Promise<void> => {
  const logId = parseInt(req.params["logId"] as string, 10);
  if (isNaN(logId)) { res.status(400).json({ error: "Invalid logId" }); return; }
  const parsed = AdminUpdateGameLogBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [updated] = await db
    .update(playerGameLogsTable)
    .set(parsed.data as any)
    .where(eq(playerGameLogsTable.id, logId))
    .returning();
  if (!updated) { res.status(404).json({ error: "Log not found" }); return; }
  const [withPlayer] = await db
    .select(LOG_SELECT)
    .from(playerGameLogsTable)
    .innerJoin(playersTable, eq(playerGameLogsTable.playerId, playersTable.id))
    .where(eq(playerGameLogsTable.id, logId));
  res.json(withPlayer);
});

router.delete("/admin/game-logs/:logId", requireAdmin, async (req, res): Promise<void> => {
  const logId = parseInt(req.params["logId"] as string, 10);
  if (isNaN(logId)) { res.status(400).json({ error: "Invalid logId" }); return; }
  await db.delete(playerGameLogsTable).where(eq(playerGameLogsTable.id, logId));
  res.status(204).end();
});

export default router;
