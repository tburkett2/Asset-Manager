import { Router, type IRouter } from "express";
import { eq, and, gte, lte, desc, sql, ilike } from "drizzle-orm";
import { db, gamesTable, playerGameLogsTable, playersTable } from "@workspace/db";
import { requireAdmin } from "../lib/roleAuth";
import {
  AdminUpdateGameBody, AdminUpdateGameLogBody,
  AdminCreateGameBody, AdminImportGameBoxscoreBody,
} from "@workspace/api-zod";
import { recalcPlayerProps } from "./playerAdmin";

const router: IRouter = Router();

const LOG_SELECT = {
  id:                  playerGameLogsTable.id,
  playerId:            playerGameLogsTable.playerId,
  playerName:          playersTable.name,
  playerTeam:          playersTable.team,
  gameId:              playerGameLogsTable.gameId,
  gameDate:            playerGameLogsTable.gameDate,
  opponent:            playerGameLogsTable.opponent,
  homeAway:            playerGameLogsTable.homeAway,
  minutesPlayed:       playerGameLogsTable.minutesPlayed,
  points:              playerGameLogsTable.points,
  rebounds:            playerGameLogsTable.rebounds,
  assists:             playerGameLogsTable.assists,
  steals:              playerGameLogsTable.steals,
  blocks:              playerGameLogsTable.blocks,
  turnovers:           playerGameLogsTable.turnovers,
  threePointersMade:   playerGameLogsTable.threePointersMade,
  fieldGoalsMade:      playerGameLogsTable.fieldGoalsMade,
  fieldGoalAttempts:   playerGameLogsTable.fieldGoalAttempts,
  passingYards:        playerGameLogsTable.passingYards,
  passingTouchdowns:   playerGameLogsTable.passingTouchdowns,
  rushingYards:        playerGameLogsTable.rushingYards,
  rushingTouchdowns:   playerGameLogsTable.rushingTouchdowns,
  receivingYards:      playerGameLogsTable.receivingYards,
  receptions:          playerGameLogsTable.receptions,
  receivingTouchdowns: playerGameLogsTable.receivingTouchdowns,
  interceptions:       playerGameLogsTable.interceptions,
  hits:                playerGameLogsTable.hits,
  homeRuns:            playerGameLogsTable.homeRuns,
  rbi:                 playerGameLogsTable.rbi,
  strikeoutsAsPitcher: playerGameLogsTable.strikeoutsAsPitcher,
  atBats:              playerGameLogsTable.atBats,
} as const;

// ─── List games ───────────────────────────────────────────────────────────────
router.get("/admin/games", requireAdmin, async (req, res): Promise<void> => {
  const { sport, dateFrom, dateTo, limit = "100" } = req.query as Record<string, string>;
  const conditions = [];
  if (sport) conditions.push(eq(gamesTable.sport, sport.toUpperCase()));
  if (dateFrom) conditions.push(gte(gamesTable.date, dateFrom));
  if (dateTo) conditions.push(lte(gamesTable.date, dateTo));
  const games = await db
    .select()
    .from(gamesTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(gamesTable.date))
    .limit(Math.min(parseInt(limit, 10) || 100, 2000));
  res.json(games);
});

// ─── Create game ──────────────────────────────────────────────────────────────
router.post("/admin/games", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminCreateGameBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const { sport, date, homeTeam, awayTeam, homeScore, awayScore, isCompleted, status, venue, startTime } = parsed.data;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [created] = await db.insert(gamesTable).values({
    sport: sport.toUpperCase(),
    date,
    homeTeam,
    awayTeam,
    homeScore:   homeScore   ?? null,
    awayScore:   awayScore   ?? null,
    isCompleted: isCompleted ?? false,
    status:      status      ?? null,
    venue:       venue       ?? null,
    startTime:   startTime   ?? null,
  } as any).returning();
  res.status(201).json(created);
});

// ─── Update game ──────────────────────────────────────────────────────────────
router.patch("/admin/games/:gameId", requireAdmin, async (req, res): Promise<void> => {
  const gameId = parseInt(req.params["gameId"] as string, 10);
  if (isNaN(gameId)) { res.status(400).json({ error: "Invalid gameId" }); return; }
  const parsed = AdminUpdateGameBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [updated] = await db
    .update(gamesTable)
    .set(parsed.data as any)
    .where(eq(gamesTable.id, gameId))
    .returning();
  if (!updated) { res.status(404).json({ error: "Game not found" }); return; }
  res.json(updated);
});

