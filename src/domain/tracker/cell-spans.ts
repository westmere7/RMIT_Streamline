import type { EntityId } from "@/domain/common/types";
import type { TrackerAssetMapping, TrackerCellValue, TrackerColumn, TrackerRow, TrackerSheet, TrackerSpanEnd } from "@/domain/tracker/tracker";

/**
 * Merged cells and the two kinds of header row.
 *
 * A merge is a block of cells whose top-left cell holds the value; the other
 * cells hold nothing (edits aimed at them are dropped) and show as part of it.
 * Its rows are all data rows or all sheet headers, and never cross a
 * sheet/asset header, so a merge always sits inside one group of assets.
 *
 * For a task's assets, a merge running down data rows is shared: every row it
 * covers reads the value in its first column. Three banners under one merged
 * Quantity of 3 are three assets of 3 each, nine in all; a merged Sizes cell
 * is in each of their specs. Its other columns read as empty. Each data row
 * stays exactly one asset whatever is merged.
 *
 * Guards, on a sheet holding a task's assets:
 * - a merge may not cover a column the assets read beyond its first column
 *   (the merged text would look like the asset's type or date while the asset
 *   has none): merging is refused, and merges a new mapping would break are
 *   split (splitAssetSpans);
 * - a shared cell is changed in the sheet only: the Assets tab refuses to
 *   change one asset's share of it (sharedCellAt).
 * Splitting a merge that runs down data rows copies its value into each row,
 * so no asset changes when cells are unmerged, rows moved or types changed.
 */

/** A merge in a given order of rows and columns (positions), with its top-left cell's ids. */
export interface CellRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
  rowId: EntityId;
  colId: EntityId;
  kind: "data" | "subsection";
}

/** Rows that hold cells: data rows and sheet headers. A sheet/asset header is a band with a label. */
export function holdsCells(row: Pick<TrackerRow, "kind">): boolean {
  return row.kind !== "section";
}

/**
 * The column as a row's cells are typed: a sheet header's cells are text
 * (column titles, notes), whatever the column holds in data rows.
 */
export function cellColumn<C extends Pick<TrackerColumn, "type">>(row: Pick<TrackerRow, "kind">, column: C): C {
  return row.kind === "subsection" && column.type !== "text" ? { ...column, type: "text" as const } : column;
}

type Rows = ReadonlyArray<Pick<TrackerRow, "id" | "kind" | "spans">>;
type Cols = ReadonlyArray<Pick<TrackerColumn, "id">>;
const key = (r: number, c: number) => `${r}:${c}`;

/**
 * The merges in these rows and columns, in this order: both ends present, of
 * two cells or more, rows all of the merge's kind (data or sheet header), none
 * overlapping (the one starting higher, then further left, wins).
 */
export function sheetSpans(rows: Rows, columns: Cols): CellRect[] {
  if (!rows.some((r) => r.spans)) return [];
  const rowIndex = new Map(rows.map((r, i) => [r.id, i]));
  const colIndex = new Map(columns.map((c, i) => [c.id, i]));
  const taken = new Set<string>();
  const out: CellRect[] = [];
  rows.forEach((row, top) => {
    if (!row.spans || !holdsCells(row)) return;
    const candidates = Object.entries(row.spans)
      .map(([colId, end]) => ({ colId, left: colIndex.get(colId), right: colIndex.get(end?.col), bottom: end?.row ? rowIndex.get(end.row) : top }))
      .filter((c): c is { colId: string; left: number; right: number; bottom: number } => c.left !== undefined && c.right !== undefined && c.bottom !== undefined)
      .sort((a, b) => a.left - b.left);
    for (const c of candidates) {
      if (c.right < c.left || c.bottom < top || (c.right === c.left && c.bottom === top)) continue;
      let ok = true;
      for (let r = top; r <= c.bottom && ok; r++) if (rows[r]!.kind !== row.kind) ok = false;
      for (let r = top; r <= c.bottom && ok; r++) for (let col = c.left; col <= c.right && ok; col++) if (taken.has(key(r, col))) ok = false;
      if (!ok) continue;
      for (let r = top; r <= c.bottom; r++) for (let col = c.left; col <= c.right; col++) taken.add(key(r, col));
      out.push({ top, bottom: c.bottom, left: c.left, right: c.right, rowId: row.id, colId: c.colId, kind: row.kind as CellRect["kind"] });
    }
  });
  return out;
}

/** The merge each cell sits in, by position. */
export function spanMap(rects: readonly CellRect[]): Map<string, CellRect> {
  const map = new Map<string, CellRect>();
  for (const rect of rects) for (let r = rect.top; r <= rect.bottom; r++) for (let c = rect.left; c <= rect.right; c++) map.set(key(r, c), rect);
  return map;
}

