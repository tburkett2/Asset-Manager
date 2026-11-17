import { Router, type IRouter } from "express";
import { requireAdmin } from "../lib/roleAuth";
import {
  importMlbPlayers, importNflPlayers, importNbaPlayers, importWnbaPlayers,
  importMlbSchedule, importNflSchedule, importNbaSchedule, importWnbaSchedule,
  importMlbBoxScores, importNflBoxScores, importNbaBoxScores, importWnbaBoxScores,
  importAll,
} from "../lib/dataImport";
import {
  AdminApplyBoxScoreFormatBackfillBody,
  AdminApplyBoxScoreFormatBackfillResponse,
  AdminGetLatestBoxScoreFormatBackfillJobResponse,
  AdminImportLiveScheduleBody,
  AdminImportLiveBoxScoresBody,
  AdminPreviewBoxScoreFormatBackfillResponse,
  AdminRetryBoxScoreFormatBackfillJobParams,
  AdminRetryBoxScoreFormatBackfillJobResponse,
} from "@workspace/api-zod";
import { importLeagueFeed } from "../lib/leagueFeedImport";
import { isFeedLeague, importDates } from "../lib/leagueFeedParsing";
import { previewBoxScoreFormatBackfill } from "../lib/boxScoreBackfill";
import {
  getLatestBoxScoreBackfillJob,
  NoBoxScoreBackfillWorkError,
  retryBoxScoreBackfillJob,
  startBoxScoreBackfillJob,
} from "../lib/boxScoreBackfillJobs";

const router: IRouter = Router();

router.get("/admin/box-scores/format-backfill/preview", requireAdmin, async (_req, res): Promise<void> => {
  const preview = await previewBoxScoreFormatBackfill();
  res.json(AdminPreviewBoxScoreFormatBackfillResponse.parse(preview));
});

router.post("/admin/box-scores/format-backfill", requireAdmin, async (req, res): Promise<void> => {
  const body = AdminApplyBoxScoreFormatBackfillBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "Choose all supported sports, NBA, WNBA, NFL, or MLB." });
    return;
  }
  try {
    const result = await startBoxScoreBackfillJob(body.data.sport);
    res.status(200).json(AdminApplyBoxScoreFormatBackfillResponse.parse(result));
  } catch (error) {
    if (error instanceof NoBoxScoreBackfillWorkError) {
      res.status(409).json({ error: error.message });
      return;
    }
    throw error;
  }
});

router.get("/admin/box-scores/format-backfill/jobs/latest", requireAdmin, async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const result = { job: await getLatestBoxScoreBackfillJob() };
  res.json(AdminGetLatestBoxScoreFormatBackfillJobResponse.parse(result));
});

router.post("/admin/box-scores/format-backfill/jobs/:jobId/retry", requireAdmin, async (req, res): Promise<void> => {
  const params = AdminRetryBoxScoreFormatBackfillJobParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid box-score update job ID." });
    return;
  }
  try {
    const job = await retryBoxScoreBackfillJob(params.data.jobId);
    if (!job) {
      res.status(404).json({ error: "Box-score update job not found." });
      return;
    }
    res.status(200).json(AdminRetryBoxScoreFormatBackfillJobResponse.parse(job));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not retry this box-score update.";
    res.status(409).json({ error: message });
  }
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
