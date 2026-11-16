import { pgTable, text, serial, boolean, integer, timestamp, date, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const gamesTable = pgTable("games", {
  id: serial("id").primaryKey(),
  externalId: text("external_id").unique(),
  sport: text("sport").notNull(),
  // Season is the starting year (NBA 2025-26 = 2025). Null means unverified.
  season: integer("season"),
  phase: text("phase", { enum: ["preseason", "regular", "postseason", "exhibition", "unknown"] }).notNull().default("unknown"),
  date: date("date", { mode: "string" }).notNull(),
  homeTeam: text("home_team").notNull(),
  awayTeam: text("away_team").notNull(),
  homeScore: integer("home_score"),
  awayScore: integer("away_score"),
  isCompleted: boolean("is_completed").notNull().default(false),
  adminVerified: boolean("admin_verified").notNull().default(false),
  status: text("status").notNull().default("scheduled"),
  venue: text("venue"),
  startTime: timestamp("start_time", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("games_sport_date_teams_uniq").on(t.sport, t.date, t.homeTeam, t.awayTeam),
]);

export const insertGameSchema = createInsertSchema(gamesTable).omit({ id: true, createdAt: true });
export type InsertGame = z.infer<typeof insertGameSchema>;
export type Game = typeof gamesTable.$inferSelect;
