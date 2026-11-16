import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import {
  boxScoreBackfillJobsTable,
  db,
  gamesTable,
  playerGameLogsTable,
  pool,
  type BoxScoreBackfillError,
  type BoxScoreBackfillJob,
  type BoxScoreBackfillProviderResult,
  type BoxScoreBackfillSport,
  type BoxScoreBackfillSportPreview,
  type BoxScoreBackfillTargetMap,
} from "@workspace/db";
import {
  importMlbBoxScores,
  importNbaBoxScores,
  importNflBoxScores,
  importWnbaBoxScores,
  type SportImportResult,
} from "./dataImport";
import { getBackfillSnapshot } from "./boxScoreBackfill";
import { recalcPlayerProps } from "./recalc";
import { logger } from "./logger";

const WORKER_LOCK_CLASS = 91043;
const WORKER_LOCK_ID = 1;
const START_LOCK_ID = 2;
const GAME_BATCH_SIZE = 10;
const MESSAGE_LIMIT = 2000;
const SPORT_ORDER: BoxScoreBackfillSport[] = ["NBA", "WNBA", "NFL", "MLB"];
const IMPORTERS: Record<BoxScoreBackfillSport, (fromDate?: string, limit?: number, gameIds?: number[]) => Promise<SportImportResult>> = {
  NBA: importNbaBoxScores,
  WNBA: importWnbaBoxScores,
  NFL: importNflBoxScores,
  MLB: importMlbBoxScores,
};

export type BoxScoreBackfillJobView = {
  id: number;
  status: "queued" | "running" | "completed" | "failed";
  totalGames: number;
  processedGames: number;
  progressPercent: number;
  currentSport: string | null;
  initialFractionalPointRows: number;
  initialLogsWithMissingStats: number;
  initialMissingValues: number;
  initialBySport: BoxScoreBackfillSportPreview[];
  fractionalPointsNormalized: number;
  providerResults: BoxScoreBackfillProviderResult[];
  errors: BoxScoreBackfillError[];
  remainingFractionalPointRows: number | null;
  remainingLogsWithMissingStats: number | null;
  remainingBySport: BoxScoreBackfillSportPreview[];
  message: string | null;
  failureMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  sportProgress: Array<{ sport: BoxScoreBackfillSport; games: number; processedGames: number }>;
};

let localWorker: Promise<void> | null = null;
let workerTimer: NodeJS.Timeout | null = null;

function uniqueNumbers(values: number[]): number[] {
  return [...new Set(values)];
}

function countCompleted(completedGameIds: BoxScoreBackfillTargetMap): number {
  return Object.values(completedGameIds).reduce((total, ids) => total + (ids?.length ?? 0), 0);
}

function getJobView(job: BoxScoreBackfillJob): BoxScoreBackfillJobView {
  const targets = job.targetGameIds ?? {};
  const completed = job.completedGameIds ?? {};
  const sportProgress = SPORT_ORDER.flatMap((sport) => {
    const games = targets[sport] ?? [];
    if (!games.length) return [];
    const completedIds = new Set(completed[sport] ?? []);
    return [{ sport, games: games.length, processedGames: games.filter((id) => completedIds.has(id)).length }];
  });
  const processedGames = sportProgress.reduce((sum, item) => sum + item.processedGames, 0);

  return {
    id: job.id,
    status: job.status,
    totalGames: job.totalGames,
    processedGames,
    progressPercent: job.totalGames ? Math.floor((processedGames / job.totalGames) * 100) : 100,
    currentSport: job.currentSport,
    initialFractionalPointRows: job.initialFractionalPointRows,
    initialLogsWithMissingStats: job.initialLogsWithMissingStats,
    initialMissingValues: job.initialMissingValues,
    initialBySport: job.initialBySport ?? [],
    fractionalPointsNormalized: job.fractionalPointsNormalized,
    providerResults: job.providerResults ?? [],
    errors: job.errors ?? [],
    remainingFractionalPointRows: job.remainingFractionalPointRows,
    remainingLogsWithMissingStats: job.remainingLogsWithMissingStats,
    remainingBySport: job.remainingBySport ?? [],
    message: job.message,
    failureMessage: job.failureMessage,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
    sportProgress,
  };
}

async function findActiveJob(): Promise<BoxScoreBackfillJob | undefined> {
  const [job] = await db.select().from(boxScoreBackfillJobsTable)
    .where(inArray(boxScoreBackfillJobsTable.status, ["queued", "running"]))
    .orderBy(asc(boxScoreBackfillJobsTable.id))
    .limit(1);
  return job;
}

export async function getLatestBoxScoreBackfillJob(): Promise<BoxScoreBackfillJobView | null> {
  const [job] = await db.select().from(boxScoreBackfillJobsTable)
    .orderBy(desc(boxScoreBackfillJobsTable.id))
    .limit(1);
  return job ? getJobView(job) : null;
}

