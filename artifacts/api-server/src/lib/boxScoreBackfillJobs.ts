import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import {
  boxScoreBackfillJobsTable,
  db,
  playerGameLogsTable,
  pool,
  type BoxScoreBackfillJob,
  type BoxScoreBackfillSport,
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
import {
  getPendingGameBatches,
  mergeProviderResult,
  scopeBackfillTargets,
  SPORT_ORDER,
  toBoxScoreBackfillJobView,
  type BoxScoreBackfillJobView,
} from "./boxScoreBackfillJobUtils";

const WORKER_LOCK_CLASS = 91043;
const WORKER_LOCK_ID = 1;
const START_LOCK_ID = 2;
const GAME_BATCH_SIZE = 10;
const MESSAGE_LIMIT = 2000;
const IMPORTERS: Record<BoxScoreBackfillSport, (fromDate?: string, limit?: number, gameIds?: number[]) => Promise<SportImportResult>> = {
  NBA: importNbaBoxScores,
  WNBA: importWnbaBoxScores,
  NFL: importNflBoxScores,
  MLB: importMlbBoxScores,
};

export class NoBoxScoreBackfillWorkError extends Error {
  constructor() {
    super("There are no fractional point totals or supported completed games to update.");
    this.name = "NoBoxScoreBackfillWorkError";
  }
}

let localWorker: Promise<void> | null = null;
let workerTimer: NodeJS.Timeout | null = null;

function uniqueNumbers(values: number[]): number[] {
  return [...new Set(values)];
}

function countCompleted(completedGameIds: BoxScoreBackfillTargetMap): number {
  return Object.values(completedGameIds).reduce((total, ids) => total + (ids?.length ?? 0), 0);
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
  return job ? toBoxScoreBackfillJobView(job) : null;
}

export async function startBoxScoreBackfillJob(
  scopeSport: BoxScoreBackfillSport | "all" = "all",
): Promise<{ job: BoxScoreBackfillJobView; alreadyRunning: boolean }> {
  const snapshot = await getBackfillSnapshot();
  const allTargetGameIds: BoxScoreBackfillTargetMap = {};
  for (const [sport, data] of snapshot.targets) {
    if (data.gameIds.size) allTargetGameIds[sport] = [...data.gameIds];
  }
  const targetGameIds = scopeBackfillTargets(allTargetGameIds, scopeSport);
  const totalGames = Object.values(targetGameIds).reduce((total, ids) => total + (ids?.length ?? 0), 0);
  const selectedSportWork = scopeSport === "all"
    ? snapshot.fractionalPointRows
    : (snapshot.targets.get(scopeSport)?.gameIds.size ?? 0);

  const started = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${WORKER_LOCK_CLASS}, ${START_LOCK_ID})`);
    const [active] = await tx.select().from(boxScoreBackfillJobsTable)
      .where(inArray(boxScoreBackfillJobsTable.status, ["queued", "running"]))
      .orderBy(asc(boxScoreBackfillJobsTable.id))
      .limit(1);
    if (active) return { job: active, alreadyRunning: true };
    if (!totalGames && !selectedSportWork) throw new NoBoxScoreBackfillWorkError();

    const [job] = await tx.insert(boxScoreBackfillJobsTable).values({
      status: "queued",
      targetGameIds,
      completedGameIds: {},
      initialFractionalPointRows: snapshot.fractionalPointRows,
      initialLogsWithMissingStats: snapshot.bySport
        .filter((item) => scopeSport === "all" || item.sport === scopeSport)
        .reduce((sum, item) => sum + item.logRows, 0),
      initialMissingValues: snapshot.bySport
        .filter((item) => scopeSport === "all" || item.sport === scopeSport)
        .reduce((sum, item) => sum + item.missingValues, 0),
      initialBySport: snapshot.bySport.filter((item) => scopeSport === "all" || item.sport === scopeSport),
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
  return { job: toBoxScoreBackfillJobView(started.job), alreadyRunning: started.alreadyRunning };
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
  return job ? toBoxScoreBackfillJobView(job) : null;
}

async function updateJob(id: number, values: Partial<typeof boxScoreBackfillJobsTable.$inferInsert>): Promise<void> {
  await db.update(boxScoreBackfillJobsTable)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(boxScoreBackfillJobsTable.id, id));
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
    await tx.update(boxScoreBackfillJobsTable).set({
      normalizationDone: true,
      normalizationPlayerIds: playerIds,
      fractionalPointsNormalized: normalizedRows.length,
      updatedAt: new Date(),
    }).where(eq(boxScoreBackfillJobsTable.id, job.id));
    return {
      ...job,
      normalizationDone: true,
      normalizationPlayerIds: playerIds,
      fractionalPointsNormalized: normalizedRows.length,
    };
  });
}

async function processJob(jobId: number): Promise<void> {
  let job = await reloadJob(jobId);
  if (!job) return;
  if (job.status !== "running") {
    await updateJob(jobId, {
      status: "running",
      startedAt: job.startedAt ?? new Date(),
      failureMessage: null,
      completedAt: null,
    });
    job = {
      ...job,
      status: "running",
      startedAt: job.startedAt ?? new Date(),
      failureMessage: null,
      completedAt: null,
    };
  }

  try {
    job = await normalizePoints(job);
    if (!job.propsRecalculated) {
      for (const playerId of job.normalizationPlayerIds ?? []) await recalcPlayerProps(playerId);
      await updateJob(jobId, { propsRecalculated: true });
      job = { ...job, propsRecalculated: true };
    }

    for (const sport of SPORT_ORDER) {
      const targetIds = job.targetGameIds[sport] ?? [];
      if (!targetIds.length) continue;
      await updateJob(jobId, { currentSport: sport });
      job = { ...job, currentSport: sport };

      let completed = new Set(job.completedGameIds[sport] ?? []);
      const pendingBatches = getPendingGameBatches(targetIds, [...completed], GAME_BATCH_SIZE);
      for (const pendingBatch of pendingBatches) {
        const result = await IMPORTERS[sport](undefined, pendingBatch.length, pendingBatch);
        const nextCompletedIds = uniqueNumbers([...completed, ...pendingBatch]);
        const nextCompletedMap: BoxScoreBackfillTargetMap = {
          ...job.completedGameIds,
          [sport]: nextCompletedIds,
        };
        const nextProviderResults = mergeProviderResult(job.providerResults ?? [], result);
        await updateJob(jobId, {
          completedGameIds: nextCompletedMap,
          processedGames: countCompleted(nextCompletedMap),
          providerResults: nextProviderResults,
        });
        job = {
          ...job,
          completedGameIds: nextCompletedMap,
          processedGames: countCompleted(nextCompletedMap),
          providerResults: nextProviderResults,
        };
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
    const rootError = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    const message = rootError instanceof Error ? rootError.message : "Box-score backfill failed unexpectedly.";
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
