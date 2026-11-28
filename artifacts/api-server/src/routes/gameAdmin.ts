import { Router, type IRouter } from "express";
import { eq, and, gte, lte, desc, sql, ilike, like, or, type SQL } from "drizzle-orm";
import { db, gamesTable, playerGameLogsTable, playersTable } from "@workspace/db";
import { requireAdmin } from "../lib/roleAuth";
import { teamFilter, fullTeamName } from "../lib/teamNames";
import { findPossibleGameDuplicates } from "../lib/gameDuplicates";
import {
  AdminUpdateGameBody, AdminUpdateGameLogBody,
  AdminCreateGameBody, AdminImportGameBoxscoreBody,
  AdminMergeDuplicateGamesBody,
} from "@workspace/api-zod";
import { recalcPlayerProps, autoCreatePropLines } from "./playerAdmin";
import { GameMergeError, mergeGameRecords } from "../lib/gameMerge";
import { wholeNumber } from "../lib/boxScoreQuality";
import { parseCsvRows } from "../lib/parseCsvRows";

const router: IRouter = Router();

// ─── Team alias → full name (sport-scoped to handle overlapping abbrevs) ──────
const TEAM_ALIASES: Record<string, Record<string, string>> = {
  NBA: {
    ATL:"Atlanta Hawks", BOS:"Boston Celtics", BKN:"Brooklyn Nets", CHA:"Charlotte Hornets",
    CHI:"Chicago Bulls", CLE:"Cleveland Cavaliers", DAL:"Dallas Mavericks", DEN:"Denver Nuggets",
    DET:"Detroit Pistons", GSW:"Golden State Warriors", GS:"Golden State Warriors",
    HOU:"Houston Rockets", IND:"Indiana Pacers", LAC:"LA Clippers", LAL:"Los Angeles Lakers",
    MEM:"Memphis Grizzlies", MIA:"Miami Heat", MIL:"Milwaukee Bucks", MIN:"Minnesota Timberwolves",
    NOP:"New Orleans Pelicans", NO:"New Orleans Pelicans", NYK:"New York Knicks",
    OKC:"Oklahoma City Thunder", ORL:"Orlando Magic", PHI:"Philadelphia 76ers",
    PHX:"Phoenix Suns", POR:"Portland Trail Blazers", SAC:"Sacramento Kings",
    SAS:"San Antonio Spurs", SA:"San Antonio Spurs", TOR:"Toronto Raptors",
    UTA:"Utah Jazz", WAS:"Washington Wizards", WSH:"Washington Wizards",
  },
  WNBA: {
    ATL:"Atlanta Dream", CHI:"Chicago Sky", CON:"Connecticut Sun", CT:"Connecticut Sun",
    DAL:"Dallas Wings", IND:"Indiana Fever", LAS:"Las Vegas Aces", LV:"Las Vegas Aces",
    LVA:"Las Vegas Aces", LA:"Los Angeles Sparks", MIN:"Minnesota Lynx",
    NY:"New York Liberty", NYL:"New York Liberty", PHX:"Phoenix Mercury", PHO:"Phoenix Mercury",
    PDX:"Portland Fire", POR:"Portland Fire",
    SEA:"Seattle Storm", WAS:"Washington Mystics", WSH:"Washington Mystics",
    TOR:"Toronto Tempo", GS:"Golden State Valkyries", GSV:"Golden State Valkyries",
  },
  NFL: {
    ARI:"Arizona Cardinals", ATL:"Atlanta Falcons", BAL:"Baltimore Ravens",
    BUF:"Buffalo Bills", CAR:"Carolina Panthers", CHI:"Chicago Bears",
    CIN:"Cincinnati Bengals", CLE:"Cleveland Browns", DAL:"Dallas Cowboys",
    DEN:"Denver Broncos", DET:"Detroit Lions", GB:"Green Bay Packers",
    HOU:"Houston Texans", IND:"Indianapolis Colts", JAX:"Jacksonville Jaguars",
    JAC:"Jacksonville Jaguars", KC:"Kansas City Chiefs", LV:"Las Vegas Raiders",
    OAK:"Las Vegas Raiders", LAC:"Los Angeles Chargers", LAR:"Los Angeles Rams",
    LA:"Los Angeles Rams", MIA:"Miami Dolphins", MIN:"Minnesota Vikings",
    NE:"New England Patriots", NO:"New Orleans Saints", NYG:"New York Giants",
    NYJ:"New York Jets", PHI:"Philadelphia Eagles", PIT:"Pittsburgh Steelers",
    SF:"San Francisco 49ers", SEA:"Seattle Seahawks", TB:"Tampa Bay Buccaneers",
    TEN:"Tennessee Titans", WAS:"Washington Commanders", WSH:"Washington Commanders",
  },
  MLB: {
    ARI:"Arizona Diamondbacks", ATL:"Atlanta Braves", BAL:"Baltimore Orioles",
    BOS:"Boston Red Sox", CHC:"Chicago Cubs", CWS:"Chicago White Sox",
    CIN:"Cincinnati Reds", CLE:"Cleveland Guardians", COL:"Colorado Rockies",
    DET:"Detroit Tigers", HOU:"Houston Astros", KC:"Kansas City Royals",
    LAA:"Los Angeles Angels", LAD:"Los Angeles Dodgers", MIA:"Miami Marlins",
    MIL:"Milwaukee Brewers", MIN:"Minnesota Twins", NYM:"New York Mets",
    NYY:"New York Yankees", OAK:"Oakland Athletics", PHI:"Philadelphia Phillies",
    PIT:"Pittsburgh Pirates", SD:"San Diego Padres", SF:"San Francisco Giants",
    SEA:"Seattle Mariners", STL:"St. Louis Cardinals", TB:"Tampa Bay Rays",
    TEX:"Texas Rangers", TOR:"Toronto Blue Jays", WSH:"Washington Nationals",
    WAS:"Washington Nationals",
  },
};

