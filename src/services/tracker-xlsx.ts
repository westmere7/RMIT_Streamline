import type { TrackerCellFormat, TrackerCellValue, TrackerColumn, TrackerRow, TrackerSheet, TrackerSheetInput, TrackerTextSize } from "@/domain";
import { TRACKER_TEXT_SIZE_PT, cellColumn, cleanCellFormat, columnLetter, coveredCellKeys, evaluateFormulas, formulaToA1, isFormula as isSheetFormula, personNames, sheetSpans } from "@/domain";
import { effectiveSummary, excelNumberFormat } from "@/features/trackers/sheet-view";
import { STATUS_COLORS, TEMPLATE_STYLE, YES_NO_COLORS, resolveOptionColors } from "@/features/trackers/tracker-template";
import { newId } from "@/lib/ids";
import { normalizeLinkHref } from "@/lib/rich-text";
import { TrackerService } from "./tracker-service";

/**
 * .xlsx in and out. Export reproduces the workbook conventions the team knows
 * (navy header, phase/channel bands, dropdown validation, status colours, frozen
 * columns, an autofilter on the header, number formats, and a totals row whose
 * cells are live Excel formulas); import reads any workbook back into sheets,
 * recognising those same conventions so a round trip is lossless for everything
 * the grid models.
 *
 * exceljs is loaded lazily: it is ~1 MB and only needed when someone clicks
 * Import or Export.
 */

type ExcelJS = typeof import("exceljs");

async function loadExcel(): Promise<ExcelJS> {
  const mod = await import("exceljs");
  return (mod as unknown as { default?: ExcelJS }).default ?? mod;
}

const FONT = "Arial";

// ---- Export --------------------------------------------------------------------

/** A cell's bold, italic, underline, size and link, the Excel way. */
function applyCellFormat(cell: import("exceljs").Cell, format: TrackerCellFormat | undefined) {
  if (!format) return;
  const font: Partial<import("exceljs").Font> = { ...(cell.font ?? {}), name: FONT };
  if (format.bold) font.bold = true;
  if (format.italic) font.italic = true;
  if (format.underline) font.underline = true;
  if (format.size) font.size = TRACKER_TEXT_SIZE_PT[format.size];
  const href = format.link ? normalizeLinkHref(format.link) : null;
  const plain = cell.value !== null && cell.value !== undefined && (typeof cell.value === "string" || typeof cell.value === "number");
  if (href && plain) {
    cell.value = { text: String(cell.value), hyperlink: href };
    font.color = { argb: "FF0563C1" };
  }
  cell.font = font;
}

/** A font size read against the sheet's usual one. */
function sizeFromRatio(ratio: number): Exclude<TrackerTextSize, "md"> | undefined {
  if (ratio < 0.9) return "sm";
  if (ratio >= 1.45) return "xl";
  if (ratio > 1.15) return "lg";
  return undefined;
}

export async function sheetsToWorkbook(name: string, sheets: TrackerSheet[]): Promise<Uint8Array<ArrayBuffer>> {
  const Excel = await loadExcel();
  const workbook = new Excel.Workbook();
  workbook.creator = "RMIT Streamline";
  workbook.title = name;
  for (const sheet of sheets) writeSheet(workbook, sheet);
  const buffer = await workbook.xlsx.writeBuffer();
  const view = buffer as unknown as Uint8Array;
  const copy = new Uint8Array(new ArrayBuffer(view.byteLength));
  copy.set(view);
  return copy;
}

