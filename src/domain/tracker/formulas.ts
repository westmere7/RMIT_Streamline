import type { EntityId } from "@/domain/common/types";
import type { TrackerCellValue, TrackerColumn, TrackerRow } from "@/domain/tracker/tracker";
import { columnLetter } from "@/domain/tracker/tracker";

/**
 * Sheet formulas, as in Excel but kept to the basics.
 *
 * A cell whose text starts with "=" is a formula. It is typed and shown with
 * Excel's references (A1, $B$2, A1:C4, B:B), the row numbers being the
 * sheet's own (the grid's gutter), but stored with each reference as the
 * row's and column's ids, [[columnId|rowId|flags]] ("*" for a whole column,
 * flags "c"/"r" for a $ before the letters/number). So a reference follows its
 * cell when rows or columns are inserted, moved or sorted, and reads #REF!
 * once the cell is deleted.
 *
 * What there is: numbers, "text", TRUE/FALSE, + - * / ^ %, & to join text,
 * = <> < <= > >= to compare, and SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, IF,
 * ROUND, ABS, CONCAT. Errors: #REF!, #NAME?, #VALUE!, #DIV/0!, #CYCLE! (a
 * formula reading itself), #ERROR! (one that cannot be read).
 *
 * A formula's value is what everything else reads: the grid, sorting and
 * filters, the footer, copying, exports and a linked task's assets (which read
 * an error as an empty cell).
 */

export const FORMULA_FUNCTIONS = ["SUM", "AVERAGE", "MIN", "MAX", "COUNT", "COUNTA", "IF", "ROUND", "ABS", "CONCAT"] as const;
export type FormulaFunction = (typeof FORMULA_FUNCTIONS)[number];

/** How each function is written, and what it gives, for the suggestions shown while a formula is typed. */
export const FORMULA_FUNCTION_HINTS: Record<FormulaFunction, { syntax: string; does: string }> = {
  SUM: { syntax: "SUM(number1, number2, …)", does: "Adds numbers" },
  AVERAGE: { syntax: "AVERAGE(number1, number2, …)", does: "The average of numbers" },
  MIN: { syntax: "MIN(number1, number2, …)", does: "The smallest number" },
  MAX: { syntax: "MAX(number1, number2, …)", does: "The largest number" },
  COUNT: { syntax: "COUNT(value1, value2, …)", does: "How many cells hold numbers" },
  COUNTA: { syntax: "COUNTA(value1, value2, …)", does: "How many cells are not empty" },
  IF: { syntax: "IF(test, if true, if false)", does: "One value if the test holds, another if not" },
  ROUND: { syntax: "ROUND(number, decimals)", does: "Rounds to a number of decimals" },
  ABS: { syntax: "ABS(number)", does: "A number without its sign" },
  CONCAT: { syntax: "CONCAT(text1, text2, …)", does: "Joins text" },
};

/**
 * The functions to suggest while a formula is typed, as Excel does: right
 * after the "=" all of them, and while a name is being typed where one can go
 * (after "=", "(", ",", an operator) the ones it starts. `start` is where the
 * name being typed begins, for a pick to replace it.
 */
export function formulaSuggestions(text: string, caret: number): { start: number; matches: FormulaFunction[] } | null {
  if (!text.trimStart().startsWith("=")) return null;
  const before = text.slice(0, caret);
  const typing = /(^\s*=|[=(,;+\-*/^&<>:%\s])([A-Za-z]*)$/.exec(before);
  if (!typing) return null;
  const word = typing[2]!;
  // Nothing typed yet: only right after the "=" (after "(" or "," a cell is more likely than a function).
  if (!word && before.trim() !== "=") return null;
  const matches = FORMULA_FUNCTIONS.filter((f) => f.startsWith(word.toUpperCase()));
  // A whole name already typed, as it is, needs no suggesting.
  if (matches.length === 0 || (matches.length === 1 && matches[0] === word.toUpperCase() && word.length > 0 && text[caret] === "(")) return null;
  return { start: caret - word.length, matches };
}

export const FORMULA_ERRORS = ["#REF!", "#NAME?", "#VALUE!", "#DIV/0!", "#CYCLE!", "#ERROR!"] as const;
export type FormulaErrorCode = (typeof FORMULA_ERRORS)[number];

type Rows = ReadonlyArray<Pick<TrackerRow, "id">>;
type Cols = ReadonlyArray<Pick<TrackerColumn, "id">>;

export function isFormula(value: unknown): value is `=${string}` {
  return typeof value === "string" && value.length > 1 && value.trimStart().startsWith("=");
}

export function isFormulaError(value: unknown): value is FormulaErrorCode {
  return typeof value === "string" && (FORMULA_ERRORS as readonly string[]).includes(value);
}

/** Column letters to a position (A → 0), or -1. */
function letterIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) {
    const code = ch.charCodeAt(0);
    if (code < 65 || code > 90) return -1;
    n = n * 26 + (code - 64);
  }
  return n - 1;
}

