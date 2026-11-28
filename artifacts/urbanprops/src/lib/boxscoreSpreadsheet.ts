export const MAX_BOXSCORE_FILE_BYTES = 5 * 1024 * 1024;
const MAX_BOXSCORE_CSV_BYTES = 40 * 1024;

const PLAYER_HEADERS = new Set(["playername", "name", "player"]);
const STAT_HEADERS = new Set([
  "minutesplayed", "minutes", "min", "points", "pts", "rebounds", "reb",
  "assists", "ast", "steals", "stl", "blocks", "blk", "turnovers", "tov", "to",
  "threepointersmade", "tpm", "3pm", "threes", "threepointattempts", "tpa", "3pa",
  "fieldgoalsmade", "fgm", "fieldgoalattempts", "fga", "freethrowsmade", "ftm",
  "freethrowattempts", "fta", "offensiverebounds", "oreb", "offreb",
  "defensiverebounds", "dreb", "defreb", "personalfouls", "pf", "plusminus",
  "plus_minus", "+/-", "passingyards", "passyds", "passingtouchdowns", "passtd",
  "rushingyards", "rushyds", "rushingtouchdowns", "rushtd", "receivingyards",
  "recyds", "receptions", "rec", "interceptions", "int", "atbats", "ab", "hits",
  "h", "homeruns", "hr", "rbi", "strikeoutsaspitcher", "k", "strikeouts",
]);

export type ParsedBoxscoreFile = {
  csvData: string;
  rowCount: number;
  worksheetName?: string;
};

function normalizedHeader(value: unknown): string {
  return String(value ?? "").trim().toLowerCase().replace(/[\s_]+/g, "");
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = value instanceof Date ? value.toISOString() : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function spreadsheetRowsToCsv(rows: unknown[][]): ParsedBoxscoreFile {
  const normalizedRows = rows.map(row => row.map(value => value ?? ""));
  while (normalizedRows.length && normalizedRows[normalizedRows.length - 1].every(value => String(value).trim() === "")) {
    normalizedRows.pop();
  }

  const headers = normalizedRows[0] ?? [];
  if (!headers.length || !headers.some(value => String(value).trim())) {
    throw new Error("The first sheet needs a header row.");
  }

  const normalizedHeaders = headers.map(normalizedHeader);
  if (!normalizedHeaders.some(header => PLAYER_HEADERS.has(header))) {
    throw new Error("The first sheet needs a player_name, name, or player column.");
  }
  if (!normalizedHeaders.some(header => STAT_HEADERS.has(header))) {
    throw new Error("No supported box-score stat columns were found in the first sheet.");
  }

  const dataRows = normalizedRows.slice(1).filter(row => row.some(value => String(value).trim() !== ""));
  if (!dataRows.length) {
    throw new Error("The first sheet has column headers but no player rows.");
  }
  const statColumnIndexes = normalizedHeaders
    .map((header, index) => STAT_HEADERS.has(header) ? index : -1)
    .filter(index => index >= 0);
  if (dataRows.some(row => statColumnIndexes.some(index =>
    typeof row[index] === "string" && row[index].trim().startsWith("=")
  ))) {
    throw new Error("This sheet contains formulas in stat columns. Replace them with calculated values and upload again.");
  }

  const csvData = [headers, ...dataRows].map(row => row.map(csvCell).join(",")).join("\n");
  if (new TextEncoder().encode(csvData).byteLength > MAX_BOXSCORE_CSV_BYTES) {
    throw new Error("The converted box score is too large to import in one request. Remove unrelated columns or rows and try again.");
  }
  return { csvData, rowCount: dataRows.length };
}

export async function readBoxscoreSpreadsheet(file: File): Promise<ParsedBoxscoreFile> {
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (!extension || !["csv", "xls", "ods"].includes(extension)) {
    throw new Error("Choose a .csv, .xls, or .ods file. Excel .xlsx files are not supported.");
  }
  if (file.size > MAX_BOXSCORE_FILE_BYTES) {
    throw new Error("The file is larger than 5 MB. Please save a smaller box-score file.");
  }
  if (file.size === 0) {
    throw new Error("The selected file is empty.");
  }

  let rows: unknown[][];
  let worksheetName: string | undefined;
  const { default: tabularjs } = await import("tabularjs");

  if (extension === "csv") {
    const text = (await file.text()).replace(/^\uFEFF/, "");
    if (!text.trim()) throw new Error("The selected CSV file is empty.");
    const parsed = await tabularjs(new File([text], file.name, { type: file.type || "text/csv" }));
    const sheet = parsed.worksheets.find(item => item.data.some(row => row.some(value => String(value ?? "").trim() !== "")));
    if (!sheet) throw new Error("No rows could be read from the selected CSV file.");
    rows = sheet.data;
    worksheetName = sheet.worksheetName;
  } else {
    let parsed;
    try {
      parsed = await tabularjs(
        new Blob([await file.arrayBuffer()], { type: file.type }),
        { extension },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown spreadsheet parsing error";
      throw new Error(`Could not read this .${extension.toUpperCase()} file: ${message}`);
    }
    const sheet = parsed.worksheets.find(item =>
      (item as typeof item & { worksheetState?: string }).worksheetState !== "hidden" &&
      item.data.some(row => row.some(value => String(value ?? "").trim() !== ""))
    );
    if (!sheet) throw new Error("No readable player rows were found in this spreadsheet.");
    rows = sheet.data;
    worksheetName = sheet.worksheetName;
  }

  const result = spreadsheetRowsToCsv(rows);
  return { ...result, worksheetName };
}
