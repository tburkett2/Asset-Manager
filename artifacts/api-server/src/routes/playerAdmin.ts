import { Router, type IRouter } from "express";
import { eq, and, sql, ilike } from "drizzle-orm";
import { db, playersTable, playerGameLogsTable, propLinesTable, gamesTable } from "@workspace/db";
import { requireAdmin } from "../lib/roleAuth";
import {
  AdminCreatePlayerBody,
  AdminUpdatePlayerBody,
  AdminUpsertBoxScoreBody,
  AdminImportPlayersCsvBody,
  AdminImportBoxScoresCsvBody,
  AdminImportScheduleCsvBody,
} from "@workspace/api-zod";
import { recalcPlayerProps, autoCreatePropLines, clearStaleAverages } from "../lib/recalc";
import { WNBA_TEAM_FULL_NAMES } from "../lib/wnbaTeams";
import { wholeNumber } from "../lib/boxScoreQuality";

const router: IRouter = Router();

// Create player
router.post("/admin/players", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminCreatePlayerBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const [created] = await db.insert(playersTable).values({ ...parsed.data, activeStatus: parsed.data.activeStatus ?? true }).returning();
  res.status(201).json(created);
});

// Update player
router.patch("/admin/players/:id", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminUpdatePlayerBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const id = parseInt(req.params["id"] as string);
  const [updated] = await db.update(playersTable).set(parsed.data).where(eq(playersTable.id, id)).returning();
  if (!updated) { res.status(404).json({ error: "Not found" }); return; }
  res.json(updated);
});

// Delete player
router.delete("/admin/players/:id", requireAdmin, async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] as string);
  await db.delete(playersTable).where(eq(playersTable.id, id));
  res.sendStatus(204);
});

// Box score upsert
router.post("/admin/box-scores", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminUpsertBoxScoreBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const [log] = await db.insert(playerGameLogsTable).values({
    ...parsed.data,
    points: wholeNumber(parsed.data.points),
    homeAway: (parsed.data as any).homeAway ?? "home",
  }).returning();
  // Recalculate prop lines for this player
  await recalcPlayerProps(parsed.data.playerId);
  res.status(201).json(log);
});

// CSV import players
router.post("/admin/import/players", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminImportPlayersCsvBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }

  const lines = parsed.data.csvData.trim().split("\n");
  const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
  let inserted = 0, updated = 0, errors = 0;
  const messages: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const vals = lines[i].split(",").map((v) => v.trim().replace(/^"|"$/g, ""));
    const row: Record<string, string> = {};
    headers.forEach((h, j) => { row[h] = vals[j] ?? ""; });

    if (!row.name || !row.team || !row.sport || !row.position) {
      errors++;
      messages.push(`Row ${i}: missing required field`);
      continue;
    }

    const sport = row.sport.toUpperCase();
    const num = (k: string) => row[k] ? parseFloat(row[k]) : null;
    const playerData = {
      name: row.name,
      team: row.team,
      sport,
      position: row.position,
      jerseyNumber: row.jerseynumber || row.jersey_number || null,
      activeStatus: true,
      avgPoints: num("avgpoints"),
      avgRebounds: num("avgrebounds"),
      avgAssists: num("avgassists"),
      avgPassingYards: num("avgpassingyards"),
      avgRushingYards: num("avgrushingyards"),
      avgReceivingYards: num("avgreceivinyards"),
      avgStrikeouts: num("avgstrikeouts"),
      avgHits: num("avghits"),
      gamesPlayed: row.gamesplayed ? parseInt(row.gamesplayed) : null,
    };

    try {
      // Look up existing player by name + sport (case-insensitive)
      const [existing] = await db
        .select({ id: playersTable.id })
        .from(playersTable)
        .where(and(ilike(playersTable.name, row.name), eq(playersTable.sport, sport)))
        .limit(1);

      if (existing) {
        // Update all provided fields on the existing record
        await db.update(playersTable).set(playerData).where(eq(playersTable.id, existing.id));
        updated++;
      } else {
        await db.insert(playersTable).values(playerData);
        inserted++;
      }
    } catch (e: any) {
      errors++;
      messages.push(`Row ${i}: ${e.message}`);
    }
  }

  res.json({ inserted, updated, errors, messages });
});

