import { beforeEach, describe, expect, it } from "vitest";
import { createLocalRepositories } from "@/data/local";
import { SEED_TEAM_IDS, SEED_USER_IDS, SEED_WORKSPACE_ID } from "@/data/seed/seed-data";
import { emptyAssetMapping, evaluateFormulas, formulaToA1, sheetAssetLines, type Item, type TrackerAssetMapping, type TrackerColumn, type TrackerRow, type TrackerSheet } from "@/domain";
import { rangeToTsv, sheetToCsv } from "@/features/trackers/grid-model";
import { fillDown, fillRange } from "@/features/trackers/sheet-view";
import { createServices } from "@/services";
import { TrackerService } from "@/services/tracker-service";
import { sheetsToWorkbook } from "@/services/tracker-xlsx";

/** Formulas in a sheet (v0.187.0): edits, fill, exports and a task's assets. */
const columns: TrackerColumn[] = [
  { id: "n", name: "Asset", type: "text", width: 160 },
  { id: "q", name: "Qty", type: "number", width: 80 },
  { id: "u", name: "Units", type: "number", width: 80 },
  { id: "d", name: "Done", type: "checkbox", width: 80 },
];
const row = (id: string, cells: TrackerRow["cells"]): TrackerRow => ({ id, kind: "data", cells });
const sheetOf = (rows: TrackerRow[]): TrackerSheet => ({ id: "sh", trackerId: "t", name: "S", position: 0, columns, rows, frozenColumns: 0, createdAt: "", updatedAt: "" });
const mapping = (): TrackerAssetMapping => ({ ...emptyAssetMapping(), name: "n", quantity: { columnId: "q", value: null }, done: { columnId: "d", values: [] } });
const base = () => sheetOf([row("r1", { n: "Banner", u: 3 }), row("r2", { n: "Video", u: 2 }), row("r3", { n: "Poster" })]);
const a1 = (sheet: TrackerSheet, r: number, c: string) => formulaToA1(String(sheet.rows[r]!.cells[c]), sheet.rows, columns);

describe("formulas in a sheet", () => {
  it("an edit typed with A1 references is stored by id, whatever the column's type", () => {
    const next = TrackerService.applyEdits(base(), [
      { rowId: "r1", columnId: "q", value: TrackerService.coerce(columns[1]!, "=C1*2") },
      { rowId: "r2", columnId: "d", value: TrackerService.coerce(columns[3]!, "=C2>1") },
    ]);
    expect(next.rows[0]!.cells.q).toBe("=[[u|r1|]]*2");
    expect(next.rows[1]!.cells.d).toBe("=[[u|r2|]]>1");
    expect(evaluateFormulas(next.rows, columns).map((r) => [r.cells.q, r.cells.d])).toEqual([
      [6, undefined],
      [undefined, true],
      [undefined, undefined],
    ]);
  });

  it("a task's assets read a formula's value, and one in error as an empty cell", () => {
    const sheet = TrackerService.applyEdits(base(), [
      { rowId: "r1", columnId: "q", value: "=C1*2" },
      { rowId: "r2", columnId: "q", value: "=C2/0" },
      { rowId: "r3", columnId: "q", value: "=SUM(B1:B2)" },
      { rowId: "r3", columnId: "d", value: "=TRUE" },
    ]);
    expect(sheetAssetLines(sheet, mapping()).map((l) => [l.name, l.quantity, l.done])).toEqual([
      ["Banner", 6, false],
      ["Video", null, false],
      ["Poster", null, true],
    ]);
  });

  it("fill down and the fill handle move a formula's references, as Excel does", () => {
    const sheet = TrackerService.applyEdits(base(), [{ rowId: "r1", columnId: "q", value: "=C1*2+$C$1" }]);
    const down = fillDown(sheet, sheet.rows, { top: 0, bottom: 2, left: 1, right: 1 });
    expect([0, 1, 2].map((r) => a1(down, r, "q"))).toEqual(["=C1*2+$C$1", "=C2*2+$C$1", "=C3*2+$C$1"]);
    expect(evaluateFormulas(down.rows, columns).map((r) => r.cells.q)).toEqual([9, 7, 3]);
    const across = fillRange(sheet, sheet.rows, { top: 0, bottom: 0, left: 1, right: 1 }, { top: 0, bottom: 0, left: 1, right: 2 });
    expect(a1(across, 0, "u")).toBe("=D1*2+$C$1");
  });

  it("follows its cells when rows move, and reads #REF! once one is deleted", () => {
    let sheet = TrackerService.applyEdits(base(), [{ rowId: "r3", columnId: "q", value: "=C1+C2" }]);
    sheet = TrackerService.moveRows(sheet, ["r3"], 0);
    expect(a1(sheet, 0, "q")).toBe("=C2+C3");
    expect(evaluateFormulas(sheet.rows, columns)[0]!.cells.q).toBe(5);
    sheet = TrackerService.deleteRows(sheet, ["r2"]);
    expect(evaluateFormulas(sheet.rows, columns)[0]!.cells.q).toBe("#REF!");
  });

  it("copies, and exports to CSV, as values", () => {
    const sheet = TrackerService.applyEdits(base(), [{ rowId: "r1", columnId: "q", value: "=C1*2" }]);
    const shown = { ...sheet, rows: evaluateFormulas(sheet.rows, columns) };
    expect(rangeToTsv(shown, { top: 0, bottom: 0, left: 0, right: 2 })).toBe("Banner\t6\t3");
    expect(sheetToCsv(sheet).split("\r\n")[1]).toBe("Banner,6,3,");
  });

  it("exports to Excel as a formula, a row lower, with its value", async () => {
    const ExcelJS = (await import("exceljs")).default;
    const sheet = TrackerService.applyEdits(base(), [{ rowId: "r1", columnId: "q", value: "=C1*2+SUM(C1:C2)" }]);
    const workbook = new ExcelJS.Workbook();
    const bytes = await sheetsToWorkbook("Kit", [sheet]);
    await workbook.xlsx.load(bytes.buffer as ArrayBuffer);
    const cell = workbook.worksheets[0]!.getCell("B2").value as { formula: string; result: number };
    expect(cell.formula).toBe("C2*2+SUM(C2:C3)");
    expect(cell.result).toBe(11);
  }, 30_000);
});

