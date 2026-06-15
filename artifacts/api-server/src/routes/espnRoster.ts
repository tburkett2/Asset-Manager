import { Router, type IRouter } from "express";
import { eq, inArray, and } from "drizzle-orm";
import { db, playersTable } from "@workspace/db";
import { requireAdmin } from "../lib/roleAuth";
import { recalcPlayerProps } from "./playerAdmin";

const router: IRouter = Router();

// ─── ESPN API helpers ─────────────────────────────────────────────────────────

const SPORT_MAP: Record<string, { espnSport: string; espnLeague: string; dbSport: string }> = {
  nba:  { espnSport: "basketball", espnLeague: "nba",  dbSport: "NBA"  },
  nfl:  { espnSport: "football",   espnLeague: "nfl",  dbSport: "NFL"  },
  mlb:  { espnSport: "baseball",   espnLeague: "mlb",  dbSport: "MLB"  },
  wnba: { espnSport: "basketball", espnLeague: "wnba", dbSport: "WNBA" },
};

function parseEspnUrl(url: string): { espnSport: string; espnLeague: string; dbSport: string; teamRef: string; refType: "id" | "name" } {
  const match = url.match(/espn\.com\/(nba|nfl|mlb|wnba)\/team\/roster\/_\/(name|id)\/([^/?#]+)/i);
  if (!match) throw new Error("Invalid ESPN roster URL. Expected format: https://www.espn.com/{nba|nfl|mlb|wnba}/team/roster/_/name/{slug}/... or /id/{id}/...");
  const sport = match[1]!.toLowerCase();
  const refType = match[2] as "name" | "id";
  const teamRef = match[3]!;
  const mapped = SPORT_MAP[sport];
  if (!mapped) throw new Error(`Unsupported sport: ${sport}`);
  return { ...mapped, teamRef, refType };
}

interface EspnAthlete {
  athlete: { id: string; displayName: string; jersey?: string; position?: { abbreviation?: string } };
  status?: { name?: string };
}

interface EspnRosterResponse {
  team?: { displayName?: string; abbreviation?: string; shortDisplayName?: string };
  athletes?: EspnAthlete[] | Array<{ items?: EspnAthlete[] }>;
}

async function fetchEspnRoster(espnSport: string, espnLeague: string, teamRef: string): Promise<{ teamName: string; teamAbbr: string; players: Array<{ name: string; jersey: string; position: string }> }> {
  const apiUrl = `https://site.api.espn.com/apis/site/v2/sports/${espnSport}/${espnLeague}/teams/${teamRef}/roster`;
  const res = await fetch(apiUrl, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!res.ok) throw new Error(`ESPN API returned ${res.status} for team "${teamRef}". Check the URL and try again.`);
  const data = (await res.json()) as EspnRosterResponse;

  const teamName = data.team?.displayName ?? data.team?.shortDisplayName ?? teamRef;
  const teamAbbr = data.team?.abbreviation ?? teamRef.toUpperCase();

  // ESPN nests athletes differently per sport — handle both flat and grouped formats
  let rawAthletes: EspnAthlete[] = [];
  if (Array.isArray(data.athletes)) {
    for (const item of data.athletes) {
      if ((item as any).items) {
        rawAthletes.push(...((item as any).items as EspnAthlete[]));
      } else {
        rawAthletes.push(item as EspnAthlete);
      }
    }
  }

  const players = rawAthletes.map(a => ({
    name: a.athlete.displayName,
    jersey: a.athlete.jersey ?? "",
    position: a.athlete.position?.abbreviation ?? "",
  }));

  return { teamName, teamAbbr, players };
}

function normalizeName(n: string) {
  return n.toLowerCase().replace(/[^a-z0-9]/g, "");
}

// ─── Routes ───────────────────────────────────────────────────────────────────

router.post("/admin/espn-roster/preview", requireAdmin, async (req, res): Promise<void> => {
  const { url } = req.body as { url?: string };
  if (!url?.trim()) { res.status(400).json({ error: "url is required" }); return; }

  let parsed: ReturnType<typeof parseEspnUrl>;
  try { parsed = parseEspnUrl(url.trim()); }
  catch (e: any) { res.status(400).json({ error: e.message }); return; }

  let espnData: Awaited<ReturnType<typeof fetchEspnRoster>>;
  try { espnData = await fetchEspnRoster(parsed.espnSport, parsed.espnLeague, parsed.teamRef); }
  catch (e: any) { res.status(502).json({ error: e.message }); return; }

  const { teamName, teamAbbr, players: espnPlayers } = espnData;
  const dbSport = parsed.dbSport;

  // Load all players for this sport from DB
  const dbPlayers = await db.select().from(playersTable).where(eq(playersTable.sport, dbSport));

  // Build a normalised name → DB player map
  const dbByName = new Map(dbPlayers.map(p => [normalizeName(p.name), p]));

  // Classify each ESPN player
  const rosterPlayers = espnPlayers.map(ep => {
    const key = normalizeName(ep.name);
    const existing = dbByName.get(key);
    let action: "add" | "update_team" | "none";
    if (!existing) {
      action = "add";
    } else if (existing.team !== teamName) {
      action = "update_team";
    } else {
      action = "none";
    }
    return {
      name: ep.name,
      jersey: ep.jersey,
      position: ep.position,
      action,
      existingId: existing?.id ?? null,
      existingTeam: existing?.team ?? null,
    };
  });

  // Find DB players on this team who are NOT in the ESPN roster → would be deactivated
  const espnNormalised = new Set(espnPlayers.map(ep => normalizeName(ep.name)));
  const toDeactivate = dbPlayers
    .filter(p => p.team === teamName && !espnNormalised.has(normalizeName(p.name)))
    .map(p => ({ id: p.id, name: p.name, team: p.team, position: p.position }));

  res.json({
    teamName,
    teamAbbr,
    sport: dbSport,
    rosterPlayers,
    toDeactivate,
    counts: {
      add: rosterPlayers.filter(p => p.action === "add").length,
      updateTeam: rosterPlayers.filter(p => p.action === "update_team").length,
      alreadyCorrect: rosterPlayers.filter(p => p.action === "none").length,
      deactivate: toDeactivate.length,
    },
  });
});

router.post("/admin/espn-roster/commit", requireAdmin, async (req, res): Promise<void> => {
  const { url, dbTeamName, confirmDeactivate } = req.body as { url?: string; dbTeamName?: string; confirmDeactivate?: boolean };
  if (!url?.trim()) { res.status(400).json({ error: "url is required" }); return; }

  let parsed: ReturnType<typeof parseEspnUrl>;
  try { parsed = parseEspnUrl(url.trim()); }
  catch (e: any) { res.status(400).json({ error: e.message }); return; }

  let espnData: Awaited<ReturnType<typeof fetchEspnRoster>>;
  try { espnData = await fetchEspnRoster(parsed.espnSport, parsed.espnLeague, parsed.teamRef); }
  catch (e: any) { res.status(502).json({ error: e.message }); return; }

  const { teamName: espnTeamName, players: espnPlayers } = espnData;
  const finalTeamName = dbTeamName?.trim() || espnTeamName;
  const dbSport = parsed.dbSport;

  const dbPlayers = await db.select().from(playersTable).where(eq(playersTable.sport, dbSport));
  const dbByName = new Map(dbPlayers.map(p => [normalizeName(p.name), p]));

  let added = 0;
  let updated = 0;
  let deactivated = 0;
  const addedPlayerIds: number[] = [];

  for (const ep of espnPlayers) {
    const key = normalizeName(ep.name);
    const existing = dbByName.get(key);
    if (!existing) {
      const [newP] = await db.insert(playersTable).values({
        name: ep.name,
        team: finalTeamName,
        sport: dbSport,
        position: ep.position || "N/A",
        jerseyNumber: ep.jersey || null,
        activeStatus: true,
      }).returning();
      if (newP) addedPlayerIds.push(newP.id);
      added++;
    } else if (existing.team !== finalTeamName || !existing.activeStatus) {
      await db.update(playersTable)
        .set({ team: finalTeamName, activeStatus: true })
        .where(eq(playersTable.id, existing.id));
      updated++;
    }
  }

  // Deactivate players on this team (by espnTeamName OR finalTeamName) who are not in the roster
  if (confirmDeactivate) {
    const espnNorm = new Set(espnPlayers.map(ep => normalizeName(ep.name)));
    const toDeact = dbPlayers.filter(p =>
      (p.team === finalTeamName || p.team === espnTeamName) &&
      p.activeStatus &&
      !espnNorm.has(normalizeName(p.name))
    );
    if (toDeact.length > 0) {
      await db.update(playersTable)
        .set({ activeStatus: false })
        .where(inArray(playersTable.id, toDeact.map(p => p.id)));
      deactivated = toDeact.length;
    }
  }

  // Recalc props for newly added players
  for (const id of addedPlayerIds) {
    await recalcPlayerProps(id);
  }

  res.json({ added, updated, deactivated, teamName: finalTeamName, sport: dbSport });
});

export default router;
