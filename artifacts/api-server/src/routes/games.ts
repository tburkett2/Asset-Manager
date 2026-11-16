import { Router, type IRouter } from "express";
import { eq, and, or, ilike, gte, lte, sql } from "drizzle-orm";
import { db, gamesTable, playerGameLogsTable, playersTable } from "@workspace/db";
import { ListGamesQueryParams } from "@workspace/api-zod";
import { teamFilter, fullTeamName } from "../lib/teamNames";
import { wholeNumber } from "../lib/boxScoreQuality";
import { recalcPlayerProps, autoCreatePropLines } from "./playerAdmin";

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
        teamFilter(gamesTable.homeTeam, gamesTable.sport, team),
        teamFilter(gamesTable.awayTeam, gamesTable.sport, team),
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
      minutesPlayed: playerGameLogsTable.minutesPlayed,
      points: playerGameLogsTable.points,
      rebounds: playerGameLogsTable.rebounds,
      assists: playerGameLogsTable.assists,
      steals: playerGameLogsTable.steals,
      blocks: playerGameLogsTable.blocks,
      threePointersMade: playerGameLogsTable.threePointersMade,
      fieldGoalsMade: playerGameLogsTable.fieldGoalsMade,
      fieldGoalAttempts: playerGameLogsTable.fieldGoalAttempts,
      freeThrowsMade: playerGameLogsTable.freeThrowsMade,
      freeThrowAttempts: playerGameLogsTable.freeThrowAttempts,
      turnovers: playerGameLogsTable.turnovers,
      passingYards: playerGameLogsTable.passingYards,
      passingTouchdowns: playerGameLogsTable.passingTouchdowns,
      rushingYards: playerGameLogsTable.rushingYards,
      rushingTouchdowns: playerGameLogsTable.rushingTouchdowns,
      receivingYards: playerGameLogsTable.receivingYards,
      receptions: playerGameLogsTable.receptions,
      receivingTouchdowns: playerGameLogsTable.receivingTouchdowns,
      interceptions: playerGameLogsTable.interceptions,
      hits: playerGameLogsTable.hits,
      homeRuns: playerGameLogsTable.homeRuns,
      rbi: playerGameLogsTable.rbi,
      strikeoutsAsPitcher: playerGameLogsTable.strikeoutsAsPitcher,
      atBats: playerGameLogsTable.atBats,
      inningsPitched: playerGameLogsTable.inningsPitched,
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
    team: fullTeamName(game.sport, row.team),
    position: row.position,
    minutesPlayed: row.minutesPlayed,
    points: row.points,
    rebounds: row.rebounds,
    assists: row.assists,
    steals: row.steals,
    blocks: row.blocks,
    threePointersMade: row.threePointersMade,
    fieldGoalsMade: row.fieldGoalsMade,
    fieldGoalAttempts: row.fieldGoalAttempts,
    freeThrowsMade: row.freeThrowsMade,
    freeThrowAttempts: row.freeThrowAttempts,
    turnovers: row.turnovers,
    passingYards: row.passingYards,
    passingTouchdowns: row.passingTouchdowns,
    rushingYards: row.rushingYards,
    rushingTouchdowns: row.rushingTouchdowns,
    receivingYards: row.receivingYards,
    receptions: row.receptions,
    receivingTouchdowns: row.receivingTouchdowns,
    interceptions: row.interceptions,
    hits: row.hits,
    homeRuns: row.homeRuns,
    rbi: row.rbi,
    strikeoutsAsPitcher: row.strikeoutsAsPitcher,
    atBats: row.atBats,
    inningsPitched: row.inningsPitched,
  });

  res.json({
    game,
    homePlayers: logs.filter((l) => l.homeAway === "home").map(toPlayer),
    awayPlayers: logs.filter((l) => l.homeAway === "away").map(toPlayer),
  });
});

// ─── Eligible players for a game (for box score entry UI) ───────────────────
router.get("/games/:gameId/eligible-players", async (req, res): Promise<void> => {
  const gameId = parseInt(req.params["gameId"] as string, 10);
  if (isNaN(gameId)) {
    res.status(400).json({ error: "Invalid game id" });
    return;
  }

  const [game] = await db.select().from(gamesTable).where(eq(gamesTable.id, gameId)).limit(1);
  if (!game) {
    res.status(404).json({ error: "Game not found" });
    return;
  }

  const players = await db
    .select({
      id: playersTable.id,
      name: playersTable.name,
      team: playersTable.team,
      position: playersTable.position,
    })
    .from(playersTable)
    .where(and(eq(playersTable.sport, game.sport),
      or(teamFilter(playersTable.team, playersTable.sport, game.homeTeam),
        teamFilter(playersTable.team, playersTable.sport, game.awayTeam))))
    .orderBy(playersTable.team, playersTable.name);

  res.json(players.map((p) => ({ ...p, team: fullTeamName(game.sport, p.team) })));
});

