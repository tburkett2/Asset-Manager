import cron from "node-cron";
import { refreshAllOdds } from "./oddsService";
import { logger } from "./logger";
import { importNbaSchedule, importWnbaSchedule, importNbaBoxScores, importWnbaBoxScores } from "./dataImport";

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
  let boxScoresRunning = false;
  // Recheck recent finished basketball games for delayed feeds and stat corrections.
  cron.schedule("17 */2 * * *", async () => {
    if (boxScoresRunning) return;
    boxScoresRunning = true;
    try {
      const from = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
      for (const [schedule, boxScores] of [
        [importNbaSchedule, importNbaBoxScores],
        [importWnbaSchedule, importWnbaBoxScores],
      ] as const) {
        await schedule(from);
        const result = await boxScores(from, 40);
        logger.info({ result }, "Scheduled basketball box score refresh");
      }
    } catch (err) {
      logger.error({ err }, "Basketball refresh failed; retrying next interval");
    } finally { boxScoresRunning = false; }
  });

  // Run once shortly after startup to populate fresh data
  setTimeout(() => void refresh("startup"), 10000);

  logger.info("Cron jobs started (quota-aware odds capture every 5 minutes)");
}
