import { Router, type IRouter } from "express";
import { requireAdmin } from "../lib/roleAuth";
import {
  importMlbPlayers, importNflPlayers, importNbaPlayers, importWnbaPlayers,
  importMlbSchedule, importNflSchedule, importNbaSchedule, importWnbaSchedule,
  importAll,
} from "../lib/dataImport";

const router: IRouter = Router();

router.post("/admin/import/players/:sport", requireAdmin, async (req, res): Promise<void> => {
  const sport = (req.params["sport"] as string).toUpperCase();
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
  switch (sport) {
    case "MLB":  res.json(await importMlbSchedule());  return;
    case "NFL":  res.json(await importNflSchedule());  return;
    case "NBA":  res.json(await importNbaSchedule());  return;
    case "WNBA": res.json(await importWnbaSchedule()); return;
    default:     res.status(400).json({ error: `Unknown sport: ${sport}. Valid: MLB, NFL, NBA, WNBA` }); return;
  }
});

router.post("/admin/import/all", requireAdmin, async (_req, res): Promise<void> => {
  const result = await importAll();
  res.json(result);
});

export default router;