const STORED = /^\[\[([^|\]]+)\|([^|\]]+)\|([a-z]*)\]\]/;
const A1_CELL = /^(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})(?![A-Za-z0-9_(])/;
const A1_COLUMNS = /^(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})(?![A-Za-z0-9_(])/;

/**
 * Walks a formula's text, handing each reference (and only references: not
 * the inside of "text" or of a function's name) to `ref` and keeping the rest.
 */
type RefPart = { kind: "cell"; col: string; row: string; absCol: boolean; absRow: boolean } | { kind: "columns"; from: string; to: string; absFrom: boolean; absTo: boolean } | { kind: "stored"; colId: string; rowId: string; flags: string };

function mapRefs(text: string, ref: (part: RefPart, start: number, end: number) => string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === '"' && text[j + 1] === '"') j += 2;
        else if (text[j] === '"') break;
        else j++;
      }
      out += text.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    const prev = i > 0 ? text[i - 1]! : "";
    const atWord = !/[A-Za-z0-9_.$]/.test(prev);
    const rest = text.slice(i);
    const stored = STORED.exec(rest);
    if (stored) {
      out += ref({ kind: "stored", colId: stored[1]!, rowId: stored[2]!, flags: stored[3]! }, i, i + stored[0].length);
      i += stored[0].length;
      continue;
    }
    if (atWord) {
      const columns = A1_COLUMNS.exec(rest);
      if (columns) {
        out += ref({ kind: "columns", from: columns[2]!, to: columns[4]!, absFrom: !!columns[1], absTo: !!columns[3] }, i, i + columns[0].length);
        i += columns[0].length;
        continue;
      }
      const cell = A1_CELL.exec(rest);
      if (cell) {
        out += ref({ kind: "cell", col: cell[2]!, row: cell[4]!, absCol: !!cell[1], absRow: !!cell[3] }, i, i + cell[0].length);
        i += cell[0].length;
        continue;
      }
      // A word that is not a reference (a function's name, TRUE) is kept whole, so its tail is never read as one.
      const word = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(rest);
      if (word) {
        out += word[0];
        i += word[0].length;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return out;
}

const flagsOf = (absCol: boolean, absRow: boolean) => `${absCol ? "c" : ""}${absRow ? "r" : ""}`;

/** A formula as typed (A1 references) to the stored form (ids). References past the sheet become #REF!. */
export function formulaToStored(text: string, rows: Rows, columns: Cols): string {
  return mapRefs(text.trim(), (part) => {
    if (part.kind === "stored") return `[[${part.colId}|${part.rowId}|${part.flags}]]`;
    if (part.kind === "columns") {
      const from = columns[letterIndex(part.from)];
      const to = columns[letterIndex(part.to)];
      if (!from || !to) return "#REF!";
      return `[[${from.id}|*|${part.absFrom ? "c" : ""}]]:[[${to.id}|*|${part.absTo ? "c" : ""}]]`;
    }
    const column = columns[letterIndex(part.col)];
    const row = rows[Number(part.row) - 1];
    if (!column || !row) return "#REF!";
    return `[[${column.id}|${row.id}|${flagsOf(part.absCol, part.absRow)}]]`;
  });
}

/**
 * A stored formula as people read it, A1 references at the rows' and columns'
 * current places; `rowOffset` moves the row numbers (1 for a workbook, whose
 * first row holds the column names). A deleted row or column reads #REF!.
 */
export function formulaToA1(stored: string, rows: Rows, columns: Cols, rowOffset = 0): string {
  const rowAt = new Map(rows.map((r, i) => [r.id, i]));
  const colAt = new Map(columns.map((c, i) => [c.id, i]));
  return mapRefs(stored, (part) => {
    if (part.kind === "cell") return `${part.absCol ? "$" : ""}${part.col.toUpperCase()}${part.absRow ? "$" : ""}${Number(part.row) + rowOffset}`;
    if (part.kind === "columns") return `${part.absFrom ? "$" : ""}${part.from.toUpperCase()}:${part.absTo ? "$" : ""}${part.to.toUpperCase()}`;
    const c = colAt.get(part.colId);
    if (c === undefined) return "#REF!";
    const letters = `${part.flags.includes("c") ? "$" : ""}${columnLetter(c)}`;
    if (part.rowId === "*") return letters;
    const r = rowAt.get(part.rowId);
    if (r === undefined) return "#REF!";
    return `${letters}${part.flags.includes("r") ? "$" : ""}${r + 1 + rowOffset}`;
  });
}

/**
 * A formula copied `dRow` rows and `dCol` columns away, as Excel's fill does:
 * its references move with it, except the parts marked with $. One moved off
 * the sheet becomes #REF!.
 */
export function shiftFormula(stored: string, rows: Rows, columns: Cols, dRow: number, dCol: number): string {
  if (dRow === 0 && dCol === 0) return stored;
  const rowAt = new Map(rows.map((r, i) => [r.id, i]));
  const colAt = new Map(columns.map((c, i) => [c.id, i]));
  return mapRefs(stored, (part) => {
    if (part.kind !== "stored") return part.kind === "cell" ? `${part.absCol ? "$" : ""}${part.col}${part.absRow ? "$" : ""}${part.row}` : `${part.absFrom ? "$" : ""}${part.from}:${part.absTo ? "$" : ""}${part.to}`;
    const c = colAt.get(part.colId);
    const r = part.rowId === "*" ? -1 : rowAt.get(part.rowId);
    if (c === undefined || r === undefined) return "#REF!";
    const col = columns[part.flags.includes("c") ? c : c + dCol];
    const row = part.rowId === "*" ? null : rows[part.flags.includes("r") ? r : r + dRow];
    if (!col || (part.rowId !== "*" && !row)) return "#REF!";
    return `[[${col.id}|${row ? row.id : "*"}|${part.flags}]]`;
  });
}

/** The cells a formula reads, as blocks of positions (a whole column runs over every row), for the grid to outline. */
export function formulaBlocks(stored: string, rows: Rows, columns: Cols): Array<{ top: number; bottom: number; left: number; right: number }> {
  const parsed = parseFormula(stored, resolver(rows, columns));
  const out: Array<{ top: number; bottom: number; left: number; right: number }> = [];
  const visit = (node: Node) => {
    if (node.t === "ref") out.push({ top: node.row, bottom: node.row, left: node.col, right: node.col });
    else if (node.t === "range") out.push({ top: node.r1 < 0 ? 0 : Math.min(node.r1, node.r2), bottom: node.r1 < 0 ? rows.length - 1 : Math.max(node.r1, node.r2), left: Math.min(node.c1, node.c2), right: Math.max(node.c1, node.c2) });
    else if (node.t === "un" || node.t === "pct") visit(node.a);
    else if (node.t === "bin") {
      visit(node.a);
      visit(node.b);
    }
    else if (node.t === "call") node.args.forEach(visit);
  };
  if (!("error" in parsed)) visit(parsed);
  return out;
}

// ---- parsing ---------------------------------------------------------------------

type Node =
  | { t: "num"; v: number }
  | { t: "str"; v: string }
  | { t: "bool"; v: boolean }
  | { t: "err"; v: FormulaErrorCode }
  | { t: "ref"; row: number; col: number }
  | { t: "range"; r1: number; c1: number; r2: number; c2: number }
  | { t: "un"; op: "-" | "+"; a: Node }
  | { t: "pct"; a: Node }
  | { t: "bin"; op: string; a: Node; b: Node }
  | { t: "call"; name: string; args: Node[] };

type Token = { k: "num"; v: number } | { k: "str"; v: string } | { k: "word"; v: string } | { k: "op"; v: string } | { k: "ref"; row: number; col: number; whole: boolean } | { k: "err"; v: FormulaErrorCode };

/** Positions for a reference: a cell (row, col), a whole column (row -1), or none (#REF!). */
type Resolver = (part: RefPart) => Array<{ row: number; col: number }> | null;

function resolver(rows: Rows, columns: Cols): Resolver {
  const rowAt = new Map(rows.map((r, i) => [r.id, i]));
  const colAt = new Map(columns.map((c, i) => [c.id, i]));
  return (part) => {
    if (part.kind === "stored") {
      const col = colAt.get(part.colId);
      const row = part.rowId === "*" ? -1 : rowAt.get(part.rowId);
      return col === undefined || row === undefined ? null : [{ row, col }];
    }
    if (part.kind === "columns") {
      const from = letterIndex(part.from);
      const to = letterIndex(part.to);
      return from < 0 || to < 0 || from >= columns.length || to >= columns.length ? null : [{ row: -1, col: from }, { row: -1, col: to }];
    }
    const col = letterIndex(part.col);
    const row = Number(part.row) - 1;
    return col < 0 || col >= columns.length || row < 0 || row >= rows.length ? null : [{ row, col }];
  };
}

function tokenize(text: string, resolve: Resolver): Token[] | null {
  const tokens: Token[] = [];
  // References first, as markers the tokenizer then reads back.
  const refs: Array<Array<{ row: number; col: number }> | null> = [];
  const marked = mapRefs(text, (part) => {
    refs.push(resolve(part));
    return `\u0001${refs.length - 1}\u0002`;
  });
  let i = 0;
  while (i < marked.length) {
    const ch = marked[i]!;
    if (ch === " " || ch === "\t" || ch === "\n") {
      i++;
      continue;
    }
    if (ch === "\u0001") {
      const end = marked.indexOf("\u0002", i);
      const found = refs[Number(marked.slice(i + 1, end))];
      if (!found) tokens.push({ k: "err", v: "#REF!" });
      else if (found.length === 2) {
        // A whole-column range, as two whole-column references joined by ":".
        tokens.push({ k: "ref", row: -1, col: found[0]!.col, whole: true }, { k: "op", v: ":" }, { k: "ref", row: -1, col: found[1]!.col, whole: true });
      } else tokens.push({ k: "ref", row: found[0]!.row, col: found[0]!.col, whole: found[0]!.row < 0 });
      i = end + 1;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      let v = "";
      while (j < marked.length) {
        if (marked[j] === '"' && marked[j + 1] === '"') {
          v += '"';
          j += 2;
        } else if (marked[j] === '"') break;
        else v += marked[j++];
      }
      if (j >= marked.length) return null;
      tokens.push({ k: "str", v });
      i = j + 1;
      continue;
    }
    const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(marked.slice(i));
    if (num) {
      tokens.push({ k: "num", v: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    const err = /^#(REF!|NAME\?|VALUE!|DIV\/0!|CYCLE!|ERROR!)/.exec(marked.slice(i));
    if (err) {
      tokens.push({ k: "err", v: err[0] as FormulaErrorCode });
      i += err[0].length;
      continue;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(marked.slice(i));
    if (word) {
      tokens.push({ k: "word", v: word[0].toUpperCase() });
      i += word[0].length;
      continue;
    }
    const two = marked.slice(i, i + 2);
    if (two === "<>" || two === "<=" || two === ">=") {
      tokens.push({ k: "op", v: two });
      i += 2;
      continue;
    }
    if ("+-*/^&=<>%(),:;".includes(ch)) {
      // A ";" separates arguments too, as in Excel set to many languages.
      tokens.push({ k: "op", v: ch === ";" ? "," : ch });
      i++;
      continue;
    }
    return null;
  }
  return tokens;
}

function parseFormula(text: string, resolve: Resolver): Node | { error: FormulaErrorCode } {
  const body = text.trimStart().replace(/^=/, "");
  const read = tokenize(body, resolve);
  if (!read || read.length === 0) return { error: "#ERROR!" };
  const tokens: Token[] = read;
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (v: string) => peek()?.k === "op" && (peek() as { v: string }).v === v;
  const fail = (): never => {
    throw new Error("parse");
  };
  const expect = (v: string) => (isOp(v) ? pos++ : fail());

  const primary = (): Node => {
    const tok = tokens[pos++];
    if (!tok) return fail();
    if (tok.k === "num") return { t: "num", v: tok.v };
    if (tok.k === "str") return { t: "str", v: tok.v };
    if (tok.k === "err") return { t: "err", v: tok.v };
    if (tok.k === "ref") {
      if (isOp(":")) {
        pos++;
        const end = tokens[pos++];
        if (!end || (end.k !== "ref" && end.k !== "err")) return fail();
        if (end.k === "err") return { t: "err", v: end.v };
        if (tok.whole !== end.whole) return fail();
        return { t: "range", r1: tok.row, c1: tok.col, r2: end.row, c2: end.col };
      }
      if (tok.whole) return fail();
      return { t: "ref", row: tok.row, col: tok.col };
    }
    if (tok.k === "word") {
      if (isOp("(")) {
        pos++;
        const args: Node[] = [];
        if (!isOp(")")) {
          args.push(expression());
          while (isOp(",")) {
            pos++;
            args.push(expression());
          }
        }
        expect(")");
        return { t: "call", name: tok.v, args };
      }
      if (tok.v === "TRUE" || tok.v === "FALSE") return { t: "bool", v: tok.v === "TRUE" };
      return { t: "err", v: "#NAME?" };
    }
    if (tok.k === "op" && tok.v === "(") {
      const inner = expression();
      expect(")");
      return inner;
    }
    return fail();
  };
  const postfix = (): Node => {
    let node = primary();
    while (isOp("%")) {
      pos++;
      node = { t: "pct", a: node };
    }
    return node;
  };
  const unary = (): Node => {
    if (isOp("-") || isOp("+")) {
      const op = (tokens[pos++] as { v: "-" | "+" }).v;
      return { t: "un", op, a: unary() };
    }
    return postfix();
  };
  const power = (): Node => {
    let node = unary();
    while (isOp("^")) {
      pos++;
      node = { t: "bin", op: "^", a: node, b: unary() };
    }
    return node;
  };
  const term = (): Node => {
    let node = power();
    while (isOp("*") || isOp("/")) {
      const op = (tokens[pos++] as { v: string }).v;
      node = { t: "bin", op, a: node, b: power() };
    }
    return node;
  };
  const additive = (): Node => {
    let node = term();
    while (isOp("+") || isOp("-")) {
      const op = (tokens[pos++] as { v: string }).v;
      node = { t: "bin", op, a: node, b: term() };
    }
    return node;
  };
  const concat = (): Node => {
    let node = additive();
    while (isOp("&")) {
      pos++;
      node = { t: "bin", op: "&", a: node, b: additive() };
    }
    return node;
  };
  function expression(): Node {
    let node = concat();
    while (["=", "<>", "<", ">", "<=", ">="].some(isOp)) {
      const op = (tokens[pos++] as { v: string }).v;
      node = { t: "bin", op, a: node, b: concat() };
    }
    return node;
  }
  try {
    const node = expression();
    if (pos !== tokens.length) return { error: "#ERROR!" };
    return node;
  } catch {
    return { error: "#ERROR!" };
  }
}

// ---- evaluating ------------------------------------------------------------------

class FormulaError {
  constructor(readonly code: FormulaErrorCode) {}
}
type Scalar = number | string | boolean | null | FormulaError;
type Value = Scalar | Scalar[];

const err = (code: FormulaErrorCode) => new FormulaError(code);
const isErr = (v: unknown): v is FormulaError => v instanceof FormulaError;

function toNumber(v: Scalar): number | FormulaError {
  if (isErr(v)) return v;
  if (v === null) return 0;
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  const s = v.trim().replace(/,/g, "");
  if (s === "") return 0;
  return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?%?$/i.test(s) ? (s.endsWith("%") ? Number(s.slice(0, -1)) / 100 : Number(s)) : err("#VALUE!");
}

/** A number in a range, as SUM reads it: numbers and number-like text; everything else is passed over. */
function rangeNumber(v: Scalar): number | null | FormulaError {
  if (isErr(v)) return v;
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    const n = toNumber(v);
    return typeof n === "number" && v.trim() !== "" ? n : null;
  }
  return null;
}

function toText(v: Scalar): string | FormulaError {
  if (isErr(v)) return v;
  if (v === null) return "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "number") return String(clean(v));
  return v;
}

function toBool(v: Scalar): boolean | FormulaError {
  if (isErr(v)) return v;
  if (typeof v === "boolean") return v;
  if (v === null) return false;
  if (typeof v === "number") return v !== 0;
  const s = v.trim().toUpperCase();
  if (s === "TRUE") return true;
  if (s === "FALSE") return false;
  return err("#VALUE!");
}

/** Floating point noise off (0.1 + 0.2 is 0.3), as Excel shows 15 significant digits. */
function clean(n: number): number {
  return Number.isFinite(n) ? Number.parseFloat(n.toPrecision(15)) : n;
}

function compare(op: string, a: Scalar, b: Scalar): boolean | FormulaError {
  if (isErr(a)) return a;
  if (isErr(b)) return b;
  const rank = (v: Scalar) => (typeof v === "number" || v === null ? 0 : typeof v === "string" ? 1 : 2);
  let c: number;
  const na = a === null ? (typeof b === "string" ? "" : 0) : a;
  const nb = b === null ? (typeof a === "string" ? "" : 0) : b;
  if (rank(na) !== rank(nb)) c = rank(na) - rank(nb);
  else if (typeof na === "string" && typeof nb === "string") c = na.localeCompare(nb, undefined, { sensitivity: "base" });
  else c = Number(na) - Number(nb);
  switch (op) {
    case "=":
      return c === 0;
    case "<>":
      return c !== 0;
    case "<":
      return c < 0;
    case ">":
      return c > 0;
    case "<=":
      return c <= 0;
    default:
      return c >= 0;
  }
}

/**
 * The rows with every formula replaced by its value (an error as its code, or
 * as an empty cell with `errorsAsEmpty`, as a task's assets read it). Rows
 * without a formula come back as they are.
 */
export function evaluateFormulas<R extends Pick<TrackerRow, "id" | "cells">>(rows: readonly R[], columns: Cols, options: { errorsAsEmpty?: boolean } = {}): R[] {
  let any = false;
  for (const row of rows) {
    for (const value of Object.values(row.cells)) {
      if (isFormula(value)) {
        any = true;
        break;
      }
    }
    if (any) break;
  }
  if (!any) return rows as R[];

  const resolve = resolver(rows, columns);
  const parsed = new Map<string, Node | { error: FormulaErrorCode }>();
  const memo = new Map<string, Scalar>();
  const running = new Set<string>();

  const cellValue = (r: number, c: number): Scalar => {
    const row = rows[r];
    const column = columns[c];
    if (!row || !column) return err("#REF!");
    const raw = row.cells[column.id];
    if (!isFormula(raw)) return raw === undefined || raw === null || (typeof raw === "string" && raw === "") ? null : raw;
    const key = `${r}:${c}`;
    if (memo.has(key)) return memo.get(key)!;
    if (running.has(key)) return err("#CYCLE!");
    running.add(key);
    let tree = parsed.get(raw);
    if (!tree) {
      tree = parseFormula(raw, resolve);
      parsed.set(raw, tree);
    }
    let result: Scalar;
    if ("error" in tree) result = err(tree.error);
    else {
      const v = evaluate(tree);
      result = Array.isArray(v) ? err("#VALUE!") : v;
    }
    if (typeof result === "number") result = Number.isFinite(result) ? clean(result) : err("#DIV/0!");
    running.delete(key);
    memo.set(key, result);
    return result;
  };

  const rangeValues = (n: Extract<Node, { t: "range" }>): Scalar[] => {
    const out: Scalar[] = [];
    const top = n.r1 < 0 ? 0 : Math.min(n.r1, n.r2);
    const bottom = n.r1 < 0 ? rows.length - 1 : Math.max(n.r1, n.r2);
    for (let r = top; r <= bottom; r++) for (let c = Math.min(n.c1, n.c2); c <= Math.max(n.c1, n.c2); c++) out.push(cellValue(r, c));
    return out;
  };

  const scalar = (node: Node): Scalar => {
    const v = evaluate(node);
    return Array.isArray(v) ? err("#VALUE!") : v;
  };

  const numbersOf = (args: Node[]): number[] | FormulaError => {
    const out: number[] = [];
    for (const arg of args) {
      const v = evaluate(arg);
      if (Array.isArray(v)) {
        for (const item of v) {
          const n = rangeNumber(item);
          if (isErr(n)) return n;
          if (n !== null) out.push(n);
        }
      } else {
        const n = toNumber(v);
        if (isErr(n)) return n;
        out.push(n);
      }
    }
    return out;
  };

  const call = (name: string, args: Node[]): Scalar => {
    switch (name) {
      case "SUM": {
        const ns = numbersOf(args);
        return isErr(ns) ? ns : ns.reduce((a, b) => a + b, 0);
      }
      case "AVERAGE": {
        const ns = numbersOf(args);
        if (isErr(ns)) return ns;
        return ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : err("#DIV/0!");
      }
      case "MIN":
      case "MAX": {
        const ns = numbersOf(args);
        if (isErr(ns)) return ns;
        return ns.length ? (name === "MIN" ? Math.min(...ns) : Math.max(...ns)) : 0;
      }
      case "COUNT":
      case "COUNTA": {
        let count = 0;
        for (const arg of args) {
          const v = evaluate(arg);
          for (const item of Array.isArray(v) ? v : [v]) {
            if (name === "COUNTA" ? item !== null && item !== "" : typeof item === "number" || (typeof item === "string" && item.trim() !== "" && typeof toNumber(item) === "number")) count++;
          }
        }
        return count;
      }
      case "IF": {
        if (args.length < 2 || args.length > 3) return err("#ERROR!");
        const test = toBool(scalar(args[0]!));
        if (isErr(test)) return test;
        return test ? scalar(args[1]!) : args[2] ? scalar(args[2]) : false;
      }
      case "ROUND": {
        if (args.length < 1 || args.length > 2) return err("#ERROR!");
        const x = toNumber(scalar(args[0]!));
        const d = args[1] ? toNumber(scalar(args[1])) : 0;
        if (isErr(x)) return x;
        if (isErr(d)) return d;
        const f = 10 ** Math.trunc(d);
        // Halves away from zero, as Excel rounds.
        return (Math.sign(x) * Math.round(Math.abs(x) * f + 1e-9)) / f;
      }
      case "ABS": {
        if (args.length !== 1) return err("#ERROR!");
        const x = toNumber(scalar(args[0]!));
        return isErr(x) ? x : Math.abs(x);
      }
      case "CONCAT": {
        let s = "";
        for (const arg of args) {
          const v = evaluate(arg);
          for (const item of Array.isArray(v) ? v : [v]) {
            const t = toText(item);
            if (isErr(t)) return t;
            s += t;
          }
        }
        return s;
      }
      default:
        return err("#NAME?");
    }
  };

  function evaluate(node: Node): Value {
    switch (node.t) {
      case "num":
        return node.v;
      case "str":
        return node.v;
      case "bool":
        return node.v;
      case "err":
        return err(node.v);
      case "ref":
        return cellValue(node.row, node.col);
      case "range":
        return rangeValues(node);
      case "un": {
        const x = toNumber(scalar(node.a));
        return isErr(x) ? x : node.op === "-" ? -x : x;
      }
      case "pct": {
        const x = toNumber(scalar(node.a));
        return isErr(x) ? x : x / 100;
      }
      case "call":
        return call(node.name, node.args);
      case "bin": {
        const a = scalar(node.a);
        const b = scalar(node.b);
        if (node.op === "&") {
          const x = toText(a);
          const y = toText(b);
          return isErr(x) ? x : isErr(y) ? y : x + y;
        }
        if (["=", "<>", "<", ">", "<=", ">="].includes(node.op)) return compare(node.op, a, b);
        const x = toNumber(a);
        const y = toNumber(b);
        if (isErr(x)) return x;
        if (isErr(y)) return y;
        switch (node.op) {
          case "+":
            return x + y;
          case "-":
            return x - y;
          case "*":
            return x * y;
          case "/":
            return y === 0 ? err("#DIV/0!") : x / y;
          default:
            return x ** y;
        }
      }
    }
  }

  return rows.map((row, r) => {
    let cells: Record<EntityId, TrackerCellValue> | null = null;
    columns.forEach((column, c) => {
      if (!isFormula(row.cells[column.id])) return;
      cells ??= { ...row.cells };
      const v = cellValue(r, c);
      if (isErr(v)) {
        if (options.errorsAsEmpty) delete cells[column.id];
        else cells[column.id] = v.code;
      } else if (v === null || v === "") delete cells[column.id];
      else cells[column.id] = v;
    });
    // A formula under a column since deleted is dropped with it.
    return cells ? { ...row, cells } : row;
  });
}

/** "A1" text for a cell at these positions. */
export function cellAddress(row: number, col: number): string {
  return `${columnLetter(col)}${row + 1}`;
}

/** The colours references take while a formula is typed, in the order they first appear (as Excel colours them). */
export const FORMULA_REF_COLORS = ["#2f6fed", "#d93f3f", "#8b3fd9", "#1f9d55", "#c27c0e", "#0f9fb5", "#d0368a", "#6b7a1f"] as const;

/**
 * Where the references sit in a formula as typed, each with its colour and
 * the cells it means (positions; a whole column's rows run to `rowCount`). A
 * range (B2:C4) is one reference; the same one twice keeps one colour.
 */
export function formulaRefSpans(text: string, rowCount: number): Array<{ start: number; end: number; color: string; block: { top: number; bottom: number; left: number; right: number } }> {
  const parts: Array<{ start: number; end: number; block: { top: number; bottom: number; left: number; right: number } }> = [];
  mapRefs(text, (part, start, end) => {
    if (part.kind === "cell") {
      const col = letterIndex(part.col);
      const row = Number(part.row) - 1;
      if (col >= 0 && row >= 0) parts.push({ start, end, block: { top: row, bottom: row, left: col, right: col } });
    } else if (part.kind === "columns") {
      const a = letterIndex(part.from);
      const b = letterIndex(part.to);
      if (a >= 0 && b >= 0) parts.push({ start, end, block: { top: 0, bottom: Math.max(0, rowCount - 1), left: Math.min(a, b), right: Math.max(a, b) } });
    }
    return text.slice(start, end);
  });
  // "B2" ":" "C4" is one range.
  const joined: typeof parts = [];
  for (const part of parts) {
    const prev = joined[joined.length - 1];
    if (prev && text.slice(prev.end, part.start) === ":") {
      prev.end = part.end;
      prev.block = { top: Math.min(prev.block.top, part.block.top), bottom: Math.max(prev.block.bottom, part.block.bottom), left: Math.min(prev.block.left, part.block.left), right: Math.max(prev.block.right, part.block.right) };
    } else joined.push({ ...part, block: { ...part.block } });
  }
  const colourOf = new Map<string, string>();
  return joined.map((part) => {
    const key = text.slice(part.start, part.end).replace(/\$/g, "").toUpperCase();
    if (!colourOf.has(key)) colourOf.set(key, FORMULA_REF_COLORS[colourOf.size % FORMULA_REF_COLORS.length]!);
    return { ...part, color: colourOf.get(key)! };
  });
}