// CSV import box scores
router.post("/admin/import/box-scores", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminImportBoxScoresCsvBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }

  const lines = parsed.data.csvData.trim().split("\n");
  const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
  let inserted = 0, errors = 0;
  const messages: string[] = [];
  const affectedPlayers = new Set<number>();

  for (let i = 1; i < lines.length; i++) {
    const vals = lines[i].split(",").map((v) => v.trim().replace(/^"|"$/g, ""));
    const row: Record<string, string> = {};
    headers.forEach((h, j) => { row[h] = vals[j] ?? ""; });

    const playerId = parseInt(row.playerid ?? row.player_id ?? "");
    const gameId = parseInt(row.gameid ?? row.game_id ?? "0");
    const gameDate = row.gamedate ?? row.game_date ?? "";
    const opponent = row.opponent ?? "";

    if (!playerId || !gameDate || !opponent) {
      errors++;
      messages.push(`Row ${i}: missing playerId, gameDate, or opponent`);
      continue;
    }

    try {
      const num = (k: string) => row[k] ? parseFloat(row[k]) : null;
      await db.insert(playerGameLogsTable).values({
        playerId, gameId: gameId || 1, gameDate, opponent,
        homeAway: row.homeaway ?? row.home_away ?? "home",
        minutesPlayed: num("minutesplayed"),
        points: wholeNumber(num("points")), rebounds: num("rebounds"), assists: num("assists"),
        steals: num("steals"), blocks: num("blocks"),
        threePointersMade: num("threepoinkersmade") ?? num("threes"),
        turnovers: num("turnovers"),
        passingYards: num("passingyards"), rushingYards: num("rushingyards"),
        receivingYards: num("receivingyards"), receptions: num("receptions"),
        passingTouchdowns: num("passingtouchdowns"),
        hits: num("hits"), homeRuns: num("homeruns"),
        rbi: num("rbi"), strikeoutsAsPitcher: num("strikeouts"),
        inningsPitched: num("inningspitched"), earnedRuns: num("earnedruns"),
      });
      inserted++;
      affectedPlayers.add(playerId);
    } catch (e: any) {
      errors++;
      messages.push(`Row ${i}: ${e.message}`);
    }
  }

  // Recalc and auto-create props for all affected players
  const affectedList = [...affectedPlayers];
  for (const pid of affectedList) await recalcPlayerProps(pid);
  await autoCreatePropLines(affectedList);

  res.json({ inserted, updated: 0, errors, messages });
});

/** RFC 4180-compatible CSV row parser — handles quoted fields containing commas or newlines */
function parseCsvRow(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { current += '"'; i++; } // escaped quote
      else { inQuotes = !inQuotes; }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Normalise date strings to YYYY-MM-DD so PostgreSQL date type always accepts them.
 * Handles: ISO 8601, YYYY/MM/DD, MM/DD/YYYY, M/D/YYYY, MM/DD/YY, MM-DD-YYYY,
 *          verbose month names ("January 15, 2026"), abbreviated ("Jan 15, 2026"),
 *          day-of-week prefixes ("Mon, Jan 15, 2026").
 */
function normalizeDate(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;

  // Already ISO 8601 YYYY-MM-DD → fast path (most common)
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split("-");
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  // YYYY/MM/DD
  const yyyySlash = trimmed.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (yyyySlash) return `${yyyySlash[1]}-${yyyySlash[2].padStart(2, "0")}-${yyyySlash[3].padStart(2, "0")}`;
  // MM/DD/YYYY or M/D/YYYY
  const mdy4 = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (mdy4) return `${mdy4[3]}-${mdy4[1].padStart(2, "0")}-${mdy4[2].padStart(2, "0")}`;
  // MM/DD/YY or M/D/YY — assume 2000s
  const mdy2 = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/);
  if (mdy2) return `20${mdy2[3]}-${mdy2[1].padStart(2, "0")}-${mdy2[2].padStart(2, "0")}`;
  // MM-DD-YYYY (dash separator, MDY order)
  const mdyDash = trimmed.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (mdyDash) return `${mdyDash[3]}-${mdyDash[1].padStart(2, "0")}-${mdyDash[2].padStart(2, "0")}`;

  // Strip optional leading day-of-week: "Mon, Jan 15, 2026" → "Jan 15, 2026"
  const stripped = trimmed.replace(/^\w{2,3},\s*/, "");

  // JS Date catch-all (handles verbose month names, abbreviated months, etc.)
  // Use UTC-noon to avoid DST/timezone off-by-one
  const d = new Date(`${stripped} 12:00:00 UTC`);
  if (!isNaN(d.getTime())) {
    return d.toISOString().slice(0, 10);
  }
  // Last resort — pass through and let PostgreSQL attempt the parse
  return trimmed;
}

/** Safe integer parse — returns null for empty, non-numeric, or NaN values. */
function parseScore(raw: string): number | null {
  if (!raw.trim()) return null;
  const n = parseInt(raw.trim(), 10);
  return isNaN(n) ? null : n;
}

