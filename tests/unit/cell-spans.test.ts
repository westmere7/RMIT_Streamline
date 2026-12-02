import { beforeEach, describe, expect, it } from "vitest";
import { createLocalRepositories } from "@/data/local";
import { SEED_TEAM_IDS, SEED_USER_IDS, SEED_WORKSPACE_ID } from "@/data/seed/seed-data";
import {
  coveredCellKeys,
  emptyAssetMapping,
  growToSpans,
  mergeCells,
  mergeSheets,
  respanColumns,
  shareMergedCells,
  sharedCellAt,
  sheetAssetLines,
  sheetSpans,
  splitAssetSpans,
  unmergeCells,
  upgradeHeaderRows,
  type Item,
  type TrackerAssetMapping,
  type TrackerColumn,
  type TrackerRow,
  type TrackerSheet,
} from "@/domain";
import { rangeToTsv, sheetToCsv } from "@/features/trackers/grid-model";
import { createServices } from "@/services";
import { TrackerService } from "@/services/tracker-service";
import { sheetsToWorkbook, workbookToSheets } from "@/services/tracker-xlsx";

/**
 * Merged cells (v0.187.0). A merge's top-left cell holds the value; a merge
 * running down data rows is shared by them for the task's assets (three
 * banners under one merged Quantity of 3 are 9 units); the cells it covers
 * hold nothing, and every way of editing, moving or reading the sheet keeps it
 * that way.
 */
const columns: TrackerColumn[] = [
  { id: "n", name: "Asset", type: "text", width: 160 },
  { id: "q", name: "Qty", type: "number", width: 80 },
  { id: "s", name: "Sizes", type: "text", width: 120 },
  { id: "x", name: "Notes", type: "text", width: 120 },
  { id: "d", name: "Done", type: "checkbox", width: 80 },
];
const data = (id: string, cells: TrackerRow["cells"] = {}, extra: Partial<TrackerRow> = {}): TrackerRow => ({ id, kind: "data", cells, ...extra });
const header = (id: string, cells: TrackerRow["cells"] = {}): TrackerRow => ({ id, kind: "subsection", cells });
const group = (id: string, label: string): TrackerRow => ({ id, kind: "section", label, cells: {} });
const sheetOf = (rows: TrackerRow[], extra: Partial<TrackerSheet> = {}): TrackerSheet => ({ id: "sh", trackerId: "t", name: "S", position: 0, columns, rows, frozenColumns: 0, createdAt: "", updatedAt: "", ...extra });
const mapping = (): TrackerAssetMapping => ({ ...emptyAssetMapping(), name: "n", quantity: { columnId: "q", value: null }, spec: ["s"], done: { columnId: "d", values: [] } });

/** Three banners and a video; rows are positions 0..4 after the group row. */
const kit = () =>
  sheetOf([group("g", "Display"), data("a", { n: "Banner", q: 3, s: "300x250, 728x90, 160x600" }), data("b", { n: "Banner", q: 3 }), data("c", { n: "Banner" }), data("v", { n: "Video", q: 1, s: "16:9" })]);

const mustMerge = (sheet: TrackerSheet, top: number, bottom: number, left: number, right: number) => {
  const result = mergeCells(sheet, top, bottom, left, right);
  if ("refused" in result) throw new Error(result.refused);
  return result;
};

