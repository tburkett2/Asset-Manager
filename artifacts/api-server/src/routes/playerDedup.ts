import { Router, type IRouter } from "express";
import { db, playersTable } from "@workspace/db";
import { requireAdmin } from "../lib/roleAuth";
import { AdminMergePlayersBody } from "@workspace/api-zod";
import { recalcPlayerProps } from "./playerAdmin";
import { groupDuplicatePlayers } from "../lib/playerDuplicates";
import { mergePlayerRecords, PlayerMergeError } from "../lib/playerMerge";

const router: IRouter = Router();

// GET /admin/players/duplicates — group players by normalised name
router.get("/admin/players/duplicates", requireAdmin, async (_req, res): Promise<void> => {
  const all = await db.select().from(playersTable).orderBy(playersTable.name);
  res.json(groupDuplicatePlayers(all));
});

// POST /admin/players/merge
router.post("/admin/players/merge", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminMergePlayersBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { keepPlayerId } = parsed.data;
  let result: Awaited<ReturnType<typeof mergePlayerRecords>>;
  try {
    result = await mergePlayerRecords(keepPlayerId, parsed.data.mergePlayerIds, parsed.data.teamOverride);
  } catch (error) {
    if (error instanceof PlayerMergeError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    throw error;
  }

  // Recalculate props after all merged game logs are committed.
  await recalcPlayerProps(keepPlayerId);
  res.json(result);
});

export default router;
