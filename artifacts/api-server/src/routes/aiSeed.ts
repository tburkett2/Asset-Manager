import { Router, type IRouter } from "express";
import { requireAdmin } from "../lib/roleAuth";
import { seedSportData } from "../lib/openaiService";
import { AdminAiSeedBody } from "@workspace/api-zod";

const router: IRouter = Router();

router.post("/admin/ai-seed", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminAiSeedBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const result = await seedSportData(parsed.data.sport);
    res.json(result);
  } catch (err: any) {
    req.log.error(err, "ai-seed failed");
    res.status(500).json({ error: err?.message ?? "Seed failed" });
  }
});

export default router;
