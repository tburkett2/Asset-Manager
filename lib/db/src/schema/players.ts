import { pgTable, text, serial, boolean, real, integer, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const playersTable = pgTable("players", {
  id: serial("id").primaryKey(),
  externalId: text("external_id").unique(),
  name: text("name").notNull(),
  team: text("team").notNull(),
  sport: text("sport").notNull(), // NBA, NFL, MLB, WNBA
  position: text("position").notNull(),
  activeStatus: boolean("active_status").notNull().default(true),
  jerseyNumber: text("jersey_number"),
  imageUrl: text("image_url"),
  gamesPlayed: integer("games_played").default(0),
  injuryStatus: text("injury_status").default("active"), // active | questionable | doubtful | out | day-to-day
  injuryNote: text("injury_note"),
  // Basketball averages (NBA/WNBA)
  avgPoints: real("avg_points"),
  avgRebounds: real("avg_rebounds"),
  avgAssists: real("avg_assists"),
  // NFL averages
  avgPassingYards: real("avg_passing_yards"),
  avgRushingYards: real("avg_rushing_yards"),
  avgReceivingYards: real("avg_receiving_yards"),
  // MLB averages
  avgStrikeouts: real("avg_strikeouts"),
  avgHits: real("avg_hits"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertPlayerSchema = createInsertSchema(playersTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertPlayer = z.infer<typeof insertPlayerSchema>;
export type Player = typeof playersTable.$inferSelect;
