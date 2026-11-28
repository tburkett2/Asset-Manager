import { Router, type IRouter } from "express";
import healthRouter from "./health";
import playersRouter from "./players";
import gamesRouter from "./games";
import propLinesRouter from "./propLines";
import dashboardRouter from "./dashboard";
import savedPlayersRouter from "./savedPlayers";
import userRoleRouter from "./userRole";
import leagueAdminRouter from "./leagueAdmin";
import playerAdminRouter from "./playerAdmin";
import leaderboardsRouter from "./leaderboards";
import oddsRouter from "./odds";
import aiRouter from "./ai";
import paymentsRouter from "./payments";
import betsRouter from "./bets";
import teamMatchupRouter from "./teamMatchup";
import aiSeedRouter from "./aiSeed";
import playerDedupRouter from "./playerDedup";
import espnRosterRouter from "./espnRoster";
import dataImportRouter from "./dataImport";
import standingsRouter from "./standings";
import teamDetailRouter from "./teamDetail";
import gameAdminRouter from "./gameAdmin";
import gamePlayByPlayRouter from "./gamePlayByPlay";
import wnbaTeamDiffRouter from "./wnbaTeamDiff";
import businessRouter from "./business";
import { fullTeamNamesInResponse } from "../lib/teamNames";

const router: IRouter = Router();
router.use((req, res, next) => {
  const json = res.json.bind(res);
  res.json = ((body: unknown) => json(fullTeamNamesInResponse(body,
    res.locals.teamSport ?? (typeof req.params["sport"] === "string" ? req.params["sport"]
      : typeof req.query.sport === "string" ? req.query.sport : "")))) as typeof res.json;
  next();
});

router.use(healthRouter);
router.use(playersRouter);
router.use(gamesRouter);
router.use(propLinesRouter);
router.use(dashboardRouter);
router.use(savedPlayersRouter);
router.use(userRoleRouter);
router.use(leagueAdminRouter);
router.use(playerAdminRouter);
router.use(leaderboardsRouter);
router.use(oddsRouter);
router.use(aiRouter);
router.use(paymentsRouter);
router.use(betsRouter);
router.use(teamMatchupRouter);
router.use(aiSeedRouter);
router.use(playerDedupRouter);
router.use(espnRosterRouter);
router.use(dataImportRouter);
router.use(standingsRouter);
router.use(teamDetailRouter);
router.use(gameAdminRouter);
router.use(gamePlayByPlayRouter);
router.use(wnbaTeamDiffRouter);
router.use(businessRouter);

export default router;