// CSV import schedule (games) — always upserts on sport+date+homeTeam+awayTeam
router.post("/admin/import/schedule-csv", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminImportScheduleCsvBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }

  // defaultSport is used when the CSV has no "sport" column (e.g. single-sport schedule exports)
  const defaultSport = (parsed.data.defaultSport ?? "").toUpperCase();
  // Strip UTF-8 BOM (Excel/Google Sheets CSV exports often include this)
  const rawCsv = parsed.data.csvData.replace(/^\uFEFF/, "");
  // Normalise CRLF → LF then split on newlines
  const lines = rawCsv.trim().replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  // Strip spaces, underscores, dashes, slashes, dots — handles "Visitor/Neutral", "Home.Team", etc.
  const normalizeHeader = (h: string) => h.trim().toLowerCase().replace(/[\s_\-\/\.]+/g, "");
  const headers = parseCsvRow(lines[0]).map(normalizeHeader);
  let inserted = 0, updated = 0, errors = 0;
  const messages: string[] = [];

  // Track which optional fields were actually present in this CSV so we never
  // wipe existing DB values for columns the user didn't include.
  const csvHasVenue      = headers.includes("location") || headers.includes("venue");
  const csvHasStatus     = headers.includes("status");
  const csvHasCompleted  = headers.includes("iscompleted") || headers.includes("completed");
  const csvHasStartTime  = headers.includes("time") || headers.includes("starttime") || headers.includes("gametime");

  for (let i = 1; i < lines.length; i++) {
    const raw = lines[i];
    if (!raw.trim()) continue;

    const vals = parseCsvRow(raw);
    const row: Record<string, string> = {};
    headers.forEach((h, j) => { row[h] = vals[j] ?? ""; });

    const sport    = ((row["sport"] ?? row["league"] ?? "").toUpperCase()) || defaultSport;
    const rawDate  = row["date"] ?? row["gamedate"] ?? row["gametime"] ?? "";
    const date     = normalizeDate(rawDate);
    // Accept many common column name variants (Basketball-Reference, ESPN, custom sheets, etc.)
    const homeTeam = row["hometeam"] ?? row["homeneutral"] ?? row["home"] ?? row["homeclubname"] ?? row["host"] ?? row["hostteam"] ?? "";
    const awayTeam = row["awayteam"] ?? row["visitorneutral"] ?? row["visitor"] ?? row["visitorclubname"] ?? row["away"] ?? row["road"] ?? row["roadteam"] ?? "";

    if (!sport || !rawDate || !homeTeam || !awayTeam) {
      errors++;
      messages.push(`Row ${i}: missing required field — got sport="${sport}" date="${rawDate}" homeTeam="${homeTeam}" awayTeam="${awayTeam}"`);
      continue;
    }

    const timeStr    = row["time"] ?? row["starttime"] ?? row["gametime"] ?? "";
    const venue      = csvHasVenue ? (row["location"] || row["venue"] || null) : undefined;
    const externalId = row["externalid"] || null;

    const rawStatus   = row["status"] ?? "";
    const status      = rawStatus || "scheduled";

    const rawCompleted = (row["iscompleted"] ?? row["completed"] ?? "").toLowerCase();
    const isCompleted  = rawCompleted === "true" || rawCompleted === "1" || rawCompleted === "yes" || rawCompleted === "final" || rawStatus.toLowerCase() === "final";

    // Use safe parseScore so "DNP", "", etc. never produce NaN in the DB
    const homeScore = parseScore(row["homescore"] ?? row["homescore"] ?? "");
    const awayScore = parseScore(row["awayscore"] ?? row["awayscore"] ?? "");

    let startTime: Date | null = null;
    if (csvHasStartTime && timeStr) {
      const combined = timeStr.includes("T") || timeStr.includes(" ") ? timeStr : `${date}T${timeStr}`;
      const d = new Date(combined);
      if (!isNaN(d.getTime())) startTime = d;
    }

    try {
      const existing = await db
        .select({ id: gamesTable.id })
        .from(gamesTable)
        .where(and(
          eq(gamesTable.sport, sport),
          eq(gamesTable.date, date),
          eq(gamesTable.homeTeam, homeTeam),
          eq(gamesTable.awayTeam, awayTeam),
        ))
        .limit(1);

      // Only include a field in the update set if the CSV column was present —
      // this prevents re-importing a schedule from wiping venue, status, scores, etc.
      const updateSet: Record<string, unknown> = {};
      const metadata: { season?: number | null; phase?: "preseason" | "regular" | "postseason" | "exhibition" | "unknown" } = {};
      if (row["season"] !== undefined && row["season"].trim() !== "") {
        const year = Number(row["season"]);
        if (!Number.isInteger(year) || year < 1900 || year > 2200) throw new Error("season must be a starting year from 1900 to 2200");
        metadata.season = year;
      }
      if (row["phase"] !== undefined && row["phase"].trim() !== "") {
        const phase = row["phase"].trim().toLowerCase();
        if (!["preseason", "regular", "postseason", "exhibition", "unknown"].includes(phase)) throw new Error("Invalid game phase");
        metadata.phase = phase as typeof metadata.phase;
      }
      Object.assign(updateSet, metadata);
      if (csvHasVenue)     updateSet["venue"]       = venue ?? null;
      if (csvHasStatus)    updateSet["status"]      = status;
      if (csvHasCompleted) updateSet["isCompleted"] = isCompleted;
      if (homeScore !== null) updateSet["homeScore"] = homeScore;
      if (awayScore !== null) updateSet["awayScore"] = awayScore;
      if (startTime)       updateSet["startTime"]   = startTime;
      if (externalId)      updateSet["externalId"]  = externalId;

      await db.insert(gamesTable).values({
        sport, date, homeTeam, awayTeam, status, isCompleted,
        ...metadata,
        ...(venue      !== undefined ? { venue }      : {}),
        ...(homeScore  !== null      ? { homeScore }  : {}),
        ...(awayScore  !== null      ? { awayScore }  : {}),
        ...(startTime               ? { startTime }  : {}),
        ...(externalId              ? { externalId } : {}),
      }).onConflictDoUpdate({
        target: [gamesTable.sport, gamesTable.date, gamesTable.homeTeam, gamesTable.awayTeam],
        set: Object.keys(updateSet).length > 0 ? updateSet as any : { status },
      });

      if (existing.length > 0) updated++; else inserted++;
    } catch (e: any) {
      errors++;
      const msg = `Row ${i} (${sport} ${date} ${homeTeam} vs ${awayTeam}): ${e.message}`;
      messages.push(msg);
      req.log.warn({ importError: msg }, "schedule-csv import row error");
    }
  }

  if (errors > 0) {
    req.log.warn({ inserted, updated, errors, messages }, "schedule-csv import completed with errors");
  }
  res.json({ inserted, updated, errors, messages });
});

