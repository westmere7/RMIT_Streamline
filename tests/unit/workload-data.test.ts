import { describe, expect, it } from "vitest";
import { DEFAULT_SIZE_SCALE, normaliseSizeScale, type Team, type TeamMember, type User, type WorkspaceMember } from "@/domain";
import { NO_TEAM, type AssetFact, type DashboardFacts, type TaskFact } from "@/features/dashboard/analytics";
import { workloadPeopleFrom, workloadTasksFrom, workloadTeams } from "@/features/workload/workload-data";

/** The gauge's inputs from the dashboard's facts (v0.194.0). */
const scale = normaliseSizeScale(DEFAULT_SIZE_SCALE);

const task = (over: Partial<TaskFact> & { id: string }): TaskFact =>
  ({ name: over.id, ticket: null, boardId: "b1", boardName: "Board", team: { id: "t1", name: "Brand", color: "blue" }, dueDate: null, startDate: null, status: "other", isDone: false, isIntake: false, archived: false, size: null, owners: ["ana"], ...over }) as TaskFact;
const asset = (taskId: string, type: string, units: number, done = false, over: Partial<AssetFact> = {}): AssetFact => ({ taskId, name: `${type} ${units}`, type, units, done, dueDate: null, assignees: [], ...over }) as AssetFact;
const facts = (tasks: TaskFact[], assets: AssetFact[] = []) => ({ tasks, assets }) as unknown as DashboardFacts;

describe("tasks for the gauge", () => {
  it("weighs the deliverables still to do by their rates, grouped by type", () => {
    const [t] = workloadTasksFrom(facts([task({ id: "a" })], [asset("a", "Poster", 4), asset("a", "Poster", 2), asset("a", "Poster", 3, true), asset("a", "Banner", 1)]), { Poster: { qty: 2, every: 1, per: "day" } }, scale);
    // Poster: 8 h a day ÷ 2 = 4 h each; 6 still to do = 24 h. Banner has no rate.
    expect(t!.hours).toBe(24);
    expect(t!.source).toEqual({ kind: "assets", lines: [{ type: "Poster", units: 6, rate: 4 }, { type: "Banner", units: 1, rate: 0 }] });
    expect(t!.openUnits).toBe(7);
    expect(t!.openLines).toBe(3);
  });

  it("makes each open, rated line a part with its own date and people, the task's where it has none", () => {
    const [t] = workloadTasksFrom(
      facts([task({ id: "a", dueDate: "2026-12-11", owners: ["ana"] })], [asset("a", "Poster", 2, false, { dueDate: "2027-03-19", assignees: ["ben"] }), asset("a", "Poster", 1), asset("a", "Poster", 5, true), asset("a", "Banner", 1)]),
      { Poster: { qty: 2, every: 1, per: "day" } },
      scale,
    );
    expect(t!.parts).toEqual([
      expect.objectContaining({ hours: 8, dueDate: "2027-03-19", owners: ["ben"], units: 2 }),
      expect.objectContaining({ hours: 4, dueDate: "2026-12-11", owners: ["ana"], units: 1 }),
    ]);
  });

  it("falls back to the middle of the Size, then to no estimate", () => {
    const out = workloadTasksFrom(facts([task({ id: "sized", size: "M" }), task({ id: "bare" })], [asset("bare", "Poster", 1)]), {}, scale);
    const sized = out.find((t) => t.id === "sized")!;
    expect(sized.source.kind).toBe("size");
    if (sized.source.kind === "size") expect(sized.hours).toBe(sized.source.fromHours === null ? sized.source.toHours : (sized.source.fromHours + sized.source.toHours) / 2);
    // It has an asset (with no rate): counted by its assets, so no estimate.
    expect(out.find((t) => t.id === "bare")).toMatchObject({ hours: null, source: { kind: "assets" }, parts: [expect.objectContaining({ label: "No rates", hours: null })] });
  });

  it("counts a task's assets when it has any, and its Size only when it has none", () => {
    const rates = { Poster: { qty: 2, every: 1, per: "day" as const } };
    const out = workloadTasksFrom(facts([task({ id: "both", size: "M" }), task({ id: "unrated", size: "M" }), task({ id: "sized", size: "M" })], [asset("both", "Poster", 1), asset("unrated", "Banner", 2)]), rates, scale);
    expect(out.find((t) => t.id === "both")).toMatchObject({ hours: 4, source: { kind: "assets" } });
    expect(out.find((t) => t.id === "unrated")).toMatchObject({ hours: null, source: { kind: "assets" } });
    expect(out.find((t) => t.id === "sized")?.source.kind).toBe("size");
  });

  it("leaves out done, intake and archived work, and reads in progress and stuck as under way", () => {
    const out = workloadTasksFrom(facts([task({ id: "done", isDone: true }), task({ id: "intake", isIntake: true }), task({ id: "old", archived: true }), task({ id: "going", status: "progress" }), task({ id: "stuck", status: "stuck" }), task({ id: "loose", team: { id: NO_TEAM, name: "No team", color: "gray" } })]), {}, scale);
    expect(out.map((t) => [t.id, t.underWay, t.teamId])).toEqual([
      ["going", true, "t1"],
      ["stuck", true, "t1"],
      ["loose", false, null],
    ]);
  });
});

describe("people and teams for the gauge", () => {
  it("counts active, non-guest seats with the week their work hours make, and leaves the Admin team out of their teams", () => {
    const teams = [{ id: "t1", archivedAt: null }, { id: "t2", archivedAt: "2026-01-01" }, { id: "adm", archivedAt: null, system: "ADMIN" }] as unknown as Team[];
    const members = [
      // A seat's own hours figure is no longer read: the person's work hours are.
      { userId: "ana", role: "MEMBER", status: "ACTIVE", weeklyHours: 20 },
      { userId: "ben", role: "ADMIN", status: "ACTIVE" },
      { userId: "gus", role: "GUEST", status: "ACTIVE" },
      { userId: "ivy", role: "MEMBER", status: "INVITED" },
    ] as unknown as WorkspaceMember[];
    const teamMembers = [{ teamId: "t1", userId: "ana" }, { teamId: "t2", userId: "ana" }, { teamId: "adm", userId: "ben" }] as unknown as TeamMember[];
    const users = new Map([["ana", { displayName: "Ana", workHoursStart: "08:30", workHoursEnd: "12:30" }], ["ben", { displayName: "Ben" }]] as Array<[string, User]>);
    expect(workloadPeopleFrom(members, teamMembers, teams, (id) => users.get(id))).toEqual([
      { id: "ana", name: "Ana", weeklyHours: 20, teamIds: ["t1"] }, // 4 h a day
      { id: "ben", name: "Ben", weeklyHours: 40, teamIds: [] }, // none set: 9am to 5pm
    ]);
    expect(workloadTeams(teams).map((t) => t.id)).toEqual(["t1"]);
  });
});
