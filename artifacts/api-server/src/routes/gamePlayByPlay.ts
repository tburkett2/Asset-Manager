import { Router, type IRouter } from "express";
import { and, eq } from "drizzle-orm";
import {
  AdminCreateGamePlayByPlayEventBody,
  AdminUpdateGamePlayByPlayEventBody,
  GetGamePlayByPlayResponse,
} from "@workspace/api-zod";
import {
  db,
  gamePlayByPlayTable,
  gamesTable,
  playersTable,
} from "@workspace/db";
import { requireAdmin } from "../lib/roleAuth";
import {
  isPlayByPlayEventInGame,
  normalizeGamePlayByPlayInput,
  orderGamePlayByPlay,
  resolveGamePlayByPlayAttribution,
  validateGamePlayByPlayText,
} from "../lib/gamePlayByPlay";

const router: IRouter = Router();

async function getEventWithPlayer(id: number) {
  const [event] = await db
    .select({
      id: gamePlayByPlayTable.id,
      gameId: gamePlayByPlayTable.gameId,
      segment: gamePlayByPlayTable.segment,
      sequence: gamePlayByPlayTable.sequence,
      gameClock: gamePlayByPlayTable.gameClock,
      description: gamePlayByPlayTable.description,
      team: gamePlayByPlayTable.team,
      playerId: gamePlayByPlayTable.playerId,
      playerName: playersTable.name,
      createdAt: gamePlayByPlayTable.createdAt,
    })
    .from(gamePlayByPlayTable)
    .leftJoin(playersTable, eq(gamePlayByPlayTable.playerId, playersTable.id))
    .where(eq(gamePlayByPlayTable.id, id))
    .limit(1);
  return event;
}

async function resolveAttribution(
  gameId: number,
  game: typeof gamesTable.$inferSelect,
  requestedTeam: string | null,
  requestedPlayerId: number | null,
  existingAttribution?: { playerId: number | null; team: string | null },
) {
  let player: { id: number; sport: string; team: string } | null = null;
  if (requestedPlayerId !== null) {
    const [found] = await db
      .select({ id: playersTable.id, sport: playersTable.sport, team: playersTable.team })
      .from(playersTable)
      .where(eq(playersTable.id, requestedPlayerId))
      .limit(1);
    if (!found) throw new Error("The selected player no longer exists.");
    player = found;
  }

  try {
    return resolveGamePlayByPlayAttribution(game, requestedTeam, player, existingAttribution);
  } catch (error) {
    if (error instanceof Error) throw error;
    throw new Error(`Could not validate attribution for game ${gameId}.`);
  }
}

router.get("/games/:gameId/play-by-play", async (req, res): Promise<void> => {
  const gameId = Number(req.params["gameId"]);
  if (!Number.isSafeInteger(gameId) || gameId < 1) {
    res.status(400).json({ error: "Invalid game id." });
    return;
  }
  const [game] = await db.select({ id: gamesTable.id }).from(gamesTable)
    .where(eq(gamesTable.id, gameId)).limit(1);
  if (!game) {
    res.status(404).json({ error: "Game not found." });
    return;
  }

  const events = await db
    .select({
      id: gamePlayByPlayTable.id,
      gameId: gamePlayByPlayTable.gameId,
      segment: gamePlayByPlayTable.segment,
      sequence: gamePlayByPlayTable.sequence,
      gameClock: gamePlayByPlayTable.gameClock,
      description: gamePlayByPlayTable.description,
      team: gamePlayByPlayTable.team,
      playerId: gamePlayByPlayTable.playerId,
      playerName: playersTable.name,
      createdAt: gamePlayByPlayTable.createdAt,
    })
    .from(gamePlayByPlayTable)
    .leftJoin(playersTable, eq(gamePlayByPlayTable.playerId, playersTable.id))
    .where(eq(gamePlayByPlayTable.gameId, gameId));

  res.json(GetGamePlayByPlayResponse.parse(orderGamePlayByPlay(events)));
});

