import { beforeEach, describe, expect, it } from "vitest";
import { createLocalRepositories } from "@/data/local";
import { SEED_BOARD_IDS, SEED_USER_IDS } from "@/data/seed/seed-data";
import type { Board, BoardColumn, ColumnValue, Item } from "@/domain";
import { dateTrio, readDateState } from "@/domain";
import { createServices } from "@/services";

/**
 * A task is never due before its own assets, whichever way a date is written:
 * every path through the item and asset services, with nobody there to ask.
 */
let counter = 0;
const ME = SEED_USER_IDS.danh;
let repos: ReturnType<typeof createLocalRepositories>;
let services: ReturnType<typeof createServices>;
let board: Board;
let due: BoardColumn;
let timeline: BoardColumn;

beforeEach(async () => {
  counter += 1;
  repos = createLocalRepositories({ databaseName: `deadline-${Date.now()}-${counter}` });
  services = createServices(repos);
  board = (await repos.boards.getById(SEED_BOARD_IDS.sem1))!;
  const trio = dateTrio(await repos.boards.listColumns(board.id));
  due = trio.due!;
  timeline = trio.timeline!;
});

async function freshTask(name: string): Promise<Item> {
  const group = (await repos.boards.listGroups(board.id))[0]!;
  return services.items.createItem({ boardId: board.id, groupId: group.id, name }, ME);
}
async function set(item: Item, column: BoardColumn, value: ColumnValue) {
  await services.items.setValue(item.id, column.id, value, { column, item, board, users: [], dateSync: false }, ME);
}
async function dates(item: Item) {
  const values = await repos.items.listValuesByItem(item.id);
  return readDateState(dateTrio(await repos.boards.listColumns(item.boardId)), (id) => values.find((v) => v.columnId === id)?.value);
}
async function line(item: Item, name: string, dueDate: string | null) {
  return services.assets.add({ itemId: item.id, boardId: item.boardId, name, dueDate, quantity: 1 }, ME);
}

describe("an asset written later than its task", () => {
  it("moves the task's Due date and Timeline end out to it, keeping the start (add)", async () => {
    const task = await freshTask("Poster set");
    await set(task, timeline, { type: "TIMELINE", start: "2026-12-01", end: "2026-12-10" });
    await set(task, due, { type: "DATE", date: "2026-12-10" });
    await line(task, "A1 poster", "2026-12-18");
    expect(await dates(task)).toMatchObject({ due: "2026-12-18", timelineStart: "2026-12-01", timelineEnd: "2026-12-18" });
  });

  it("does the same when a line's date is changed (update), and never moves the task in", async () => {
    const task = await freshTask("Flyers");
    await set(task, due, { type: "DATE", date: "2026-12-10" });
    const a = await line(task, "A4 flyer", "2026-12-05");
    await services.assets.update(a.id, { dueDate: "2026-12-22" }, ME);
    expect((await dates(task)).due).toBe("2026-12-22");
    await services.assets.update(a.id, { dueDate: "2026-12-01" }, ME);
    expect((await dates(task)).due).toBe("2026-12-22");
  });

  it("covers several lines at once (addMany) and a block saved in the dialog (saveBlock)", async () => {
    const task = await freshTask("Kit");
    await set(task, due, { type: "DATE", date: "2026-12-10" });
    await services.assets.addMany([
      { itemId: task.id, boardId: board.id, name: "One", dueDate: "2026-12-12", quantity: 1 },
      { itemId: task.id, boardId: board.id, name: "Two", dueDate: "2026-12-15", quantity: 1 },
    ], ME);
    expect((await dates(task)).due).toBe("2026-12-15");
    // A block is its lines written together under one block id (as the Assets tab does).
    await services.assets.addMany([{ itemId: task.id, boardId: board.id, name: "Story", dueDate: "2026-12-11", quantity: 1, blockId: "block-1", blockName: "Socials", assigneeIds: [], blockLinks: [] }], ME);
    const blockId = (await repos.itemAssets.listByItem(task.id)).find((l) => l.blockId)?.blockId;
    expect(blockId).toBeTruthy();
    if (blockId) {
      await services.assets.saveBlock(task.id, blockId, { name: "Socials", assigneeIds: [], links: [], lines: [{ id: null, name: "Story", assetType: null, quantity: 1, dueDate: "2026-12-30" }] }, ME);
      expect((await dates(task)).due).toBe("2026-12-30");
    }
  });

  it("leaves a task with no deadline without one", async () => {
    const task = await freshTask("Undated");
    await line(task, "Banner", "2026-12-18");
    expect(await dates(task)).toMatchObject({ due: null, timelineEnd: null });
  });
});

