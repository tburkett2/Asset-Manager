import { pgTable, serial, text, real, integer, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const teamMetricsTable = pgTable("team_metrics", {
  id: serial("id").primaryKey(),
  team: text("team").notNull(),
  sport: text("sport").notNull(),
  season: text("season").notNull().default("2024-25"),
  valuationB: real("valuation_b"),        // franchise valuation in billions USD
  avgAttendance: integer("avg_attendance"),
  totalRevenue: real("total_revenue_m"),   // total revenue in millions USD
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertTeamMetricSchema = createInsertSchema(teamMetricsTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertTeamMetric = z.infer<typeof insertTeamMetricSchema>;
export type TeamMetric = typeof teamMetricsTable.$inferSelect;
