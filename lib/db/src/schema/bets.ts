import { pgTable, text, serial, timestamp, numeric, date } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const betsTable = pgTable("bets", {
  id: serial("id").primaryKey(),
  userId: text("user_id").notNull(),
  sport: text("sport").notNull(), // NBA, NFL, MLB, WNBA
  homeTeam: text("home_team").notNull(),
  awayTeam: text("away_team").notNull(),
  betType: text("bet_type").notNull(), // moneyline, spread, over, under, prop
  description: text("description").notNull(), // e.g. "LeBron James Over 27.5 pts"
  line: text("line"), // e.g. "+150", "-110", "27.5"
  odds: text("odds").notNull(), // American odds e.g. "-110", "+250"
  stake: numeric("stake", { precision: 10, scale: 2 }).notNull(),
  result: text("result").notNull().default("pending"), // pending, win, loss, push
  payout: numeric("payout", { precision: 10, scale: 2 }), // actual payout received
  betDate: date("bet_date", { mode: "string" }).notNull(),
  notes: text("notes"),
  shareToken: text("share_token"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertBetSchema = createInsertSchema(betsTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertBet = z.infer<typeof insertBetSchema>;
export type Bet = typeof betsTable.$inferSelect;

// Share tokens for public P&L sharing
export const betShareTokensTable = pgTable("bet_share_tokens", {
  id: serial("id").primaryKey(),
  userId: text("user_id").notNull().unique(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertBetShareTokenSchema = createInsertSchema(betShareTokensTable).omit({ id: true, createdAt: true });
export type InsertBetShareToken = z.infer<typeof insertBetShareTokenSchema>;
export type BetShareToken = typeof betShareTokensTable.$inferSelect;