export function rectAt(map: ReadonlyMap<string, CellRect>, row: number, col: number): CellRect | null {
  return map.get(key(row, col)) ?? null;
}

/** "rowId:columnId" of every cell a merge covers (not its top-left cell, which holds the value). */
export function coveredCellKeys(rows: Rows, columns: Cols): Set<string> {
  const out = new Set<string>();
  for (const rect of sheetSpans(rows, columns))
    for (let r = rect.top; r <= rect.bottom; r++) for (let c = rect.left; c <= rect.right; c++) if (r !== rect.top || c !== rect.left) out.add(`${rows[r]!.id}:${columns[c]!.id}`);
  return out;
}

/** Whether a rect has more than one row. */
const runsDown = (rect: CellRect) => rect.bottom > rect.top;

/**
 * The rows as the task's assets read them: in each merge, every data row
 * takes the top-left value in the merge's first column; the merge's other
 * cells are empty. Rows outside merges come back as they are.
 */
export function shareMergedCells<R extends Pick<TrackerRow, "id" | "kind" | "spans" | "cells">>(rows: readonly R[], columns: Cols): R[] {
  const rects = sheetSpans(rows, columns);
  if (rects.length === 0) return rows as R[];
  const out = [...rows];
  const touched = new Set<number>();
  const edit = (r: number) => {
    if (!touched.has(r)) {
      touched.add(r);
      out[r] = { ...out[r]!, cells: { ...out[r]!.cells } };
    }
    return out[r]!.cells;
  };
  for (const rect of rects) {
    const value = rows[rect.top]!.cells[rect.colId];
    for (let r = rect.top; r <= rect.bottom; r++)
      for (let c = rect.left; c <= rect.right; c++) {
        if (r === rect.top && c === rect.left) continue;
        const cells = edit(r);
        const id = columns[c]!.id;
        if (c === rect.left && rect.kind === "data" && value !== undefined && value !== null && value !== "") cells[id] = value;
        else delete cells[id];
      }
  }
  return out;
}

/** The cells a merge covers emptied (a value that slipped under one, from a copy or a merged save, never hides there). */
export function clearCoveredCells(rows: readonly TrackerRow[], columns: Cols): TrackerRow[] {
  const covered = coveredCellKeys(rows, columns);
  if (covered.size === 0) return rows as TrackerRow[];
  return rows.map((row) => {
    const ids = columns.map((c) => c.id).filter((id) => covered.has(`${row.id}:${id}`));
    if (!ids.some((id) => id in row.cells || (row.formats && id in row.formats))) return row;
    const cells = { ...row.cells };
    for (const id of ids) delete cells[id];
    const out: TrackerRow = { ...row, cells };
    if (row.formats) {
      const formats = Object.fromEntries(Object.entries(row.formats).filter(([id]) => !ids.includes(id)));
      if (Object.keys(formats).length) out.formats = formats;
      else delete out.formats;
    }
    return out;
  });
}

/** The columns a linked sheet's assets are read from. */
export function assetColumnIds(mapping: TrackerAssetMapping | null | undefined): Set<EntityId> {
  const out = new Set<EntityId>();
  if (!mapping) return out;
  for (const id of [mapping.name, mapping.type.columnId, mapping.quantity.columnId, mapping.pic.columnId, mapping.due.columnId, mapping.done.columnId, ...mapping.spec, ...mapping.links]) if (id) out.add(id);
  return out;
}

const hasValue = (value: TrackerCellValue | undefined) => value !== null && value !== undefined && value !== "" && value !== false;

function withSpan(row: TrackerRow, colId: EntityId, end: TrackerSpanEnd | null): TrackerRow {
  const spans = { ...(row.spans ?? {}) };
  if (end) spans[colId] = end;
  else delete spans[colId];
  const out: TrackerRow = { ...row };
  if (Object.keys(spans).length) out.spans = spans;
  else delete out.spans;
  return out;
}

/**
 * Takes merges apart. In one running down data rows, each row it covered gets
 * the shared value in the merge's first column, so every asset reads as before.
 */
function split(rows: TrackerRow[], columns: Cols, rects: readonly CellRect[]): TrackerRow[] {
  if (rects.length === 0) return rows;
  const out = [...rows];
  for (const rect of rects) {
    out[rect.top] = withSpan(out[rect.top]!, rect.colId, null);
    const value = rows[rect.top]!.cells[rect.colId];
    if (rect.kind !== "data" || !runsDown(rect) || !hasValue(value)) continue;
    for (let r = rect.top + 1; r <= rect.bottom; r++) out[r] = { ...out[r]!, cells: { ...out[r]!.cells, [rect.colId]: value! } };
  }
  return out;
}