/** Resolve a raw team string (abbrev or full name) to the canonical full name. */
function resolveTeam(raw: string, sport: string): string {
  return fullTeamName(sport, raw);
}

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
  threePointAttempts:  playerGameLogsTable.threePointAttempts,
  fieldGoalsMade:      playerGameLogsTable.fieldGoalsMade,
  fieldGoalAttempts:   playerGameLogsTable.fieldGoalAttempts,
  freeThrowsMade:      playerGameLogsTable.freeThrowsMade,
  freeThrowAttempts:   playerGameLogsTable.freeThrowAttempts,
  offensiveRebounds:   playerGameLogsTable.offensiveRebounds,
  defensiveRebounds:   playerGameLogsTable.defensiveRebounds,
  personalFouls:       playerGameLogsTable.personalFouls,
  plusMinus:           playerGameLogsTable.plusMinus,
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
  const { sport, team, dateFrom, dateTo, limit = "100" } = req.query as Record<string, string>;
  const conditions = [];
  if (sport) conditions.push(eq(gamesTable.sport, sport.toUpperCase()));
  if (team) {
    conditions.push(or(teamFilter(gamesTable.homeTeam, gamesTable.sport, team),
      teamFilter(gamesTable.awayTeam, gamesTable.sport, team)));
  }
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

// ─── Find likely duplicate games for manual review ────────────────────────────
router.get("/admin/games/duplicates", requireAdmin, async (req, res): Promise<void> => {
  const sport = typeof req.query.sport === "string" ? req.query.sport.trim().toUpperCase() : "";
  if (!sport) {
    res.status(400).json({ error: "A sport is required." });
    return;
  }
  const games = await db.select().from(gamesTable).where(eq(gamesTable.sport, sport));
  res.json(findPossibleGameDuplicates(games));
});

// ─── Merge duplicate game records and preserve their player logs ──────────────
router.post("/admin/games/merge", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminMergeDuplicateGamesBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  try {
    const result = await mergeGameRecords(parsed.data.keepGameId, parsed.data.mergeGameId);
    for (const playerId of result.affectedPlayerIds) await recalcPlayerProps(playerId);
    await autoCreatePropLines(result.affectedPlayerIds);
    res.json({
      keptGameId: result.keptGameId,
      removedGameId: result.removedGameId,
      logsMoved: result.logsMoved,
      logsCombined: result.logsCombined,
    });
  } catch (error) {
    if (error instanceof GameMergeError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    throw error;
  }
});

