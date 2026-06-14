import { Router, type IRouter } from "express";
import { eq, and, desc } from "drizzle-orm";
import { db, oddsCacheTable } from "@workspace/db";
import { requireAdmin, requirePremium } from "../lib/roleAuth";
import { ListOddsQueryParams } from "@workspace/api-zod";
import { refreshAllOdds } from "../lib/oddsService";

const router: IRouter = Router();

router.get("/odds", requirePremium, async (req, res): Promise<void> => {
  const parsed = ListOddsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { sport, market, limit = 50 } = parsed.data;

  const conditions = [];
  if (sport) conditions.push(eq(oddsCacheTable.sport, sport));
  if (market) conditions.push(eq(oddsCacheTable.market, market));

  const odds = await db
    .select()
    .from(oddsCacheTable)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(oddsCacheTable.fetchedAt))
    .limit(limit ?? 50);

  res.json(odds);
});

router.post("/odds/refresh", requireAdmin, async (_req, res): Promise<void> => {
  const total = await refreshAllOdds("admin");
  res.json({
    status: "success",
    recordsFetched: total,
    message: `Fetched ${total} odds records across all sports`,
  });
});

export default router;