export type MergeResult = { sheet: TrackerSheet; cleared: number } | { refused: string };

/**
 * Merges the block of cells at these positions of the sheet's own rows and
 * columns. Merges inside the block are absorbed. Only the top-left value is
 * kept; `cleared` counts the values lost with the rest (a cell below holding
 * the same value as the top-left, which it goes on reading, is not lost), for
 * the editor to confirm first.
 */
export function mergeCells(sheet: TrackerSheet, top: number, bottom: number, left: number, right: number): MergeResult {
  const { rows, columns } = sheet;
  if (top < 0 || left < 0 || bottom >= rows.length || right >= columns.length || bottom < top || right < left || (top === bottom && left === right)) return { refused: "Pick two or more cells next to each other." };
  const block = rows.slice(top, bottom + 1);
  if (block.some((r) => !holdsCells(r))) return { refused: block.length > 1 ? "Merged cells can't cross a sheet/asset header: it starts a new group of assets." : "A sheet/asset header spans the whole row already." };
  const kind = block[0]!.kind as CellRect["kind"];
  if (block.some((r) => r.kind !== kind)) return { refused: "Merge data rows or sheet header rows, not both." };
  const frozen = Math.min(sheet.frozenColumns, columns.length);
  // A merge across the whole row is a header across it, frozen columns or not.
  const wholeRow = left === 0 && right === columns.length - 1;
  if (frozen > 0 && left < frozen && right >= frozen && !wholeRow) return { refused: "Merged cells can't cross the frozen columns' edge. Unfreeze them, or merge on one side." };
  const rects = sheetSpans(rows, columns);
  const inside = (r: CellRect) => r.top >= top && r.bottom <= bottom && r.left >= left && r.right <= right;
  const overlaps = (r: CellRect) => !(r.bottom < top || r.top > bottom || r.right < left || r.left > right);
  if (rects.some((r) => overlaps(r) && !inside(r))) return { refused: "Part of a merged cell is outside the cells picked. Pick all of it." };
  if (kind === "data" && sheet.itemId) {
    const read = assetColumnIds(sheet.assetMapping);
    const hit = columns.slice(left + 1, right + 1).filter((c) => read.has(c.id));
    if (hit.length)
      return {
        refused: `The task's assets read ${hit.map((c) => `“${(c as TrackerColumn).name ?? "a column"}”`).join(", ")} from each row, so ${hit.length > 1 ? "they" : "it"} can't be merged into the cell on the left. Merge down a column instead, or merge sheet header rows.`,
      };
  }
  // What the cells read as now (shared values included), to count what the merge loses.
  const before = shareMergedCells(rows, columns);
  const anchorId = columns[left]!.id;
  const value = before[top]!.cells[anchorId];
  let cleared = 0;
  for (let r = top; r <= bottom; r++)
    for (let c = left; c <= right; c++) {
      if (r === top && c === left) continue;
      const now = before[r]!.cells[columns[c]!.id];
      if (!hasValue(now)) continue;
      const keeps = kind === "data" && c === left && now === value;
      if (!keeps) cleared++;
    }
  const next = rows.map((row, r) => {
    if (r < top || r > bottom) return row;
    // Absorbed merges go; the cells are emptied below the top-left.
    let out: TrackerRow = row;
    for (const rect of rects) if (rect.top === r && inside(rect)) out = withSpan(out, rect.colId, null);
    const ids = columns.slice(left, right + 1).map((c) => c.id).filter((id) => !(r === top && id === anchorId));
    if (ids.some((id) => id in out.cells || (out.formats && id in out.formats))) {
      const cells = { ...out.cells };
      for (const id of ids) delete cells[id];
      out = { ...out, cells };
      if (row.formats) {
        const formats = Object.fromEntries(Object.entries(row.formats).filter(([id]) => !ids.includes(id)));
        if (Object.keys(formats).length) out.formats = formats;
        else delete out.formats;
      }
    }
    return out;
  });
  next[top] = withSpan(next[top]!, anchorId, { col: columns[right]!.id, ...(bottom > top ? { row: rows[bottom]!.id } : {}) });
  if (hasValue(value)) next[top] = { ...next[top]!, cells: { ...next[top]!.cells, [anchorId]: value! } };
  return { sheet: { ...sheet, rows: next }, cleared };
}