// ─── Delete game ──────────────────────────────────────────────────────────────
router.delete("/admin/games/:gameId", requireAdmin, async (req, res): Promise<void> => {
  const gameId = parseInt(req.params["gameId"] as string, 10);
  if (isNaN(gameId)) { res.status(400).json({ error: "Invalid gameId" }); return; }
  await db.delete(playerGameLogsTable).where(eq(playerGameLogsTable.gameId, gameId));
  await db.delete(gamesTable).where(eq(gamesTable.id, gameId));
  res.status(204).end();
});

// ─── Import boxscore CSV for a specific game ──────────────────────────────────
router.post("/admin/games/:gameId/import-boxscore", requireAdmin, async (req, res): Promise<void> => {
  const gameId = parseInt(req.params["gameId"] as string, 10);
  if (isNaN(gameId)) { res.status(400).json({ error: "Invalid gameId" }); return; }

  const parsed = AdminImportGameBoxscoreBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }

  const [game] = await db.select().from(gamesTable).where(eq(gamesTable.id, gameId));
  if (!game) { res.status(404).json({ error: "Game not found" }); return; }

  const rawCsv = parsed.data.csvData.replace(/^\uFEFF/, "").trim();
  const lines = rawCsv.split(/\r?\n/);
  // Normalise headers: lowercase, strip spaces AND underscores so player_name → playername
  const headers = lines[0].split(",").map((h) => h.trim().toLowerCase().replace(/[\s_]+/g, ""));

  let inserted = 0, errors = 0;
  const messages: string[] = [];
  const notFound: { rawName: string; team: string; row: number }[] = [];
  const affectedPlayerIds = new Set<number>();

  const n = (v: string | undefined): number | null => {
    if (!v || v.trim() === "" || v.trim() === "-") return null;
    const f = parseFloat(v.trim());
    return isNaN(f) ? null : f;
  };

  // Resolve player name → DB record, always scoped to sport + team
  // Team filter prevents cross-team false matches (e.g. "A. Wilson" ≠ "A'ja Wilson" on a different team)
  const resolvePlayer = async (rawName: string, sport: string, rowTeam: string) => {
    const teamCondition = rowTeam
      ? ilike(playersTable.team, `%${rowTeam.trim()}%`)
      : undefined;

    const baseConditions = (extra?: ReturnType<typeof ilike>) =>
      [
        extra,
        eq(playersTable.sport, sport),
        eq(playersTable.activeStatus, true),
        teamCondition,
      ].filter(Boolean) as Parameters<typeof and>;

    // 1. Exact / full-name match (with team)
    const [exact] = await db
      .select({ id: playersTable.id, team: playersTable.team, name: playersTable.name })
      .from(playersTable)
      .where(and(...baseConditions(ilike(playersTable.name, rawName.trim()))))
      .limit(1);
    if (exact) return exact;

    // 2. Abbreviated match "K. Iriafen" → ILIKE 'K% Iriafen' scoped to same team
    const abbrevMatch = rawName.trim().match(/^([A-Za-z])\.\s+(.+)$/);
    if (abbrevMatch) {
      const initial = abbrevMatch[1].toUpperCase();
      const lastName = abbrevMatch[2].trim();
      const [abbrev] = await db
        .select({ id: playersTable.id, team: playersTable.team, name: playersTable.name })
        .from(playersTable)
        .where(and(...baseConditions(ilike(playersTable.name, `${initial}% ${lastName}`))))
        .limit(1);
      if (abbrev) return abbrev;
    }
    return null;
  };

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const vals = line.split(",").map((v) => v.trim().replace(/^"|"$/g, ""));
    const row: Record<string, string> = {};
    headers.forEach((h, j) => { row[h] = vals[j] ?? ""; });

    const rawName = row["playername"] || row["name"] || row["player"] || "";
    if (!rawName) {
      errors++;
      messages.push(`Row ${i}: missing player_name`);
      continue;
    }

    const player = await resolvePlayer(rawName, game.sport, row["team"] || "");

    if (!player) {
      errors++;
      messages.push(`Row ${i}: player "${rawName}" not found in ${game.sport}`);
      notFound.push({ rawName, team: row["team"] || "", row: i });
      continue;
    }

    // Determine home/away and opponent from team column or player's team
    const rowTeam = row["team"] || player.team || "";
    let homeAway = "home";
    let opponent = game.awayTeam;
    if (rowTeam) {
      const teamLower = rowTeam.toLowerCase();
      if (game.awayTeam.toLowerCase().includes(teamLower) || teamLower.includes(game.awayTeam.toLowerCase())) {
        homeAway = "away";
        opponent = game.homeTeam;
      }
    }

    try {
      const logValues = {
        playerId:            player.id,
        gameId:              game.id,
        gameDate:            game.date,
        opponent,
        homeAway,
        minutesPlayed:       n(row["minutesplayed"] || row["minutes"] || row["min"]),
        points:              n(row["points"] || row["pts"]),
        rebounds:            n(row["rebounds"] || row["reb"]),
        assists:             n(row["assists"] || row["ast"]),
        steals:              n(row["steals"] || row["stl"]),
        blocks:              n(row["blocks"] || row["blk"]),
        turnovers:           n(row["turnovers"] || row["tov"] || row["to"]),
        threePointersMade:   n(row["threepointersmade"] || row["tpm"] || row["3pm"] || row["threes"]),
        threePointAttempts:  n(row["threepointattempts"] || row["tpa"] || row["3pa"]),
        fieldGoalsMade:      n(row["fieldgoalsmade"] || row["fgm"]),
        fieldGoalAttempts:   n(row["fieldgoalattempts"] || row["fga"]),
        freeThrowsMade:      n(row["freethrowsmade"] || row["ftm"]),
        freeThrowAttempts:   n(row["freethrowattempts"] || row["fta"]),
        offensiveRebounds:   n(row["offensiverebounds"] || row["oreb"] || row["offreb"]),
        defensiveRebounds:   n(row["defensiverebounds"] || row["dreb"] || row["defreb"]),
        personalFouls:       n(row["personalfouls"] || row["pf"]),
        plusMinus:           n(row["plusminus"] || row["plus_minus"] || row["+/-"]),
        passingYards:        n(row["passingyards"] || row["passyds"]),
        passingTouchdowns:   n(row["passingtouchdowns"] || row["passtd"]),
        rushingYards:        n(row["rushingyards"] || row["rushyds"]),
        rushingTouchdowns:   n(row["rushingtouchdowns"] || row["rushtd"]),
        receivingYards:      n(row["receivingyards"] || row["recyds"]),
        receptions:          n(row["receptions"] || row["rec"]),
        interceptions:       n(row["interceptions"] || row["int"]),
        atBats:              n(row["atbats"] || row["ab"]),
        hits:                n(row["hits"] || row["h"]),
        homeRuns:            n(row["homeruns"] || row["hr"]),
        rbi:                 n(row["rbi"]),
        strikeoutsAsPitcher: n(row["strikeoutsaspitcher"] || row["k"] || row["strikeouts"]),
      } as any;
      // Upsert — update existing log if same player+game already imported
      await db.insert(playerGameLogsTable).values(logValues)
        .onConflictDoUpdate({
          target: [playerGameLogsTable.playerId, playerGameLogsTable.gameId],
          set: logValues,
        });
      inserted++;
      affectedPlayerIds.add(player.id);
    } catch (e: unknown) {
      errors++;
      messages.push(`Row ${i} (${rawName}): ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  for (const pid of affectedPlayerIds) {
    await recalcPlayerProps(pid);
  }

  res.json({ inserted, errors, messages, notFound });
});

// ─── Get game logs ────────────────────────────────────────────────────────────
router.get("/admin/games/:gameId/logs", requireAdmin, async (req, res): Promise<void> => {
  const gameId = parseInt(req.params["gameId"] as string, 10);
  if (isNaN(gameId)) { res.status(400).json({ error: "Invalid gameId" }); return; }
  const logs = await db
    .select(LOG_SELECT)
    .from(playerGameLogsTable)
    .innerJoin(playersTable, eq(playerGameLogsTable.playerId, playersTable.id))
    .where(eq(playerGameLogsTable.gameId, gameId))
    .orderBy(sql`${playersTable.name} ASC`);
  res.json(logs);
});

// ─── Update game log ──────────────────────────────────────────────────────────
router.patch("/admin/game-logs/:logId", requireAdmin, async (req, res): Promise<void> => {
  const logId = parseInt(req.params["logId"] as string, 10);
  if (isNaN(logId)) { res.status(400).json({ error: "Invalid logId" }); return; }
  const parsed = AdminUpdateGameLogBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [updated] = await db
    .update(playerGameLogsTable)
    .set(parsed.data as any)
    .where(eq(playerGameLogsTable.id, logId))
    .returning();
  if (!updated) { res.status(404).json({ error: "Log not found" }); return; }
  const [withPlayer] = await db
    .select(LOG_SELECT)
    .from(playerGameLogsTable)
    .innerJoin(playersTable, eq(playerGameLogsTable.playerId, playersTable.id))
    .where(eq(playerGameLogsTable.id, logId));
  res.json(withPlayer);
});

// ─── Delete game log ──────────────────────────────────────────────────────────
router.delete("/admin/game-logs/:logId", requireAdmin, async (req, res): Promise<void> => {
  const logId = parseInt(req.params["logId"] as string, 10);
  if (isNaN(logId)) { res.status(400).json({ error: "Invalid logId" }); return; }
  await db.delete(playerGameLogsTable).where(eq(playerGameLogsTable.id, logId));
  res.status(204).end();
});

export default router;
