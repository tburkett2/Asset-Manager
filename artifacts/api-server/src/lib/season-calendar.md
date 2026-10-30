# Official opening dates

Season keys are the **starting year**, including NBA and NFL seasons spanning
New Year. Standings roll at midnight America/New_York on the first official
regular-season date, including MLB international opening series.

Sources:
- NBA: https://www.nba.com/news/key-dates and annual schedule releases
  https://www.nba.com/news/2025-26-nba-regular-season-schedule
- NFL: https://media.nfl.com/football-information/2026/news/2026-nfl-schedule-announced
  and annual NFL schedule releases (2024 September 5; 2025 September 4).
- MLB: https://www.mlb.com/news/mlb-2026-schedule-released
  (March 25 opening night), https://www.mlb.com/news/2025-mlb-schedule-released
  (March 18 Tokyo), https://www.mlb.com/news/2024-mlb-schedule
  (March 20 Seoul).
- WNBA: https://www.wnba.com/keydates and annual schedule releases
  (2024 May 14; 2025 May 16; 2026 May 8).

Update OPENING_DAYS and REVIEW_BY together when the next official schedule is
released. Unknown future calendars fail explicitly rather than silently resetting
on an estimated date. The review dates are maintenance deadlines, not openers.

Legacy games remain unclassified until a provider reimport or explicit admin/CSV
classification supplies their metadata. No history or box scores are deleted.
ESPN NBA season.year is the ending year; all other ESPN leagues here use the
calendar/starting year. NBA/WNBA official game ID prefixes identify phase; NBA
Cup finals (006 prefix), All-Star and play-in games are not regular-season games.