/** Takes apart every merge touching the block (positions in the sheet's own order). */
export function unmergeCells(sheet: TrackerSheet, top: number, bottom: number, left: number, right: number): TrackerSheet {
  const rects = sheetSpans(sheet.rows, sheet.columns).filter((r) => !(r.bottom < top || r.top > bottom || r.right < left || r.left > right));
  return rects.length ? { ...sheet, rows: split(sheet.rows, sheet.columns, rects) } : sheet;
}

/** Whether a merge touches the block. */
export function hasMergeIn(rects: readonly CellRect[], top: number, bottom: number, left: number, right: number): boolean {
  return rects.some((r) => !(r.bottom < top || r.top > bottom || r.right < left || r.left > right));
}

/** A block grown until no merge is cut by its sides, as Excel grows a selection. */
export function growToSpans(rects: readonly CellRect[], range: { top: number; bottom: number; left: number; right: number }): { top: number; bottom: number; left: number; right: number } {
  const out = { ...range };
  let grown = rects.length > 0;
  while (grown) {
    grown = false;
    for (const r of rects) {
      if (r.bottom < out.top || r.top > out.bottom || r.right < out.left || r.left > out.right) continue;
      const next = { top: Math.min(out.top, r.top), bottom: Math.max(out.bottom, r.bottom), left: Math.min(out.left, r.left), right: Math.max(out.right, r.right) };
      if (next.top !== out.top || next.bottom !== out.bottom || next.left !== out.left || next.right !== out.right) {
        Object.assign(out, next);
        grown = true;
      }
    }
  }
  return out;
}

/** Whether a merge would cross the frozen edge if `frozen` columns were frozen. */
export function spansCrossFrozen(sheet: Pick<TrackerSheet, "rows" | "columns">, frozen: number): boolean {
  if (frozen <= 0) return false;
  const last = sheet.columns.length - 1;
  return sheetSpans(sheet.rows, sheet.columns).some((s) => s.left < frozen && s.right >= frozen && !(s.left === 0 && s.right === last));
}

/**
 * Merges after the columns change order or lose one. A merge keeps its cells
 * while they still sit together from its first column (shrinking past a
 * deleted one); a column moved into or out of its middle splits it, so no
 * value hides under it. One whose first column went is dropped with it.
 */
export function respanColumns(rows: readonly TrackerRow[], before: Cols, after: Cols): TrackerRow[] {
  const rects = sheetSpans(rows, before);
  if (rects.length === 0) return rows as TrackerRow[];
  const afterIndex = new Map(after.map((c, i) => [c.id, i]));
  let out = [...rows];
  const broken: CellRect[] = [];
  for (const rect of rects) {
    const start = afterIndex.get(rect.colId);
    if (start === undefined) {
      out[rect.top] = withSpan(out[rect.top]!, rect.colId, null);
      continue;
    }
    const kept = new Set(before.slice(rect.left, rect.right + 1).map((c) => c.id).filter((id) => afterIndex.has(id)));
    let end = start;
    while (end + 1 < after.length && kept.has(after[end + 1]!.id)) end++;
    if (end - start + 1 !== kept.size) broken.push(rect);
    else if (end === start && !runsDown(rect)) out[rect.top] = withSpan(out[rect.top]!, rect.colId, null);
    else out[rect.top] = withSpan(out[rect.top]!, rect.colId, { col: after[end]!.id, ...(runsDown(rect) ? { row: rows[rect.bottom]!.id } : {}) });
  }
  out = split(out, before, broken);
  return out;
}

/**
 * Merges after rows are deleted or moved. A merge whose remaining rows still
 * sit together keeps them; when its top row went, the next row takes over its
 * place and value. One whose rows were moved apart, or had another row moved
 * in among them, is split (its value copied into each data row).
 */
export function respanRows(before: readonly TrackerRow[], after: readonly TrackerRow[], columns: Cols): TrackerRow[] {
  const rects = sheetSpans(before, columns);
  if (rects.length === 0) return after as TrackerRow[];
  const afterIndex = new Map(after.map((r, i) => [r.id, i]));
  let out = [...after];
  const set = (id: EntityId, update: (row: TrackerRow) => TrackerRow) => {
    const i = afterIndex.get(id);
    if (i !== undefined) out[i] = update(out[i]!);
  };
  for (const rect of rects) {
    const ids = before.slice(rect.top, rect.bottom + 1).map((r) => r.id);
    const remaining = ids.filter((id) => afterIndex.has(id));
    const value = before[rect.top]!.cells[rect.colId];
    const endCol = before[rect.top]!.spans![rect.colId]!.col;
    set(rect.rowId, (row) => withSpan(row, rect.colId, null));
    if (remaining.length === 0) continue;
    const positions = remaining.map((id) => afterIndex.get(id)!);
    const together = positions.every((p, i) => i === 0 || p === positions[i - 1]! + 1);
    if (!together) {
      // Each data row keeps the value it read.
      if (rect.kind === "data" && hasValue(value)) for (const id of remaining) set(id, (row) => ({ ...row, cells: { ...row.cells, [rect.colId]: value! } }));
      continue;
    }
    const first = remaining[0]!;
    const last = remaining[remaining.length - 1]!;
    set(first, (row) => {
      let next = row;
      if (hasValue(value)) next = { ...next, cells: { ...next.cells, [rect.colId]: value! } };
      const single = first === last && endCol === rect.colId;
      return single ? next : withSpan(next, rect.colId, { col: endCol, ...(first !== last ? { row: last } : {}) });
    });
  }
  out = clearCoveredCells(out, columns);
  return out;
}