// Recalc all props + auto-create missing prop lines + clear stale averages
router.post("/admin/recalc-props", requireAdmin, async (_req, res): Promise<void> => {
  const players = await db.select({ id: playersTable.id }).from(playersTable);
  const playerIds = players.map((p) => p.id);
  let updated = 0;
  for (const pid of playerIds) {
    updated += await recalcPlayerProps(pid);
  }
  const created = await autoCreatePropLines(playerIds);
  const cleared = await clearStaleAverages();
  res.json({
    inserted: created,
    updated,
    errors: 0,
    messages: [
      `Recalculated props for ${players.length} players, auto-created ${created} new prop lines, cleared stale averages for ${cleared} players with no game logs`,
    ],
  });
});

// Normalize WNBA team abbreviations → full names for all existing DB rows.
// Idempotent: rows already storing full names are unaffected (WHERE team = abbr).

router.post("/admin/normalize-wnba-teams", requireAdmin, async (_req, res): Promise<void> => {
  const before = await db
    .select({ team: playersTable.team, count: sql<number>`count(*)::int` })
    .from(playersTable)
    .where(eq(playersTable.sport, "WNBA"))
    .groupBy(playersTable.team)
    .orderBy(playersTable.team);

  const updated: Record<string, number> = {};
  for (const [abbr, fullName] of Object.entries(WNBA_TEAM_FULL_NAMES)) {
    const result = await db
      .update(playersTable)
      .set({ team: fullName })
      .where(and(eq(playersTable.sport, "WNBA"), eq(playersTable.team, abbr)))
      .returning({ id: playersTable.id });
    if (result.length > 0) updated[`${abbr} → ${fullName}`] = result.length;
  }

  const after = await db
    .select({ team: playersTable.team, count: sql<number>`count(*)::int` })
    .from(playersTable)
    .where(eq(playersTable.sport, "WNBA"))
    .groupBy(playersTable.team)
    .orderBy(playersTable.team);

  res.json({
    rowsUpdated: Object.values(updated).reduce((a, b) => a + b, 0),
    updates: updated,
    before: Object.fromEntries(before.map(r => [r.team, r.count])),
    after:  Object.fromEntries(after.map(r => [r.team, r.count])),
  });
});

export { recalcPlayerProps, autoCreatePropLines };
export default router;