describe("merging cells", () => {
  it("merges down data rows: the top value is kept, a same value below is not counted as lost", () => {
    const result = mustMerge(kit(), 1, 3, 1, 1);
    // b held 3 as well, c nothing: nothing is lost.
    expect(result.cleared).toBe(0);
    expect(result.sheet.rows[1]!.spans).toEqual({ q: { col: "q", row: "c" } });
    expect(result.sheet.rows[2]!.cells).toEqual({ n: "Banner" });
    expect(sheetSpans(result.sheet.rows, columns)).toEqual([{ top: 1, bottom: 3, left: 1, right: 1, rowId: "a", colId: "q", kind: "data" }]);
  });

  it("counts the values a merge clears, and clears their formatting with them", () => {
    const sheet = sheetOf([data("a", { n: "A", x: "keep" }), data("b", { n: "B", x: "gone" }, { formats: { x: { bold: true }, n: { italic: true } } })]);
    const result = mustMerge(sheet, 0, 1, 3, 3);
    expect(result.cleared).toBe(1);
    expect(result.sheet.rows[1]!.cells).toEqual({ n: "B" });
    expect(result.sheet.rows[1]!.formats).toEqual({ n: { italic: true } });
  });

  it("merges across a row; the cells it covers are emptied", () => {
    const sheet = sheetOf([header("h", { n: "Asset", q: "Specs", s: "stray" })]);
    const result = mustMerge(sheet, 0, 0, 1, 3);
    expect(result.cleared).toBe(1);
    expect(result.sheet.rows[0]).toEqual({ id: "h", kind: "subsection", cells: { n: "Asset", q: "Specs" }, spans: { q: { col: "x" } } });
  });

  it("refuses one cell, a sheet/asset header inside, header and data rows together, the frozen edge, and a merge cut in two", () => {
    const sheet = sheetOf([data("a"), group("g", "G"), data("b"), header("h"), data("c")]);
    expect(mergeCells(sheet, 0, 0, 0, 0)).toMatchObject({ refused: expect.stringMatching(/two or more/) });
    expect(mergeCells(sheet, 0, 2, 0, 0)).toMatchObject({ refused: expect.stringMatching(/sheet\/asset header/) });
    expect(mergeCells(sheet, 1, 1, 0, 2)).toMatchObject({ refused: expect.stringMatching(/spans the whole row/) });
    expect(mergeCells(sheet, 2, 3, 0, 0)).toMatchObject({ refused: expect.stringMatching(/not both/) });
    expect(mergeCells({ ...sheet, frozenColumns: 1 }, 0, 0, 0, 1)).toMatchObject({ refused: expect.stringMatching(/frozen/) });
    expect(mergeCells({ ...sheet, frozenColumns: 1 }, 0, 0, 1, 2)).not.toHaveProperty("refused");
    const merged = mustMerge(sheet, 2, 2, 0, 2).sheet;
    expect(mergeCells(merged, 2, 2, 1, 3)).toMatchObject({ refused: expect.stringMatching(/outside the cells picked/) });
  });

  it("absorbs the merges inside a bigger one", () => {
    let sheet = sheetOf([data("a", { n: "A" }), data("b"), data("c")]);
    sheet = mustMerge(sheet, 0, 1, 0, 0).sheet;
    const result = mustMerge(sheet, 0, 2, 0, 1);
    expect(sheetSpans(result.sheet.rows, columns)).toEqual([{ top: 0, bottom: 2, left: 0, right: 1, rowId: "a", colId: "n", kind: "data" }]);
  });

  it("refuses, on a linked sheet, to merge an asset's column into the cell on its left, but merges down it", () => {
    const sheet = { ...kit(), itemId: "item", assetMapping: mapping() };
    expect(mergeCells(sheet, 1, 1, 0, 1)).toMatchObject({ refused: expect.stringMatching(/“Qty”/) });
    // Notes is not read: Sizes (read) can take it in.
    expect(mergeCells(sheet, 1, 1, 2, 3)).not.toHaveProperty("refused");
    expect(mergeCells(sheet, 1, 3, 1, 1)).not.toHaveProperty("refused");
    // An unlinked sheet merges as it likes.
    expect(mergeCells({ ...sheet, itemId: null }, 1, 1, 0, 1)).not.toHaveProperty("refused");
  });

  it("grows a selection to every merge it touches", () => {
    const sheet = mustMerge(mustMerge(kit(), 1, 3, 1, 1).sheet, 3, 4, 2, 3).sheet;
    const rects = sheetSpans(sheet.rows, columns);
    expect(growToSpans(rects, { top: 2, bottom: 2, left: 1, right: 1 })).toEqual({ top: 1, bottom: 3, left: 1, right: 1 });
    // Touching the second pulls in its rows, which touch the first: both.
    expect(growToSpans(rects, { top: 3, bottom: 3, left: 1, right: 2 })).toEqual({ top: 1, bottom: 4, left: 1, right: 3 });
  });

  it("drops what can't be a merge: missing ends, overlaps, one cell, rows of another kind", () => {
    const rows: TrackerRow[] = [
      data("a", {}, { spans: { n: { col: "q", row: "b" }, q: { col: "s" }, x: { col: "gone" }, d: { col: "d" } } }),
      data("b", {}, { spans: { s: { col: "x", row: "h" } } }),
      header("h"),
    ];
    expect(sheetSpans(rows, columns)).toEqual([{ top: 0, bottom: 1, left: 0, right: 1, rowId: "a", colId: "n", kind: "data" }]);
  });
});

