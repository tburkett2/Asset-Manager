import { pgTable, text, serial, real, timestamp, index, uniqueIndex, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Append-only observations, independent of cache expiry and roster/game deletion.
// Provider identity is retained even when no unambiguous local match exists.
export const oddsArchiveTable = pgTable("odds_archive", {
  id: serial("id").primaryKey(),
  source: text("source").notNull(),
  sport: text("sport").notNull(),
  eventId: text("event_id").notNull(),
  homeTeam: text("home_team").notNull(),
  awayTeam: text("away_team").notNull(),
  commenceTime: timestamp("commence_time", { withTimezone: true }).notNull(),
  playerName: text("player_name").notNull(),
  market: text("market").notNull(),
  statType: text("stat_type").notNull(),
  lineNumber: real("line_number").notNull(),
  overPrice: real("over_price"),
  underPrice: real("under_price"),
  bookmaker: text("bookmaker").notNull(),
  capturedAt: timestamp("captured_at", { withTimezone: true }).notNull(),
  sourceUpdatedAt: timestamp("source_updated_at", { withTimezone: true }),
}, (t) => [
  index("odds_archive_sport_start_idx").on(t.sport, t.commenceTime),
  uniqueIndex("odds_archive_observation_uniq").on(t.source, t.sport, t.eventId, t.playerName, t.market, t.bookmaker, t.lineNumber, t.capturedAt),
  check("odds_archive_pregame", sql`${t.capturedAt} < ${t.commenceTime}`),
]);

export const insertOddsArchiveSchema = createInsertSchema(oddsArchiveTable).omit({ id: true });
export type InsertOddsArchive = z.infer<typeof insertOddsArchiveSchema>;
export type OddsArchive = typeof oddsArchiveTable.$inferSelect;
