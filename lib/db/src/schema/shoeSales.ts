import { pgTable, serial, integer, text, real, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { playersTable } from "./players";

export const shoeSalesTable = pgTable("shoe_sales", {
  id: serial("id").primaryKey(),
  playerId: integer("player_id").notNull().references(() => playersTable.id, { onDelete: "cascade" }),
  brand: text("brand").notNull(),
  season: text("season").notNull().default("2024-25"),
  unitsSold: integer("units_sold"),
  totalRevenue: real("total_revenue_m"),  // revenue in millions USD
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertShoeSaleSchema = createInsertSchema(shoeSalesTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertShoeSale = z.infer<typeof insertShoeSaleSchema>;
export type ShoeSale = typeof shoeSalesTable.$inferSelect;
