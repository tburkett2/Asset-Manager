import { Router, type IRouter } from "express";
import { eq, and, ilike, or, sql, asc, inArray } from "drizzle-orm";
import { db, playersTable, playerGameLogsTable, propLinesTable, savedPlayersTable } from "@workspace/db";
import {
  ListPlayersQueryParams,
  ListPlayerTeamsQueryParams,
  GetPlayerParams,
  GetPlayerGameLogsParams,
  GetPlayerPropLinesParams,
  GetPlayerTrendParams,
} from "@workspace/api-zod";
import { getStatValue, calculateHitRate, calculateOverProb, calcConfidence, statKeyForType } from "../lib/probEngine";
import { fullTeamName, teamFilter } from "../lib/teamNames";
import { getPlayerIdsWithGamesOnDate } from "../lib/propLineSchedule";

const router: IRouter = Router();

router.get("/players", async (req, res): Promise<void> => {
  const parsed = ListPlayersQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { sport, team, position, search, gameDate, limit = 50, offset = 0 } = parsed.data;

  const conditions = [];
  if (gameDate) {
    const parsedDate = new Date(`${gameDate}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(gameDate) ||
        Number.isNaN(parsedDate.getTime()) ||
        parsedDate.toISOString().slice(0, 10) !== gameDate) {
      res.status(400).json({ error: "gameDate must use YYYY-MM-DD format" });
      return;
    }
    const eligiblePlayerIds = await getPlayerIdsWithGamesOnDate(gameDate, sport);
    if (!eligiblePlayerIds.length) {
      res.json([]);
      return;
    }
    conditions.push(inArray(playersTable.id, eligiblePlayerIds));
  }
  if (sport) conditions.push(eq(playersTable.sport, sport));
  if (team) conditions.push(teamFilter(playersTable.team, playersTable.sport, team));
  if (position) conditions.push(ilike(playersTable.position, `%${position}%`));
  if (search) {
    conditions.push(
      or(
        ilike(playersTable.name, `%${search}%`),
        teamFilter(playersTable.team, playersTable.sport, search),
      )
    );
  }

  const players = await db
    .select()
    .from(playersTable)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(playersTable.name)
    .limit(limit ?? 50)
    .offset(offset ?? 0);

  res.json(players);
});

router.get("/players/teams", async (req, res): Promise<void> => {
  const parsed = ListPlayerTeamsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { sport } = parsed.data;

  const rows = await db
    .selectDistinct({ team: playersTable.team, sport: playersTable.sport })
    .from(playersTable)
    .where(sport ? eq(playersTable.sport, sport) : undefined)
    .orderBy(asc(playersTable.team));

  res.json([...new Set(rows.map((r) => fullTeamName(r.sport, r.team)))].sort());
});

router.get("/players/:id", async (req, res): Promise<void> => {
  const params = GetPlayerParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [player] = await db
    .select()
    .from(playersTable)
    .where(eq(playersTable.id, params.data.id));

  if (!player) {
    res.status(404).json({ error: "Player not found" });
    return;
  }

  res.json(player);
});

router.get("/players/:id/game-logs", async (req, res): Promise<void> => {
  const params = GetPlayerGameLogsParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [player] = await db.select({ sport: playersTable.sport }).from(playersTable).where(eq(playersTable.id, params.data.id));
  res.locals.teamSport = player?.sport;
  const logs = await db
    .select()
    .from(playerGameLogsTable)
    .where(eq(playerGameLogsTable.playerId, params.data.id))
    .orderBy(sql`${playerGameLogsTable.gameDate} DESC`)
    .limit(20);

  res.json(logs);
});

router.get("/players/:id/prop-lines", async (req, res): Promise<void> => {
  const params = GetPlayerPropLinesParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const props = await db
    .select()
    .from(propLinesTable)
    .where(eq(propLinesTable.playerId, params.data.id))
    .orderBy(propLinesTable.statType);

  res.json(props);
});

router.get("/players/:id/trend/:statType", async (req, res): Promise<void> => {
  const params = GetPlayerTrendParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const { id, statType } = params.data;
  const statKey = statKeyForType(statType);

  const logs = await db
    .select()
    .from(playerGameLogsTable)
    .where(eq(playerGameLogsTable.playerId, id))
    .orderBy(sql`${playerGameLogsTable.gameDate} DESC`)
    .limit(20);

  // Look up the prop line for this stat type
  const [propLine] = await db
    .select()
    .from(propLinesTable)
    .where(and(eq(propLinesTable.playerId, id), eq(propLinesTable.statType, statType)));

  const lineNumber = propLine?.lineNumber ?? 0;

  const dataPoints = logs
    .map((log) => {
      const value = getStatValue(log, statKey);
      if (value === null) return null;
      return {
        gameDate: log.gameDate,
        opponent: log.opponent,
        value,
        isOver: value > lineNumber,
      };
    })
    .filter((d): d is NonNullable<typeof d> => d !== null)
    .reverse();

  const values = dataPoints.map((d) => d.value);
  const average = values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  const overRate = dataPoints.length > 0
    ? dataPoints.filter((d) => d.isOver).length / dataPoints.length
    : 0;

  res.json({
    playerId: id,
    statType,
    lineNumber,
    dataPoints,
    average: Math.round(average * 10) / 10,
    overRate: Math.round(overRate * 100) / 100,
  });
});

export default router;
