import { Router, type IRouter } from "express";
import { eq, and, desc, ilike, sql } from "drizzle-orm";
import { db, oddsCacheTable, propLinesTable, playersTable } from "@workspace/db";
import { requireAdmin, requirePremium } from "../lib/roleAuth";
import { ListOddsQueryParams, GetOddsCaptureHealthResponse } from "@workspace/api-zod";
import { getCaptureHealth } from "../lib/oddsCaptureHealth";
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
  // Only show odds for today's games — commence_time check uses a ±5h buffer
  // around midnight UTC to cover all US time zones
  conditions.push(
    sql`${oddsCacheTable.commenceTime} IS NOT NULL
      AND ${oddsCacheTable.commenceTime} >= CURRENT_DATE - INTERVAL '5 hours'
      AND ${oddsCacheTable.commenceTime} < CURRENT_DATE + INTERVAL '29 hours'`
  );

  const rows = await db
    .select()
    .from(oddsCacheTable)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(oddsCacheTable.fetchedAt))
    .limit((limit ?? 50) * 4); // fetch extra to account for split rows that get merged

  // Merge any split Over/Under rows (legacy data) into one per player/book/market/line
  type MergedRow = typeof rows[number] & { modelOverProb: number | null; fdOverPrice: number | null; fdUnderPrice: number | null };
  const mergeMap = new Map<string, MergedRow>();

  for (const row of rows) {
    const key = `${row.bookmaker}|${row.eventId}|${row.playerName}|${row.statType}|${row.lineNumber}`;
    const existing = mergeMap.get(key);
    if (existing) {
      if (row.overPrice != null) existing.overPrice = row.overPrice;
      if (row.underPrice != null) existing.underPrice = row.underPrice;
    } else {
      mergeMap.set(key, { ...row, modelOverProb: null, fdOverPrice: null, fdUnderPrice: null });
    }
  }

  const merged = Array.from(mergeMap.values()).slice(0, limit ?? 50);

  // Pre-fetch FanDuel rows for EV/true-odds reference
  const eventIds = [...new Set(merged.map((r) => r.eventId))];
  const fdRows = eventIds.length > 0
    ? await db
        .select({
          eventId: oddsCacheTable.eventId,
          playerName: oddsCacheTable.playerName,
          statType: oddsCacheTable.statType,
          overPrice: oddsCacheTable.overPrice,
          underPrice: oddsCacheTable.underPrice,
        })
        .from(oddsCacheTable)
        .where(eq(oddsCacheTable.bookmaker, "fanduel"))
    : [];

  const fdMap = new Map<string, { overPrice: number | null; underPrice: number | null }>();
  for (const fd of fdRows) {
    const key = `${fd.eventId}|${fd.playerName}|${fd.statType}`;
    if (!fdMap.has(key)) fdMap.set(key, { overPrice: fd.overPrice, underPrice: fd.underPrice });
  }

  // Enrich with modelOverProb + FanDuel reference prices
  const enriched = await Promise.all(
    merged.map(async (row) => {
      const fdKey = `${row.eventId}|${row.playerName}|${row.statType}`;
      const fd = fdMap.get(fdKey) ?? { overPrice: null, underPrice: null };

      let modelOverProb: number | null = null;
      if (row.playerName && row.statType) {
        const lastName = row.playerName.split(" ").pop() ?? row.playerName;
        const [player] = await db
          .select({ id: playersTable.id })
          .from(playersTable)
          .where(and(eq(playersTable.sport, row.sport), ilike(playersTable.name, `%${lastName}%`)))
          .limit(1);

        if (player) {
          const [propLine] = await db
            .select({ calculatedOverProb: propLinesTable.calculatedOverProb })
            .from(propLinesTable)
            .where(and(eq(propLinesTable.playerId, player.id), eq(propLinesTable.statType, row.statType)))
            .limit(1);
          modelOverProb = propLine?.calculatedOverProb ?? null;
        }
      }

      return { ...row, modelOverProb, fdOverPrice: fd.overPrice, fdUnderPrice: fd.underPrice };
    })
  );

  res.json(enriched);
});

router.get("/odds/capture-health", requireAdmin, async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  res.json(GetOddsCaptureHealthResponse.parse(await getCaptureHealth()));
});

router.post("/odds/refresh", requireAdmin, async (_req, res): Promise<void> => {
  const total = await refreshAllOdds("admin");
  res.json({ status: "success", recordsFetched: total, message: `Fetched ${total} odds records across all sports` });
});

export default router;