/**
 * On a sheet holding a task's assets, data-row merges covering a column the
 * assets read beyond their first column are split (as unmerging does). Used
 * when a sheet is linked or its mapping changes, and when rows become data rows.
 */
export function splitAssetSpans(rows: readonly TrackerRow[], columns: ReadonlyArray<Pick<TrackerColumn, "id">>, mapping: TrackerAssetMapping | null | undefined): { rows: TrackerRow[]; split: number } {
  const read = assetColumnIds(mapping);
  if (read.size === 0) return { rows: [...rows], split: 0 };
  const broken = sheetSpans(rows, columns).filter((rect) => rect.kind === "data" && columns.slice(rect.left + 1, rect.right + 1).some((c) => read.has(c.id)));
  return { rows: split([...rows], columns, broken), split: broken.length };
}

/** Takes apart the merges that hold any of these rows, before their type changes. */
export function splitSpansOfRows(rows: readonly TrackerRow[], columns: Cols, rowIds: ReadonlySet<EntityId>): TrackerRow[] {
  const broken = sheetSpans(rows, columns).filter((rect) => runsDown(rect) && rows.slice(rect.top, rect.bottom + 1).some((r) => rowIds.has(r.id)));
  return split([...rows], columns, broken);
}

/**
 * The merge a task's line may not change one row of: a cell several rows
 * share, or one covered by a merge. A merge's own top-left cell in one row is
 * changed as any cell is.
 */
export function sharedCellAt(sheet: Pick<TrackerSheet, "rows" | "columns">, rowId: EntityId, columnId: EntityId): CellRect | null {
  const r = sheet.rows.findIndex((row) => row.id === rowId);
  const c = sheet.columns.findIndex((col) => col.id === columnId);
  if (r === -1 || c === -1) return null;
  const rect = rectAt(spanMap(sheetSpans(sheet.rows, sheet.columns)), r, c);
  if (!rect) return null;
  return runsDown(rect) || r !== rect.top || c !== rect.left ? rect : null;
}

/**
 * Sheet header rows from before they held cells (a label and nothing else)
 * read as one: the label in the first cell, merged across the row, which is
 * how they looked. Applied where sheets are read, so every reader agrees.
 */
export function upgradeHeaderRows(rows: readonly TrackerRow[], columns: Cols): TrackerRow[] {
  if (!rows.some((r) => r.kind === "subsection" && r.label !== undefined)) return rows as TrackerRow[];
  return rows.map((row) => {
    if (row.kind !== "subsection" || row.label === undefined) return row;
    const { label, ...rest } = row;
    if (!label.trim() || Object.keys(row.cells).length > 0 || columns.length === 0) return rest;
    const first = columns[0]!.id;
    const out: TrackerRow = { ...rest, cells: { [first]: label } };
    if (columns.length > 1) out.spans = { [first]: { col: columns[columns.length - 1]!.id } };
    return out;
  });
}

/**
 * The text a row's values make when it becomes a sheet/asset header: each
 * filled cell's text in column order, joined by " · ". `text` gives a cell's
 * text (People cells show names in the editor).
 */
export function headerLabelOf(row: TrackerRow, columns: readonly TrackerColumn[], text: (column: TrackerColumn, value: TrackerCellValue) => string = (_c, v) => (typeof v === "boolean" ? "" : String(v))): string {
  if (row.kind === "section") return row.label ?? "";
  return columns
    .map((c) => {
      const value = row.cells[c.id];
      return hasValue(value) ? text(c, value!).trim() : "";
    })
    .filter(Boolean)
    .join(" · ");
}

/** Whether a row has anything typed in it (a band, its label). */
export function rowHasValues(row: TrackerRow): boolean {
  if (row.kind === "section") return !!row.label?.trim();
  return Object.values(row.cells).some(hasValue);
}