export async function startBoxScoreBackfillJob(): Promise<{ job: BoxScoreBackfillJobView; alreadyRunning: boolean }> {
  const snapshot = await getBackfillSnapshot();
  const targetGameIds: BoxScoreBackfillTargetMap = {};
  for (const [sport, data] of snapshot.targets) {
    if (data.gameIds.size) targetGameIds[sport] = [...data.gameIds];
  }
  const totalGames = Object.values(targetGameIds).reduce((total, ids) => total + (ids?.length ?? 0), 0);
  if (!totalGames && !snapshot.fractionalPointRows) {
    throw new Error("There are no fractional point totals or supported completed games to update.");
  }

  const started = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${WORKER_LOCK_CLASS}, ${START_LOCK_ID})`);
    const [active] = await tx.select().from(boxScoreBackfillJobsTable)
      .where(inArray(boxScoreBackfillJobsTable.status, ["queued", "running"]))
      .orderBy(asc(boxScoreBackfillJobsTable.id))
      .limit(1);
    if (active) return { job: active, alreadyRunning: true };

    const [job] = await tx.insert(boxScoreBackfillJobsTable).values({
      status: "queued",
      targetGameIds,
      completedGameIds: {},
      initialFractionalPointRows: snapshot.fractionalPointRows,
      initialLogsWithMissingStats: snapshot.logsWithMissingStats,
      initialMissingValues: snapshot.bySport.reduce((sum, item) => sum + item.missingValues, 0),
      initialBySport: snapshot.bySport,
      totalGames,
      processedGames: 0,
      currentSport: null,
      normalizationDone: false,
      propsRecalculated: false,
      normalizationPlayerIds: [],
      fractionalPointsNormalized: 0,
      providerResults: [],
      errors: [],
      remainingBySport: [],
    }).returning();
    return { job, alreadyRunning: false };
  });

  wakeBoxScoreBackfillWorker();
  return { job: getJobView(started.job), alreadyRunning: started.alreadyRunning };
}

export async function retryBoxScoreBackfillJob(id: number): Promise<BoxScoreBackfillJobView | null> {
  const job = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${WORKER_LOCK_CLASS}, ${START_LOCK_ID})`);
    const [existing] = await tx.select().from(boxScoreBackfillJobsTable)
      .where(eq(boxScoreBackfillJobsTable.id, id))
      .limit(1);
    if (!existing) return null;
    if (existing.status !== "failed") {
      throw new Error(existing.status === "running" || existing.status === "queued"
        ? "This box-score update is already active."
        : "Only a failed box-score update can be retried.");
    }
    const [updated] = await tx.update(boxScoreBackfillJobsTable).set({
      status: "queued",
      failureMessage: null,
      completedAt: null,
      currentSport: null,
      updatedAt: new Date(),
    }).where(eq(boxScoreBackfillJobsTable.id, id)).returning();
    return updated;
  });
  if (job) wakeBoxScoreBackfillWorker();
  return job ? getJobView(job) : null;
}

async function updateJob(id: number, values: Partial<typeof boxScoreBackfillJobsTable.$inferInsert>): Promise<BoxScoreBackfillJob | undefined> {
  const [job] = await db.update(boxScoreBackfillJobsTable)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(boxScoreBackfillJobsTable.id, id))
    .returning();
  return job;
}

async function reloadJob(id: number): Promise<BoxScoreBackfillJob | undefined> {
  const [job] = await db.select().from(boxScoreBackfillJobsTable)
    .where(eq(boxScoreBackfillJobsTable.id, id))
    .limit(1);
  return job;
}

async function normalizePoints(job: BoxScoreBackfillJob): Promise<BoxScoreBackfillJob> {
  if (job.normalizationDone) return job;
  return db.transaction(async (tx) => {
    const normalizedRows = await tx.update(playerGameLogsTable)
      .set({ points: sql`trunc(${playerGameLogsTable.points})` })
      .where(and(
        isNotNull(playerGameLogsTable.points),
        sql`${playerGameLogsTable.points} <> trunc(${playerGameLogsTable.points})`,
      ))
      .returning({ playerId: playerGameLogsTable.playerId });
    const playerIds = uniqueNumbers(normalizedRows.map((row) => row.playerId));
    const [updated] = await tx.update(boxScoreBackfillJobsTable).set({
      normalizationDone: true,
      normalizationPlayerIds: playerIds,
      fractionalPointsNormalized: normalizedRows.length,
      updatedAt: new Date(),
    }).where(eq(boxScoreBackfillJobsTable.id, job.id)).returning();
    return updated;
  });
}

