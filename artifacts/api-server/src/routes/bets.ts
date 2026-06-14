import { Router, type IRouter } from "express";
import { requireAuth } from "../lib/roleAuth";
import { getUserRole } from "../lib/roleAuth";
import { db, betsTable, betShareTokensTable } from "@workspace/db";
import { eq, and, gte, lte, desc } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { CreateBetBody, UpdateBetBody } from "@workspace/api-zod";
import crypto from "crypto";
import { logger } from "../lib/logger";

const router: IRouter = Router();

// List bets with filters
router.get("/bets", requireAuth, async (req, res): Promise<void> => {
  const role = (req as any).userRole ?? await getUserRole(req);
  if (!role) { res.status(401).json({ error: "Unauthorized" }); return; }

  const { sport, result, from, to } = req.query as Record<string, string | undefined>;

  const filters: ReturnType<typeof eq>[] = [eq(betsTable.userId, role.userId)];
  if (sport) filters.push(eq(betsTable.sport, sport));
  if (result) filters.push(eq(betsTable.result, result));
  if (from) filters.push(gte(betsTable.betDate, from));
  if (to) filters.push(lte(betsTable.betDate, to));

  const bets = await db.select().from(betsTable)
    .where(and(...filters))
    .orderBy(desc(betsTable.betDate), desc(betsTable.createdAt));

  res.json(bets);
});

// Create bet
router.post("/bets", requireAuth, async (req, res): Promise<void> => {
  const role = (req as any).userRole ?? await getUserRole(req);
  if (!role) { res.status(401).json({ error: "Unauthorized" }); return; }

  const parsed = CreateBetBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }

  const [bet] = await db.insert(betsTable).values({
    userId: role.userId,
    ...parsed.data,
  }).returning();

  res.status(201).json(bet);
});

// Summary stats
router.get("/bets/summary", requireAuth, async (req, res): Promise<void> => {
  const role = (req as any).userRole ?? await getUserRole(req);
  if (!role) { res.status(401).json({ error: "Unauthorized" }); return; }

  const bets = await db.select().from(betsTable)
    .where(eq(betsTable.userId, role.userId))
    .orderBy(desc(betsTable.betDate));

  const settled = bets.filter((b) => b.result !== "pending");
  const wins = settled.filter((b) => b.result === "win").length;
  const losses = settled.filter((b) => b.result === "loss").length;
  const pushes = settled.filter((b) => b.result === "push").length;
  const pending = bets.filter((b) => b.result === "pending").length;

  const totalStaked = bets.reduce((s, b) => s + parseFloat(b.stake ?? "0"), 0);
  const totalPayout = settled.filter((b) => b.result === "win")
    .reduce((s, b) => s + parseFloat(b.payout ?? "0"), 0);
  const totalLost = settled.filter((b) => b.result === "loss")
    .reduce((s, b) => s + parseFloat(b.stake ?? "0"), 0);
  const netProfit = totalPayout - totalLost;
  const roi = totalStaked > 0 ? (netProfit / totalStaked) * 100 : 0;
  const winRate = (wins + losses) > 0 ? (wins / (wins + losses)) * 100 : 0;

  // Current streak
  let currentStreak = 0;
  for (const b of settled) {
    if (b.result === settled[0]?.result) currentStreak++;
    else break;
  }
  if (settled[0]?.result === "loss") currentStreak = -currentStreak;

  // Longest win streak
  let longestWinStreak = 0, cur = 0;
  for (const b of settled) {
    if (b.result === "win") { cur++; longestWinStreak = Math.max(longestWinStreak, cur); }
    else cur = 0;
  }

  // Daily P&L grouped by date
  const dateMap: Record<string, { date: string; netProfit: number; bets: number; wins: number }> = {};
  for (const b of bets) {
    if (!dateMap[b.betDate]) dateMap[b.betDate] = { date: b.betDate, netProfit: 0, bets: 0, wins: 0 };
    const day = dateMap[b.betDate];
    day.bets++;
    if (b.result === "win") { day.netProfit += parseFloat(b.payout ?? "0"); day.wins++; }
    else if (b.result === "loss") { day.netProfit -= parseFloat(b.stake ?? "0"); }
  }
  const byDate = Object.values(dateMap).sort((a, b) => a.date.localeCompare(b.date));

  // By sport
  const sportMap: Record<string, { sport: string; bets: number; wins: number; netProfit: number }> = {};
  for (const b of bets) {
    if (!sportMap[b.sport]) sportMap[b.sport] = { sport: b.sport, bets: 0, wins: 0, netProfit: 0 };
    sportMap[b.sport].bets++;
    if (b.result === "win") { sportMap[b.sport].netProfit += parseFloat(b.payout ?? "0"); sportMap[b.sport].wins++; }
    else if (b.result === "loss") { sportMap[b.sport].netProfit -= parseFloat(b.stake ?? "0"); }
  }
  const bySport = Object.values(sportMap);

  res.json({
    totalBets: bets.length,
    wins, losses, pushes, pending,
    totalStaked: Math.round(totalStaked * 100) / 100,
    totalPayout: Math.round(totalPayout * 100) / 100,
    netProfit: Math.round(netProfit * 100) / 100,
    roi: Math.round(roi * 10) / 10,
    winRate: Math.round(winRate * 10) / 10,
    currentStreak,
    longestWinStreak,
    byDate,
    bySport,
  });
});

