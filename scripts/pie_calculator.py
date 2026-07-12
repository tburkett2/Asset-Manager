"""
PIE (Player Impact Estimate) Calculator
========================================
PIE measures a player's overall statistical contribution relative to
the total statistical output of all players in a game.

Formula (NBA.com definition):
  Numerator  = PTS + FGM + FTM - FGA - FTA + DREB + 0.5*OREB
                + AST + STL + 0.5*BLK - PF - TO
  Denominator = sum of Numerator for ALL players in that game

  PIE = Numerator / Denominator

Expected dataset columns:
  Player_Name, Game_ID, PTS, FGM, FTM, FGA, FTA,
  DREB, OREB, AST, STL, BLK, PF, TO

Usage
-----
  python scripts/pie_calculator.py                        # uses built-in sample data
  python scripts/pie_calculator.py path/to/gamelogs.csv  # use your own CSV
"""

import sys
import pandas as pd

# ---------------------------------------------------------------------------
# Sample data — replace or pass a CSV path via command-line argument
# ---------------------------------------------------------------------------
SAMPLE_DATA = {
    "Player_Name": [
        # Game G001
        "LeBron James",   "Anthony Davis",  "Austin Reaves",
        "D'Angelo Russell","Rui Hachimura",  "Jayson Tatum",
        "Jaylen Brown",   "Al Horford",     "Jrue Holiday",  "Kristaps Porzingis",
        # Game G002
        "LeBron James",   "Anthony Davis",  "Austin Reaves",
        "D'Angelo Russell","Rui Hachimura",  "Nikola Jokic",
        "Jamal Murray",   "Michael Porter", "Aaron Gordon",  "Kentavious Pope",
    ],
    "Game_ID": [
        "G001","G001","G001","G001","G001",
        "G001","G001","G001","G001","G001",
        "G002","G002","G002","G002","G002",
        "G002","G002","G002","G002","G002",
    ],
    "PTS":  [28, 32, 14, 11, 8,  30, 22, 6,  14, 12,
             31, 27, 19, 10, 5,  36, 24, 18, 12, 7],
    "FGM":  [11, 13, 5,  4,  3,  11, 8,  2,  5,  4,
             12, 11, 7,  4,  2,  15, 9,  7,  5,  3],
    "FTM":  [4,  4,  2,  2,  1,  6,  4,  1,  3,  2,
             5,  3,  3,  1,  1,  4,  5,  2,  1,  1],
    "FGA":  [19, 20, 10, 10, 7,  21, 18, 5,  12, 9,
             21, 18, 14, 10, 5,  24, 18, 14, 10, 7],
    "FTA":  [5,  5,  2,  3,  1,  7,  5,  1,  4,  3,
             6,  4,  4,  2,  1,  5,  6,  2,  2,  1],
    "DREB": [7,  12, 3,  2,  4,  5,  4,  5,  3,  8,
             6,  13, 4,  2,  3,  11, 3,  6,  4,  2],
    "OREB": [1,  3,  1,  0,  2,  1,  1,  2,  1,  3,
             2,  4,  1,  1,  1,  2,  1,  3,  2,  1],
    "AST":  [8,  4,  5,  6,  2,  9,  4,  3,  7,  2,
             9,  5,  6,  8,  3,  11, 8,  2,  5,  3],
    "STL":  [2,  1,  1,  2,  0,  2,  1,  1,  2,  1,
             3,  1,  2,  1,  1,  2,  2,  1,  1,  0],
    "BLK":  [1,  3,  0,  0,  1,  1,  0,  2,  0,  2,
             0,  4,  0,  1,  0,  2,  0,  1,  1,  0],
    "PF":   [2,  3,  2,  3,  2,  3,  4,  2,  3,  2,
             2,  2,  3,  4,  2,  2,  3,  2,  3,  3],
    "TO":   [3,  2,  1,  3,  1,  4,  3,  1,  2,  1,
             4,  3,  2,  2,  1,  5,  3,  2,  2,  1],
}


def compute_pie(df: pd.DataFrame) -> pd.DataFrame:
    """
    Compute PIE for every row in *df* and return a leaderboard DataFrame
    with columns [Player_Name, Game_ID, PIE], sorted descending by PIE.

    The 'game totals' denominator is derived by grouping on Game_ID and
    summing each player's individual stat contribution (not raw box-score
    team totals, which double-count FGA/FTA).
    """
    df = df.copy()

    # Individual player contribution (numerator)
    df["_contrib"] = (
        df["PTS"]
        + df["FGM"]
        + df["FTM"]
        - df["FGA"]
        - df["FTA"]
        + df["DREB"]
        + 0.5 * df["OREB"]
        + df["AST"]
        + df["STL"]
        + 0.5 * df["BLK"]
        - df["PF"]
        - df["TO"]
    )

    # Game-level denominator: sum all individual contributions in that game
    game_totals = df.groupby("Game_ID")["_contrib"].sum().rename("_game_total")
    df = df.join(game_totals, on="Game_ID")

    df["PIE"] = df["_contrib"] / df["_game_total"]

    return df[["Player_Name", "Game_ID", "PIE"]].copy()


def build_leaderboard(pie_df: pd.DataFrame, game_id: str | None = None) -> pd.DataFrame:
    """
    Return a leaderboard DataFrame.

    - If *game_id* is provided, show PIE for that specific game.
    - Otherwise, average PIE across all games for each player.
    """
    if game_id:
        board = (
            pie_df[pie_df["Game_ID"] == game_id]
            .sort_values("PIE", ascending=False)
            .reset_index(drop=True)
        )
        board.index += 1
        board["PIE"] = board["PIE"].map("{:.4f}".format)
        return board[["Player_Name", "Game_ID", "PIE"]]

    board = (
        pie_df.groupby("Player_Name", as_index=False)["PIE"]
        .mean()
        .sort_values("PIE", ascending=False)
        .reset_index(drop=True)
    )
    board.index += 1
    board["PIE"] = board["PIE"].map("{:.4f}".format)
    return board[["Player_Name", "PIE"]]


def print_top_10(leaderboard: pd.DataFrame, label: str = "All Games") -> None:
    top10 = leaderboard.head(10)
    print(f"\n{'='*52}")
    print(f"  TOP 10 PLAYERS BY PIE — {label}")
    print(f"{'='*52}")
    print(top10.to_string())
    print(f"{'='*52}\n")


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    # Load data
    if len(sys.argv) > 1:
        csv_path = sys.argv[1]
        print(f"Loading data from: {csv_path}")
        df = pd.read_csv(csv_path)
    else:
        print("No CSV path provided — using built-in sample data.")
        df = pd.DataFrame(SAMPLE_DATA)

    # Validate required columns
    required = ["Player_Name", "Game_ID", "PTS", "FGM", "FTM",
                "FGA", "FTA", "DREB", "OREB", "AST", "STL", "BLK", "PF", "TO"]
    missing = [c for c in required if c not in df.columns]
    if missing:
        print(f"ERROR: Missing columns: {missing}")
        sys.exit(1)

    print(f"Loaded {len(df)} rows across {df['Game_ID'].nunique()} game(s) "
          f"and {df['Player_Name'].nunique()} player(s).\n")

    # Compute PIE
    pie_df = compute_pie(df)

    # --- Overall leaderboard (average across all games) ---
    overall = build_leaderboard(pie_df)
    print_top_10(overall, label="All Games (Average)")

    # --- Per-game leaderboards ---
    for gid in sorted(df["Game_ID"].unique()):
        game_board = build_leaderboard(pie_df, game_id=gid)
        print_top_10(game_board, label=f"Game {gid}")
