const camel = (row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), v]));

// Caller supplies the existing database pool; all queries are read-only and bounded.
export async function loadHistory(pool, sport, endDate, days = 180) {
  const { rows } = await pool.query(`
    SELECT l.*, p.sport, p.position, p.name,
      CASE WHEN l.home_away = 'home' THEN g.home_team ELSE g.away_team END AS team,
      to_char(l.game_date, 'YYYY-MM-DD') AS game_date, g.start_time AS game_start
    FROM player_game_logs l
    JOIN players p ON p.id = l.player_id
    JOIN games g ON g.id = l.game_id
    WHERE p.sport = $1 AND l.game_date <= $2::date
      AND l.game_date >= $2::date - $3::integer
    ORDER BY l.game_date DESC, l.id DESC`, [sport, endDate, days]);
  return rows.map(camel);
}
export async function nextGame(pool, player) {
  const { rows } = await pool.query(`
    SELECT id, sport, home_team, away_team, start_time,
      to_char(date, 'YYYY-MM-DD') AS date FROM games
    WHERE sport = $1 AND (home_team = $2 OR away_team = $2)
      AND date >= CURRENT_DATE AND home_score IS NULL AND away_score IS NULL
      AND (start_time IS NULL OR start_time > NOW())
    ORDER BY games.date, games.start_time LIMIT 1`, [player.sport, player.team]);
  return rows[0] ? camel(rows[0]) : undefined;
}
