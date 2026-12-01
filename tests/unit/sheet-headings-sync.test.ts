import { beforeEach, describe, expect, it } from "vitest";
import { createLocalRepositories } from "@/data/local";
import { SEED_TEAM_IDS, SEED_USER_IDS, SEED_WORKSPACE_ID } from "@/data/seed/seed-data";
import { asUuid, emptyAssetMapping, type Item, type ItemAssetInput, type TrackerAssetMapping, type TrackerColumn, type TrackerRow, type TrackerSheet } from "@/domain";
import { createServices } from "@/services";
import { TrackerService } from "@/services/tracker-service";

/**
 * Headings and subheadings in a sheet that holds a task's assets (v0.185.0).
 * A heading names the group of the rows under it, down to the next heading; a
 * subheading is a title in the sheet only, so the Assets tab never sees it and
 * the rows under it stay in the heading's group. Every case goes through real
 * saves and reads the task's lines back.
 */
const JUN = SEED_USER_IDS.jun;
const columns: TrackerColumn[] = [
  { id: "n", name: "Asset", type: "text", width: 160 },
  { id: "d", name: "Done", type: "checkbox", width: 80 },
];
const data = (id: string, name: string, done = false): TrackerRow => ({ id, kind: "data", cells: { n: name, d: done } });
const heading = (id: string, label: string): TrackerRow => ({ id, kind: "section", label, cells: {} });
const subheading = (id: string, label: string): TrackerRow => ({ id, kind: "subsection", label, cells: {} });
const mapping = (): TrackerAssetMapping => ({ ...emptyAssetMapping(), name: "n", done: { columnId: "d", values: [] } });

/**
 *   Loose            (no group)
 *   # Social
 *   Tile             Social
 *   ## Paid          (sheet only)
 *   Boosted tile     Social
 *   # Web
 *   Banner (done)    Web
 */
const ROWS = (): TrackerRow[] => [data("r0", "Loose"), heading("h1", "Social"), data("r1", "Tile"), subheading("s1", "Paid"), data("r2", "Boosted tile"), heading("h2", "Web"), data("r3", "Banner", true)];

let counter = 0;

