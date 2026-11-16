import { pgTable, text, integer, timestamp, index } from "drizzle-orm/pg-core";
import { gamesTable } from "./games";

/**
 * Provider event IDs from merged duplicate records stay pointed at the keeper,
 * so later schedule refreshes update the retained game instead of recreating it.
 */
export const mergedGameAliasesTable = pgTable("merged_game_aliases", {
  externalId: text("external_id").primaryKey(),
  gameId: integer("game_id").notNull().references(() => gamesTable.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  index("merged_game_aliases_game_id_idx").on(table.gameId),
]);
