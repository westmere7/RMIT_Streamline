import { beforeEach, describe, expect, it } from "vitest";
import { createLocalRepositories } from "@/data/local";
import { SEED_USER_IDS, SEED_WORKSPACE_ID } from "@/data/seed/seed-data";
import type { Board, WorkspaceMember } from "@/domain";
import { EVERY_PORTAL_RANGE } from "@/domain";
import { buildPermissionContext, canUseInternalPortal } from "@/lib/permissions/permissions";
import { createServices } from "@/services";

/**
 * The internal portal (v0.157): every task on the team boards the reader can
 * see, as the portal arranges them, offered to admins and allocators.
 */
describe("the internal portal", () => {
  let services: ReturnType<typeof createServices>;
  let repos: ReturnType<typeof createLocalRepositories>;
  let boards: Board[];

  beforeEach(async () => {
    repos = createLocalRepositories({ databaseName: `internal-portal-${Date.now()}-${Math.random()}` });
    services = createServices(repos);
    boards = await repos.boards.listByWorkspace(SEED_WORKSPACE_ID);
  });

  const read = (from: readonly Board[], scope: { teamId?: string | null } = {}) =>
    services.portals.internalBoard({ workspaceId: SEED_WORKSPACE_ID, boards: from, scope: { stakeholderId: null, teamId: scope.teamId ?? null, range: EVERY_PORTAL_RANGE }, viewerName: "Danh" });

  it("lists every open task on the team boards and Task Allocation, and none from the other built-in boards", async () => {
    const payload = await read(boards);
    const shownBoards = boards.filter((b) => (!b.system || b.system === "TASK_ALLOCATION") && !b.archivedAt);
    const expected = new Set<string>();
    for (const board of shownBoards) for (const item of await repos.items.listByBoard(board.id)) if (!item.parentItemId && !item.archivedAt) expected.add(item.id);
    const shown = Object.keys(payload.boardOfItem);
    expect(shown.length).toBeGreaterThan(0);
    // Linked copies are shown once, so never more than the open top-level tasks.
    expect(shown.length).toBeLessThanOrEqual(expected.size);
    expect(shown.every((id) => expected.has(id))).toBe(true);
    const otherSystem = new Set(boards.filter((b) => b.system && b.system !== "TASK_ALLOCATION").map((b) => b.id));
    expect(Object.values(payload.boardOfItem).some((boardId) => otherSystem.has(boardId))).toBe(false);
    // Each row names the board it really lives on.
    for (const [itemId, boardId] of Object.entries(payload.boardOfItem).slice(0, 5)) expect((await repos.items.getById(itemId))?.boardId).toBe(boardId);
    expect(payload.items.length).toBeGreaterThanOrEqual(shown.length);
    // Each row's team is its board's, for grouping and Kanban lanes by team; none yet while it waits.
    for (const [itemId, boardId] of Object.entries(payload.boardOfItem).slice(0, 10)) {
      const board = boards.find((b) => b.id === boardId)!;
      expect(payload.teamOfItem?.[itemId]?.id ?? null).toBe(board.system ? null : board.teamId);
    }
    expect(payload.context.teams.length).toBeGreaterThan(0);
  });

  it("shows what is still on Task Allocation as Waiting allocation, with the team holding it", async () => {
    const queue = boards.find((b) => b.system === "TASK_ALLOCATION")!;
    const waiting = (await repos.items.listByBoard(queue.id)).filter((item) => !item.parentItemId && !item.archivedAt);
    expect(waiting.length).toBeGreaterThan(0);
    const payload = await read(boards);
    expect(new Set(payload.awaiting.ids)).toEqual(new Set(waiting.map((item) => item.id)));
    expect(waiting.every((item) => payload.boardOfItem[item.id] === queue.id && payload.teamOfItem?.[item.id] === null)).toBe(true);
    if (queue.teamId) expect(payload.awaiting.teamName).toBe((await repos.teams.getById(queue.teamId))?.name ?? null);
    // A reader who cannot open Task Allocation is not handed it, and sees none of them.
    const without = await read(boards.filter((b) => b.id !== queue.id));
    expect(without.awaiting.ids).toEqual([]);
  });

  it("reads only the boards it is handed, so a board the reader cannot open stays out", async () => {
    const team = boards.filter((b) => !b.system && !b.archivedAt);
    const [kept, left] = [team[0]!, team[1]!];
    const payload = await read([kept]);
    const onLeft = new Set((await repos.items.listByBoard(left.id)).map((i) => i.id));
    expect(Object.keys(payload.boardOfItem).some((id) => onLeft.has(id))).toBe(false);
    expect(new Set(Object.values(payload.boardOfItem))).toEqual(new Set([kept.id]));
  });

  it("narrows to one team", async () => {
    const all = await read(boards);
    const team = all.context.teams[0]!;
    const one = await read(boards, { teamId: team.id });
    expect(Object.keys(one.boardOfItem)).toHaveLength(team.count);
    expect(Object.values(one.boardOfItem).every((boardId) => boards.find((b) => b.id === boardId)?.teamId === team.id)).toBe(true);
  });
});

describe("who is offered the internal portal", () => {
  const taskAllocation = { id: "ta", ownerId: "someone", teamId: "admin-team", visibility: "PRIVATE", system: "TASK_ALLOCATION", editScope: "ADDED" } as unknown as Board;
  const member = (role: WorkspaceMember["role"]) => [{ userId: SEED_USER_IDS.emily, workspaceId: SEED_WORKSPACE_ID, role, status: "ACTIVE" }] as unknown as WorkspaceMember[];

  it("is offered to admins", () => {
    const ctx = buildPermissionContext({ userId: SEED_USER_IDS.emily, workspaceMembers: member("ADMIN"), teamMembers: [], boardMembers: [] });
    expect(canUseInternalPortal(ctx, taskAllocation)).toBe(true);
  });

  it("is offered to an allocator, who may edit Task Allocation, and to no other member", () => {
    const plain = buildPermissionContext({ userId: SEED_USER_IDS.emily, workspaceMembers: member("MEMBER"), teamMembers: [], boardMembers: [] });
    expect(canUseInternalPortal(plain, taskAllocation)).toBe(false);
    const viewer = buildPermissionContext({ userId: SEED_USER_IDS.emily, workspaceMembers: member("MEMBER"), teamMembers: [], boardMembers: [{ boardId: "ta", userId: SEED_USER_IDS.emily, role: "VIEWER" } as never] });
    expect(canUseInternalPortal(viewer, taskAllocation)).toBe(false);
    const allocator = buildPermissionContext({ userId: SEED_USER_IDS.emily, workspaceMembers: member("MEMBER"), teamMembers: [], boardMembers: [{ boardId: "ta", userId: SEED_USER_IDS.emily, role: "EDITOR" } as never] });
    expect(canUseInternalPortal(allocator, taskAllocation)).toBe(true);
    expect(canUseInternalPortal(allocator, undefined)).toBe(false);
  });
});
