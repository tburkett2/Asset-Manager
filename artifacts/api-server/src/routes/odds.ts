import { Router, type IRouter } from "express";
import { eq, and, desc, ilike } from "drizzle-orm";
import { db, oddsCacheTable, propLinesTable, playersTable } from "@workspace/db";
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
  const { sport, market, bookmaker, limit = 50 } = parsed.data;

  const conditions = [];
  if (sport) conditions.push(eq(oddsCacheTable.sport, sport));
  if (market) conditions.push(eq(oddsCacheTable.market, market));
  if (bookmaker) conditions.push(eq(oddsCacheTable.bookmaker, bookmaker));

  const rows = await db
    .select()
    .from(oddsCacheTable)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(oddsCacheTable.fetchedAt))
    .limit(limit ?? 50);

  // Enrich each row with modelOverProb from prop_lines (best-effort match)
  const enriched = await Promise.all(
    rows.map(async (row) => {
      if (!row.playerName || !row.statType) return { ...row, modelOverProb: null };

      const lastName = row.playerName.split(" ").pop() ?? row.playerName;
      const [player] = await db
        .select({ id: playersTable.id })
        .from(playersTable)
        .where(and(
          eq(playersTable.sport, row.sport),
          ilike(playersTable.name, `%${lastName}%`)
        ))
        .limit(1);

      if (!player) return { ...row, modelOverProb: null };

      const [propLine] = await db
        .select({ calculatedOverProb: propLinesTable.calculatedOverProb })
        .from(propLinesTable)
        .where(and(
          eq(propLinesTable.playerId, player.id),
          eq(propLinesTable.statType, row.statType)
        ))
        .limit(1);

      return { ...row, modelOverProb: propLine?.calculatedOverProb ?? null };
    })
  );

  res.json(enriched);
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
