import { pool } from "@workspace/db";
import { buildContext, predictProp } from "@workspace/prop-engine";
import { loadHistory, nextGame } from "@workspace/prop-engine/repository";

export async function preparePrediction(playerId) {
  const { rows } = await pool.query("SELECT id, sport, team, position FROM players WHERE id = $1", [playerId]);
  const player = rows[0];
  if (!player) return () => predictProp([], "points", 0);
  const game = await nextGame(pool, player);
  const endDate = game?.date ?? new Date().toISOString().slice(0, 10);
  const leagueLogs = await loadHistory(pool, player.sport, endDate);
  const logs = leagueLogs.filter((l) => l.playerId === playerId);
  return (statKey, line) => predictProp(logs, statKey, line, {
    ...buildContext({ player, game, logs, leagueLogs }, statKey),
    // Without an upcoming game, still exclude today's unfinished observations.
    gameDate: endDate,
  });
}
