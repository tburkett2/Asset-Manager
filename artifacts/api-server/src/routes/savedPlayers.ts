import { Router, type IRouter } from "express";
import { eq, and } from "drizzle-orm";
import { getAuth } from "@clerk/express";
import { db, savedPlayersTable, playersTable } from "@workspace/db";
import { SavePlayerBody, RemoveSavedPlayerParams } from "@workspace/api-zod";

const router: IRouter = Router();

const requireAuth = (req: any, res: any, next: any) => {
  const auth = getAuth(req);
  const userId = auth?.sessionClaims?.userId || auth?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  req.userId = userId;
  next();
};

router.get("/saved-players", requireAuth, async (req: any, res): Promise<void> => {
  const userId = req.userId as string;

  const rows = await db
    .select({ player: playersTable })
    .from(savedPlayersTable)
    .innerJoin(playersTable, eq(savedPlayersTable.playerId, playersTable.id))
    .where(eq(savedPlayersTable.userId, userId))
    .orderBy(playersTable.name);

  res.json(rows.map((r) => r.player));
});

router.post("/saved-players", requireAuth, async (req: any, res): Promise<void> => {
  const userId = req.userId as string;

  const parsed = SavePlayerBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  // Check if already saved
  const [existing] = await db
    .select()
    .from(savedPlayersTable)
    .where(and(eq(savedPlayersTable.userId, userId), eq(savedPlayersTable.playerId, parsed.data.playerId)));

  if (existing) {
    res.status(201).json(existing);
    return;
  }

  const [saved] = await db
    .insert(savedPlayersTable)
    .values({ userId, playerId: parsed.data.playerId })
    .returning();

  res.status(201).json(saved);
});

router.delete("/saved-players/:playerId", requireAuth, async (req: any, res): Promise<void> => {
  const userId = req.userId as string;

  const params = RemoveSavedPlayerParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  await db
    .delete(savedPlayersTable)
    .where(and(eq(savedPlayersTable.userId, userId), eq(savedPlayersTable.playerId, params.data.playerId)));

  res.sendStatus(204);
});

export default router;
