import { Router, type IRouter } from "express";
import { requireAdmin } from "../lib/roleAuth";
import { generateSportData, commitSeedData } from "../lib/openaiService";
import { AdminAiSeedPreviewBody, AdminAiSeedCommitBody } from "@workspace/api-zod";

const router: IRouter = Router();

router.post("/admin/ai-seed/preview", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminAiSeedPreviewBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const { sport, includeTeams, includePlayers, includeGames, includeBoxScores, customInstructions, teamCount, playersPerTeam } = parsed.data;
    const data = await generateSportData(sport, { includeTeams, includePlayers, includeGames, includeBoxScores, customInstructions, teamCount, playersPerTeam });
    res.json(data);
  } catch (err: any) {
    req.log.error(err, "ai-seed/preview failed");
    res.status(500).json({ error: err?.message ?? "Preview failed" });
  }
});

router.post("/admin/ai-seed/commit", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminAiSeedCommitBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const result = await commitSeedData(parsed.data as any);
    res.json(result);
  } catch (err: any) {
    req.log.error(err, "ai-seed/commit failed");
    res.status(500).json({ error: err?.message ?? "Commit failed" });
  }
});

export default router;