function writeSheet(workbook: import("exceljs").Workbook, sheet: TrackerSheet): void {
  const ws = workbook.addWorksheet(excelSafeName(sheet.name), { views: [{ state: "frozen", xSplit: Math.min(sheet.frozenColumns, sheet.columns.length), ySplit: 1 }] });
  const lastCol = Math.max(1, sheet.columns.length);

  ws.columns = sheet.columns.map((c) => ({ key: c.id, width: Math.max(8, Math.round(c.width / 7)) }));

  const header = ws.getRow(1);
  sheet.columns.forEach((column, i) => {
    const cell = header.getCell(i + 1);
    cell.value = column.name;
    cell.font = { name: FONT, bold: true, color: { argb: `FF${TEMPLATE_STYLE.headerText}` } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${TEMPLATE_STYLE.headerFill}` } };
    cell.alignment = { vertical: "middle", wrapText: true };
  });
  header.height = 22;

  const covered = coveredCellKeys(sheet.rows, sheet.columns);
  // Formulas go in as Excel formulas (a row lower: the column names take row 1), with their values.
  const values = evaluateFormulas(sheet.rows, sheet.columns);
  sheet.rows.forEach((row, index) => {
    const r = ws.getRow(index + 2);
    if (row.kind === "section") {
      const cell = r.getCell(1);
      cell.value = row.label ?? "";
      cell.font = { name: FONT, bold: true, color: { argb: `FF${TEMPLATE_STYLE.sectionText}` } };
      for (let c = 1; c <= lastCol; c++) r.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${TEMPLATE_STYLE.sectionFill}` } };
      if (lastCol > 1) ws.mergeCells(index + 2, 1, index + 2, lastCol);
      return;
    }
    const header = row.kind === "subsection";
    sheet.columns.forEach((sheetColumn, i) => {
      const column = cellColumn(row, sheetColumn);
      const cell = r.getCell(i + 1);
      cell.font = header ? { name: FONT, bold: true, color: { argb: `FF${TEMPLATE_STYLE.subsectionText}` } } : { name: FONT };
      if (header) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${TEMPLATE_STYLE.subsectionFill}` } };
      cell.alignment = { vertical: "top", wrapText: column.type === "longText" };
      const stored = covered.has(`${row.id}:${column.id}`) ? undefined : row.cells[column.id];
      const value = isSheetFormula(stored) ? values[index]!.cells[column.id] : stored;
      const format = row.formats?.[column.id];
      if (isSheetFormula(stored)) {
        const result = value === undefined || value === null ? undefined : typeof value === "string" && value.startsWith("#") ? { error: value } : value;
        cell.value = { formula: formulaToA1(stored, sheet.rows, sheet.columns, 1).replace(/^=/, ""), ...(result !== undefined ? { result } : {}) } as import("exceljs").CellFormulaValue;
        applyCellFormat(cell, format);
        return;
      }
      if (value === undefined || value === null || value === "") {
        applyCellFormat(cell, format);
        return;
      }
      switch (column.type) {
        case "date": {
          const d = typeof value === "string" ? new Date(`${value}T00:00:00Z`) : null;
          if (d && !Number.isNaN(d.getTime())) {
            cell.value = d;
            cell.numFmt = "dd/mm/yyyy";
          } else cell.value = String(value);
          break;
        }
        case "url":
          cell.value = typeof value === "string" && /^https?:\/\//i.test(value) ? { text: value, hyperlink: value } : String(value);
          cell.font = { name: FONT, color: { argb: "FF0563C1" }, underline: true };
          break;
        case "checkbox":
          cell.value = value === true ? "Y" : "N";
          break;
        case "person":
          // Names, not ids: the workbook is read by people, and importing it
          // back reads the names as a PIC column the asset mapping understands.
          cell.value = personNames(value);
          break;
        case "number": {
          const n = typeof value === "number" ? value : Number(String(value).replace(/[,\s]/g, ""));
          cell.value = Number.isFinite(n) ? n : String(value);
          const numFmt = excelNumberFormat(column.numberFormat);
          if (numFmt) cell.numFmt = numFmt;
          break;
        }
        default:
          cell.value = typeof value === "boolean" ? (value ? "Y" : "N") : value;
      }
      applyCellFormat(cell, format);
    });
  });

  // Merged cells, as merged cells.
  for (const rect of sheetSpans(sheet.rows, sheet.columns)) ws.mergeCells(rect.top + 2, rect.left + 1, rect.bottom + 2, rect.right + 1);

  // Excel's own filter buttons on the header, so the exported file sorts and filters out of the box.
  if (sheet.rows.length > 0) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: sheet.rows.length + 1, column: lastCol } };

  // Totals row: the same summaries the grid footer shows, as live formulas so
  // they keep working when the workbook is edited in Excel.
  writeTotalsRow(ws, sheet);

  // Dropdowns and their colours, the way the workbook does it.
  const lastRow = Math.max(2, sheet.rows.length + 1);
  sheet.columns.forEach((column, i) => {
    if (column.type !== "list" || !column.options?.length) return;
    const letter = columnLetter(i);
    const ref = `${letter}2:${letter}${lastRow}`;
    const list = column.options.join(",");
    // Excel caps inline lists at 255 characters; longer lists silently break, so skip them.
    if (list.length <= 255) {
      for (let r = 2; r <= lastRow; r++) ws.getCell(`${letter}${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`"${list}"`] };
    }
    for (const [option, color] of Object.entries(resolveOptionColors(column))) {
      ws.addConditionalFormatting({
        ref,
        rules: [
          { type: "cellIs", operator: "equal", formulae: [`"${option.replace(/"/g, '""')}"`], priority: 1, style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: `FF${color}` } } } },
        ],
      });
    }
  });
}