function mergeProviderResult(
  providerResults: BoxScoreBackfillProviderResult[],
  result: SportImportResult,
): BoxScoreBackfillProviderResult[] {
  const existing = providerResults.find((item) => item.sport === result.sport);
  const messageParts = [existing?.message, result.message].filter(Boolean) as string[];
  const message = messageParts.join("\n").slice(0, MESSAGE_LIMIT) || undefined;
  const next: BoxScoreBackfillProviderResult = {
    sport: result.sport as BoxScoreBackfillSport,
    type: "boxscores",
    synced: (existing?.synced ?? 0) + result.synced,
    errors: (existing?.errors ?? 0) + result.errors,
    ...(message ? { message } : {}),
  };
  return [...providerResults.filter((item) => item.sport !== result.sport), next]
    .sort((a, b) => SPORT_ORDER.indexOf(a.sport) - SPORT_ORDER.indexOf(b.sport));
}

async function processJob(jobId: number): Promise<void> {
  let job = await reloadJob(jobId);
  if (!job) return;
  if (job.status !== "running") {
    job = await updateJob(jobId, {
      status: "running",
      startedAt: job.startedAt ?? new Date(),
      failureMessage: null,
      completedAt: null,
    }) ?? job;
  }

  try {
    job = await normalizePoints(job);
    if (!job.propsRecalculated) {
      for (const playerId of job.normalizationPlayerIds ?? []) await recalcPlayerProps(playerId);
      job = await updateJob(jobId, { propsRecalculated: true }) ?? job;
    }

    for (const sport of SPORT_ORDER) {
      const targetIds = job.targetGameIds[sport] ?? [];
      if (!targetIds.length) continue;
      job = await updateJob(jobId, { currentSport: sport }) ?? job;

      let completed = new Set(job.completedGameIds[sport] ?? []);
      for (let index = 0; index < targetIds.length; index += GAME_BATCH_SIZE) {
        const pendingBatch = targetIds.slice(index, index + GAME_BATCH_SIZE).filter((id) => !completed.has(id));
        if (!pendingBatch.length) continue;

        const result = await IMPORTERS[sport](undefined, pendingBatch.length, pendingBatch);
        const nextCompletedIds = uniqueNumbers([...completed, ...pendingBatch]);
        const nextCompletedMap: BoxScoreBackfillTargetMap = {
          ...job.completedGameIds,
          [sport]: nextCompletedIds,
        };
        const nextProviderResults = mergeProviderResult(job.providerResults ?? [], result);
        job = await updateJob(jobId, {
          completedGameIds: nextCompletedMap,
          processedGames: countCompleted(nextCompletedMap),
          providerResults: nextProviderResults,
        }) ?? job;
        completed = new Set(nextCompletedIds);
        logger.info({
          jobId,
          sport,
          completedGames: job.processedGames,
          totalGames: job.totalGames,
          syncedLogs: result.synced,
          feedErrors: result.errors,
        }, "Box-score backfill progress saved");
      }
    }

    const remaining = await getBackfillSnapshot();
    const remainingBySport = remaining.bySport;
    await updateJob(jobId, {
      status: "completed",
      currentSport: null,
      remainingFractionalPointRows: remaining.fractionalPointRows,
      remainingLogsWithMissingStats: remaining.logsWithMissingStats,
      remainingBySport,
      message: "Fractional points were truncated toward zero. Available MLB, NFL, NBA, and WNBA feeds filled only missing stats; existing non-null and manually edited values were preserved. Unsupported leagues and unavailable provider data remain unchanged.",
      completedAt: new Date(),
    });
    logger.info({ jobId }, "Box-score backfill completed");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Box-score backfill failed unexpectedly.";
    await updateJob(jobId, {
      status: "failed",
      failureMessage: message.slice(0, MESSAGE_LIMIT),
      completedAt: new Date(),
    }).catch((persistError) => {
      logger.error({ jobId, err: persistError }, "Could not persist box-score backfill failure");
    });
    logger.error({ jobId, err: error }, "Box-score backfill failed");
  }
}

async function runWorkerCycle(): Promise<void> {
  if (localWorker) return localWorker;
  localWorker = (async () => {
    const client = await pool.connect();
    let locked = false;
    try {
      const result = await client.query("SELECT pg_try_advisory_lock($1, $2) AS locked", [WORKER_LOCK_CLASS, WORKER_LOCK_ID]);
      locked = result.rows[0]?.locked === true;
      if (!locked) return;
      const job = await findActiveJob();
      if (job) await processJob(job.id);
    } catch (error) {
      logger.error({ err: error }, "Box-score backfill worker cycle failed");
    } finally {
      if (locked) {
        await client.query("SELECT pg_advisory_unlock($1, $2)", [WORKER_LOCK_CLASS, WORKER_LOCK_ID]).catch((error) => {
          logger.warn({ err: error }, "Could not release box-score backfill worker lock");
        });
      }
      client.release();
    }
  })().finally(() => {
    localWorker = null;
  });
  return localWorker;
}

export function wakeBoxScoreBackfillWorker(): void {
  void runWorkerCycle();
}

export function startBoxScoreBackfillWorker(): void {
  if (workerTimer) return;
  wakeBoxScoreBackfillWorker();
  workerTimer = setInterval(wakeBoxScoreBackfillWorker, 5000);
  workerTimer.unref();
  logger.info("Box-score backfill worker started");
}
