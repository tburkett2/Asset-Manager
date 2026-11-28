import { createInsertSchema } from "drizzle-zod";
import { index, integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { gamesTable } from "./games";
import { playersTable } from "./players";

export const gamePlayByPlayTable = pgTable("game_play_by_play", {
  id: serial("id").primaryKey(),
  gameId: integer("game_id").notNull().references(() => gamesTable.id, { onDelete: "cascade" }),
  segment: text("segment").notNull(),
  sequence: integer("sequence").notNull(),
  gameClock: text("game_clock"),
  description: text("description").notNull(),
  team: text("team"),
  playerId: integer("player_id").references(() => playersTable.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, table => [
  index("game_play_by_play_game_sequence_idx").on(table.gameId, table.sequence, table.id),
  index("game_play_by_play_player_id_idx").on(table.playerId),
]);

export const insertGamePlayByPlaySchema = createInsertSchema(gamePlayByPlayTable)
  .omit({ id: true, createdAt: true, updatedAt: true });
export type InsertGamePlayByPlay = typeof gamePlayByPlayTable.$inferInsert;
export type GamePlayByPlay = typeof gamePlayByPlayTable.$inferSelect;
