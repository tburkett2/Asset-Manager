import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { logger } from "./logger";

/**
 * Normalize abbreviated team codes in the players table to full names.
 * Runs at startup so both dev and production DBs stay consistent.
 * Safe to run repeatedly — only updates rows whose team value is still a known abbreviation.
 */
export async function normalizePlayerTeams(): Promise<void> {
  try {
    // Ensure accent-insensitive search extension is available
    await db.execute(sql`CREATE EXTENSION IF NOT EXISTS unaccent`);

    const nba = await db.execute(sql`
      UPDATE players SET team = CASE team
        WHEN 'ATL' THEN 'Atlanta Hawks' WHEN 'BKN' THEN 'Brooklyn Nets'
        WHEN 'BOS' THEN 'Boston Celtics' WHEN 'CHA' THEN 'Charlotte Hornets'
        WHEN 'CHI' THEN 'Chicago Bulls' WHEN 'CLE' THEN 'Cleveland Cavaliers'
        WHEN 'DAL' THEN 'Dallas Mavericks' WHEN 'DEN' THEN 'Denver Nuggets'
        WHEN 'DET' THEN 'Detroit Pistons' WHEN 'GS' THEN 'Golden State Warriors'
        WHEN 'GSW' THEN 'Golden State Warriors' WHEN 'HOU' THEN 'Houston Rockets'
        WHEN 'IND' THEN 'Indiana Pacers' WHEN 'LAC' THEN 'LA Clippers'
        WHEN 'LAL' THEN 'Los Angeles Lakers' WHEN 'MEM' THEN 'Memphis Grizzlies'
        WHEN 'MIA' THEN 'Miami Heat' WHEN 'MIL' THEN 'Milwaukee Bucks'
        WHEN 'MIN' THEN 'Minnesota Timberwolves' WHEN 'NO' THEN 'New Orleans Pelicans'
        WHEN 'NOP' THEN 'New Orleans Pelicans' WHEN 'NY' THEN 'New York Knicks'
        WHEN 'NYK' THEN 'New York Knicks' WHEN 'OKC' THEN 'Oklahoma City Thunder'
        WHEN 'ORL' THEN 'Orlando Magic' WHEN 'PHI' THEN 'Philadelphia 76ers'
        WHEN 'PHX' THEN 'Phoenix Suns' WHEN 'POR' THEN 'Portland Trail Blazers'
        WHEN 'SA' THEN 'San Antonio Spurs' WHEN 'SAC' THEN 'Sacramento Kings'
        WHEN 'SAS' THEN 'San Antonio Spurs' WHEN 'TOR' THEN 'Toronto Raptors'
        WHEN 'UTA' THEN 'Utah Jazz' WHEN 'UTAH' THEN 'Utah Jazz'
        WHEN 'WAS' THEN 'Washington Wizards' WHEN 'WSH' THEN 'Washington Wizards'
        ELSE team END
      WHERE sport = 'NBA'
        AND team = ANY(ARRAY['ATL','BKN','BOS','CHA','CHI','CLE','DAL','DEN','DET',
          'GS','GSW','HOU','IND','LAC','LAL','MEM','MIA','MIL','MIN','NO','NOP',
          'NY','NYK','OKC','ORL','PHI','PHX','POR','SA','SAC','SAS','TOR','UTA',
          'UTAH','WAS','WSH'])
    `);

    const nfl = await db.execute(sql`
      UPDATE players SET team = CASE team
        WHEN 'ARI' THEN 'Arizona Cardinals' WHEN 'ATL' THEN 'Atlanta Falcons'
        WHEN 'BAL' THEN 'Baltimore Ravens' WHEN 'BUF' THEN 'Buffalo Bills'
        WHEN 'CAR' THEN 'Carolina Panthers' WHEN 'CHI' THEN 'Chicago Bears'
        WHEN 'CIN' THEN 'Cincinnati Bengals' WHEN 'CLE' THEN 'Cleveland Browns'
        WHEN 'DAL' THEN 'Dallas Cowboys' WHEN 'DEN' THEN 'Denver Broncos'
        WHEN 'DET' THEN 'Detroit Lions' WHEN 'GB' THEN 'Green Bay Packers'
        WHEN 'HOU' THEN 'Houston Texans' WHEN 'IND' THEN 'Indianapolis Colts'
        WHEN 'JAX' THEN 'Jacksonville Jaguars' WHEN 'JAC' THEN 'Jacksonville Jaguars'
        WHEN 'KC' THEN 'Kansas City Chiefs' WHEN 'LAC' THEN 'Los Angeles Chargers'
        WHEN 'LAR' THEN 'Los Angeles Rams' WHEN 'LV' THEN 'Las Vegas Raiders'
        WHEN 'OAK' THEN 'Las Vegas Raiders' WHEN 'MIA' THEN 'Miami Dolphins'
        WHEN 'MIN' THEN 'Minnesota Vikings' WHEN 'NE' THEN 'New England Patriots'
        WHEN 'NO' THEN 'New Orleans Saints' WHEN 'NYG' THEN 'New York Giants'
        WHEN 'NYJ' THEN 'New York Jets' WHEN 'PHI' THEN 'Philadelphia Eagles'
        WHEN 'PIT' THEN 'Pittsburgh Steelers' WHEN 'SEA' THEN 'Seattle Seahawks'
        WHEN 'SF' THEN 'San Francisco 49ers' WHEN 'TB' THEN 'Tampa Bay Buccaneers'
        WHEN 'TEN' THEN 'Tennessee Titans' WHEN 'WAS' THEN 'Washington Commanders'
        WHEN 'WSH' THEN 'Washington Commanders'
        ELSE team END
      WHERE sport = 'NFL'
        AND team = ANY(ARRAY['ARI','ATL','BAL','BUF','CAR','CHI','CIN','CLE','DAL',
          'DEN','DET','GB','HOU','IND','JAX','JAC','KC','LAC','LAR','LV','OAK',
          'MIA','MIN','NE','NO','NYG','NYJ','PHI','PIT','SEA','SF','TB','TEN',
          'WAS','WSH'])
    `);

    const mlb = await db.execute(sql`
      UPDATE players SET team = CASE team
        WHEN 'ATH' THEN 'Athletics' WHEN 'ATL' THEN 'Atlanta Braves'
        WHEN 'ARI' THEN 'Arizona Diamondbacks' WHEN 'AZ' THEN 'Arizona Diamondbacks'
        WHEN 'BAL' THEN 'Baltimore Orioles' WHEN 'BOS' THEN 'Boston Red Sox'
        WHEN 'CHC' THEN 'Chicago Cubs' WHEN 'CIN' THEN 'Cincinnati Reds'
        WHEN 'CLE' THEN 'Cleveland Guardians' WHEN 'COL' THEN 'Colorado Rockies'
        WHEN 'CWS' THEN 'Chicago White Sox' WHEN 'DET' THEN 'Detroit Tigers'
        WHEN 'HOU' THEN 'Houston Astros' WHEN 'KC' THEN 'Kansas City Royals'
        WHEN 'LAA' THEN 'Los Angeles Angels' WHEN 'LAD' THEN 'Los Angeles Dodgers'
        WHEN 'MIA' THEN 'Miami Marlins' WHEN 'MIL' THEN 'Milwaukee Brewers'
        WHEN 'MIN' THEN 'Minnesota Twins' WHEN 'NYM' THEN 'New York Mets'
        WHEN 'NYY' THEN 'New York Yankees' WHEN 'PHI' THEN 'Philadelphia Phillies'
        WHEN 'PIT' THEN 'Pittsburgh Pirates' WHEN 'SD' THEN 'San Diego Padres'
        WHEN 'SEA' THEN 'Seattle Mariners' WHEN 'SF' THEN 'San Francisco Giants'
        WHEN 'STL' THEN 'St. Louis Cardinals' WHEN 'TB' THEN 'Tampa Bay Rays'
        WHEN 'TEX' THEN 'Texas Rangers' WHEN 'TOR' THEN 'Toronto Blue Jays'
        WHEN 'WSH' THEN 'Washington Nationals' WHEN 'WAS' THEN 'Washington Nationals'
        ELSE team END
      WHERE sport = 'MLB'
        AND team = ANY(ARRAY['ATH','ATL','ARI','AZ','BAL','BOS','CHC','CIN','CLE',
          'COL','CWS','DET','HOU','KC','LAA','LAD','MIA','MIL','MIN','NYM','NYY',
          'PHI','PIT','SD','SEA','SF','STL','TB','TEX','TOR','WSH','WAS'])
    `);

    const wnba = await db.execute(sql`
      UPDATE players SET team = CASE team
        WHEN 'ATL' THEN 'Atlanta Dream' WHEN 'CHI' THEN 'Chicago Sky'
        WHEN 'CON' THEN 'Connecticut Sun' WHEN 'CT' THEN 'Connecticut Sun'
        WHEN 'DAL' THEN 'Dallas Wings' WHEN 'GS' THEN 'Golden State Valkyries'
        WHEN 'GSV' THEN 'Golden State Valkyries' WHEN 'IND' THEN 'Indiana Fever'
        WHEN 'LA' THEN 'Los Angeles Sparks' WHEN 'LAS' THEN 'Las Vegas Aces'
        WHEN 'LV' THEN 'Las Vegas Aces' WHEN 'LVA' THEN 'Las Vegas Aces'
        WHEN 'MIN' THEN 'Minnesota Lynx'
        WHEN 'NY' THEN 'New York Liberty' WHEN 'NYL' THEN 'New York Liberty'
        WHEN 'PHX' THEN 'Phoenix Mercury' WHEN 'PHO' THEN 'Phoenix Mercury'
        WHEN 'PDX' THEN 'Portland Fire' WHEN 'POR' THEN 'Portland Fire'
        WHEN 'SEA' THEN 'Seattle Storm'
        WHEN 'TOR' THEN 'Toronto Tempo' WHEN 'WAS' THEN 'Washington Mystics'
        WHEN 'WSH' THEN 'Washington Mystics'
        ELSE team END
      WHERE sport = 'WNBA'
        AND team = ANY(ARRAY['ATL','CHI','CON','CT','DAL','GS','GSV','IND','LA',
          'LAS','LV','LVA','MIN','NY','NYL','PHX','PHO','PDX','POR','SEA','TOR','WAS','WSH'])
    `);

    const nbaRows = (nba as unknown as { rowCount: number }).rowCount ?? 0;
    const nflRows = (nfl as unknown as { rowCount: number }).rowCount ?? 0;
    const mlbRows = (mlb as unknown as { rowCount: number }).rowCount ?? 0;
    const wnbaRows = (wnba as unknown as { rowCount: number }).rowCount ?? 0;
    const total = nbaRows + nflRows + mlbRows + wnbaRows;

    if (total > 0) {
      logger.info({ nbaRows, nflRows, mlbRows, wnbaRows }, "Startup migration: normalized player team names");
    }

    // Ensure unique constraint on (player_id, game_id) so ON CONFLICT upserts work
    await db.execute(sql`
      CREATE UNIQUE INDEX IF NOT EXISTS player_game_logs_player_game_idx
      ON player_game_logs(player_id, game_id)
    `);

    // Normalize abbreviated team codes in the games table (home_team / away_team)
    // NFL — must be done separately because codes like SEA/ATL/MIN differ from WNBA
    const nflGames = await db.execute(sql`
      UPDATE games SET
        home_team = CASE home_team
          WHEN 'ARI' THEN 'Arizona Cardinals'   WHEN 'ATL' THEN 'Atlanta Falcons'
          WHEN 'BAL' THEN 'Baltimore Ravens'     WHEN 'BUF' THEN 'Buffalo Bills'
          WHEN 'CAR' THEN 'Carolina Panthers'    WHEN 'CHI' THEN 'Chicago Bears'
          WHEN 'CIN' THEN 'Cincinnati Bengals'   WHEN 'CLE' THEN 'Cleveland Browns'
          WHEN 'DAL' THEN 'Dallas Cowboys'       WHEN 'DEN' THEN 'Denver Broncos'
          WHEN 'DET' THEN 'Detroit Lions'        WHEN 'GB'  THEN 'Green Bay Packers'
          WHEN 'HOU' THEN 'Houston Texans'       WHEN 'IND' THEN 'Indianapolis Colts'
          WHEN 'JAX' THEN 'Jacksonville Jaguars' WHEN 'JAC' THEN 'Jacksonville Jaguars'
          WHEN 'KC'  THEN 'Kansas City Chiefs'   WHEN 'LAC' THEN 'Los Angeles Chargers'
          WHEN 'LAR' THEN 'Los Angeles Rams'     WHEN 'LV'  THEN 'Las Vegas Raiders'
          WHEN 'MIA' THEN 'Miami Dolphins'       WHEN 'MIN' THEN 'Minnesota Vikings'
          WHEN 'NE'  THEN 'New England Patriots' WHEN 'NO'  THEN 'New Orleans Saints'
          WHEN 'NYG' THEN 'New York Giants'      WHEN 'NYJ' THEN 'New York Jets'
          WHEN 'PHI' THEN 'Philadelphia Eagles'  WHEN 'PIT' THEN 'Pittsburgh Steelers'
          WHEN 'SEA' THEN 'Seattle Seahawks'     WHEN 'SF'  THEN 'San Francisco 49ers'
          WHEN 'TB'  THEN 'Tampa Bay Buccaneers' WHEN 'TEN' THEN 'Tennessee Titans'
          WHEN 'WAS' THEN 'Washington Commanders' WHEN 'WSH' THEN 'Washington Commanders'
          ELSE home_team END,
        away_team = CASE away_team
          WHEN 'ARI' THEN 'Arizona Cardinals'   WHEN 'ATL' THEN 'Atlanta Falcons'
          WHEN 'BAL' THEN 'Baltimore Ravens'     WHEN 'BUF' THEN 'Buffalo Bills'
          WHEN 'CAR' THEN 'Carolina Panthers'    WHEN 'CHI' THEN 'Chicago Bears'
          WHEN 'CIN' THEN 'Cincinnati Bengals'   WHEN 'CLE' THEN 'Cleveland Browns'
          WHEN 'DAL' THEN 'Dallas Cowboys'       WHEN 'DEN' THEN 'Denver Broncos'
          WHEN 'DET' THEN 'Detroit Lions'        WHEN 'GB'  THEN 'Green Bay Packers'
          WHEN 'HOU' THEN 'Houston Texans'       WHEN 'IND' THEN 'Indianapolis Colts'
          WHEN 'JAX' THEN 'Jacksonville Jaguars' WHEN 'JAC' THEN 'Jacksonville Jaguars'
          WHEN 'KC'  THEN 'Kansas City Chiefs'   WHEN 'LAC' THEN 'Los Angeles Chargers'
          WHEN 'LAR' THEN 'Los Angeles Rams'     WHEN 'LV'  THEN 'Las Vegas Raiders'
          WHEN 'MIA' THEN 'Miami Dolphins'       WHEN 'MIN' THEN 'Minnesota Vikings'
          WHEN 'NE'  THEN 'New England Patriots' WHEN 'NO'  THEN 'New Orleans Saints'
          WHEN 'NYG' THEN 'New York Giants'      WHEN 'NYJ' THEN 'New York Jets'
          WHEN 'PHI' THEN 'Philadelphia Eagles'  WHEN 'PIT' THEN 'Pittsburgh Steelers'
          WHEN 'SEA' THEN 'Seattle Seahawks'     WHEN 'SF'  THEN 'San Francisco 49ers'
          WHEN 'TB'  THEN 'Tampa Bay Buccaneers' WHEN 'TEN' THEN 'Tennessee Titans'
          WHEN 'WAS' THEN 'Washington Commanders' WHEN 'WSH' THEN 'Washington Commanders'
          ELSE away_team END
      WHERE sport = 'NFL'
        AND (home_team = ANY(ARRAY['ARI','ATL','BAL','BUF','CAR','CHI','CIN','CLE',
          'DAL','DEN','DET','GB','HOU','IND','JAX','JAC','KC','LAC','LAR','LV',
          'MIA','MIN','NE','NO','NYG','NYJ','PHI','PIT','SEA','SF','TB','TEN','WAS','WSH'])
          OR away_team = ANY(ARRAY['ARI','ATL','BAL','BUF','CAR','CHI','CIN','CLE',
          'DAL','DEN','DET','GB','HOU','IND','JAX','JAC','KC','LAC','LAR','LV',
          'MIA','MIN','NE','NO','NYG','NYJ','PHI','PIT','SEA','SF','TB','TEN','WAS','WSH']))
    `);

    // WNBA games — different full names from NFL for shared codes (SEA, ATL, MIN, etc.)
    const wnbaGames = await db.execute(sql`
      UPDATE games SET
        home_team = CASE home_team
          WHEN 'ATL' THEN 'Atlanta Dream'            WHEN 'CHI' THEN 'Chicago Sky'
          WHEN 'CON' THEN 'Connecticut Sun'           WHEN 'CT'  THEN 'Connecticut Sun'
          WHEN 'DAL' THEN 'Dallas Wings'              WHEN 'GS'  THEN 'Golden State Valkyries'
          WHEN 'GSV' THEN 'Golden State Valkyries'    WHEN 'IND' THEN 'Indiana Fever'
          WHEN 'LA'  THEN 'Los Angeles Sparks'        WHEN 'LAS' THEN 'Las Vegas Aces'
          WHEN 'LV'  THEN 'Las Vegas Aces'            WHEN 'LVA' THEN 'Las Vegas Aces'
          WHEN 'MIN' THEN 'Minnesota Lynx'            WHEN 'NY'  THEN 'New York Liberty'
          WHEN 'NYL' THEN 'New York Liberty'          WHEN 'PHX' THEN 'Phoenix Mercury'
          WHEN 'PHO' THEN 'Phoenix Mercury'           WHEN 'PDX' THEN 'Portland Fire'
          WHEN 'POR' THEN 'Portland Fire'             WHEN 'SEA' THEN 'Seattle Storm'
          WHEN 'TOR' THEN 'Toronto Tempo'             WHEN 'WAS' THEN 'Washington Mystics'
          WHEN 'WSH' THEN 'Washington Mystics'
          ELSE home_team END,
        away_team = CASE away_team
          WHEN 'ATL' THEN 'Atlanta Dream'            WHEN 'CHI' THEN 'Chicago Sky'
          WHEN 'CON' THEN 'Connecticut Sun'           WHEN 'CT'  THEN 'Connecticut Sun'
          WHEN 'DAL' THEN 'Dallas Wings'              WHEN 'GS'  THEN 'Golden State Valkyries'
          WHEN 'GSV' THEN 'Golden State Valkyries'    WHEN 'IND' THEN 'Indiana Fever'
          WHEN 'LA'  THEN 'Los Angeles Sparks'        WHEN 'LAS' THEN 'Las Vegas Aces'
          WHEN 'LV'  THEN 'Las Vegas Aces'            WHEN 'LVA' THEN 'Las Vegas Aces'
          WHEN 'MIN' THEN 'Minnesota Lynx'            WHEN 'NY'  THEN 'New York Liberty'
          WHEN 'NYL' THEN 'New York Liberty'          WHEN 'PHX' THEN 'Phoenix Mercury'
          WHEN 'PHO' THEN 'Phoenix Mercury'           WHEN 'PDX' THEN 'Portland Fire'
          WHEN 'POR' THEN 'Portland Fire'             WHEN 'SEA' THEN 'Seattle Storm'
          WHEN 'TOR' THEN 'Toronto Tempo'             WHEN 'WAS' THEN 'Washington Mystics'
          WHEN 'WSH' THEN 'Washington Mystics'
          ELSE away_team END
      WHERE sport = 'WNBA'
        AND (home_team = ANY(ARRAY['ATL','CHI','CON','CT','DAL','GS','GSV','IND','LA',
          'LAS','LV','LVA','MIN','NY','NYL','PHX','PHO','PDX','POR','SEA','TOR','WAS','WSH'])
          OR away_team = ANY(ARRAY['ATL','CHI','CON','CT','DAL','GS','GSV','IND','LA',
          'LAS','LV','LVA','MIN','NY','NYL','PHX','PHO','PDX','POR','SEA','TOR','WAS','WSH']))
    `);

    const nflGameRows = (nflGames as unknown as { rowCount: number }).rowCount ?? 0;
    const wnbaGameRows = (wnbaGames as unknown as { rowCount: number }).rowCount ?? 0;
    if (nflGameRows + wnbaGameRows > 0) {
      logger.info({ nflGameRows, wnbaGameRows }, "Startup migration: normalized game team names");
    }
  } catch (err) {
    logger.error({ err }, "Startup migration: failed");
  }
}
