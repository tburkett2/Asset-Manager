import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, playersTable } from "@workspace/db";
import { requireAdmin } from "../lib/roleAuth";
import { planRoster, syncRoster, RosterConflict } from "../lib/rosterSync";
import { fullTeamName } from "../lib/teamNames";
import { AdminEspnRosterPreviewBody, AdminEspnRosterCommitBody } from "@workspace/api-zod";
import { WNBA_TEAM_FULL_NAMES } from "../lib/wnbaTeams";

const router: IRouter = Router();

// ─── Shared types ─────────────────────────────────────────────────────────────

interface NormalisedPlayer { name: string; jersey: string; position: string }
interface FetchResult { teamName: string; teamAbbr: string; players: NormalisedPlayer[] }

// ─── URL parser ───────────────────────────────────────────────────────────────

const SPORT_MAP: Record<string, { espnSport: string; espnLeague: string; dbSport: string }> = {
  nba:  { espnSport: "basketball", espnLeague: "nba",  dbSport: "NBA"  },
  nfl:  { espnSport: "football",   espnLeague: "nfl",  dbSport: "NFL"  },
  mlb:  { espnSport: "baseball",   espnLeague: "mlb",  dbSport: "MLB"  },
  wnba: { espnSport: "basketball", espnLeague: "wnba", dbSport: "WNBA" },
};

