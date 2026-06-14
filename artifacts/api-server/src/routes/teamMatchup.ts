import { Router, type IRouter } from "express";
import { requirePremium } from "../lib/roleAuth";
import { PredictTeamMatchupBody } from "@workspace/api-zod";
import { predictTeamMatchup } from "../lib/openaiService";

const router: IRouter = Router();

router.post("/ai/team-matchup", requirePremium, async (req, res): Promise<void> => {
  const parsed = PredictTeamMatchupBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const result = await predictTeamMatchup(parsed.data);
  res.json(result);
});

export default router;
