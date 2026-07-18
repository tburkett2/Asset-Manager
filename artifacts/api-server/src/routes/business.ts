import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
import {
  db,
  brandDealsTable,
  teamMetricsTable,
  jerseySalesTable,
  shoeSalesTable,
  playersTable,
} from "@workspace/db";

const router: IRouter = Router();

// ─── Brand Deals ─────────────────────────────────────────────────────────────

router.get("/business/brand-deals", async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      id: brandDealsTable.id,
      playerId: brandDealsTable.playerId,
      playerName: playersTable.name,
      sport: playersTable.sport,
      team: playersTable.team,
      brand: brandDealsTable.brand,
      dealValueM: brandDealsTable.dealValueM,
      annualValueM: brandDealsTable.annualValueM,
      startYear: brandDealsTable.startYear,
      endYear: brandDealsTable.endYear,
      createdAt: brandDealsTable.createdAt,
    })
    .from(brandDealsTable)
    .innerJoin(playersTable, eq(brandDealsTable.playerId, playersTable.id))
    .orderBy(desc(brandDealsTable.annualValueM));

  res.json(rows);
});

router.post("/business/brand-deals", async (req, res): Promise<void> => {
  const body = req.body as Record<string, unknown>;
  const playerId = Number(body.playerId);
  if (!playerId) { res.status(400).json({ error: "playerId required" }); return; }

  const [row] = await db.insert(brandDealsTable).values({
    playerId,
    brand: String(body.brand ?? ""),
    dealValueM: body.dealValueM != null ? Number(body.dealValueM) : null,
    annualValueM: body.annualValueM != null ? Number(body.annualValueM) : null,
    startYear: body.startYear != null ? Number(body.startYear) : null,
    endYear: body.endYear != null ? Number(body.endYear) : null,
  }).returning();

  res.status(201).json(row);
});

router.delete("/business/brand-deals/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] as string, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  await db.delete(brandDealsTable).where(eq(brandDealsTable.id, id));
  res.json({ success: true });
});

// ─── Team Metrics ─────────────────────────────────────────────────────────────

router.get("/business/team-metrics", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(teamMetricsTable)
    .orderBy(desc(teamMetricsTable.valuationB));

  res.json(rows);
});

router.post("/business/team-metrics", async (req, res): Promise<void> => {
  const body = req.body as Record<string, unknown>;
  if (!body.team || !body.sport) { res.status(400).json({ error: "team and sport required" }); return; }

  const [row] = await db.insert(teamMetricsTable).values({
    team: String(body.team),
    sport: String(body.sport),
    season: body.season ? String(body.season) : "2024-25",
    valuationB: body.valuationB != null ? Number(body.valuationB) : null,
    avgAttendance: body.avgAttendance != null ? Number(body.avgAttendance) : null,
    totalRevenue: body.totalRevenue != null ? Number(body.totalRevenue) : null,
  }).returning();

  res.status(201).json(row);
});

router.delete("/business/team-metrics/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] as string, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  await db.delete(teamMetricsTable).where(eq(teamMetricsTable.id, id));
  res.json({ success: true });
});

// ─── Jersey Sales ─────────────────────────────────────────────────────────────

router.get("/business/jersey-sales", async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      id: jerseySalesTable.id,
      playerId: jerseySalesTable.playerId,
      playerName: playersTable.name,
      sport: playersTable.sport,
      team: playersTable.team,
      season: jerseySalesTable.season,
      unitsSold: jerseySalesTable.unitsSold,
      totalRevenue: jerseySalesTable.totalRevenue,
      createdAt: jerseySalesTable.createdAt,
    })
    .from(jerseySalesTable)
    .innerJoin(playersTable, eq(jerseySalesTable.playerId, playersTable.id))
    .orderBy(desc(jerseySalesTable.unitsSold));

  res.json(rows);
});

router.post("/business/jersey-sales", async (req, res): Promise<void> => {
  const body = req.body as Record<string, unknown>;
  const playerId = Number(body.playerId);
  if (!playerId) { res.status(400).json({ error: "playerId required" }); return; }

  const [row] = await db.insert(jerseySalesTable).values({
    playerId,
    season: body.season ? String(body.season) : "2024-25",
    unitsSold: body.unitsSold != null ? Number(body.unitsSold) : null,
    totalRevenue: body.totalRevenue != null ? Number(body.totalRevenue) : null,
  }).returning();

  res.status(201).json(row);
});

router.delete("/business/jersey-sales/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] as string, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  await db.delete(jerseySalesTable).where(eq(jerseySalesTable.id, id));
  res.json({ success: true });
});

// ─── Shoe Sales ───────────────────────────────────────────────────────────────

router.get("/business/shoe-sales", async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      id: shoeSalesTable.id,
      playerId: shoeSalesTable.playerId,
      playerName: playersTable.name,
      sport: playersTable.sport,
      team: playersTable.team,
      brand: shoeSalesTable.brand,
      season: shoeSalesTable.season,
      unitsSold: shoeSalesTable.unitsSold,
      totalRevenue: shoeSalesTable.totalRevenue,
      createdAt: shoeSalesTable.createdAt,
    })
    .from(shoeSalesTable)
    .innerJoin(playersTable, eq(shoeSalesTable.playerId, playersTable.id))
    .orderBy(desc(shoeSalesTable.unitsSold));

  res.json(rows);
});

router.post("/business/shoe-sales", async (req, res): Promise<void> => {
  const body = req.body as Record<string, unknown>;
  const playerId = Number(body.playerId);
  if (!playerId || !body.brand) { res.status(400).json({ error: "playerId and brand required" }); return; }

  const [row] = await db.insert(shoeSalesTable).values({
    playerId,
    brand: String(body.brand),
    season: body.season ? String(body.season) : "2024-25",
    unitsSold: body.unitsSold != null ? Number(body.unitsSold) : null,
    totalRevenue: body.totalRevenue != null ? Number(body.totalRevenue) : null,
  }).returning();

  res.status(201).json(row);
});

router.delete("/business/shoe-sales/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] as string, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  await db.delete(shoeSalesTable).where(eq(shoeSalesTable.id, id));
  res.json({ success: true });
});

export default router;