// ─── Upsert a player's stats for a specific game ────────────────────────────
const numOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return isNaN(n) ? null : n;
};

router.post("/games/:gameId/player-logs", async (req, res): Promise<void> => {
  const gameId = parseInt(req.params["gameId"] as string, 10);
  if (isNaN(gameId)) {
    res.status(400).json({ error: "Invalid game id" });
    return;
  }

  const body = req.body as Record<string, unknown>;
  const playerId = typeof body.playerId === "number" ? body.playerId : parseInt(String(body.playerId), 10);
  if (!playerId || isNaN(playerId)) {
    res.status(400).json({ error: "playerId required" });
    return;
  }

  const [[game], [player]] = await Promise.all([
    db.select().from(gamesTable).where(eq(gamesTable.id, gameId)).limit(1),
    db.select().from(playersTable).where(eq(playersTable.id, playerId)).limit(1),
  ]);
  if (!game) { res.status(404).json({ error: "Game not found" }); return; }
  if (!player) { res.status(404).json({ error: "Player not found" }); return; }

  const playerTeam = fullTeamName(game.sport, player.team);
  const homeTeam = fullTeamName(game.sport, game.homeTeam);
  const awayTeam = fullTeamName(game.sport, game.awayTeam);
  if (player.sport !== game.sport || (playerTeam !== homeTeam && playerTeam !== awayTeam)) {
    res.status(400).json({ error: "Player is not on either team in this game" });
    return;
  }

  const homeAway = playerTeam === homeTeam ? "home" : "away";
  const opponent = homeAway === "home" ? game.awayTeam : game.homeTeam;

  const statValues = {
    minutesPlayed:       numOrNull(body.minutesPlayed),
    points:              wholeNumber(body.points),
    rebounds:            numOrNull(body.rebounds),
    assists:             numOrNull(body.assists),
    steals:              numOrNull(body.steals),
    blocks:              numOrNull(body.blocks),
    threePointersMade:   numOrNull(body.threePointersMade),
    threePointAttempts:  numOrNull(body.threePointAttempts),
    fieldGoalsMade:      numOrNull(body.fieldGoalsMade),
    fieldGoalAttempts:   numOrNull(body.fieldGoalAttempts),
    turnovers:           numOrNull(body.turnovers),
    freeThrowsMade:      numOrNull(body.freeThrowsMade),
    freeThrowAttempts:   numOrNull(body.freeThrowAttempts),
    offensiveRebounds:   numOrNull(body.offensiveRebounds),
    defensiveRebounds:   numOrNull(body.defensiveRebounds),
    personalFouls:       numOrNull(body.personalFouls),
    plusMinus:           numOrNull(body.plusMinus),
    passingYards:        numOrNull(body.passingYards),
    passingTouchdowns:   numOrNull(body.passingTouchdowns),
    rushingYards:        numOrNull(body.rushingYards),
    rushingTouchdowns:   numOrNull(body.rushingTouchdowns),
    receivingYards:      numOrNull(body.receivingYards),
    receptions:          numOrNull(body.receptions),
    receivingTouchdowns: numOrNull(body.receivingTouchdowns),
    interceptions:       numOrNull(body.interceptions),
    hits:                numOrNull(body.hits),
    homeRuns:            numOrNull(body.homeRuns),
    rbi:                 numOrNull(body.rbi),
    strikeoutsAsPitcher: numOrNull(body.strikeoutsAsPitcher),
    atBats:              numOrNull(body.atBats),
    inningsPitched:      numOrNull(body.inningsPitched),
  };

  const [upserted] = await db
    .insert(playerGameLogsTable)
    .values({
      playerId,
      gameId,
      gameDate: game.date,
      opponent,
      homeAway,
      ...statValues,
    })
    .onConflictDoUpdate({
      target: [playerGameLogsTable.playerId, playerGameLogsTable.gameId],
      set: { ...statValues, gameDate: game.date, opponent, homeAway },
    })
    .returning({ id: playerGameLogsTable.id });

  // Fire-and-forget prop line recalc — log errors instead of silently swallowing them
  recalcPlayerProps(playerId).catch((err: unknown) => {
    req.log.error({ playerId, err }, "recalcPlayerProps failed after game log upsert");
  });
  autoCreatePropLines([playerId]).catch((err: unknown) => {
    req.log.error({ playerId, err }, "autoCreatePropLines failed after game log upsert");
  });

  res.json({ success: true, logId: upserted.id });
});

export default router;