describe("headings and subheadings, through real saves", () => {
  let services: ReturnType<typeof createServices>;
  let repos: ReturnType<typeof createLocalRepositories>;
  let item: Item;
  let sheet: TrackerSheet;

  beforeEach(async () => {
    counter += 1;
    repos = createLocalRepositories({ databaseName: `headings-${Date.now()}-${counter}-${Math.random()}` });
    services = createServices(repos);
    const board = (await repos.boards.listByWorkspace(SEED_WORKSPACE_ID)).find((b) => !b.system)!;
    item = (await repos.items.listByBoard(board.id)).find((i) => !i.parentItemId)!;
    const existing = await repos.itemAssets.listByItem(item.id);
    if (existing.length) await repos.itemAssets.deleteMany(existing.map((a) => a.id));
    const created = await services.trackers.create({ workspaceId: SEED_WORKSPACE_ID, teamId: SEED_TEAM_IDS.digital, name: "Kit", layout: "blank", sheets: [{ name: "Assets", columns, frozenColumns: 1, rows: ROWS() }] }, JUN);
    sheet = created.sheets[0]!;
    await services.trackers.linkSheet(sheet.id, item.id, mapping(), JUN);
  });

  const lines = async () => (await services.assets.list(item.id)).filter((a) => a.trackerSheetId === sheet.id);
  /** What the Assets tab shows: each line's row and the group it sits in. */
  const groups = async () => (await lines()).map((l) => [l.trackerRowId, l.blockName]);
  const save = async (edit: (s: TrackerSheet) => TrackerRow[]) => {
    const now = await services.trackers.getSheet(sheet.id);
    const result = await services.trackers.saveSheetDraft(sheet.id, { rows: edit(now) }, now.updatedAt, JUN);
    if ("conflict" in result) throw new Error("unexpected conflict");
    return result;
  };

  it("C1, C2, C3: a heading groups the rows under it, a subheading is passed over, rows before any heading have no group", async () => {
    expect(await groups()).toEqual([
      ["r0", null],
      ["r1", "Social"],
      ["r2", "Social"],
      ["r3", "Web"],
    ]);
    const all = await lines();
    // No line anywhere for the subheading, nor for either heading.
    expect(all.some((l) => ["s1", "h1", "h2"].includes(l.trackerRowId ?? ""))).toBe(false);
    expect(all.some((l) => l.blockName === "Paid")).toBe(false);
    // One group id for both Social rows, the heading's own.
    expect(new Set(all.filter((l) => l.blockName === "Social").map((l) => l.blockId))).toEqual(new Set([asUuid("h1")]));
  });

  it("C5: renaming a subheading writes nothing to the task's lines", async () => {
    const before = await lines();
    const result = await save((s) => TrackerService.setRowLabel(s, "s1", "Paid social").rows);
    expect(result.sync).toEqual({ added: 0, updated: 0, removed: 0 });
    expect(await lines()).toEqual(before);
  });

  it("C7: a data row made a subheading loses its line; the rows below keep their group", async () => {
    const result = await save((s) => TrackerService.setRowKind(s, ["r1"], "subsection").rows);
    expect(result.sync).toMatchObject({ added: 0, removed: 1 });
    expect(await groups()).toEqual([
      ["r0", null],
      ["r2", "Social"],
      ["r3", "Web"],
    ]);
  });

  it("C8: a heading made a subheading hands its rows to the heading above, keeping their ids and done marks", async () => {
    const before = await lines();
    const banner = before.find((l) => l.trackerRowId === "r3")!;
    expect(banner.completedAt).not.toBeNull();
    await save((s) => TrackerService.setRowKind(s, ["h2"], "subsection").rows);
    expect(await groups()).toEqual([
      ["r0", null],
      ["r1", "Social"],
      ["r2", "Social"],
      ["r3", "Social"],
    ]);
    const after = (await lines()).find((l) => l.trackerRowId === "r3")!;
    expect(after.id).toBe(banner.id);
    expect(after.completedAt).toBe(banner.completedAt);
    expect(after.blockId).toBe(asUuid("h1"));
  });

  it("C8: the first heading made a subheading leaves its rows in no group", async () => {
    await save((s) => TrackerService.setRowKind(s, ["h1"], "subsection").rows);
    expect(await groups()).toEqual([
      ["r0", null],
      ["r1", null],
      ["r2", null],
      ["r3", "Web"],
    ]);
  });

  it("C9: a subheading made a heading starts a group of its own under its name", async () => {
    const before = await lines();
    await save((s) => TrackerService.setRowKind(s, ["s1"], "section").rows);
    expect(await groups()).toEqual([
      ["r0", null],
      ["r1", "Social"],
      ["r2", "Paid"],
      ["r3", "Web"],
    ]);
    expect((await lines()).find((l) => l.trackerRowId === "r2")!.id).toBe(before.find((l) => l.trackerRowId === "r2")!.id);
  });

  it("C10: a subheading inserted inside a group does not split it", async () => {
    await save((s) => {
      const rows = [...s.rows];
      rows.splice(rows.findIndex((r) => r.id === "r1"), 0, subheading("s2", "Organic"));
      return rows;
    });
    expect(await groups()).toEqual([
      ["r0", null],
      ["r1", "Social"],
      ["r2", "Social"],
      ["r3", "Web"],
    ]);
  });

  it("C11: deleting a heading hands its rows to the heading above, with the same line ids", async () => {
    const before = await lines();
    await save((s) => s.rows.filter((r) => r.id !== "h2"));
    expect(await groups()).toEqual([
      ["r0", null],
      ["r1", "Social"],
      ["r2", "Social"],
      ["r3", "Social"],
    ]);
    expect((await lines()).map((l) => l.id).sort()).toEqual(before.map((l) => l.id).sort());
  });

  it("C4: renaming a heading renames its whole group, including the rows under a subheading", async () => {
    const result = await save((s) => TrackerService.setRowLabel(s, "h1", "Organic social").rows);
    expect(result.sync).toEqual({ added: 0, updated: 2, removed: 0 });
    expect(await groups()).toEqual([
      ["r0", null],
      ["r1", "Organic social"],
      ["r2", "Organic social"],
      ["r3", "Web"],
    ]);
  });

  it("C12: an unnamed heading's group is called Heading", async () => {
    await save((s) => TrackerService.setRowLabel(s, "h2", "").rows);
    expect((await groups()).find(([row]) => row === "r3")![1]).toBe("Heading");
  });

  it("C13: the task's own lines moved in join their heading's group after any subheading in it, never before the next heading", async () => {
    // A line of the task's own in the Social group (same name as the heading).
    const input: ItemAssetInput = { itemId: item.id, boardId: item.boardId, position: 0, createdBy: JUN, name: "Story", blockId: "00000000-0000-4000-8000-00000000005a", blockName: "Social" };
    const [story] = await repos.itemAssets.createMany([input]);
    const { moved } = await services.trackers.moveTaskAssetsIntoSheet(sheet.id, JUN);
    expect(moved).toBe(1);
    const rows = (await services.trackers.getSheet(sheet.id)).rows;
    const order = rows.map((r) => (r.kind === "data" ? String(r.cells.n ?? "") : `${r.kind}:${r.label}`));
    // After Boosted tile (under the Paid subheading), before the Web heading: still in Social.
    expect(order.indexOf("Story")).toBe(order.indexOf("Boosted tile") + 1);
    expect(order.indexOf("Story")).toBeLessThan(order.indexOf("section:Web"));
    // No new heading was made for Social; one line, the same id, in the Social group.
    expect(rows.filter((r) => r.kind === "section" && r.label === "Social")).toHaveLength(1);
    const line = (await lines()).find((l) => l.name === "Story")!;
    expect(line.id).toBe(story!.id);
    expect(line.blockName).toBe("Social");
  });

  it("C13: a group named like a subheading only gets a heading of its own", async () => {
    const input: ItemAssetInput = { itemId: item.id, boardId: item.boardId, position: 0, createdBy: JUN, name: "Ad", blockId: "00000000-0000-4000-8000-00000000005b", blockName: "Paid" };
    await repos.itemAssets.createMany([input]);
    await services.trackers.moveTaskAssetsIntoSheet(sheet.id, JUN);
    const rows = (await services.trackers.getSheet(sheet.id)).rows;
    // "Paid" was only a subheading: the line gets a Paid heading, so it shows in a Paid group.
    expect(rows.filter((r) => r.kind === "section" && r.label === "Paid")).toHaveLength(1);
    // The sheet header stays, its text in its first cell (merged across the row).
    expect(rows.filter((r) => r.kind === "subsection" && Object.values(r.cells).includes("Paid"))).toHaveLength(1);
    expect((await lines()).find((l) => l.name === "Ad")!.blockName).toBe("Paid");
  });
});
