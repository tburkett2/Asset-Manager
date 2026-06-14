import { pgTable, text, serial, integer, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const savedPlayersTable = pgTable("saved_players", {
  id: serial("id").primaryKey(),
  userId: text("user_id").notNull(), // Clerk user ID
  playerId: integer("player_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertSavedPlayerSchema = createInsertSchema(savedPlayersTable).omit({ id: true, createdAt: true });
export type InsertSavedPlayer = z.infer<typeof insertSavedPlayerSchema>;
export type SavedPlayer = typeof savedPlayersTable.$inferSelect;
