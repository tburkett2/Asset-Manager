import cron from "node-cron";
import { refreshAllOdds } from "./oddsService";
import { logger } from "./logger";

export function startCronJobs() {
  // Refresh odds every 12 hours
  cron.schedule("0 */12 * * *", async () => {
    logger.info("Cron: starting odds refresh");
    const total = await refreshAllOdds("cron");
    logger.info({ total }, "Cron: odds refresh complete");
  });

  // Run once shortly after startup to populate fresh data
  setTimeout(async () => {
    logger.info("Startup: starting initial odds refresh");
    const total = await refreshAllOdds("startup");
    logger.info({ total }, "Startup: initial odds refresh complete");
  }, 10000);

  logger.info("Cron jobs started (odds refresh every 12h)");
}