describe("what a merge reads as", () => {
  it("shares a merge down data rows with each row, in its first column only", () => {
    const sheet = mustMerge(kit(), 1, 3, 1, 2).sheet;
    const read = shareMergedCells(sheet.rows, columns);
    expect(read.slice(1, 4).map((r) => r.cells.q)).toEqual([3, 3, 3]);
    expect(read.slice(1, 4).map((r) => r.cells.s)).toEqual([undefined, undefined, undefined]);
    // The sheet itself is unchanged.
    expect(sheet.rows[2]!.cells.q).toBeUndefined();
  });

  it("does not share a merge down sheet header rows", () => {
    const sheet = mustMerge(sheetOf([header("h1", { n: "Banners" }), header("h2")]), 0, 1, 0, 0).sheet;
    expect(shareMergedCells(sheet.rows, columns)[1]!.cells).toEqual({});
  });

  it("three banners under one merged quantity of 3 are 9 units, each with the merged sizes in its spec", () => {
    let sheet = mustMerge(kit(), 1, 3, 1, 1).sheet;
    sheet = mustMerge(sheet, 1, 3, 2, 2).sheet;
    const lines = sheetAssetLines(sheet, mapping());
    expect(lines.map((l) => [l.rowId, l.name, l.quantity])).toEqual([
      ["a", "Banner", 3],
      ["b", "Banner", 3],
      ["c", "Banner", 3],
      ["v", "Video", 1],
    ]);
    expect(lines.slice(0, 3).reduce((sum, l) => sum + (l.quantity ?? 0), 0)).toBe(9);
    expect(lines.slice(0, 3).every((l) => l.notes === "Sizes: 300x250, 728x90, 160x600")).toBe(true);
    expect(lines.every((l) => l.blockName === "Display")).toBe(true);
  });

  it("a merged name makes each row it covers an asset of that name; a row merged sideways stays one asset", () => {
    let sheet = sheetOf([data("a", { n: "Banner", s: "300x250" }), data("b", { s: "728x90" }), data("c", { n: "Video", x: "long note" })]);
    sheet = mustMerge(sheet, 0, 1, 0, 0).sheet;
    sheet = mustMerge(sheet, 2, 2, 2, 3).sheet;
    expect(sheetAssetLines(sheet, mapping()).map((l) => [l.name, l.notes])).toEqual([
      ["Banner", "Sizes: 300x250"],
      ["Banner", "Sizes: 728x90"],
      ["Video", null],
    ]);
  });

  it("copies and exports a merged cell once, from its top-left", () => {
    const sheet = mustMerge(kit(), 1, 3, 1, 1).sheet;
    expect(rangeToTsv(sheet, { top: 1, bottom: 3, left: 0, right: 1 }).split("\n")).toEqual(["Banner\t3", "Banner\t", "Banner\t"]);
    expect(sheetToCsv(sheet).split("\r\n").slice(2, 5)).toEqual(["Banner,3,\"300x250, 728x90, 160x600\",,", "Banner,,,,", "Banner,,,,"]);
  });

  it("knows which cells a task's line may not change", () => {
    let sheet = mustMerge(kit(), 1, 3, 1, 1).sheet;
    sheet = mustMerge(sheet, 4, 4, 2, 3).sheet;
    expect(sharedCellAt(sheet, "a", "q")).not.toBeNull();
    expect(sharedCellAt(sheet, "b", "q")).not.toBeNull();
    expect(sharedCellAt(sheet, "a", "n")).toBeNull();
    // The top-left of a merge across one row is an ordinary cell; what it covers is not.
    expect(sharedCellAt(sheet, "v", "s")).toBeNull();
    expect(sharedCellAt(sheet, "v", "x")).not.toBeNull();
  });
});