// Generate/get share token (upsert)
router.post("/bets/share", requireAuth, async (req, res): Promise<void> => {
  const role = (req as any).userRole ?? await getUserRole(req);
  if (!role) { res.status(401).json({ error: "Unauthorized" }); return; }

  const [existing] = await db.select().from(betShareTokensTable).where(eq(betShareTokensTable.userId, role.userId));
  const token = existing?.token ?? crypto.randomBytes(16).toString("hex");

  if (!existing) {
    await db.insert(betShareTokensTable).values({ userId: role.userId, token }).onConflictDoNothing();
  }

  const domain = process.env.REPLIT_DOMAINS?.split(",")[0] ?? "localhost";
  res.json({ token, url: `https://${domain}/share/${token}` });
});

// Get public shared stats by token
router.get("/bets/share/:token", async (req, res): Promise<void> => {
  const token = req.params["token"] as string;
  const [shareRow] = await db.select().from(betShareTokensTable).where(eq(betShareTokensTable.token, token));
  if (!shareRow) { res.status(404).json({ error: "Share link not found" }); return; }

  const bets = await db.select().from(betsTable)
    .where(eq(betsTable.userId, shareRow.userId))
    .orderBy(desc(betsTable.betDate));

  const settled = bets.filter((b) => b.result !== "pending");
  const wins = settled.filter((b) => b.result === "win").length;
  const losses = settled.filter((b) => b.result === "loss").length;
  const pushes = settled.filter((b) => b.result === "push").length;
  const totalStaked = bets.reduce((s, b) => s + parseFloat(b.stake ?? "0"), 0);
  const totalPayout = settled.filter((b) => b.result === "win")
    .reduce((s, b) => s + parseFloat(b.payout ?? "0"), 0);
  const totalLost = settled.filter((b) => b.result === "loss")
    .reduce((s, b) => s + parseFloat(b.stake ?? "0"), 0);
  const netProfit = totalPayout - totalLost;
  const roi = totalStaked > 0 ? (netProfit / totalStaked) * 100 : 0;
  const winRate = (wins + losses) > 0 ? (wins / (wins + losses)) * 100 : 0;

  const dateMap: Record<string, { date: string; netProfit: number; bets: number }> = {};
  for (const b of bets) {
    if (!dateMap[b.betDate]) dateMap[b.betDate] = { date: b.betDate, netProfit: 0, bets: 0 };
    dateMap[b.betDate].bets++;
    if (b.result === "win") dateMap[b.betDate].netProfit += parseFloat(b.payout ?? "0");
    else if (b.result === "loss") dateMap[b.betDate].netProfit -= parseFloat(b.stake ?? "0");
  }

  const sportMap: Record<string, { sport: string; bets: number; wins: number; netProfit: number }> = {};
  for (const b of bets) {
    if (!sportMap[b.sport]) sportMap[b.sport] = { sport: b.sport, bets: 0, wins: 0, netProfit: 0 };
    sportMap[b.sport].bets++;
    if (b.result === "win") { sportMap[b.sport].netProfit += parseFloat(b.payout ?? "0"); sportMap[b.sport].wins++; }
    else if (b.result === "loss") sportMap[b.sport].netProfit -= parseFloat(b.stake ?? "0");
  }

  res.json({
    totalBets: bets.length,
    wins, losses, pushes,
    netProfit: Math.round(netProfit * 100) / 100,
    roi: Math.round(roi * 10) / 10,
    winRate: Math.round(winRate * 10) / 10,
    sport: "All Sports",
    byDate: Object.values(dateMap).sort((a, b) => a.date.localeCompare(b.date)),
    bySport: Object.values(sportMap),
  });
});

// Update bet
router.put("/bets/:id", requireAuth, async (req, res): Promise<void> => {
  const role = (req as any).userRole ?? await getUserRole(req);
  if (!role) { res.status(401).json({ error: "Unauthorized" }); return; }

  const id = parseInt(req.params["id"] as string);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

  const parsed = UpdateBetBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }

  const [bet] = await db.update(betsTable)
    .set(parsed.data)
    .where(and(eq(betsTable.id, id), eq(betsTable.userId, role.userId)))
    .returning();

  if (!bet) { res.status(404).json({ error: "Bet not found" }); return; }
  res.json(bet);
});

// Delete bet
router.delete("/bets/:id", requireAuth, async (req, res): Promise<void> => {
  const role = (req as any).userRole ?? await getUserRole(req);
  if (!role) { res.status(401).json({ error: "Unauthorized" }); return; }

  const id = parseInt(req.params["id"] as string);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

  await db.delete(betsTable).where(and(eq(betsTable.id, id), eq(betsTable.userId, role.userId)));
  res.status(204).end();
});

export default router;
