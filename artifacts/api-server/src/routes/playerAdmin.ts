import { Router, type IRouter } from "express";
import { eq, and, sql } from "drizzle-orm";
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
import { calculateHitRate, calculateOverProb, calcConfidence, statKeyForType } from "../lib/probEngine";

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
  const [log] = await db.insert(playerGameLogsTable).values({ ...parsed.data, homeAway: (parsed.data as any).homeAway ?? "home" }).returning();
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
  let inserted = 0, errors = 0;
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

    try {
      await db.insert(playersTable).values({
        name: row.name,
        team: row.team,
        sport: row.sport.toUpperCase(),
        position: row.position,
        jerseyNumber: row.jerseynumber || row.jersey_number || null,
        activeStatus: true,
        avgPoints: row.avgpoints ? parseFloat(row.avgpoints) : null,
        avgRebounds: row.avgrebounds ? parseFloat(row.avgrebounds) : null,
        avgAssists: row.avgassists ? parseFloat(row.avgassists) : null,
        avgPassingYards: row.avgpassingyards ? parseFloat(row.avgpassingyards) : null,
        avgRushingYards: row.avgrushingyards ? parseFloat(row.avgrushingyards) : null,
        avgReceivingYards: row.avgreceivinyards ? parseFloat(row.avgreceivinyards) : null,
        avgStrikeouts: row.avgstrikeouts ? parseFloat(row.avgstrikeouts) : null,
        avgHits: row.avghits ? parseFloat(row.avghits) : null,
        gamesPlayed: row.gamesplayed ? parseInt(row.gamesplayed) : null,
      }).onConflictDoNothing();
      inserted++;
    } catch (e: any) {
      errors++;
      messages.push(`Row ${i}: ${e.message}`);
    }
  }

  res.json({ inserted, updated: 0, errors, messages });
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
        points: num("points"), rebounds: num("rebounds"), assists: num("assists"),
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

  // Recalc props for all affected players
  for (const pid of affectedPlayers) {
    await recalcPlayerProps(pid);
  }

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

// CSV import schedule (games) — always upserts on sport+date+homeTeam+awayTeam
router.post("/admin/import/schedule-csv", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminImportScheduleCsvBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }

  // Normalise CRLF → LF then split on newlines
  const lines = parsed.data.csvData.trim().replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const headers = parseCsvRow(lines[0]).map((h) => h.toLowerCase().replace(/[\s_-]/g, ""));
  let inserted = 0, updated = 0, errors = 0;
  const messages: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const raw = lines[i];
    if (!raw.trim()) continue;

    // Use proper CSV parser so venues like "Chase Center, SF" don't break column alignment
    const vals = parseCsvRow(raw);
    const row: Record<string, string> = {};
    headers.forEach((h, j) => { row[h] = vals[j] ?? ""; });

    const sport = (row["sport"] ?? "").toUpperCase();
    const date = row["date"] ?? row["gamedate"] ?? "";
    const homeTeam = row["hometeam"] ?? row["home"] ?? "";
    const awayTeam = row["awayteam"] ?? row["away"] ?? "";

    if (!sport || !date || !homeTeam || !awayTeam) {
      errors++;
      messages.push(`Row ${i}: missing required field — got sport="${sport}" date="${date}" homeTeam="${homeTeam}" awayTeam="${awayTeam}"`);
      continue;
    }

    // time column → startTime; location column → venue
    const timeStr = row["time"] ?? row["starttime"] ?? row["gametime"] ?? "";
    const venue   = row["location"] ?? row["venue"] ?? null;
    const externalId = row["externalid"] ?? null;

    // Only update status if explicitly provided — don't overwrite "final" with "scheduled"
    const rawStatus = row["status"] ?? "";
    const status = rawStatus || "scheduled";

    // isCompleted: accept "true", "1", "yes", "final"
    const rawCompleted = (row["iscompleted"] ?? row["completed"] ?? "").toLowerCase();
    const isCompleted = rawCompleted === "true" || rawCompleted === "1" || rawCompleted === "yes" || rawCompleted === "final" || rawStatus.toLowerCase() === "final";

    // Scores: only set when explicitly provided — never wipe existing scores
    const homeScoreRaw = row["homescore"] ?? row["home_score"] ?? "";
    const awayScoreRaw = row["awayscore"] ?? row["away_score"] ?? "";
    const homeScore = homeScoreRaw !== "" ? parseInt(homeScoreRaw) : null;
    const awayScore = awayScoreRaw !== "" ? parseInt(awayScoreRaw) : null;

    // Build startTime from date + time if both provided
    let startTime: Date | null = null;
    if (timeStr) {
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

      // Build update set carefully — never overwrite scores with null if not provided
      const updateSet: Record<string, unknown> = { venue, status, isCompleted };
      if (homeScore !== null) updateSet["homeScore"] = homeScore;
      if (awayScore !== null) updateSet["awayScore"] = awayScore;
      if (startTime)   updateSet["startTime"]  = startTime;
      if (externalId)  updateSet["externalId"] = externalId;

      await db.insert(gamesTable).values({
        sport, date, homeTeam, awayTeam, venue, status, isCompleted,
        ...(homeScore !== null ? { homeScore } : {}),
        ...(awayScore !== null ? { awayScore } : {}),
        ...(startTime  ? { startTime }  : {}),
        ...(externalId ? { externalId } : {}),
      }).onConflictDoUpdate({
        target: [gamesTable.sport, gamesTable.date, gamesTable.homeTeam, gamesTable.awayTeam],
        set: updateSet as any,
      });

      if (existing.length > 0) updated++; else inserted++;
    } catch (e: any) {
      errors++;
      messages.push(`Row ${i}: ${e.message}`);
    }
  }

  res.json({ inserted, updated, errors, messages });
});

