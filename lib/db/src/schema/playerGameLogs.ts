import { pgTable, text, serial, integer, real, timestamp, date, uniqueIndex, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const playerGameLogsTable = pgTable("player_game_logs", {
  id: serial("id").primaryKey(),
  playerId: integer("player_id").notNull(),
  gameId: integer("game_id").notNull(),

  gameDate: date("game_date", { mode: "string" }).notNull(),
  opponent: text("opponent").notNull(),
  homeAway: text("home_away").notNull().default("home"), // home or away
  minutesPlayed: real("minutes_played"),
  // Basketball (NBA/WNBA)
  points: real("points"),
  rebounds: real("rebounds"),
  assists: real("assists"),
  steals: real("steals"),
  blocks: real("blocks"),
  threePointersMade: real("three_pointers_made"),
  fieldGoalAttempts: real("field_goal_attempts"),
  fieldGoalsMade: real("field_goals_made"),
  turnovers: real("turnovers"),
  threePointAttempts: real("three_point_attempts"),
  freeThrowsMade: real("free_throws_made"),
  freeThrowAttempts: real("free_throw_attempts"),
  offensiveRebounds: real("offensive_rebounds"),
  defensiveRebounds: real("defensive_rebounds"),
  personalFouls: real("personal_fouls"),
  plusMinus: real("plus_minus"),
  // NFL
  passingYards: real("passing_yards"),
  passingTouchdowns: real("passing_touchdowns"),
  rushingYards: real("rushing_yards"),
  rushingTouchdowns: real("rushing_touchdowns"),
  receivingYards: real("receiving_yards"),
  receptions: real("receptions"),
  receivingTouchdowns: real("receiving_touchdowns"),
  interceptions: real("interceptions"),
  // MLB
  atBats: real("at_bats"),
  hits: real("hits"),
  homeRuns: real("home_runs"),
  rbi: real("rbi"),
  strikeoutsAsHitter: real("strikeouts_as_hitter"),
  walks: real("walks"),
  inningsPitched: real("innings_pitched"),
  strikeoutsAsPitcher: real("strikeouts_as_pitcher"),
  earnedRuns: real("earned_runs"),
  importBaseline: jsonb("import_baseline").$type<{
    source: string; checkedAt: string; values: Record<string, number>; protectedFields: string[];
  }>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("player_game_logs_player_game_idx").on(table.playerId, table.gameId),
]);

export const insertPlayerGameLogSchema = createInsertSchema(playerGameLogsTable).omit({ id: true, createdAt: true, importBaseline: true });
export type InsertPlayerGameLog = z.infer<typeof insertPlayerGameLogSchema>;
export type PlayerGameLog = typeof playerGameLogsTable.$inferSelect;
