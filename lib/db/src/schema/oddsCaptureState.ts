import { pgTable, text, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Singleton scheduler checkpoint, protected by a PostgreSQL advisory lock.
export const oddsCaptureStateTable = pgTable("odds_capture_state", {
  key: text("key").primaryKey(),
  state: jsonb("state").notNull(),
});
export const insertOddsCaptureStateSchema = createInsertSchema(oddsCaptureStateTable);
export type InsertOddsCaptureState = z.infer<typeof insertOddsCaptureStateSchema>;
export type OddsCaptureState = typeof oddsCaptureStateTable.$inferSelect;
