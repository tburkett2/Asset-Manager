import { pgTable, text, integer, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const leagueFeedBaselinesTable = pgTable("league_feed_baselines", {
  externalId: text("external_id").primaryKey(),
  entity: text("entity").notNull(),
  rowId: integer("row_id").notNull(),
  baseline: jsonb("baseline").notNull(),
});
export const insertLeagueFeedBaselineSchema = createInsertSchema(leagueFeedBaselinesTable);
export type InsertLeagueFeedBaseline = z.infer<typeof insertLeagueFeedBaselineSchema>;
