export function parseCsvRows(rawCsv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let quoteClosed = false;
  let rowStarted = false;

  const finishField = () => {
    row.push(field.trim());
    field = "";
    quoteClosed = false;
  };
  const finishRow = () => {
    finishField();
    rows.push(row);
    row = [];
    rowStarted = false;
  };

  const csv = rawCsv.replace(/^\uFEFF/, "");
  for (let i = 0; i < csv.length; i++) {
    const char = csv[i];

    if (inQuotes) {
      if (char === '"') {
        if (csv[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
          quoteClosed = true;
        }
      } else {
        field += char;
      }
      rowStarted = true;
      continue;
    }

    if (quoteClosed) {
      if (char === ",") {
        finishField();
        rowStarted = true;
      } else if (char === "\r" || char === "\n") {
        if (char === "\r" && csv[i + 1] === "\n") i++;
        finishRow();
      } else if (!/\s/.test(char)) {
        throw new Error(`Unexpected character after a quoted value at position ${i + 1}.`);
      }
      continue;
    }

    if (char === '"') {
      if (field.trim()) throw new Error(`Unexpected quote inside an unquoted value at position ${i + 1}.`);
      field = "";
      inQuotes = true;
      rowStarted = true;
    } else if (char === ",") {
      finishField();
      rowStarted = true;
    } else if (char === "\r" || char === "\n") {
      if (char === "\r" && csv[i + 1] === "\n") i++;
      finishRow();
    } else {
      field += char;
      if (char.trim()) rowStarted = true;
    }
  }

  if (inQuotes) throw new Error("The CSV ends before a quoted value is closed.");
  if (field.length > 0 || row.length > 0 || rowStarted || quoteClosed) finishRow();
  return rows;
}
