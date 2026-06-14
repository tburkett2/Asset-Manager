import { Router, type IRouter } from "express";
import healthRouter from "./health";
import playersRouter from "./players";
import gamesRouter from "./games";
import propLinesRouter from "./propLines";
import dashboardRouter from "./dashboard";
import savedPlayersRouter from "./savedPlayers";

const router: IRouter = Router();

router.use(healthRouter);
router.use(playersRouter);
router.use(gamesRouter);
router.use(propLinesRouter);
router.use(dashboardRouter);
router.use(savedPlayersRouter);

export default router;