router.post("/admin/games/:gameId/play-by-play", requireAdmin, async (req, res): Promise<void> => {
  const gameId = Number(req.params["gameId"]);
  if (!Number.isSafeInteger(gameId) || gameId < 1) {
    res.status(400).json({ error: "Invalid game id." });
    return;
  }
  const parsed = AdminCreateGamePlayByPlayEventBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const input = normalizeGamePlayByPlayInput(parsed.data);
  const textError = validateGamePlayByPlayText(input);
  if (textError) {
    res.status(400).json({ error: textError });
    return;
  }
  const [game] = await db.select().from(gamesTable).where(eq(gamesTable.id, gameId)).limit(1);
  if (!game) {
    res.status(404).json({ error: "Game not found." });
    return;
  }

  let attribution;
  try {
    attribution = await resolveAttribution(gameId, game, input.team ?? null, input.playerId ?? null);
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Invalid team or player." });
    return;
  }

  const [created] = await db.insert(gamePlayByPlayTable).values({
    gameId,
    segment: input.segment,
    sequence: input.sequence,
    gameClock: input.gameClock ?? null,
    description: input.description,
    team: attribution.team,
    playerId: attribution.playerId,
  }).returning({ id: gamePlayByPlayTable.id });
  const event = await getEventWithPlayer(created.id);
  res.status(201).json(event);
});

router.patch("/admin/games/:gameId/play-by-play/:eventId", requireAdmin, async (req, res): Promise<void> => {
  const gameId = Number(req.params["gameId"]);
  const eventId = Number(req.params["eventId"]);
  if (!Number.isSafeInteger(gameId) || gameId < 1 || !Number.isSafeInteger(eventId) || eventId < 1) {
    res.status(400).json({ error: "Invalid game or event id." });
    return;
  }
  const parsed = AdminUpdateGamePlayByPlayEventBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const input = normalizeGamePlayByPlayInput(parsed.data);
  const textError = validateGamePlayByPlayText(input);
  if (textError) {
    res.status(400).json({ error: textError });
    return;
  }
  const [game] = await db.select().from(gamesTable).where(eq(gamesTable.id, gameId)).limit(1);
  if (!game) {
    res.status(404).json({ error: "Game not found." });
    return;
  }
  const [existing] = await db.select({
    id: gamePlayByPlayTable.id,
    gameId: gamePlayByPlayTable.gameId,
    playerId: gamePlayByPlayTable.playerId,
    team: gamePlayByPlayTable.team,
  })
    .from(gamePlayByPlayTable).where(eq(gamePlayByPlayTable.id, eventId)).limit(1);
  if (!existing || !isPlayByPlayEventInGame(existing.gameId, gameId)) {
    res.status(404).json({ error: "Event not found for this game." });
    return;
  }

  let attribution;
  try {
    attribution = await resolveAttribution(
      gameId,
      game,
      input.team ?? null,
      input.playerId ?? null,
      { playerId: existing.playerId, team: existing.team },
    );
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Invalid team or player." });
    return;
  }

  const [updated] = await db.update(gamePlayByPlayTable).set({
    segment: input.segment,
    sequence: input.sequence,
    gameClock: input.gameClock ?? null,
    description: input.description,
    team: attribution.team,
    playerId: attribution.playerId,
  }).where(and(
    eq(gamePlayByPlayTable.id, eventId),
    eq(gamePlayByPlayTable.gameId, gameId),
  )).returning({ id: gamePlayByPlayTable.id });
  if (!updated) {
    res.status(404).json({ error: "Event not found for this game." });
    return;
  }
  res.json(await getEventWithPlayer(updated.id));
});

router.delete("/admin/games/:gameId/play-by-play/:eventId", requireAdmin, async (req, res): Promise<void> => {
  const gameId = Number(req.params["gameId"]);
  const eventId = Number(req.params["eventId"]);
  if (!Number.isSafeInteger(gameId) || gameId < 1 || !Number.isSafeInteger(eventId) || eventId < 1) {
    res.status(400).json({ error: "Invalid game or event id." });
    return;
  }
  const [deleted] = await db.delete(gamePlayByPlayTable).where(and(
    eq(gamePlayByPlayTable.id, eventId),
    eq(gamePlayByPlayTable.gameId, gameId),
  )).returning({ id: gamePlayByPlayTable.id });
  if (!deleted) {
    res.status(404).json({ error: "Event not found for this game." });
    return;
  }
  res.status(204).send();
});

export default router;
