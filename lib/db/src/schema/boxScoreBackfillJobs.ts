import { pgTable, serial, text, integer, boolean, jsonb, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export type BoxScoreBackfillSport = "NBA" | "WNBA" | "NFL" | "MLB";
export type BoxScoreBackfillTargetMap = Partial<Record<BoxScoreBackfillSport, number[]>>;
export type BoxScoreBackfillSportPreview = {
  sport: BoxScoreBackfillSport;
  games: number;
  logRows: number;
  missingValues: number;
};
export type BoxScoreBackfillProviderResult = {
  sport: BoxScoreBackfillSport;
  type: "boxscores";
  synced: number;
  errors: number;
  addedValues?: number | null;
  addedByStat?: Record<string, number> | null;
  message?: string;
};
export type BoxScoreBackfillError = {
  sport: BoxScoreBackfillSport;
  gameIds: number[];
  message: string;
};

export const boxScoreBackfillJobsTable = pgTable("box_score_backfill_jobs", {
  id: serial("id").primaryKey(),
  status: text("status", { enum: ["queued", "running", "completed", "failed"] })
    .notNull()
    .default("queued"),
  targetGameIds: jsonb("target_game_ids").$type<BoxScoreBackfillTargetMap>().notNull(),
  completedGameIds: jsonb("completed_game_ids").$type<BoxScoreBackfillTargetMap>().notNull().default({}),
  initialFractionalPointRows: integer("initial_fractional_point_rows").notNull(),
  initialLogsWithMissingStats: integer("initial_logs_with_missing_stats").notNull(),
  initialMissingValues: integer("initial_missing_values").notNull(),
  initialBySport: jsonb("initial_by_sport").$type<BoxScoreBackfillSportPreview[]>().notNull().default([]),
  totalGames: integer("total_games").notNull(),
  processedGames: integer("processed_games").notNull().default(0),
  currentSport: text("current_sport"),
  fractionalPointsNormalized: integer("fractional_points_normalized").notNull().default(0),
  normalizationPlayerIds: jsonb("normalization_player_ids").$type<number[]>().notNull().default([]),
  normalizationDone: boolean("normalization_done").notNull().default(false),
  propsRecalculated: boolean("props_recalculated").notNull().default(false),
  providerResults: jsonb("provider_results").$type<BoxScoreBackfillProviderResult[]>().notNull().default([]),
  errors: jsonb("errors").$type<BoxScoreBackfillError[]>().notNull().default([]),
  remainingFractionalPointRows: integer("remaining_fractional_point_rows"),
  remainingLogsWithMissingStats: integer("remaining_logs_with_missing_stats"),
  remainingBySport: jsonb("remaining_by_sport").$type<BoxScoreBackfillSportPreview[]>().notNull().default([]),
  message: text("message"),
  failureMessage: text("failure_message"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

export const insertBoxScoreBackfillJobSchema = createInsertSchema(boxScoreBackfillJobsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertBoxScoreBackfillJob = z.infer<typeof insertBoxScoreBackfillJobSchema>;
export type BoxScoreBackfillJob = typeof boxScoreBackfillJobsTable.$inferSelect;