function parseEspnUrl(url: string) {
  // Accepts: espn.com/{sport}/team/roster/_/{name|id}/{ref}/{optional-team-slug}
  const match = url.match(
    /espn\.com\/(nba|nfl|mlb|wnba)\/team\/roster\/_\/(name|id)\/([^/?#]+)(?:\/([^/?#]+))?/i
  );
  if (!match)
    throw new Error(
      "Invalid ESPN roster URL. Expected: https://www.espn.com/{nba|nfl|mlb|wnba}/team/roster/_/name/{slug}/..."
    );

  const sport    = match[1]!.toLowerCase() as keyof typeof SPORT_MAP;
  const refType  = match[2] as "name" | "id";
  const teamRef  = match[3]!;
  // Last URL segment often contains "kansas-city-royals" → "Kansas City Royals"
  const teamNameHint = (match[4] ?? match[3]!)
    .replace(/-/g, " ")
    .replace(/\b\w/g, c => c.toUpperCase());

  const mapped = SPORT_MAP[sport];
  if (!mapped) throw new Error(`Unsupported sport: ${sport}`);
  return { ...mapped, dbSport: mapped.dbSport, sport, teamRef, refType, teamNameHint };
}

// ─── MLB — statsapi.mlb.com (official, no key, cloud-friendly) ────────────────

async function fetchMlbRoster(teamRef: string, teamNameHint: string): Promise<FetchResult> {
  const teamsRes = await fetch(
    `https://statsapi.mlb.com/api/v1/teams?sportId=1&season=${new Date().getUTCFullYear()}`,
    { signal: AbortSignal.timeout(10_000) }
  );
  if (!teamsRes.ok) throw new Error(`MLB teams API returned ${teamsRes.status}`);
  const teamsData = (await teamsRes.json()) as { teams: any[] };

  const refUpper  = teamRef.toUpperCase();
  const nameClean = teamNameHint.toLowerCase();

  const team = teamsData.teams.find((t: any) =>
    t.abbreviation?.toUpperCase() === refUpper ||
    t.name?.toLowerCase() === nameClean ||
    t.teamName?.toLowerCase() === nameClean ||
    t.franchiseName?.toLowerCase() === nameClean ||
    String(t.id) === teamRef
  );
  if (!team) throw new Error(`MLB team not found for "${teamRef}" / "${teamNameHint}". Check the URL.`);

  const rosterRes = await fetch(
    `https://statsapi.mlb.com/api/v1/teams/${team.id}/roster?rosterType=active&season=${new Date().getUTCFullYear()}`,
    { signal: AbortSignal.timeout(10_000) }
  );
  if (!rosterRes.ok) throw new Error(`MLB roster API returned ${rosterRes.status}`);
  const rosterData = (await rosterRes.json()) as { roster: any[] };

  return {
    teamName: team.name as string,
    teamAbbr: team.abbreviation as string,
    players: (rosterData.roster ?? []).map((r: any) => ({
      name:     r.person?.fullName ?? "",
      jersey:   r.jerseyNumber ?? "",
      position: r.position?.abbreviation ?? "",
    })),
  };
}

// ─── NFL — Sleeper API (public, no key, cloud-friendly) ───────────────────────
// Sleeper returns ALL NFL players (~14MB) so we stream, parse, and filter server-side.

// ESPN NFL URL slugs map 1:1 to Sleeper team abbreviations when uppercased,
// except for a handful of edge cases listed here.
const ESPN_NFL_SLUG_TO_SLEEPER: Record<string, string> = {
  gb: "GB", kc: "KC", ne: "NE", sf: "SF", tb: "TB", la: "LA", lac: "LAC",
  lv: "LV", nyg: "NYG", nyj: "NYJ", no: "NO", sea: "SEA", det: "DET",
};

// ─── WNBA — Sleeper API (public, no key, cloud-friendly) ──────────────────────
// Sleeper WNBA data is ~690KB. ESPN WNBA abbreviations differ from Sleeper's codes
// so we need an explicit mapping for every team.
const ESPN_WNBA_SLUG_TO_SLEEPER: Record<string, string> = {
  // ESPN abbr / URL slug  →  Sleeper team code
  atl: "ATL",   // Atlanta Dream
  chi: "CHI",   // Chicago Sky
  con: "CON",   // Connecticut Sun
  dal: "DAL",   // Dallas Wings
  gs:  "GSV",   // Golden State Valkyries  (ESPN: GS, Sleeper: GSV)
  gsv: "GSV",
  ind: "IND",   // Indiana Fever
  la:  "LAS",   // Los Angeles Sparks      (ESPN: LA, Sleeper: LAS)
  las: "LAS",
  lv:  "LVA",   // Las Vegas Aces          (ESPN: LV, Sleeper: LVA)
  lva: "LVA",
  min: "MIN",   // Minnesota Lynx
  ny:  "NYL",   // New York Liberty        (ESPN: NY, Sleeper: NYL)
  nyl: "NYL",
  phx: "PHO",   // Phoenix Mercury         (ESPN: PHX, Sleeper: PHO)
  pho: "PHO",
  por: "PDX",   // Portland Fire           (ESPN: POR, Sleeper: PDX)
  pdx: "PDX",
  sea: "SEA",   // Seattle Storm
  tor: "TOR",   // Toronto Tempo
  wsh: "WAS",   // Washington Mystics      (ESPN: WSH, Sleeper: WAS)
  was: "WAS",
};

// Re-export so existing callers that import from this module continue to work.
export { WNBA_TEAM_FULL_NAMES } from "../lib/wnbaTeams";

async function fetchNflRoster(teamRef: string, teamNameHint: string): Promise<FetchResult> {
  const teamAbbrGuess =
    ESPN_NFL_SLUG_TO_SLEEPER[teamRef.toLowerCase()] ?? teamRef.toUpperCase();

  const res = await fetch("https://api.sleeper.app/v1/players/nfl", {
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Sleeper NFL API returned ${res.status}`);
  const allPlayers = (await res.json()) as Record<string, any>;

  const roster = Object.values(allPlayers).filter(
    (p: any) => p.team === teamAbbrGuess && p.active && p.full_name
  );
  if (!roster.length)
    throw new Error(
      `No active NFL players found for team "${teamAbbrGuess}". Check the URL or try the team abbreviation directly.`
    );

  return {
    teamName: teamNameHint,
    teamAbbr: teamAbbrGuess,
    players: roster.map((p: any) => ({
      name:     p.full_name ?? "",
      jersey:   p.number != null ? String(p.number) : "",
      position: p.position ?? "",
    })),
  };
}

async function fetchWnbaRoster(teamRef: string, teamNameHint: string): Promise<FetchResult> {
  const teamAbbrGuess =
    ESPN_WNBA_SLUG_TO_SLEEPER[teamRef.toLowerCase()] ?? teamRef.toUpperCase();

  const res = await fetch("https://api.sleeper.app/v1/players/wnba", {
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Sleeper WNBA API returned ${res.status}`);
  const allPlayers = (await res.json()) as Record<string, any>;

  const roster = Object.values(allPlayers).filter(
    (p: any) => p.team === teamAbbrGuess && p.active && p.full_name
  );
  if (!roster.length)
    throw new Error(
      `No active WNBA players found for team "${teamAbbrGuess}". Check the URL slug or try the team abbreviation directly.`
    );

  return {
    teamName: WNBA_TEAM_FULL_NAMES[teamAbbrGuess] ?? teamNameHint,
    teamAbbr: teamAbbrGuess,
    players: roster.map((p: any) => ({
      name:     p.full_name ?? "",
      jersey:   p.number != null ? String(p.number) : "",
      position: p.position ?? "",
    })),
  };
}

// ─── NBA — ESPN site API (full browser headers) ────────────────────────────────

const ESPN_BROWSER_HEADERS = {
  "User-Agent":      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  "Accept":          "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9",
  "Origin":          "https://www.espn.com",
  "Referer":         "https://www.espn.com/",
  "DNT":             "1",
};

// ESPN site API returns athletes directly in the array (each item IS the athlete object)
interface EspnAthleteItem {
  displayName: string;
  jersey?: string;
  position?: { abbreviation?: string };
}
interface EspnRosterResponse {
  team?: { displayName?: string; abbreviation?: string; shortDisplayName?: string };
  athletes?: EspnAthleteItem[];
}

async function fetchEspnRoster(
  espnSport: string,
  espnLeague: string,
  teamRef: string,
  teamNameHint: string
): Promise<FetchResult> {
  const apiUrl = `https://site.api.espn.com/apis/site/v2/sports/${espnSport}/${espnLeague}/teams/${teamRef}/roster`;
  const res = await fetch(apiUrl, {
    headers: ESPN_BROWSER_HEADERS,
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok)
    throw new Error(
      `ESPN API returned ${res.status} for "${teamRef}". This can happen when the server's IP is rate-limited by ESPN. Try again in a few minutes, or contact support.`
    );

  const data = (await res.json()) as EspnRosterResponse;
  const teamName = data.team?.displayName ?? data.team?.shortDisplayName ?? teamNameHint;
  const teamAbbr = data.team?.abbreviation ?? teamRef.toUpperCase();

  // athletes array contains athlete objects directly (no grouping/items wrapper)
  const rawAthletes: EspnAthleteItem[] = data.athletes ?? [];

  return {
    teamName,
    teamAbbr,
    players: rawAthletes.map(a => ({
      name:     a.displayName,
      jersey:   a.jersey ?? "",
      position: a.position?.abbreviation ?? "",
    })),
  };
}

// ─── Dispatch to the right data source ────────────────────────────────────────

async function fetchRosterForUrl(url: string): Promise<{ dbSport: string } & FetchResult> {
  const parsed = parseEspnUrl(url);
  const { sport, espnSport, espnLeague, dbSport, teamRef, teamNameHint } = parsed;

  let result: FetchResult;
  if (sport === "mlb") {
    result = await fetchMlbRoster(teamRef, teamNameHint);
  } else if (sport === "nfl") {
    result = await fetchNflRoster(teamRef, teamNameHint);
  } else if (sport === "wnba") {
    result = await fetchWnbaRoster(teamRef, teamNameHint);
  } else {
    // nba — ESPN site API
    result = await fetchEspnRoster(espnSport, espnLeague, teamRef, teamNameHint);
  }
  return { ...result, dbSport };
}

// ─── Shared diff logic ────────────────────────────────────────────────────────

// ─── Routes ───────────────────────────────────────────────────────────────────

router.post("/admin/espn-roster/preview", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminEspnRosterPreviewBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "A valid roster URL is required." }); return; }
  const { url } = parsed.data;
  if (!url?.trim()) { res.status(400).json({ error: "url is required" }); return; }

  let fetched: Awaited<ReturnType<typeof fetchRosterForUrl>>;
  try {
    fetched = await fetchRosterForUrl(url.trim());
  } catch (e: any) {
    res.status(502).json({ error: e.message });
    return;
  }

  const { teamAbbr, dbSport, players: espnPlayers } = fetched;
  const teamName = fullTeamName(dbSport, fetched.teamName);

  const dbPlayers = await db.select().from(playersTable).where(eq(playersTable.sport, dbSport));
  let plan: ReturnType<typeof planRoster>;
  try { plan = planRoster(dbSport, teamName, espnPlayers, dbPlayers); }
  catch (error) {
    if (!(error instanceof RosterConflict)) throw error;
    res.status(409).json({ error: error.message }); return;
  }
  const rosterPlayers = plan.entries.map(({ incoming: ep, player: existing, action, duplicateCandidates }) => {
    return {
      name: ep.name, jersey: ep.jersey, position: ep.position,
      action,
      existingId:   existing?.id   ?? null,
      existingTeam: existing?.team ?? null,
      duplicateCandidates,
    };
  });

  const toDeactivate = plan.toFreeAgent
    .map(p => ({ id: p.id, name: p.name, team: p.team, position: p.position }));

  res.json({
    teamName, teamAbbr, sport: dbSport, rosterPlayers, toDeactivate,
    counts: {
      add:            rosterPlayers.filter(p => p.action === "add").length,
      updateTeam:     rosterPlayers.filter(p => p.action === "update_team").length,
      alreadyCorrect: rosterPlayers.filter(p => p.action === "none").length,
      deactivate:     toDeactivate.length,
      duplicateSkipped: rosterPlayers.filter(p => p.action === "duplicate").length,
    },
  });
});

router.post("/admin/espn-roster/commit", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminEspnRosterCommitBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Invalid roster update options." }); return; }
  const { url, dbTeamName, confirmDeactivate, moveRemovedToFreeAgent, updateExistingOnly, previewedUpdates } = parsed.data;
  if (!url?.trim()) { res.status(400).json({ error: "url is required" }); return; }

  let fetched: Awaited<ReturnType<typeof fetchRosterForUrl>>;
  try {
    fetched = await fetchRosterForUrl(url.trim());
  } catch (e: any) {
    res.status(502).json({ error: e.message });
    return;
  }

  const { teamName: espnTeamName, dbSport, players: espnPlayers } = fetched;
  const finalTeamName = fullTeamName(dbSport, dbTeamName?.trim() || espnTeamName);
  try {
    res.json(await syncRoster(
      dbSport, finalTeamName, espnPlayers,
      moveRemovedToFreeAgent ?? confirmDeactivate ?? true,
      db, updateExistingOnly === true, previewedUpdates ?? 0,
    ));
  } catch (error) {
    if (!(error instanceof RosterConflict)) throw error;
    res.status(409).json({ error: error.message });
  }
});

export default router;
