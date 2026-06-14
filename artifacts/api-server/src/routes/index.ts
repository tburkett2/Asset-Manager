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

const router: IRouter = Router();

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

export default router;