describe("editing around merges", () => {
  it("drops edits aimed at a covered cell, and keeps the top-left's", () => {
    const sheet = mustMerge(kit(), 1, 3, 1, 1).sheet;
    const next = TrackerService.applyEdits(sheet, [
      { rowId: "b", columnId: "q", value: 99 },
      { rowId: "a", columnId: "q", value: 4 },
      { rowId: "b", columnId: "n", value: "Wide banner" },
    ]);
    expect(next.rows[2]!.cells).toEqual({ n: "Wide banner" });
    expect(next.rows[1]!.cells.q).toBe(4);
  });

  it("unmerging copies a shared value into each data row, so no asset changes", () => {
    const merged = mustMerge(kit(), 1, 3, 1, 1).sheet;
    const before = sheetAssetLines(merged, mapping());
    const split = unmergeCells(merged, 2, 2, 1, 1);
    expect(sheetSpans(split.rows, columns)).toEqual([]);
    expect(split.rows.slice(1, 4).map((r) => r.cells.q)).toEqual([3, 3, 3]);
    expect(sheetAssetLines(split, mapping())).toEqual(before);
  });

  it("unmerging sheet header rows leaves the cells below empty, as Excel does", () => {
    const merged = mustMerge(sheetOf([header("h1", { n: "Banners" }), header("h2")]), 0, 1, 0, 0).sheet;
    expect(unmergeCells(merged, 0, 1, 0, 0).rows[1]!.cells).toEqual({});
  });

  it("deleting a merge's top row hands its place and value to the next row", () => {
    const merged = mustMerge(kit(), 1, 3, 1, 1).sheet;
    const next = TrackerService.deleteRows(merged, ["a"]);
    expect(next.rows.find((r) => r.id === "b")).toMatchObject({ cells: { n: "Banner", q: 3 }, spans: { q: { col: "q", row: "c" } } });
    expect(sheetAssetLines(next, mapping()).map((l) => l.quantity)).toEqual([3, 3, 1]);
    // Down to one row, it is no merge, and the value stays.
    const last = TrackerService.deleteRows(next, ["c"]);
    expect(last.rows.find((r) => r.id === "b")).toEqual({ id: "b", kind: "data", cells: { n: "Banner", q: 3 } });
  });

  it("deleting its bottom or a middle row shrinks a merge", () => {
    const merged = mustMerge(kit(), 1, 3, 1, 1).sheet;
    expect(sheetSpans(TrackerService.deleteRows(merged, ["c"]).rows, columns)[0]).toMatchObject({ top: 1, bottom: 2 });
    expect(sheetSpans(TrackerService.deleteRows(merged, ["b"]).rows, columns)[0]).toMatchObject({ top: 1, bottom: 2 });
  });

  it("moving a row out of a merge, or another into it, splits the merge and every row keeps its value", () => {
    const merged = mustMerge(kit(), 1, 3, 1, 1).sheet;
    const out = TrackerService.moveRows(merged, ["b"], 5);
    expect(sheetSpans(out.rows, columns)).toEqual([]);
    expect(Object.fromEntries(out.rows.filter((r) => r.kind === "data").map((r) => [r.id, r.cells.q]))).toEqual({ a: 3, b: 3, c: 3, v: 1 });
    const into = TrackerService.moveRows(merged, ["v"], 2);
    expect(sheetSpans(into.rows, columns)).toEqual([]);
    expect(into.rows.find((r) => r.id === "v")!.cells.q).toBe(1);
    // Moving the whole block keeps it.
    const block = TrackerService.moveRows(merged, ["a", "b", "c"], 2);
    expect(sheetSpans(block.rows, columns)).toHaveLength(1);
  });

  it("inserting a row inside a merge grows it, and the new row shares its value", () => {
    const merged = mustMerge(kit(), 1, 3, 1, 1).sheet;
    const next = TrackerService.insertRows(merged, 2, 1);
    expect(sheetSpans(next.rows, columns)[0]).toMatchObject({ top: 1, bottom: 4 });
    expect(shareMergedCells(next.rows, columns)[2]!.cells.q).toBe(3);
  });

  it("a duplicated row keeps what it reads; landing inside a merge it is covered there", () => {
    const merged = mustMerge(kit(), 1, 3, 1, 1).sheet;
    const last = TrackerService.duplicateRows(merged, ["c"]);
    const copy = last.rows[4]!;
    expect(copy.cells).toEqual({ n: "Banner", q: 3 });
    expect(copy.spans).toBeUndefined();
    const inside = TrackerService.duplicateRows(merged, ["a"]);
    expect(inside.rows[2]!.cells.q).toBeUndefined();
    expect(sheetSpans(inside.rows, columns)[0]).toMatchObject({ top: 1, bottom: 4 });
    expect(coveredCellKeys(inside.rows, columns).has(`${inside.rows[2]!.id}:q`)).toBe(true);
  });

  it("changing the type of a row inside a merge down rows splits it, keeping the values", () => {
    const merged = mustMerge(kit(), 1, 3, 1, 1).sheet;
    const next = TrackerService.setRowKind(merged, ["b"], "subsection");
    expect(sheetSpans(next.rows, columns)).toEqual([]);
    expect(next.rows[3]!.cells.q).toBe(3);
  });

  it("a merge across a row survives its row becoming a sheet header and back", () => {
    const merged = mustMerge(kit(), 4, 4, 2, 3).sheet;
    const header = TrackerService.setRowKind(merged, ["v"], "subsection");
    expect(header.rows[4]!.spans).toEqual({ s: { col: "x" } });
    expect(TrackerService.setRowKind(header, ["v"], "data").rows[4]!.spans).toEqual({ s: { col: "x" } });
    // As a sheet/asset header it is a band: no merges.
    expect(TrackerService.setRowKind(merged, ["v"], "section").rows[4]!.spans).toBeUndefined();
  });

  it("a row becoming a sheet header: left as is keeps its cells; re-formatted, one label across the row", async () => {
    const sheet = sheetOf([data("a", { n: "Banner", q: 3, s: "300x250", d: true }, { formats: { n: { bold: true } } }), data("b")]);
    const kept = TrackerService.setRowKind(sheet, ["a"], "subsection");
    expect(kept.rows[0]).toMatchObject({ kind: "subsection", cells: { n: "Banner", q: 3, s: "300x250", d: "Yes" }, formats: { n: { bold: true } } });
    const reformatted = TrackerService.setRowKind(sheet, ["a"], "subsection", { a: "Banner · 3 · 300x250" }, { reformat: true });
    expect(reformatted.rows[0]!.kind).toBe("subsection");
    expect(reformatted.rows[0]!.cells).toEqual({ n: "Banner · 3 · 300x250" });
    expect(reformatted.rows[0]!.spans).toEqual({ n: { col: "d" } });
    expect(reformatted.rows[0]!.formats).toBeUndefined();
    // Without a label given, the row's own values are joined.
    expect(TrackerService.setRowKind(sheet, ["a"], "subsection", {}, { reformat: true }).rows[0]!.cells.n).toContain("Banner");
    // An empty row re-formatted is an empty header, no merge.
    const empty = TrackerService.setRowKind(sheet, ["b"], "subsection", {}, { reformat: true }).rows[1]!;
    expect(empty).toMatchObject({ kind: "subsection", cells: {} });
    expect(empty.spans).toBeUndefined();
  });

  it("insert copied rows: a copy of the rows as they were, put back above a row, as often as asked", () => {
    const merged = mustMerge(kit(), 1, 3, 1, 1).sheet;
    // Copy b and v: b reads the 3 shared down the merge; v has its own cells.
    const copies = TrackerService.copyRows(merged, ["v", "b"]);
    expect(copies.map((c) => c.cells)).toEqual([{ n: "Banner", q: 3 }, { n: "Video", q: 1, s: "16:9" }]);
    // The sheet changes after the copy: the copy keeps what was copied.
    const edited = { ...merged, rows: merged.rows.map((r) => (r.id === "v" ? { ...r, cells: { n: "Changed" } } : r)) };
    const once = TrackerService.insertCopiedRows(edited, 1, copies);
    // Above the row at 1 (the first banner): the copies, then the rows that were there.
    expect(once.rows.slice(1).map((r) => r.cells.n)).toEqual(["Banner", "Video", "Banner", "Banner", "Banner", "Changed"]);
    expect(once.rows[1]!.cells.q).toBe(3);
    // Fresh ids, and again gives other ids.
    const twice = TrackerService.insertCopiedRows(once, 0, copies);
    const ids = twice.rows.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    // Landing inside a merge running down: covered there, as any row would be.
    const inside = TrackerService.insertCopiedRows(merged, 2, copies.slice(0, 1));
    expect(inside.rows[2]!.cells.q).toBeUndefined();
    expect(sheetSpans(inside.rows, columns)[0]).toMatchObject({ top: 1, bottom: 4 });
    // A column gone since the copy is left out.
    const fewer = TrackerService.deleteColumn(merged, "s");
    expect(TrackerService.insertCopiedRows(fewer, 0, copies).rows[1]!.cells).toEqual({ n: "Video", q: 1 });
    // Duplicate still puts each copy right after its row, in sheet order.
    const dup = TrackerService.duplicateRows(kit(), ["v", "a"]);
    expect(dup.rows.map((r) => r.cells.n ?? r.label)).toEqual(["Display", "Banner", "Banner", "Banner", "Banner", "Video", "Video"]);
  });

  it("columns: moving one into a merge splits it; deleting its last shrinks it; deleting its first drops it", () => {
    const merged = mustMerge(kit(), 1, 1, 1, 3).sheet;
    const moved = TrackerService.moveColumn(merged, "n", 2);
    expect(sheetSpans(moved.rows, moved.columns)).toEqual([]);
    const shrunk = TrackerService.deleteColumn(merged, "x");
    expect(sheetSpans(shrunk.rows, shrunk.columns)[0]).toMatchObject({ left: 1, right: 2 });
    const dropped = TrackerService.deleteColumn(merged, "q");
    expect(sheetSpans(dropped.rows, dropped.columns)).toEqual([]);
    // A column moved within its own merge keeps it.
    expect(sheetSpans(TrackerService.moveColumn(merged, "x", 2).rows, columns.length ? TrackerService.moveColumn(merged, "x", 2).columns : columns)).toHaveLength(1);
    expect(respanColumns(merged.rows, columns, columns)).toEqual(merged.rows);
  });

  it("a new mapping splits the merges that would hide an asset's part, copying shared values down", () => {
    let sheet = mustMerge(kit(), 1, 3, 1, 1).sheet;
    sheet = mustMerge(sheet, 4, 4, 3, 4).sheet;
    const read = { ...mapping(), spec: ["s"], done: { columnId: "d", values: [] } };
    const { rows, split } = splitAssetSpans(sheet.rows, columns, read);
    // Notes..Done covers Done, which the assets read: split. Qty down rows stays.
    expect(split).toBe(1);
    expect(sheetSpans(rows, columns)).toHaveLength(1);
  });

  it("two people at once: one merges while the other typed under the merge; the merge stands and nothing hides", () => {
    const base = kit();
    const mine = mustMerge(base, 1, 3, 1, 1).sheet;
    const theirs = TrackerService.applyEdits(base, [{ rowId: "c", columnId: "q", value: 7 }]);
    const merged = mergeSheets(base, mine, theirs);
    expect(sheetSpans(merged.rows, columns)).toHaveLength(1);
    expect(merged.rows[3]!.cells.q).toBeUndefined();
  });

  it("reads sheet header rows from before they held cells as their label merged across the row", () => {
    const rows = upgradeHeaderRows([{ id: "h", kind: "subsection", label: "Paid", cells: {} }, { id: "e", kind: "subsection", label: "", cells: {} }, group("g", "G")], columns);
    expect(rows[0]).toEqual({ id: "h", kind: "subsection", cells: { n: "Paid" }, spans: { n: { col: "d" } } });
    expect(rows[1]).toEqual({ id: "e", kind: "subsection", cells: {} });
    expect(rows[2]).toEqual(group("g", "G"));
  });

  it("round-trips merges through .xlsx", async () => {
    let sheet = mustMerge(kit(), 1, 3, 1, 1).sheet;
    sheet = mustMerge(sheet, 4, 4, 2, 3).sheet;
    sheet = { ...sheet, rows: [header("h", { n: "Asset", q: "Specs" }), ...sheet.rows] };
    sheet = mustMerge(sheet, 0, 0, 1, 3).sheet;
    const bytes = await sheetsToWorkbook("Kit", [sheet]);
    const back = (await workbookToSheets(bytes)).sheets[0]!;
    const rows = upgradeHeaderRows(back.rows, back.columns);
    const name = (id: string) => back.columns.find((c) => c.id === id)!.name;
    const spans = sheetSpans(rows, back.columns).map((r) => [r.top, r.bottom, name(r.colId), back.columns[r.right]!.name, r.kind]);
    expect(spans).toEqual([
      [0, 0, "Qty", "Notes", "subsection"],
      [2, 4, "Qty", "Qty", "data"],
      [5, 5, "Sizes", "Notes", "data"],
    ]);
    expect(rows[0]!.kind).toBe("subsection");
    const qty = back.columns.find((c) => c.name === "Qty")!.id;
    expect(rows.slice(2, 5).map((r) => r.cells[qty])).toEqual([3, undefined, undefined]);
    // exceljs takes several seconds when the whole suite runs at once.
  }, 30_000);
});

