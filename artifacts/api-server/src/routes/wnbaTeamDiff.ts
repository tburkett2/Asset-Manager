import { Router, type IRouter } from "express";
import { requireAdmin } from "../lib/roleAuth";
import { WNBA_TEAM_FULL_NAMES } from "../lib/wnbaTeams";

const router: IRouter = Router();

router.get("/admin/wnba-team-diff", requireAdmin, async (req, res): Promise<void> => {
  let data: Record<string, Record<string, unknown>>;
  try {
    const fetchRes = await fetch("https://api.sleeper.app/v1/players/wnba", {
      signal: AbortSignal.timeout(20_000),
    });
    if (!fetchRes.ok) {
      res.status(502).json({ error: `Sleeper WNBA API returned ${fetchRes.status}` });
      return;
    }
    data = (await fetchRes.json()) as Record<string, Record<string, unknown>>;
  } catch (err: any) {
    res.status(502).json({ error: `Failed to reach Sleeper WNBA API: ${err.message}` });
    return;
  }

  // Try the Sleeper teams endpoint to get canonical display names per team code.
  // This endpoint may not exist for WNBA; failure is non-fatal.
  const sleeperTeamNames: Record<string, string> = {};
  try {
    const teamRes = await fetch("https://api.sleeper.app/v1/teams/wnba", {
      signal: AbortSignal.timeout(10_000),
    });
    if (teamRes.ok) {
      const teams = (await teamRes.json()) as Array<Record<string, unknown>>;
      for (const team of teams) {
        const abbr =
          typeof team["abbr"] === "string" ? team["abbr"].toUpperCase() : null;
        const city = typeof team["city"] === "string" ? team["city"] : "";
        const name = typeof team["name"] === "string" ? team["name"] : "";
        if (abbr && (city || name)) {
          sleeperTeamNames[abbr] = [city, name].filter(Boolean).join(" ");
        }
      }
    }
  } catch {
    // Optional endpoint — swallow errors and fall back to player-derived names below.
  }

  const teamPlayerCount: Record<string, number> = {};
  const teamSamplePlayers: Record<string, string[]> = {};

  for (const player of Object.values(data)) {
    const code =
      typeof player["team"] === "string" ? player["team"].toUpperCase() : null;
    const fullName =
      typeof player["full_name"] === "string" ? player["full_name"] : null;
    if (!code) continue;
    teamPlayerCount[code] = (teamPlayerCount[code] ?? 0) + 1;
    if (fullName) {
      const samples = teamSamplePlayers[code] ?? [];
      if (samples.length < 3) samples.push(fullName);
      teamSamplePlayers[code] = samples;
    }
  }

  const knownCodes = new Set(Object.keys(WNBA_TEAM_FULL_NAMES));
  const allSleeperCodes = Object.keys(teamPlayerCount);

  const unknownCodes = allSleeperCodes
    .filter((code) => !knownCodes.has(code))
    .map((code) => {
      const samples = teamSamplePlayers[code] ?? [];
      // Use Sleeper's canonical team name when available; fall back to a
      // player-derived label so the field is always populated and actionable.
      const displayName =
        sleeperTeamNames[code] ??
        (samples.length > 0 ? `${code} (e.g. ${samples.slice(0, 2).join(", ")})` : code);
      return {
        code,
        displayName,
        playerCount: teamPlayerCount[code],
        samplePlayers: samples,
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code));

  req.log.info(
    { unknownCount: unknownCodes.length, totalSleeperCodes: allSleeperCodes.length },
    "wnba-team-diff completed",
  );

  res.json({
    unknownCodes,
    knownCodeCount: allSleeperCodes.filter((c) => knownCodes.has(c)).length,
    totalSleeperCodes: allSleeperCodes.length,
  });
});

export default router;
