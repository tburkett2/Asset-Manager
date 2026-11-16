import { Router, type IRouter } from "express";
import { requireAdmin } from "../lib/roleAuth";
import {
  importMlbPlayers, importNflPlayers, importNbaPlayers, importWnbaPlayers,
  importMlbSchedule, importNflSchedule, importNbaSchedule, importWnbaSchedule,
  importMlbBoxScores, importNflBoxScores, importNbaBoxScores, importWnbaBoxScores,
  importAll,
} from "../lib/dataImport";
import {
  AdminApplyBoxScoreFormatBackfillResponse,
  AdminImportLiveScheduleBody,
  AdminImportLiveBoxScoresBody,
  AdminPreviewBoxScoreFormatBackfillResponse,
} from "@workspace/api-zod";
import { importLeagueFeed } from "../lib/leagueFeedImport";
import { isFeedLeague, importDates } from "../lib/leagueFeedParsing";
import { applyBoxScoreFormatBackfill, previewBoxScoreFormatBackfill } from "../lib/boxScoreBackfill";

const router: IRouter = Router();

router.get("/admin/box-scores/format-backfill/preview", requireAdmin, async (_req, res): Promise<void> => {
  const preview = await previewBoxScoreFormatBackfill();
  res.json(AdminPreviewBoxScoreFormatBackfillResponse.parse(preview));
});

router.post("/admin/box-scores/format-backfill", requireAdmin, async (_req, res): Promise<void> => {
  const result = await applyBoxScoreFormatBackfill();
  res.json(AdminApplyBoxScoreFormatBackfillResponse.parse(result));
});

router.post("/admin/import/players/:sport", requireAdmin, async (req, res): Promise<void> => {
  const sport = (req.params["sport"] as string).toUpperCase();
  if (isFeedLeague(sport)) { res.json(await importLeagueFeed(sport, "players")); return; }
  switch (sport) {
    case "MLB":  res.json(await importMlbPlayers());  return;
    case "NFL":  res.json(await importNflPlayers());  return;
    case "NBA":  res.json(await importNbaPlayers());  return;
    case "WNBA": res.json(await importWnbaPlayers()); return;
    default:     res.status(400).json({ error: `Unknown sport: ${sport}. Valid: MLB, NFL, NBA, WNBA` }); return;
  }
});

router.post("/admin/import/schedule/:sport", requireAdmin, async (req, res): Promise<void> => {
  const sport = (req.params["sport"] as string).toUpperCase();
  const opts = AdminImportLiveScheduleBody.safeParse(req.body ?? {});
  if (!opts.success) { res.status(400).json({ error: "Invalid schedule options" }); return; }
  const fromDate = opts.success ? opts.data.fromDate : undefined;
  if (isFeedLeague(sport)) {
    try { importDates(fromDate); }
    catch { res.status(400).json({ error: "fromDate must be a real date (YYYY-MM-DD)" }); return; }
    res.json(await importLeagueFeed(sport, "schedule", fromDate)); return;
  }

  switch (sport) {
    case "MLB":  res.json(await importMlbSchedule(fromDate));  return;
    case "NFL":  res.json(await importNflSchedule(fromDate));  return;
    case "NBA":  res.json(await importNbaSchedule(fromDate));  return;
    case "WNBA": res.json(await importWnbaSchedule(fromDate)); return;
    default:     res.status(400).json({ error: `Unknown sport: ${sport}. Valid: MLB, NFL, NBA, WNBA` }); return;
  }
});

router.post("/admin/import/box-scores/live/:sport", requireAdmin, async (req, res): Promise<void> => {
  const sport = (req.params["sport"] as string).toUpperCase();
  const opts = AdminImportLiveBoxScoresBody.safeParse(req.body ?? {});
  const fromDate = opts.success ? opts.data.fromDate : undefined;
  const gameLimit = opts.success ? (opts.data.gameLimit ?? 10) : 10;

  switch (sport) {
    case "MLB":  res.json(await importMlbBoxScores(fromDate, gameLimit));  return;
    case "NFL":  res.json(await importNflBoxScores(fromDate, gameLimit));  return;
    case "NBA":  res.json(await importNbaBoxScores(fromDate, gameLimit));  return;
    case "WNBA": res.json(await importWnbaBoxScores(fromDate, gameLimit)); return;
    default:     res.status(400).json({ error: `Unknown sport: ${sport}. Valid: MLB, NFL, NBA, WNBA` }); return;
  }
});

router.post("/admin/import/all", requireAdmin, async (_req, res): Promise<void> => {
  const result = await importAll();
  res.json(result);
});

export default router;