// ─── Create game ──────────────────────────────────────────────────────────────
router.post("/admin/games", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminCreateGameBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const { sport, date, homeTeam, awayTeam, homeScore, awayScore, isCompleted, status, venue, startTime } = parsed.data;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [created] = await db.insert(gamesTable).values({
    season: parsed.data.season ?? null,
    phase: parsed.data.phase ?? "unknown",
    sport: sport.toUpperCase(),
    date,
    homeTeam,
    awayTeam,
    homeScore:   homeScore   ?? null,
    awayScore:   awayScore   ?? null,
    isCompleted: isCompleted ?? false,
    status:      status      ?? "scheduled",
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
  const [current] = await db.select().from(gamesTable).where(eq(gamesTable.id, gameId));
  if (!current) { res.status(404).json({ error: "Game not found" }); return; }

  const nextDate = parsed.data.date ?? current.date;
  const nextHome = parsed.data.homeTeam ?? current.homeTeam;
  const nextAway = parsed.data.awayTeam ?? current.awayTeam;
  const [conflict] = await db.select({ id: gamesTable.id }).from(gamesTable).where(and(
    eq(gamesTable.sport, current.sport),
    eq(gamesTable.date, nextDate),
    eq(gamesTable.homeTeam, nextHome),
    eq(gamesTable.awayTeam, nextAway),
  ));
  if (conflict && conflict.id !== gameId) {
    res.status(409).json({ error: "Another game already has this sport, date, and home/away matchup. Review possible duplicates first." });
    return;
  }

  let updated;
  try {
    updated = await db.transaction(async (tx) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const [saved] = await tx.update(gamesTable)
        .set(parsed.data as any)
        .where(eq(gamesTable.id, gameId))
        .returning();
      if (saved && parsed.data.date && parsed.data.date !== current.date) {
        await tx.update(playerGameLogsTable)
          .set({ gameDate: parsed.data.date })
          .where(eq(playerGameLogsTable.gameId, gameId));
      }
      return saved;
    });
  } catch (error) {
    if ((error as { code?: string })?.code === "23505") {
      res.status(409).json({ error: "Another game already has this sport, date, and home/away matchup. Review possible duplicates first." });
      return;
    }
    throw error;
  }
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

  let csvRows: string[][];
  try {
    csvRows = parseCsvRows(parsed.data.csvData);
  } catch (error) {
    res.status(400).json({
      error: `Invalid CSV: ${error instanceof Error ? error.message : String(error)}`,
    });
    return;
  }
  csvRows = csvRows.filter((row) => row.some((value) => value.trim() !== ""));
  if (!csvRows.length) { res.status(400).json({ error: "CSV has no header row." }); return; }
  // Normalise headers: lowercase, strip spaces AND underscores so player_name → playername
  const headers = csvRows[0].map((h) => h.trim().toLowerCase().replace(/[\s_]+/g, ""));
  if (!headers.some((header) => ["playername", "name", "player"].includes(header))) {
    res.status(400).json({ error: "CSV must include a player_name, name, or player column." });
    return;
  }
  if (csvRows.length < 2) { res.status(400).json({ error: "CSV has headers but no player rows." }); return; }

  req.log.info({ gameId, sport: game.sport, headers, rowCount: csvRows.length - 1 }, "boxscore import started");

  let inserted = 0, errors = 0;
  const messages: string[] = [];
  const notFound: { rawName: string; team: string; row: number }[] = [];
  const affectedPlayerIds = new Set<number>();

  const n = (v: string | undefined): number | null => {
    if (!v || v.trim() === "" || v.trim() === "-") return null;
    const f = parseFloat(v.trim());
    return isNaN(f) ? null : f;
  };

  // Resolve player name → DB record, scoped to sport + team.
  // Uses unaccent() for accent-insensitive matching (e.g. "Fagbenle" matches "Fágbénlé").
  // Falls back to sport-only (no team) for traded players whose DB team no longer
  // matches the team listed in the CSV.
  const resolvePlayer = async (rawName: string, sport: string, rowTeam: string) => {
    const teamCondition = rowTeam
      ? ilike(playersTable.team, `%${rowTeam.trim()}%`)
      : undefined;

    // Accent-insensitive name match using PostgreSQL unaccent()
    const nameLike = (pattern: string): SQL<unknown> =>
      sql`unaccent(${playersTable.name}) ILIKE unaccent(${pattern})`;

    const buildWhere = (nameExpr: SQL<unknown>, includeTeam: boolean) =>
      [
        nameExpr,
        eq(playersTable.sport, sport),
        eq(playersTable.activeStatus, true),
        includeTeam ? teamCondition : undefined,
      ].filter(Boolean) as Parameters<typeof and>;

    const abbrevMatch = rawName.trim().match(/^([A-Za-z])\.\s+(.+)$/);
    const abbrevPattern = abbrevMatch
      ? `${abbrevMatch[1].toUpperCase()}% ${abbrevMatch[2].trim()}`
      : null;

    const sel = { id: playersTable.id, team: playersTable.team, name: playersTable.name };

    // 1. Exact name match — with team (most precise, accent-insensitive)
    const [exact] = await db.select(sel).from(playersTable)
      .where(and(...buildWhere(nameLike(rawName.trim()), true))).limit(1);
    if (exact) return exact;

    // 2. Abbreviated name (e.g. "K. Iriafen") — with team, accent-insensitive
    if (abbrevPattern) {
      const [abbrev] = await db.select(sel).from(playersTable)
        .where(and(...buildWhere(nameLike(abbrevPattern), true))).limit(1);
      if (abbrev) return abbrev;
    }

    // 3. Traded-player fallback — exact name, sport only (ignore team)
    if (teamCondition) {
      const [traded] = await db.select(sel).from(playersTable)
        .where(and(...buildWhere(nameLike(rawName.trim()), false))).limit(1);
      if (traded) return traded;

      // 4. Abbreviated + sport only (traded player with abbreviated name)
      if (abbrevPattern) {
        const [tradedAbbrev] = await db.select(sel).from(playersTable)
          .where(and(...buildWhere(nameLike(abbrevPattern), false))).limit(1);
        if (tradedAbbrev) return tradedAbbrev;
      }
    }

    return null;
  };

  for (let i = 1; i < csvRows.length; i++) {
    const vals = csvRows[i];
    const row: Record<string, string> = {};
    headers.forEach((h, j) => { row[h] = vals[j] ?? ""; });

    const rawName = row["playername"] || row["name"] || row["player"] || "";
    if (!rawName) {
      errors++;
      messages.push(`Row ${i}: missing player_name`);
      continue;
    }

    // Expand abbreviations before any lookup or home/away logic
    const resolvedTeam = resolveTeam(row["team"] || "", game.sport);

    const player = await resolvePlayer(rawName, game.sport, resolvedTeam);

    if (!player) {
      errors++;
      messages.push(`Row ${i}: player "${rawName}" not found in ${game.sport}`);
      notFound.push({ rawName, team: resolvedTeam, row: i });
      req.log.warn({ row: i, rawName, resolvedTeam, sport: game.sport }, "player not resolved");
      continue;
    }

    // Determine home/away using the player's exact DB team name first (most reliable),
    // then fall back to the CSV team if the DB team doesn't match either game team.
    const dbTeam = player.team.toLowerCase();
    const homeTeamL = game.homeTeam.toLowerCase();
    const awayTeamL = game.awayTeam.toLowerCase();

    let homeAway: string;
    let opponent: string;

    const matchesHome = dbTeam === homeTeamL || homeTeamL.includes(dbTeam) || dbTeam.includes(homeTeamL);
    const matchesAway = dbTeam === awayTeamL || awayTeamL.includes(dbTeam) || dbTeam.includes(awayTeamL);

    if (matchesHome) {
      homeAway = "home";
      opponent = game.awayTeam;
    } else if (matchesAway) {
      homeAway = "away";
      opponent = game.homeTeam;
    } else {
      // Fallback to CSV team if DB team doesn't align (edge case)
      const csvTeam = resolvedTeam.toLowerCase();
      const csvMatchesAway = awayTeamL.includes(csvTeam) || csvTeam.includes(awayTeamL);
      homeAway = csvMatchesAway ? "away" : "home";
      opponent  = csvMatchesAway ? game.homeTeam : game.awayTeam;
    }

    try {
      const logValues = {
        playerId:            player.id,
        gameId:              game.id,
        gameDate:            game.date,
        opponent,
        homeAway,
        minutesPlayed:       n(row["minutesplayed"] || row["minutes"] || row["min"]),
        points:              wholeNumber(n(row["points"] || row["pts"])),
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

  const affectedList = [...affectedPlayerIds];
  for (const pid of affectedList) await recalcPlayerProps(pid);
  await autoCreatePropLines(affectedList);

  req.log.info({ inserted, errors, notFound: notFound.length }, "boxscore import finished");
  res.json({ inserted, errors, messages, notFound, _debug: { headers } });
});

// ─── Get game logs ────────────────────────────────────────────────────────────
router.get("/admin/games/:gameId/logs", requireAdmin, async (req, res): Promise<void> => {
  const gameId = parseInt(req.params["gameId"] as string, 10);
  if (isNaN(gameId)) { res.status(400).json({ error: "Invalid gameId" }); return; }
  const [game] = await db.select({ sport: gamesTable.sport }).from(gamesTable).where(eq(gamesTable.id, gameId));
  res.locals.teamSport = game?.sport;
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
  const updateData = {
    ...parsed.data,
    ...(parsed.data.points !== undefined ? { points: wholeNumber(parsed.data.points) } : {}),
  };
  const [updated] = await db
    .update(playerGameLogsTable)
    .set(updateData as any)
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