export const TOTALS_LABEL = "Total";

function writeTotalsRow(ws: import("exceljs").Worksheet, sheet: TrackerSheet): void {
  const kinds = sheet.columns.map((c) => effectiveSummary(c));
  if (sheet.rows.length === 0 || kinds.every((k) => k === "none")) return;
  const first = 2;
  const last = sheet.rows.length + 1;
  const rowNumber = last + 2; // one blank row between the data and the totals
  const row = ws.getRow(rowNumber);
  sheet.columns.forEach((column, i) => {
    const letter = columnLetter(i);
    const range = `${letter}${first}:${letter}${last}`;
    const cell = row.getCell(i + 1);
    cell.font = { name: FONT, bold: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF0F8" } };
    cell.border = { top: { style: "thin", color: { argb: "FF000054" } } };
    const kind = kinds[i]!;
    let formula: string | null = null;
    switch (kind) {
      case "count":
        formula = `COUNTA(${range})`;
        break;
      case "empty":
        formula = `COUNTBLANK(${range})`;
        break;
      case "sum":
        formula = `SUM(${range})`;
        break;
      case "average":
        formula = `IFERROR(AVERAGE(${range}),"")`;
        break;
      case "min":
        formula = `IFERROR(MIN(${range}),"")`;
        break;
      case "max":
        formula = `IFERROR(MAX(${range}),"")`;
        break;
      case "checked":
        formula = `COUNTIF(${range},"Y")`;
        break;
      case "percentChecked":
        formula = `IFERROR(COUNTIF(${range},"Y")/COUNTA(${range}),0)`;
        cell.numFmt = "0%";
        break;
    }
    if (formula) {
      cell.value = { formula, result: undefined } as unknown as import("exceljs").CellValue;
      const numFmt = column.type === "number" ? excelNumberFormat(column.numberFormat) : undefined;
      if (numFmt && kind !== "count" && kind !== "empty") cell.numFmt = numFmt;
    }
  });
  // Name the row in the first column that carries no formula, else prefix it.
  const labelIndex = kinds.findIndex((k) => k === "none");
  const labelCell = row.getCell(labelIndex === -1 ? 1 : labelIndex + 1);
  if (labelIndex === -1 && labelCell.value) return;
  labelCell.value = TOTALS_LABEL;
  labelCell.font = { name: FONT, bold: true, color: { argb: `FF${TEMPLATE_STYLE.headerFill}` } };
}

function excelSafeName(name: string): string {
  const cleaned = name.replace(/[\\/?*[\]:]/g, " ").trim() || "Sheet";
  return cleaned.slice(0, 31);
}

// ---- Import --------------------------------------------------------------------

export interface ImportedWorkbook {
  sheets: Array<Omit<TrackerSheetInput, "trackerId">>;
  /** Sheets that were skipped because they held no table. */
  skipped: string[];
}

export async function workbookToSheets(data: ArrayBuffer | Uint8Array): Promise<ImportedWorkbook> {
  const Excel = await loadExcel();
  const workbook = new Excel.Workbook();
  await workbook.xlsx.load(data as never);
  const sheets: ImportedWorkbook["sheets"] = [];
  const skipped: string[] = [];
  workbook.eachSheet((ws) => {
    if (ws.state === "hidden" || ws.state === "veryHidden") return;
    const parsed = readSheet(ws);
    if (parsed) sheets.push(parsed);
    else skipped.push(ws.name);
  });
  return { sheets, skipped };
}

function readSheet(ws: import("exceljs").Worksheet): Omit<TrackerSheetInput, "trackerId"> | null {
  const rowCount = ws.actualRowCount || ws.rowCount;
  if (!rowCount) return null;

  // Header = first row with at least three text cells.
  let headerRowNumber = 0;
  for (let r = 1; r <= Math.min(rowCount, 30); r++) {
    const texts = collectRow(ws, r).filter((v) => typeof v === "string" && v.trim()).length;
    if (texts >= 3) {
      headerRowNumber = r;
      break;
    }
  }
  if (!headerRowNumber) return null;

  const headerValues = collectRow(ws, headerRowNumber);
  const lastColumn = Math.max(
    1,
    headerValues.reduce<number>((max, v, i) => (v !== null && v !== "" ? i + 1 : max), 0),
  );
  const validations = listValidationsByColumn(ws);
  const columns: TrackerColumn[] = [];
  for (let c = 1; c <= lastColumn; c++) {
    const raw = headerValues[c - 1];
    const name = raw === null || raw === "" ? `Column ${columnLetter(c - 1)}` : String(raw).trim();
    const widthChars = ws.getColumn(c).width ?? 13;
    const options = validations.get(c);
    const column: TrackerColumn = { id: newId(), name, type: options ? "list" : "text", width: Math.round(Math.max(8, widthChars) * 7) };
    if (options) {
      column.options = options;
      const colors = knownOptionColors(options);
      if (colors) column.optionColors = colors;
    }
    columns.push(column);
  }

  const merges = fullWidthMerges(ws, lastColumn);
  const rows: TrackerRow[] = [];
  const dateHits = new Map<number, number>();
  const urlHits = new Map<number, number>();
  const numberHits = new Map<number, number>();
  const filled = new Map<number, number>();
  const styled: Array<{ row: TrackerRow; columnId: string; font: Partial<import("exceljs").Font> | undefined; linked: boolean }> = [];
  // Which of our rows each workbook row became (totals rows become none), for its merged cells.
  const byExcelRow = new Map<number, TrackerRow>();
  let lastRow: { r: number; length: number } | null = null;
  const noteRow = () => {
    if (lastRow && rows.length > lastRow.length) byExcelRow.set(lastRow.r, rows[rows.length - 1]!);
  };
  for (let r = headerRowNumber + 1; r <= rowCount; r++) {
    noteRow();
    lastRow = { r, length: rows.length };
    const excelRow = ws.getRow(r);
    const values = collectRow(ws, r, lastColumn, true);
    // A row merged across the table is a phase/channel band; exceljs repeats the
    // merged value in every cell, so this must be decided before counting cells.
    if (merges.has(r)) {
      const label = values.find((v) => v !== null && v !== "");
      const fill = fillArgb(excelRow.getCell(1));
      const kind = fill && fill.slice(2).toUpperCase() === TEMPLATE_STYLE.subsectionFill ? "subsection" : "section";
      rows.push({ id: newId(), kind, label: label === undefined ? "" : String(label), cells: {} });
      continue;
    }
    const nonEmpty = values.map((v, i) => (v === null || v === "" ? -1 : i)).filter((i) => i >= 0);
    if (nonEmpty.length === 0) {
      rows.push({ id: newId(), kind: "data", cells: {} });
      continue;
    }
    // A totals row (ours or Excel's): every filled cell is a formula, or the row is labelled "Total".
    const formulaCells = nonEmpty.filter((i) => isFormula(excelRow.getCell(i + 1))).length;
    const labelled = values.some((v) => typeof v === "string" && v.trim().toLowerCase() === TOTALS_LABEL.toLowerCase());
    if (formulaCells > 0 && formulaCells >= nonEmpty.length - (labelled ? 1 : 0)) continue;
    const first = excelRow.getCell(1);
    const fill = fillArgb(first);
    const bandLike = nonEmpty.length === 1 && nonEmpty[0] === 0 && fill && fill !== "FFFFFFFF" && first.font?.bold;
    if (bandLike) {
      const kind = fill && fill.slice(2).toUpperCase() === TEMPLATE_STYLE.subsectionFill ? "subsection" : "section";
      rows.push({ id: newId(), kind, label: String(values[0]), cells: {} });
      continue;
    }
    const cells: TrackerRow["cells"] = {};
    // A row in the sheet header colours is a sheet header: its cells are text, and they say nothing of the column types.
    const header = !!fill && fill.slice(2).toUpperCase() === TEMPLATE_STYLE.subsectionFill;
    const dataRow: TrackerRow = { id: newId(), kind: header ? "subsection" : "data", cells };
    values.forEach((value, i) => {
      if (value === null || value === "") return;
      const column = columns[i]!;
      cells[column.id] = header && typeof value !== "string" ? String(value) : value;
      if (header) return;
      filled.set(i, (filled.get(i) ?? 0) + 1);
      const cell = excelRow.getCell(i + 1);
      if (cell.type === 4 || cell.value instanceof Date) dateHits.set(i, (dateHits.get(i) ?? 0) + 1);
      if (typeof value === "string" && /^https?:\/\//i.test(value)) urlHits.set(i, (urlHits.get(i) ?? 0) + 1);
      if (typeof value === "number" && !(cell.value instanceof Date)) numberHits.set(i, (numberHits.get(i) ?? 0) + 1);
      const linked = !!cell.value && typeof cell.value === "object" && "hyperlink" in (cell.value as object);
      styled.push({ row: dataRow, columnId: column.id, font: cell.font, linked });
    });
    rows.push(dataRow);
  }

  // Infer types from what the column actually holds.
  columns.forEach((column, i) => {
    if (column.type === "list") return;
    const total = filled.get(i) ?? 0;
    if (total && (dateHits.get(i) ?? 0) >= total * 0.6) column.type = "date";
    else if (total && (urlHits.get(i) ?? 0) >= total * 0.6) column.type = "url";
    else if (total && (numberHits.get(i) ?? 0) >= total * 0.8) {
      column.type = "number";
      const fmt = numberFormatFromExcel(ws, i + 1, headerRowNumber + 1);
      if (fmt) column.numberFormat = fmt;
    } else if (column.width >= 200) column.type = "longText";
  });
  // Now the types are known, coerce every stored value.
  for (const row of rows) {
    if (row.kind !== "data") continue;
    for (const [columnId, value] of Object.entries(row.cells)) {
      const column = columns.find((c) => c.id === columnId)!;
      const coerced = TrackerService.coerce(column, value);
      if (coerced === null) delete row.cells[columnId];
      else row.cells[columnId] = coerced;
    }
  }

  noteRow();
  importMerges(ws, columns, rows, byExcelRow, merges);

  // Bold, italic and underline as they are; sizes against the sheet's usual
  // one. A link's own underline is the link's, not the cell's.
  const sizes = new Map<number, number>();
  for (const s of styled) sizes.set(s.font?.size ?? 11, (sizes.get(s.font?.size ?? 11) ?? 0) + 1);
  const baseSize = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 11;
  for (const { row, columnId, font, linked } of styled) {
    if (!(columnId in row.cells)) continue;
    const format = cleanCellFormat({ bold: !!font?.bold, italic: !!font?.italic, underline: !linked && !!font?.underline, size: sizeFromRatio((font?.size ?? 11) / baseSize) });
    if (format) row.formats = { ...row.formats, [columnId]: format };
  }

  // Trim trailing blank rows but keep a few for typing.
  let end = rows.length;
  while (end > 0 && rows[end - 1]!.kind === "data" && Object.keys(rows[end - 1]!.cells).length === 0) end--;
  const trimmed = rows.slice(0, end);
  while (trimmed.length < end + 3) trimmed.push({ id: newId(), kind: "data", cells: {} });

  const frozen = ws.views?.find((v) => v.state === "frozen") as { xSplit?: number } | undefined;
  return { name: ws.name, columns, rows: trimmed, frozenColumns: Math.min(frozen?.xSplit ?? 1, columns.length) };
}

function collectRow(ws: import("exceljs").Worksheet, r: number, upTo?: number, raw = false): TrackerCellValue[] {
  const row = ws.getRow(r);
  const count = upTo ?? Math.max(row.cellCount, row.actualCellCount);
  const values: TrackerCellValue[] = [];
  for (let c = 1; c <= count; c++) values.push(cellValue(row.getCell(c), raw));
  return values;
}

function cellValue(cell: import("exceljs").Cell, raw: boolean): TrackerCellValue {
  const v = cell.value as unknown;
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, "0")}-${String(v.getUTCDate()).padStart(2, "0")}`;
  if (typeof v === "object") {
    const o = v as { richText?: Array<{ text: string }>; text?: string | { richText: Array<{ text: string }> }; hyperlink?: string; result?: unknown; formula?: string; error?: string };
    if (o.richText) return o.richText.map((t) => t.text).join("");
    if (o.hyperlink) return typeof o.text === "string" ? (raw && /^https?:\/\//i.test(o.hyperlink) ? o.hyperlink : o.text) : o.hyperlink;
    if (o.formula !== undefined || o.result !== undefined) return o.result === undefined || o.result === null ? null : (o.result as TrackerCellValue);
    if (typeof o.text === "string") return o.text;
    if (o.error) return null;
    return String(v);
  }
  if (typeof v === "boolean" || typeof v === "number") return v;
  return String(v);
}

function isFormula(cell: import("exceljs").Cell): boolean {
  const v = cell.value as { formula?: string; sharedFormula?: string } | null;
  return !!v && typeof v === "object" && ("formula" in v || "sharedFormula" in v);
}

/** Reads the first data cell's number format back into ours. */
function numberFormatFromExcel(ws: import("exceljs").Worksheet, column: number, firstDataRow: number): TrackerColumn["numberFormat"] | undefined {
  for (let r = firstDataRow; r < firstDataRow + 20; r++) {
    const cell = ws.getRow(r).getCell(column);
    if (typeof cell.value !== "number") continue;
    const fmt = cell.numFmt ?? "";
    if (!fmt || fmt === "General") return undefined;
    if (fmt.includes("%")) return "percent";
    if (fmt.includes("$")) return "currency";
    if (/0\.00/.test(fmt)) return "decimal";
    if (/#,##0(?!\.)/.test(fmt) || fmt === "0") return "integer";
    return undefined;
  }
  return undefined;
}

function fillArgb(cell: import("exceljs").Cell): string | null {
  const fill = cell.fill as { type?: string; fgColor?: { argb?: string } } | undefined;
  return fill?.type === "pattern" ? (fill.fgColor?.argb ?? null) : null;
}

/**
 * The workbook's other merged cells, as merges: in one row or down rows of
 * one kind that sit together here. Only the top-left value is kept (exceljs
 * repeats it in every merged cell); a merge down data rows is then shared by
 * them, as the workbook shows it.
 */
function importMerges(ws: import("exceljs").Worksheet, columns: TrackerColumn[], rows: TrackerRow[], byExcelRow: ReadonlyMap<number, TrackerRow>, bands: ReadonlySet<number>): void {
  const model = (ws as unknown as { model?: { merges?: string[] } }).model;
  const index = new Map(rows.map((row, i) => [row, i]));
  for (const range of model?.merges ?? []) {
    const m = range.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
    if (!m) continue;
    const top = Number(m[2]);
    const bottom = Number(m[4]);
    const left = letterIndex(m[1]!);
    const right = letterIndex(m[3]!);
    if (top === bottom && bands.has(top)) continue;
    if (right >= columns.length || left < 0 || bottom < top || right < left || (top === bottom && left === right)) continue;
    const block: TrackerRow[] = [];
    for (let r = top; r <= bottom; r++) {
      const row = byExcelRow.get(r);
      if (row) block.push(row);
    }
    if (block.length !== bottom - top + 1) continue;
    const kind = block[0]!.kind;
    if (kind === "section" || block.some((row) => row.kind !== kind)) continue;
    if (block.some((row, i) => i > 0 && index.get(row) !== index.get(block[i - 1]!)! + 1)) continue;
    const anchor = columns[left]!.id;
    block[0]!.spans = { ...(block[0]!.spans ?? {}), [anchor]: { col: columns[right]!.id, ...(block.length > 1 ? { row: block[block.length - 1]!.id } : {}) } };
    block.forEach((row, i) => {
      for (let c = left; c <= right; c++) {
        if (i === 0 && c === left) continue;
        delete row.cells[columns[c]!.id];
      }
    });
  }
}

/** Rows merged across most of the table are section bands. */
function fullWidthMerges(ws: import("exceljs").Worksheet, lastColumn: number): Set<number> {
  const rows = new Set<number>();
  const model = (ws as unknown as { model?: { merges?: string[] } }).model;
  for (const range of model?.merges ?? []) {
    const m = range.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
    if (!m) continue;
    const [, c1, r1, c2, r2] = m;
    if (r1 !== r2 || c1 !== "A") continue;
    if (letterIndex(c2!) + 1 >= Math.max(3, Math.ceil(lastColumn / 2))) rows.add(Number(r1));
  }
  return rows;
}

function letterIndex(letters: string): number {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Column number → dropdown options, from the sheet's list validations. */
function listValidationsByColumn(ws: import("exceljs").Worksheet): Map<number, string[]> {
  const result = new Map<number, string[]>();
  const validations = (ws as unknown as { dataValidations?: { model?: Record<string, { type?: string; formulae?: string[] }> } }).dataValidations;
  const model = validations?.model ?? {};
  for (const [ref, dv] of Object.entries(model)) {
    if (dv.type !== "list" || !dv.formulae?.[0]) continue;
    const formula = dv.formulae[0].trim();
    if (!formula.startsWith('"')) continue; // range references point at another sheet; nothing to import
    const options = formula
      .replace(/^"|"$/g, "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (options.length === 0) continue;
    for (const part of ref.split(/\s+/)) {
      const m = part.match(/^([A-Z]+)/);
      if (!m) continue;
      const col = letterIndex(m[1]!) + 1;
      const existing = result.get(col);
      if (!existing || options.length > existing.length) result.set(col, options);
    }
  }
  return result;
}

/** Re-attach the template's colours when an imported dropdown is the status or Y/N list. */
function knownOptionColors(options: string[]): Record<string, string> | undefined {
  const upper = options.map((o) => o.toUpperCase());
  if (upper.some((o) => o in STATUS_COLORS)) {
    const colors: Record<string, string> = {};
    for (const o of options) {
      const color = STATUS_COLORS[o.toUpperCase()];
      if (color) colors[o] = color;
    }
    return colors;
  }
  if (upper.every((o) => o in YES_NO_COLORS)) return Object.fromEntries(options.map((o) => [o, YES_NO_COLORS[o.toUpperCase()]!]));
  return undefined;
}
