import { pgTable, text, serial, integer, real, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const propLinesTable = pgTable("prop_lines", {
  id: serial("id").primaryKey(),
  playerId: integer("player_id").notNull(),
  statType: text("stat_type").notNull(), // points, rebounds, assists, passing_yards, etc.
  lineNumber: real("line_number").notNull(),
  calculatedOverProb: real("calculated_over_prob").notNull(), // 0-100
  calculatedUnderProb: real("calculated_under_prob").notNull(), // 0-100
  hitRateLast5: real("hit_rate_last_5").notNull().default(0), // 0-1
  hitRateLast10: real("hit_rate_last_10").notNull().default(0), // 0-1
  hitRateLast20: real("hit_rate_last_20").notNull().default(0), // 0-1
  avgStatValue: real("avg_stat_value"),
  confidence: text("confidence").notNull().default("MEDIUM"), // HIGH, MEDIUM, LOW
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertPropLineSchema = createInsertSchema(propLinesTable).omit({ id: true, createdAt: true });
export type InsertPropLine = z.infer<typeof insertPropLineSchema>;
export type PropLine = typeof propLinesTable.$inferSelect;
