import { pgTable, text, serial, real, timestamp, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const oddsCacheTable = pgTable("odds_cache", {
  id: serial("id").primaryKey(),
  sport: text("sport").notNull(),
  eventId: text("event_id").notNull(),
  homeTeam: text("home_team").notNull(),
  awayTeam: text("away_team").notNull(),
  commenceTime: timestamp("commence_time", { withTimezone: true }),
  playerName: text("player_name"),
  market: text("market"), // player_points, player_rebounds, etc.
  statType: text("stat_type"),
  lineNumber: real("line_number"),
  overPrice: real("over_price"),   // American odds
  underPrice: real("under_price"),
  bookmaker: text("bookmaker"),
  rawData: jsonb("raw_data"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});

export const oddsRefreshLogTable = pgTable("odds_refresh_log", {
  id: serial("id").primaryKey(),
  sport: text("sport"),
  status: text("status").notNull(), // success, error
  recordsFetched: serial("records_fetched"),
  errorMessage: text("error_message"),
  triggeredBy: text("triggered_by").notNull().default("cron"), // cron, admin
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertOddsCacheSchema = createInsertSchema(oddsCacheTable).omit({ id: true });
export type InsertOddsCache = z.infer<typeof insertOddsCacheSchema>;
export type OddsCache = typeof oddsCacheTable.$inferSelect;