describe("a task deadline written earlier than its assets, with nobody to ask", () => {
  it("is held at the latest asset, for the Due date and the Timeline's end", async () => {
    const task = await freshTask("Campaign");
    await set(task, due, { type: "DATE", date: "2026-12-31" });
    await set(task, timeline, { type: "TIMELINE", start: "2026-12-01", end: "2026-12-31" });
    await line(task, "Hero", "2026-12-18");
    await line(task, "Undated line", null);
    await set(task, due, { type: "DATE", date: "2026-12-05" });
    await set(task, timeline, { type: "TIMELINE", start: "2026-12-01", end: "2026-12-05" });
    expect(await dates(task)).toMatchObject({ due: "2026-12-18", timelineStart: "2026-12-01", timelineEnd: "2026-12-18" });
  });

  it("lets a deadline land exactly on the latest asset, move later, or be cleared", async () => {
    const task = await freshTask("Exact");
    await set(task, due, { type: "DATE", date: "2026-12-31" });
    await line(task, "Hero", "2026-12-18");
    await set(task, due, { type: "DATE", date: "2026-12-18" });
    expect((await dates(task)).due).toBe("2026-12-18");
    await set(task, due, { type: "DATE", date: "2027-01-10" });
    expect((await dates(task)).due).toBe("2027-01-10");
    await set(task, due, { type: "DATE", date: null });
    expect((await dates(task)).due).toBeNull();
  });

  it("counts done lines too: a date is a date", async () => {
    const task = await freshTask("Done line");
    await set(task, due, { type: "DATE", date: "2026-12-31" });
    const a = await line(task, "Printed", "2026-12-20");
    await services.assets.update(a.id, { completedAt: new Date().toISOString() }, ME);
    await set(task, due, { type: "DATE", date: "2026-12-01" });
    expect((await dates(task)).due).toBe("2026-12-20");
  });
});

describe("linked copies", () => {
  it("share their lines: a line on one copy holds the other copy's deadline too", async () => {
    const a = await freshTask("Linked A");
    const other = (await repos.boards.getById(SEED_BOARD_IDS.masterclass))!;
    const otherTrio = dateTrio(await repos.boards.listColumns(other.id));
    const group = (await repos.boards.listGroups(other.id))[0]!;
    const b = await services.items.createItem({ boardId: other.id, groupId: group.id, name: "Linked B" }, ME);
    await set(a, due, { type: "DATE", date: "2026-12-10" });
    expect(otherTrio.due).toBeTruthy();
    if (!otherTrio.due) return;
    await services.items.setValue(b.id, otherTrio.due.id, { type: "DATE", date: "2026-12-10" }, { column: otherTrio.due, item: b, board: other, users: [], dateSync: false }, ME);
    await services.links.link(a.id, b.id, ME, { seedFrom: "item" });
    await line(a, "Shared poster", "2026-12-20");
    const bValues = await repos.items.listValuesByItem(b.id);
    const bDue = bValues.find((v) => v.columnId === otherTrio.due!.id)?.value;
    expect((await dates(a)).due).toBe("2026-12-20");
    expect(bDue).toMatchObject({ type: "DATE", date: "2026-12-20" });
    // And the copy's deadline can't be brought in before the shared line either.
    await services.items.setValue(b.id, otherTrio.due.id, { type: "DATE", date: "2026-12-01" }, { column: otherTrio.due, item: b, board: other, users: [], dateSync: false }, ME);
    const after = (await repos.items.listValuesByItem(b.id)).find((v) => v.columnId === otherTrio.due!.id)?.value;
    expect(after).toMatchObject({ type: "DATE", date: "2026-12-20" });
  });
});
