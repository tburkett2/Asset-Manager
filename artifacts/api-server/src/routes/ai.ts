import { Router, type IRouter } from "express";
import { requirePremium } from "../lib/roleAuth";
import { BuildParlayBody, PredictMatchupBody } from "@workspace/api-zod";
import { buildParlayAnalysis, predictMatchup } from "../lib/openaiService";

const router: IRouter = Router();

router.post("/ai/parlay", requirePremium, async (req, res): Promise<void> => {
  const parsed = BuildParlayBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  if (parsed.data.legs.length < 2 || parsed.data.legs.length > 8) {
    res.status(400).json({ error: "Parlay must have 2-8 legs" });
    return;
  }

  const result = await buildParlayAnalysis(parsed.data.legs);
  res.json(result);
});

router.post("/ai/predict", requirePremium, async (req, res): Promise<void> => {
  const parsed = PredictMatchupBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const result = await predictMatchup(parsed.data);
  res.json(result);
});

export default router;
