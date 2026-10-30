import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, leaguesTable, teamsTable } from "@workspace/db";
import { requireAdmin } from "../lib/roleAuth";
import { fullTeamName } from "../lib/teamNames";
import {
  AdminCreateLeagueBody,
  AdminUpdateLeagueBody,
  AdminCreateTeamBody,
  AdminUpdateTeamBody,
  AdminListTeamsQueryParams,
} from "@workspace/api-zod";

const router: IRouter = Router();

// Leagues
router.get("/admin/leagues", requireAdmin, async (_req, res): Promise<void> => {
  const leagues = await db.select().from(leaguesTable).orderBy(leaguesTable.name);
  res.json(leagues);
});

router.post("/admin/leagues", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminCreateLeagueBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const [created] = await db.insert(leaguesTable).values(parsed.data).returning();
  res.status(201).json(created);
});

router.patch("/admin/leagues/:id", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminUpdateLeagueBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const id = parseInt(req.params["id"] as string);
  const [updated] = await db.update(leaguesTable).set(parsed.data).where(eq(leaguesTable.id, id)).returning();
  if (!updated) { res.status(404).json({ error: "Not found" }); return; }
  res.json(updated);
});

router.delete("/admin/leagues/:id", requireAdmin, async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] as string);
  await db.delete(leaguesTable).where(eq(leaguesTable.id, id));
  res.sendStatus(204);
});

// Teams
router.get("/admin/teams", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminListTeamsQueryParams.safeParse(req.query);
  const leagueId = parsed.success ? parsed.data.leagueId : undefined;
  const teams = await db.select().from(teamsTable)
    .where(leagueId ? eq(teamsTable.leagueId, leagueId) : undefined)
    .orderBy(teamsTable.name);
  const leagues = await db.select().from(leaguesTable);
  const sportByLeague = new Map(leagues.map((l) => [l.id, l.sport]));
  res.json(teams.map((t) => ({ ...t, name: fullTeamName(sportByLeague.get(t.leagueId) ?? "", t.name) })));
});

router.post("/admin/teams", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminCreateTeamBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const [created] = await db.insert(teamsTable).values(parsed.data).returning();
  res.status(201).json(created);
});

router.patch("/admin/teams/:id", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminUpdateTeamBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const id = parseInt(req.params["id"] as string);
  const [updated] = await db.update(teamsTable).set(parsed.data).where(eq(teamsTable.id, id)).returning();
  if (!updated) { res.status(404).json({ error: "Not found" }); return; }
  res.json(updated);
});

router.delete("/admin/teams/:id", requireAdmin, async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] as string);
  await db.delete(teamsTable).where(eq(teamsTable.id, id));
  res.sendStatus(204);
});

export default router;