// Recalc all props
router.post("/admin/recalc-props", requireAdmin, async (_req, res): Promise<void> => {
  const players = await db.select().from(playersTable);
  let updated = 0;
  for (const player of players) {
    const count = await recalcPlayerProps(player.id);
    updated += count;
  }
  res.json({ inserted: 0, updated, errors: 0, messages: [`Recalculated props for ${players.length} players`] });
});

async function recalcPlayerProps(playerId: number): Promise<number> {
  const logs = await db.select().from(playerGameLogsTable)
    .where(eq(playerGameLogsTable.playerId, playerId))
    .orderBy(sql`${playerGameLogsTable.gameDate} DESC`)
    .limit(20);

  const props = await db.select().from(propLinesTable).where(eq(propLinesTable.playerId, playerId));
  let count = 0;

  for (const prop of props) {
    const statKey = statKeyForType(prop.statType);
    const hr5 = calculateHitRate(logs, statKey, prop.lineNumber);
    const hr10 = calculateHitRate(logs.slice(0, 10), statKey, prop.lineNumber);
    const hr20 = calculateHitRate(logs, statKey, prop.lineNumber);
    const overProb = calculateOverProb(logs, statKey, prop.lineNumber);
    const confidence = calcConfidence(hr10, logs.length);
    const vals = logs.map((l) => {
      const v = (l as any)[statKey];
      return typeof v === "number" ? v : null;
    }).filter((v): v is number => v !== null);
    const avg = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;

    await db.update(propLinesTable).set({
      calculatedOverProb: overProb,
      calculatedUnderProb: 100 - overProb,
      hitRateLast5: hr5,
      hitRateLast10: hr10,
      hitRateLast20: hr20,
      avgStatValue: avg ? Math.round(avg * 10) / 10 : null,
      confidence,
    }).where(eq(propLinesTable.id, prop.id));
    count++;
  }

  // Update player averages
  if (logs.length > 0) {
    const avg = (key: string) => {
      const vals = logs.map((l) => (l as any)[key]).filter((v: any) => typeof v === "number");
      return vals.length > 0 ? Math.round((vals.reduce((a: number, b: number) => a + b, 0) / vals.length) * 10) / 10 : null;
    };
    await db.update(playersTable).set({
      avgPoints: avg("points"),
      avgRebounds: avg("rebounds"),
      avgAssists: avg("assists"),
      avgPassingYards: avg("passingYards"),
      avgRushingYards: avg("rushingYards"),
      avgReceivingYards: avg("receivingYards"),
      avgStrikeouts: avg("strikeoutsAsPitcher"),
      avgHits: avg("hits"),
      gamesPlayed: logs.length,
    }).where(eq(playersTable.id, playerId));
  }

  return count;
}

export { recalcPlayerProps };
export default router;
