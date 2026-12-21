/** Small CSV reader and writer (RFC 4180), plus what real spreadsheets need. */

/** Excel runs cells starting with these as formulas, so they get a leading ' on export and lose it on import. */
const RISKY = /^'*[=+\-@]/;

export function toCsv(rows: (string | number | null)[][]): string {
  const cell = (value: string | number | null) => {
    let text = value === null ? "" : String(value);
    // A real number, such as -5, is no formula.
    if (typeof value !== "number" && RISKY.test(text)) text = `'${text}`;
    return /[",;\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  // The byte order mark makes Excel read the file as UTF-8.
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** Rows with their number as a spreadsheet shows it (1 = headings). Blank rows are skipped. */
export function parseCsv(input: string): { row: number; cells: string[] }[] {
  const text = input.replace(/^﻿/, "");
  // Excel uses ; in countries where , is the decimal separator.
  const firstLine = text.split(/[\r\n]/, 1)[0]!;
  const delimiter = firstLine.split(";").length > firstLine.split(",").length ? ";" : ",";

  const records: string[][] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  const endCell = () => {
    cells.push(cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    records.push(cells);
    cells = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delimiter) endCell();
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else cell += ch;
  }
  if (quoted) throw new Error("A quoted cell is never closed. Save the file again as CSV and retry.");
  if (cell !== "" || cells.length) endRow();

  return records
    .map((r, i) => ({ row: i + 1, cells: r.map((c) => c.trim()).map((c) => (c.startsWith("'") && RISKY.test(c) ? c.slice(1) : c)) }))
    .filter((r) => r.cells.some((c) => c !== ""));
}
