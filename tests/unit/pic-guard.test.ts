import { beforeEach, describe, expect, it } from "vitest";
import { createLocalRepositories } from "@/data/local";
import { SEED_BOARD_IDS, SEED_USER_IDS } from "@/data/seed/seed-data";
import { lockedPicHolders, PicHoldsAssetsError, picRemovalsRefused, resolveColumnRoles } from "@/domain";
import { createServices } from "@/services";

/**
 * A task's PIC keeps whoever still has asset lines on it (v0.190.1): taking
 * them off is refused until their lines move. Nobody is forced onto the PIC.
 */
const { emily, tuyet, jun } = SEED_USER_IDS;

describe("who the PIC may not lose", () => {
  const lines = [
    { itemId: "t1", assigneeIds: [emily] },
    { itemId: "t1", assigneeIds: [tuyet, emily] },
    { itemId: "t2", assigneeIds: [jun] },
  ];

  it("locks only people already on the PIC who hold lines of this task", () => {
    expect([...lockedPicHolders("t1", [emily, jun], lines)]).toEqual([emily]);
    // Jun's line is another task's; Tuyet holds a line but is not on the PIC.
    expect([...lockedPicHolders("t1", [jun], lines)]).toEqual([]);
    expect([...lockedPicHolders("t1", [], lines)]).toEqual([]);
  });

  it("refuses a change only for the holders it takes off", () => {
    expect(picRemovalsRefused("t1", [emily, jun], [emily], lines)).toEqual([]);
    expect(picRemovalsRefused("t1", [emily, jun], [jun], lines)).toEqual([emily]);
    expect(picRemovalsRefused("t1", [emily, tuyet], [], lines)).toEqual([emily, tuyet]);
    // Adding people is always fine.
    expect(picRemovalsRefused("t1", [emily], [emily, tuyet, jun], lines)).toEqual([]);
  });

  it("names them in the refusal", () => {
    expect(new PicHoldsAssetsError([emily], ["Emily"]).message).toBe("Emily has assets on this task. Move them first.");
    expect(new PicHoldsAssetsError([emily, tuyet], ["Emily", "Tuyet"]).message).toBe("Emily and Tuyet have assets on this task. Move them first.");
  });
});

describe("the PIC column, through the service", () => {
  let repos: ReturnType<typeof createLocalRepositories>;
  let services: ReturnType<typeof createServices>;
  const boardId = SEED_BOARD_IDS.rmitinerary;
  const actor = SEED_USER_IDS.danh;

  beforeEach(() => {
    repos = createLocalRepositories({ databaseName: `pic-guard-${Date.now()}-${Math.random()}` });
    services = createServices(repos);
  });

  async function setup(startingPic: string[]) {
    const item = (await repos.items.listByBoard(boardId)).find((i) => i.parentItemId === null)!;
    const columns = await repos.boards.listColumns(boardId);
    const pic = resolveColumnRoles(columns).pic!;
    const board = (await repos.boards.getById(boardId))!;
    const users = await repos.users.list();
    await repos.items.setValue(item.id, pic.id, { type: "PERSON", userIds: startingPic });
    const write = (userIds: string[], column = pic) => services.items.setValue(item.id, column.id, { type: "PERSON", userIds }, { column, item, board, users }, actor);
    const picOf = async () => {
      const value = (await repos.items.listValuesByItem(item.id)).find((v) => v.columnId === pic.id)?.value;
      return value?.type === "PERSON" ? value.userIds : [];
    };
    return { item, pic, columns, write, picOf };
  }

  it("refuses taking off someone with lines, and keeps the PIC as it was", async () => {
    const { item, write, picOf } = await setup([emily, jun]);
    await services.assets.add({ itemId: item.id, boardId, name: "A1 poster", assigneeIds: [emily] }, actor);
    await expect(write([jun])).rejects.toBeInstanceOf(PicHoldsAssetsError);
    await expect(write([])).rejects.toThrow("Emily has assets on this task");
    // Replacing her is taking her off too.
    await expect(write([tuyet])).rejects.toBeInstanceOf(PicHoldsAssetsError);
    expect(await picOf()).toEqual([emily, jun]);
  });

  it("lets everything else through: others off, people added, and her once her lines move", async () => {
    const { item, write, picOf } = await setup([emily, jun]);
    const line = await services.assets.add({ itemId: item.id, boardId, name: "A1 poster", assigneeIds: [emily] }, actor);
    await write([emily]);
    expect(await picOf()).toEqual([emily]);
    await write([emily, tuyet]);
    expect(await picOf()).toEqual([emily, tuyet]);
    await services.assets.update(line.id, { assigneeIds: [tuyet] }, actor);
    await write([tuyet]);
    expect(await picOf()).toEqual([tuyet]);
  });

  it("only while she is on it: an empty PIC can be filled with anyone", async () => {
    const { item, write, picOf } = await setup([]);
    await services.boards.updateBoard(boardId, { assetsFillPic: false }, actor);
    await services.assets.add({ itemId: item.id, boardId, name: "A1 poster", assigneeIds: [emily] }, actor);
    expect(await picOf()).toEqual([]);
    await write([jun]);
    expect(await picOf()).toEqual([jun]);
  });

  it("the lines taking someone off the PIC themselves (removal on) still works", async () => {
    await services.boards.updateBoard(boardId, { assetsClearPic: true }, actor);
    const { item, picOf } = await setup([]);
    const line = await services.assets.add({ itemId: item.id, boardId, name: "A1 poster", assigneeIds: [tuyet] }, actor);
    expect(await picOf()).toEqual([tuyet]);
    await services.assets.remove(line.id, item.id, boardId, actor);
    expect(await picOf()).toEqual([]);
  });
});