let counter = 0;

describe("merges on a sheet holding a task's assets, through real saves", () => {
  const JUN = SEED_USER_IDS.jun;
  let services: ReturnType<typeof createServices>;
  let repos: ReturnType<typeof createLocalRepositories>;
  let item: Item;
  let sheet: TrackerSheet;

  beforeEach(async () => {
    counter += 1;
    repos = createLocalRepositories({ databaseName: `spans-${Date.now()}-${counter}-${Math.random()}` });
    services = createServices(repos);
    const board = (await repos.boards.listByWorkspace(SEED_WORKSPACE_ID)).find((b) => !b.system)!;
    item = (await repos.items.listByBoard(board.id)).find((i) => !i.parentItemId)!;
    const existing = await repos.itemAssets.listByItem(item.id);
    if (existing.length) await repos.itemAssets.deleteMany(existing.map((a) => a.id));
    const created = await services.trackers.create({ workspaceId: SEED_WORKSPACE_ID, teamId: SEED_TEAM_IDS.digital, name: "Kit", layout: "blank", sheets: [{ name: "Assets", columns, frozenColumns: 1, rows: kit().rows }] }, JUN);
    sheet = created.sheets[0]!;
    await services.trackers.linkSheet(sheet.id, item.id, mapping(), JUN);
  });

  const lines = async () => (await services.assets.list(item.id)).filter((a) => a.trackerSheetId === sheet.id);
  const save = async (edit: (s: TrackerSheet) => TrackerSheet) => {
    const now = await services.trackers.getSheet(sheet.id);
    const next = edit(now);
    const result = await services.trackers.saveSheetDraft(sheet.id, { rows: next.rows, columns: next.columns }, now.updatedAt, JUN);
    if ("conflict" in result) throw new Error("unexpected conflict");
    return result;
  };

  it("a merged quantity of 3 over three banners is 9 units on the task, and the line ids stay", async () => {
    const before = await lines();
    const result = await save((s) => mustMerge(s, 1, 3, 1, 1).sheet);
    const after = await lines();
    expect(after.map((l) => l.id)).toEqual(before.map((l) => l.id));
    expect(after.map((l) => l.quantity)).toEqual([3, 3, 3, 1]);
    expect(after.slice(0, 3).reduce((sum, l) => sum + (l.quantity ?? 0), 0)).toBe(9);
    // b already read 3: only c changed.
    expect(result.sync).toEqual({ added: 0, updated: 1, removed: 0 });
  });

  it("the Assets tab refuses to change one asset's share of a merged cell, and changes the rest as before", async () => {
    await save((s) => mustMerge(s, 1, 3, 1, 1).sheet);
    const [, banner] = await lines();
    await expect(services.assets.update(banner!.id, { quantity: 5 }, JUN)).rejects.toThrow(/merged cell shared by 3 rows/);
    await services.assets.update(banner!.id, { name: "Wide banner" }, JUN);
    const after = await lines();
    expect(after[1]).toMatchObject({ name: "Wide banner", quantity: 3 });
    expect((await services.trackers.getSheet(sheet.id)).rows[2]!.cells).toEqual({ n: "Wide banner" });
  });

  it("unmerging leaves every asset as it was", async () => {
    await save((s) => mustMerge(s, 1, 3, 1, 1).sheet);
    const before = await lines();
    const result = await save((s) => unmergeCells(s, 1, 3, 1, 1));
    expect(result.sync).toEqual({ added: 0, updated: 0, removed: 0 });
    expect(await lines()).toEqual(before);
  });

  it("a new mapping splits a merge over a column it now reads; the assets read what the sheet showed", async () => {
    // Notes..Done merged in the video row while Done is not read.
    await services.trackers.setAssetMapping(sheet.id, { ...mapping(), done: { columnId: null, values: [] } }, JUN);
    await save((s) => mustMerge(s, 4, 4, 3, 4).sheet);
    expect(sheetSpans((await services.trackers.getSheet(sheet.id)).rows, columns)).toHaveLength(1);
    await services.trackers.setAssetMapping(sheet.id, mapping(), JUN);
    const now = await services.trackers.getSheet(sheet.id);
    expect(sheetSpans(now.rows, columns)).toEqual([]);
    expect((await lines()).map((l) => l.name)).toEqual(["Banner", "Banner", "Banner", "Video"]);
  });

  it("moving the task's own lines in never lands them inside a merge", async () => {
    await save((s) => mustMerge(s, 3, 4, 3, 3).sheet);
    await repos.itemAssets.createMany([{ itemId: item.id, boardId: item.boardId, position: 9, createdBy: JUN, name: "Poster", blockId: null, blockName: null, quantity: 2 }]);
    await services.trackers.moveTaskAssetsIntoSheet(sheet.id, JUN);
    const now = await services.trackers.getSheet(sheet.id);
    const poster = now.rows.findIndex((r) => r.cells.n === "Poster");
    const rect = sheetSpans(now.rows, columns)[0]!;
    expect(poster === -1 || poster > rect.bottom || poster < rect.top).toBe(true);
    expect((await lines()).find((l) => l.name === "Poster")?.quantity).toBe(2);
  });
});
