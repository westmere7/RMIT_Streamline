import { describe, expect, it } from "vitest";
import { createLocalRepositories } from "@/data/local";
import { SEED_USER_IDS, SEED_WORKSPACE_ID } from "@/data/seed/seed-data";
import type { DashboardSnapshot, WorkspaceDashboardResponse } from "@/domain";
import { buildPermissionContext } from "@/lib/permissions/permissions";
import { dashboardTag } from "@/server/workspace-dashboard";
import { DashboardService, type PublicDashboardTransport } from "@/services/dashboard-service";

/**
 * Signed-in dashboard and workload reads send the tag of what they hold, and
 * the server answers "unchanged" without reading when nothing they depend on
 * has changed (v0.199).
 */
const ME = "u-me";
const teamMembers = [
  { teamId: "t1", userId: ME, role: "MEMBER" },
  { teamId: "t1", userId: "u-2", role: "LEAD" },
];
const boardMembers = [
  { boardId: "b1", userId: ME, role: "EDITOR" },
  { boardId: "b2", userId: "u-2", role: "OWNER" },
];
const viewer = { userId: ME, workspaceRole: "MEMBER" as const };

describe("dashboardTag", () => {
  const base = dashboardTag("7:2026-12-03", viewer, { team: "t1" }, teamMembers, boardMembers);

  it("is the same for the same reads, whatever order the rows came in", () => {
    expect(dashboardTag("7:2026-12-03", viewer, { team: "t1" }, [...teamMembers].reverse(), [...boardMembers].reverse())).toBe(base);
    expect(base.startsWith("7:2026-12-03~")).toBe(true);
  });

  it("changes with the revision, the focus, the reader, their role and seats, and team membership", () => {
    const others = [
      dashboardTag("8:2026-12-03", viewer, { team: "t1" }, teamMembers, boardMembers),
      dashboardTag("7:2026-12-03", viewer, { team: "t2" }, teamMembers, boardMembers),
      dashboardTag("7:2026-12-03", viewer, { person: ME }, teamMembers, boardMembers),
      dashboardTag("7:2026-12-03", viewer, null, teamMembers, boardMembers),
      dashboardTag("7:2026-12-03", { userId: "u-2", workspaceRole: "MEMBER" }, { team: "t1" }, teamMembers, boardMembers),
      dashboardTag("7:2026-12-03", { userId: ME, workspaceRole: "ADMIN" }, { team: "t1" }, teamMembers, boardMembers),
      dashboardTag("7:2026-12-03", viewer, { team: "t1" }, [...teamMembers, { teamId: "t1", userId: "u-3", role: "MEMBER" }], boardMembers),
      dashboardTag("7:2026-12-03", viewer, { team: "t1" }, [teamMembers[0]!, { ...teamMembers[1]!, role: "MEMBER" }], boardMembers),
      dashboardTag("7:2026-12-03", viewer, { team: "t1" }, teamMembers, [{ ...boardMembers[0]!, role: "VIEWER" }, boardMembers[1]!]),
    ];
    for (const tag of others) expect(tag).not.toBe(base);
  });

  it("ignores other people's board seats: they don't change what this reader gets", () => {
    expect(dashboardTag("7:2026-12-03", viewer, { team: "t1" }, teamMembers, [boardMembers[0]!, { ...boardMembers[1]!, role: "VIEWER" }])).toBe(base);
  });
});

describe("DashboardService.loadForViewer with a server", () => {
  const repos = createLocalRepositories({ databaseName: `revision-read-${Date.now()}` });
  const ctx = buildPermissionContext({ userId: SEED_USER_IDS.danh, workspaceMembers: [], teamMembers: [], boardMembers: [], teams: [] });
  const snapshot = (revision: string): DashboardSnapshot => ({ workspace: { id: SEED_WORKSPACE_ID, name: "W", slug: "rmit" }, teams: [], boards: [], groups: [], columns: [], items: [], values: [], assets: [], links: [], users: [], departments: [], generatedAt: "2026-12-03T00:00:00.000Z", revision });
  const serving = (answers: WorkspaceDashboardResponse[], sent: string[]) => {
    const transport: PublicDashboardTransport = {
      gate: async () => ({ open: true, refusal: null, needsPassword: false, access: "PUBLIC" }),
      load: async () => {
        throw new Error("not used");
      },
      loadWorkspace: async (_slug, _focus, known) => {
        sent.push(known ?? "(none)");
        return answers.shift()!;
      },
    };
    return new DashboardService(repos, transport);
  };
  const read = (service: DashboardService, previous: DashboardSnapshot | null) => service.loadForViewer({ workspaceId: SEED_WORKSPACE_ID, workspaceSlug: "rmit", viewer: ctx, focus: { team: "t1" }, previous });

  it("asks with an empty tag first, then with the tag it holds, and keeps the very same copy when unchanged", async () => {
    const sent: string[] = [];
    const first = snapshot("5~a");
    const service = serving([first, { unchanged: true, revision: "5~a" }, snapshot("6~a")], sent);
    const one = await read(service, null);
    expect(one).toBe(first);
    const two = await read(service, one);
    expect(two).toBe(one);
    const three = await read(service, two);
    expect(three.revision).toBe("6~a");
    expect(sent).toEqual(["", "5~a", "5~a"]);
  });

  it("refuses an unchanged answer to a tag it did not send", async () => {
    const service = serving([{ unchanged: true, revision: "9~z" }], []);
    await expect(read(service, snapshot("5~a"))).rejects.toThrow(/unchanged/);
  });

  it("sends no tag for a copy without one", async () => {
    const sent: string[] = [];
    const service = serving([snapshot("5~a")], sent);
    await read(service, { ...snapshot("x"), revision: null });
    expect(sent).toEqual([""]);
  });
});
