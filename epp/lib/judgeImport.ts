export type ParsedJudgeRow = {
  email: string;
  name: string;
  password: string;
  line: number;
};

export type ParseJudgesResult = {
  rows: ParsedJudgeRow[];
  errors: { line: number; message: string }[];
};

const EMAIL_KEYS = ["email", "e-mail", "email address", "judge email", "work email"];
const NAME_KEYS = ["name", "full name", "judge name", "display name"];
const PASSWORD_KEYS = ["password", "temporary password", "temp password", "pass"];

/**
 * Parse a CSV or TSV spreadsheet exported from Excel or Google Sheets.
 * Expected headers (any order): email (required), name (optional), password (optional).
 * A headerless file is treated as email, name, password in that order.
 */
export function parseJudgeSpreadsheet(text: string): ParseJudgesResult {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r\n|\n|\r/)
    .map((line) => line.trimEnd())
    .filter((line, index, all) => line.length > 0 || index < all.length - 1);
  const nonEmpty = lines
    .map((line, index) => ({ line, number: index + 1 }))
    .filter((item) => item.line.trim().length > 0);
  if (!nonEmpty.length) {
    return { rows: [], errors: [{ line: 0, message: "The spreadsheet is empty." }] };
  }

  const delimiter = detectDelimiter(nonEmpty[0].line);
  const firstCells = splitCsvLine(nonEmpty[0].line, delimiter).map((cell) => cell.trim());
  const headerMap = mapHeaders(firstCells);
  const hasHeader = Boolean(headerMap);
  const start = hasHeader ? 1 : 0;
  const rows: ParsedJudgeRow[] = [];
  const errors: { line: number; message: string }[] = [];

  for (let index = start; index < nonEmpty.length; index += 1) {
    const { line, number } = nonEmpty[index];
    const cells = splitCsvLine(line, delimiter);
    const email = (hasHeader ? pick(cells, headerMap!.email) : cells[0] || "").trim();
    const name = (hasHeader ? pick(cells, headerMap!.name) : cells[1] || "").trim();
    const password = (hasHeader ? pick(cells, headerMap!.password) : cells[2] || "").trim();
    if (!email) {
      errors.push({ line: number, message: "Missing email." });
      continue;
    }
    if (!email.includes("@") || email.startsWith("@") || email.endsWith("@")) {
      errors.push({ line: number, message: `Invalid email: ${email}` });
      continue;
    }
    if (password && password.length < 8) {
      errors.push({ line: number, message: `Password for ${email} must be at least 8 characters.` });
      continue;
    }
    rows.push({ email, name, password, line: number });
  }

  if (!rows.length && !errors.length) {
    errors.push({ line: 0, message: "No judge rows were found." });
  }
  return { rows, errors };
}

function mapHeaders(cells: string[]) {
  const normalized = cells.map((cell) => cell.trim().toLowerCase());
  const email = normalized.findIndex((cell) => EMAIL_KEYS.includes(cell));
  if (email < 0) return null;
  const name = normalized.findIndex((cell) => NAME_KEYS.includes(cell));
  const password = normalized.findIndex((cell) => PASSWORD_KEYS.includes(cell));
  return { email, name, password };
}

function pick(cells: string[], index: number) {
  if (index < 0) return "";
  return cells[index] ?? "";
}

function detectDelimiter(line: string) {
  const commas = (line.match(/,/g) || []).length;
  const tabs = (line.match(/\t/g) || []).length;
  const semis = (line.match(/;/g) || []).length;
  if (tabs > commas && tabs >= semis) return "\t";
  if (semis > commas) return ";";
  return ",";
}

/** RFC-style CSV split that keeps quoted commas. */
export function splitCsvLine(line: string, delimiter = ",") {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (inQuotes && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (char === delimiter && !inQuotes) {
      cells.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current);
  return cells.map((cell) => cell.trim());
}