let counter = 0;

describe("a formula on a sheet holding a task's assets, through real saves", () => {
  const JUN = SEED_USER_IDS.jun;
  let services: ReturnType<typeof createServices>;
  let item: Item;
  let sheet: TrackerSheet;

  beforeEach(async () => {
    counter += 1;
    const repos = createLocalRepositories({ databaseName: `formulas-${Date.now()}-${counter}-${Math.random()}` });
    services = createServices(repos);
    const board = (await repos.boards.listByWorkspace(SEED_WORKSPACE_ID)).find((b) => !b.system)!;
    item = (await repos.items.listByBoard(board.id)).find((i) => !i.parentItemId)!;
    const existing = await repos.itemAssets.listByItem(item.id);
    if (existing.length) await repos.itemAssets.deleteMany(existing.map((a) => a.id));
    const created = await services.trackers.create(
      { workspaceId: SEED_WORKSPACE_ID, teamId: SEED_TEAM_IDS.digital, name: "Kit", layout: "blank", sheets: [{ name: "Assets", columns, frozenColumns: 1, rows: [row("r1", { n: "Banner", u: 3 }), row("r2", { n: "Video", u: 2 })] }] },
      JUN,
    );
    sheet = created.sheets[0]!;
    await services.trackers.linkSheet(sheet.id, item.id, mapping(), JUN);
  });

  const lines = async () => (await services.assets.list(item.id)).filter((a) => a.trackerSheetId === sheet.id);
  const edit = async (rowId: string, columnId: string, value: TrackerRow["cells"][string]) => {
    const now = await services.trackers.getSheet(sheet.id);
    const saved = await services.trackers.saveSheetDraft(sheet.id, { rows: TrackerService.applyEdits(now, [{ rowId, columnId, value }]).rows }, now.updatedAt, JUN);
    if ("conflict" in saved) throw new Error("conflict");
  };

  it("the line takes the value, follows the cells it reads, and the Assets tab refuses to change it", async () => {
    await edit("r1", "q", "=C1*4");
    expect((await lines()).map((l) => l.quantity)).toEqual([12, null]);
    await edit("r1", "u", 5);
    expect((await lines()).map((l) => l.quantity)).toEqual([20, null]);
    const [banner, video] = await lines();
    await expect(services.assets.update(banner!.id, { quantity: 1 }, JUN)).rejects.toThrow(/is a formula in the sheet/);
    // The row's other cells, and rows without one, change as before.
    await services.assets.update(banner!.id, { name: "Wide banner" }, JUN);
    await services.assets.update(video!.id, { quantity: 4 }, JUN);
    expect((await lines()).map((l) => [l.name, l.quantity])).toEqual([
      ["Wide banner", 20],
      ["Video", 4],
    ]);
  });
});
