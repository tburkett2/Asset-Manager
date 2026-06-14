import cron from "node-cron";
import { refreshAllOdds } from "./oddsService";
import { logger } from "./logger";

export function startCronJobs() {
  // Refresh odds every 2 hours
  cron.schedule("0 */2 * * *", async () => {
    logger.info("Cron: starting odds refresh");
    const total = await refreshAllOdds("cron");
    logger.info({ total }, "Cron: odds refresh complete");
  });

  logger.info("Cron jobs started (odds refresh every 2h)");
}
