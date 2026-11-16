import app from "./app";
import { logger } from "./lib/logger";
import { startCronJobs } from "./lib/cron";
import { normalizePlayerTeams } from "./lib/migrations";
import { ensureBoxScoreImportSchema } from "./lib/boxScoreStore";
import { ensureAdditionalLeagues } from "./lib/additionalLeagues";
import { ensureLeagueFeedSchema } from "./lib/leagueFeedStore";
import { startBoxScoreBackfillWorker } from "./lib/boxScoreBackfillJobs";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

ensureBoxScoreImportSchema().then(() => ensureLeagueFeedSchema()).then(ensureAdditionalLeagues).then(() => app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  normalizePlayerTeams().catch(() => {});
  startCronJobs();
  startBoxScoreBackfillWorker();
})).catch(err => {
  logger.error({ err }, "Database startup setup failed");
  process.exit(1);
});
