import { Router, type IRouter } from "express";
import { eq, inArray, sql } from "drizzle-orm";
import { db, playersTable, playerGameLogsTable, propLinesTable, savedPlayersTable } from "@workspace/db";
import { requireAdmin } from "../lib/roleAuth";
import { AdminMergePlayersBody } from "@workspace/api-zod";
import { recalcPlayerProps } from "./playerAdmin";
import { rosterNameKey } from "../lib/rosterSync";

const router: IRouter = Router();

// GET /admin/players/duplicates — group players by normalised name
router.get("/admin/players/duplicates", requireAdmin, async (_req, res): Promise<void> => {
  const all = await db.select().from(playersTable).orderBy(playersTable.name);

  const groups = new Map<string, typeof all>();
  for (const p of all) {
    // Scope duplicates to the same sport — same name in NFL vs MLB are NOT duplicates
    const key = `${p.sport}:${rosterNameKey(p.name)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(p);
  }

  const duplicates = Array.from(groups.values())
    .filter(g => g.length > 1)
    .map(g => ({ name: g[0]!.name, players: g }));

  res.json(duplicates);
});

// POST /admin/players/merge
router.post("/admin/players/merge", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminMergePlayersBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { keepPlayerId, mergePlayerIds, teamOverride } = parsed.data;

  // Verify keeper exists
  const [keeper] = await db.select().from(playersTable).where(eq(playersTable.id, keepPlayerId));
  if (!keeper) {
    res.status(404).json({ error: "Keeper player not found" });
    return;
  }

  // Apply team override if provided
  if (teamOverride?.trim()) {
    await db.update(playersTable)
      .set({ team: teamOverride.trim() })
      .where(eq(playersTable.id, keepPlayerId));
  }

  // Reassign game logs
  const logsResult = await db.update(playerGameLogsTable)
    .set({ playerId: keepPlayerId })
    .where(inArray(playerGameLogsTable.playerId, mergePlayerIds))
    .returning();

  // Reassign prop lines
  const propsResult = await db.update(propLinesTable)
    .set({ playerId: keepPlayerId })
    .where(inArray(propLinesTable.playerId, mergePlayerIds))
    .returning();

  // For saved players: delete any savedPlayers for merge dupes where the user already
  // has the keeper saved (to avoid unique constraint violations), then reassign the rest
  const existingSaved = await db.select()
    .from(savedPlayersTable)
    .where(eq(savedPlayersTable.playerId, keepPlayerId));
  const userIdsWithKeeper = new Set(existingSaved.map(s => s.userId));

  // Delete saved records for dupes where user already has keeper saved
  if (userIdsWithKeeper.size > 0 && mergePlayerIds.length > 0) {
    await db.execute(
      sql`DELETE FROM saved_players
          WHERE player_id = ANY(${mergePlayerIds}::int[])
          AND user_id = ANY(${[...userIdsWithKeeper]}::text[])`
    );
  }

  // Reassign remaining saved records
  let savedReassigned = 0;
  if (mergePlayerIds.length > 0) {
    const savedResult = await db.update(savedPlayersTable)
      .set({ playerId: keepPlayerId })
      .where(inArray(savedPlayersTable.playerId, mergePlayerIds))
      .returning();
    savedReassigned = savedResult.length;
  }

  // Delete the duplicate player records
  await db.delete(playersTable).where(inArray(playersTable.id, mergePlayerIds));

  // Recalculate props for the keeper now that all logs are merged in
  await recalcPlayerProps(keepPlayerId);

  res.json({
    kept: keepPlayerId,
    deleted: mergePlayerIds.length,
    logsReassigned: logsResult.length,
    propsReassigned: propsResult.length,
    savedReassigned,
  });
});

export default router;
