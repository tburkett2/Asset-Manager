import cron from "node-cron";
import { refreshAllOdds } from "./oddsService";
import { logger } from "./logger";

export function startCronJobs() {
  const refresh = async (triggeredBy: string) => {
    try {
      const total = await refreshAllOdds(triggeredBy);
      logger.info({ total, triggeredBy }, "Scheduled odds refresh complete");
    } catch {
      logger.error({ triggeredBy, reason: "scheduler_failed" }, "Odds refresh failed; will retry next tick");
    }
  };
  // Discovery is cheap; the shared scheduler chooses due events within budget.
  cron.schedule("*/5 * * * *", () => refresh("cron"));

  // Run once shortly after startup to populate fresh data
  setTimeout(() => void refresh("startup"), 10000);

  logger.info("Cron jobs started (quota-aware odds capture every 5 minutes)");
}
