import { pgTable, serial, integer, text, real, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { playersTable } from "./players";

export const brandDealsTable = pgTable("brand_deals", {
  id: serial("id").primaryKey(),
  playerId: integer("player_id").notNull().references(() => playersTable.id, { onDelete: "cascade" }),
  brand: text("brand").notNull(),
  dealValueM: real("deal_value_m"),       // total deal value in millions USD
  annualValueM: real("annual_value_m"),   // annual value in millions USD
  startYear: integer("start_year"),
  endYear: integer("end_year"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertBrandDealSchema = createInsertSchema(brandDealsTable).omit({ id: true, createdAt: true });
export type InsertBrandDeal = z.infer<typeof insertBrandDealSchema>;
export type BrandDeal = typeof brandDealsTable.$inferSelect;
