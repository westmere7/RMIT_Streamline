import { describe, expect, it } from "vitest";
import {
  DEFAULT_WORKLOAD_SETTINGS,
  normaliseWorkloadSettings,
  windowEnd,
  workloadBoundsProblem,
  workloadBuckets,
  workloadGauge,
  workloadHistory,
  workloadLevelOf,
  workloadPeriods,
  type WorkloadHistoryTask,
  type WorkloadPerson,
  type WorkloadSettings,
  type WorkloadTask,
  type WorkingCalendar,
} from "@/domain";

/**
 * Current workload (v0.194.0): hours of open work in the window against the
 * hours people have in it, every figure worked out by hand here.
 *
 * Today is Monday 7 Dec 2026; a window of 5 working days runs to Fri 11 Dec.
 */
const TODAY = "2026-12-07";
const settings: WorkloadSettings = { ...DEFAULT_WORKLOAD_SETTINGS, windowDays: 5 };
const none: WorkingCalendar = { holidays: [], leave: [] };

// One piece for the whole task (its hours, due date and people), unless a test gives its own.
const task = (over: Partial<WorkloadTask> & { id: string }): WorkloadTask => withWhole({
  name: over.id,
  ticket: null,
  boardId: "b1",
  boardName: "Board",
  teamId: "t1",
  underWay: false,
  dueDate: null,
  startDate: null,
  owners: ["ana"],
  openUnits: 2,
  openLines: 1,
  hours: 10,
  source: { kind: "assets", lines: [{ type: "Poster", units: 2, rate: 5 }] },
  parts: [],
  ...over,
}, over.parts === undefined);
function withWhole(t: WorkloadTask, whole: boolean): WorkloadTask {
  return whole ? { ...t, parts: [{ label: t.name, hours: t.hours, dueDate: t.dueDate, owners: t.owners, units: t.openUnits }] } : t;
}
const ana: WorkloadPerson = { id: "ana", name: "Ana", weeklyHours: 40, teamIds: ["t1"] };
const ben: WorkloadPerson = { id: "ben", name: "Ben", weeklyHours: 40, teamIds: ["t1", "t2"] };

describe("the window", () => {
  it("runs the given working days from today, skipping weekends and closures", () => {
    expect(windowEnd(none, TODAY, 5)).toBe("2026-12-11");
    expect(windowEnd(none, TODAY, 10)).toBe("2026-12-18");
    const closed: WorkingCalendar = { holidays: [{ id: "h", workspaceId: "w", name: "Closure", kind: "CLOSURE", startsOn: "2026-12-09", endsOn: "2026-12-09", halfDay: false } as never] };
    expect(windowEnd(closed, TODAY, 5)).toBe("2026-12-14");
  });
});

describe("one person's gauge", () => {
  it("counts due, in-progress and overdue work, splits shared tasks, and leaves out undated work", () => {
    const gauge = workloadGauge({
      tasks: [
        task({ id: "due", dueDate: "2026-12-10", hours: 10 }),
        task({ id: "late", dueDate: "2026-12-01", hours: 4 }),
        task({ id: "going", underWay: true, hours: 6 }), // no date, under way: nothing to spread it over, listed only
        task({ id: "shared", dueDate: "2026-12-11", hours: 8, owners: ["ana", "ben"] }), // half is Ana's
        task({ id: "someday", hours: 20 }), // not started, no date: not counted
        task({ id: "guess", dueDate: "2026-12-09", hours: null, source: { kind: "none" } }),
        task({ id: "theirs", dueDate: "2026-12-09", owners: ["ben"] }), // not Ana's
      ],
      people: [ana, ben],
      calendar: none,
      today: TODAY,
      settings,
      scope: { kind: "person", userId: "ana" },
    });
    // 10 + 4 + 4 = 18 hours against 5 days of 8 h = 40 h.
    expect(gauge.loadHours).toBe(18);
    expect(gauge.capacityHours).toBe(40);
    expect(gauge.fill).toBeCloseTo(0.45);
    expect(gauge.level).toBe("steady"); // person bounds: 40 / 75
    expect(gauge.taskCount).toBe(6); // every task listed: the breakdown's rows add up to it
    expect(Object.fromEntries(gauge.lines.map((l) => [l.task.id, l.bucket]))).toEqual({ due: "scheduled", late: "overdue", going: "undated", shared: "scheduled", someday: "undated", guess: "noEstimate" });
    expect(gauge.lines.find((l) => l.task.id === "shared")?.share).toBe(0.5);
    expect(workloadBuckets(gauge).map((b) => [b.bucket, b.items, b.hours])).toEqual([
      ["underWay", 0, 0],
      ["scheduled", 2, 14],
      ["overdue", 1, 4],
      ["undated", 2, 0],
      ["noEstimate", 1, 0],
    ]);
  });

  it("spreads a task due later evenly to its due date, started or not", () => {
    // No start, not started, due Fri 18 Dec: 10 working days from today, 5 in the window.
    const later = workloadGauge({ tasks: [task({ id: "big", dueDate: "2026-12-18", hours: 40 })], people: [ana], calendar: none, today: TODAY, settings, scope: { kind: "person", userId: "ana" } });
    expect(later.lines[0]).toMatchObject({ bucket: "scheduled", inWindow: 0.5, counted: 20 });
    // Due on the Saturday after the window: no working day left outside it, so all of it.
    const weekend = workloadGauge({ tasks: [task({ id: "sat", dueDate: "2026-12-12", hours: 8 })], people: [ana], calendar: none, today: TODAY, settings, scope: { kind: "person", userId: "ana" } });
    expect(weekend.lines[0]).toMatchObject({ bucket: "scheduled", inWindow: 1, counted: 8 });
  });

  it("counts each asset line by its own due date and its own people", () => {
    // Due Fri 11 Dec (in the window), but its one asset is due Fri 18 Dec: spread to the asset's date.
    const video = task({ id: "video", dueDate: "2026-12-11", hours: 40, parts: [{ label: "Video", hours: 40, dueDate: "2026-12-18", owners: ["ana"], units: 2 }] });
    const g = workloadGauge({ tasks: [video], people: [ana, ben], calendar: none, today: TODAY, settings, scope: { kind: "person", userId: "ana" } });
    expect(g.lines[0]).toMatchObject({ bucket: "scheduled", inWindow: 0.5, counted: 20 });
    // Two lines on one task, each with its own person: each counts for theirs only.
    const kit = task({ id: "kit", dueDate: "2026-12-09", hours: 9, parts: [{ label: "Poster", hours: 6, dueDate: "2026-12-09", owners: ["ana"], units: 2 }, { label: "Flyer", hours: 3, dueDate: "2026-12-01", owners: ["ben"], units: 1 }] });
    const forAna = workloadGauge({ tasks: [kit], people: [ana, ben], calendar: none, today: TODAY, settings, scope: { kind: "person", userId: "ana" } });
    expect(forAna).toMatchObject({ loadHours: 6, taskCount: 1, assetUnits: 2 });
    const forBen = workloadGauge({ tasks: [kit], people: [ana, ben], calendar: none, today: TODAY, settings, scope: { kind: "person", userId: "ben" } });
    expect(forBen.lines[0]).toMatchObject({ bucket: "overdue", counted: 3 });
    // The team has both, as one task.
    const team = workloadGauge({ tasks: [kit], people: [ana, ben], calendar: none, today: TODAY, settings, scope: { kind: "team", teamId: "t1" } });
    expect(team).toMatchObject({ loadHours: 9, taskCount: 1, assetUnits: 3 });
  });

  it("spreads from today when the task is under way, or its start is after the piece's own due date", () => {
    // Starts Mon 14 Dec but in progress: from today (Mon 7), 10 working days to Fri 18, 5 in the window.
    const going = task({ id: "going", underWay: true, startDate: "2026-12-14", dueDate: "2026-12-18", hours: 20 });
    expect(workloadGauge({ tasks: [going], people: [ana], calendar: none, today: TODAY, settings, scope: { kind: "person", userId: "ana" } }).lines[0]).toMatchObject({ inWindow: 0.5, counted: 10 });
    // Not started, start Feb next year, but this line is due Fri 18 Dec: the start can't be the line's.
    const early = task({ id: "early", startDate: "2027-02-01", dueDate: "2027-02-12", hours: 20, parts: [{ label: "Banner", hours: 20, dueDate: "2026-12-18", owners: ["ana"], units: 1 }] });
    expect(workloadGauge({ tasks: [early], people: [ana], calendar: none, today: TODAY, settings, scope: { kind: "person", userId: "ana" } }).lines[0]).toMatchObject({ inWindow: 0.5, counted: 10 });
    // Not started, starts after the window, line due after its start: nothing in the window.
    const later = task({ id: "later", startDate: "2026-12-14", dueDate: "2026-12-18", hours: 20 });
    expect(workloadGauge({ tasks: [later], people: [ana], calendar: none, today: TODAY, settings, scope: { kind: "person", userId: "ana" } }).lines).toEqual([]);
  });

  it("counts a team's work by the people doing it, and says what other teams do on its boards", () => {
    // Khoi is in team t3 only; Ana in t1. A line on t1's board done by Khoi counts for t3, not t1.
    const khoi: WorkloadPerson = { id: "khoi", name: "Khoi", weeklyHours: 40, teamIds: ["t3"] };
    const board = task({
      id: "brand",
      teamId: "t1",
      dueDate: "2026-12-09",
      hours: 50,
      parts: [
        { label: "Ana's", hours: 30, dueDate: "2026-12-09", owners: ["ana"], units: 1 },
        { label: "Khoi's", hours: 12, dueDate: "2026-12-09", owners: ["khoi"], units: 1 },
        { label: "Nobody's", hours: 8, dueDate: "2026-12-09", owners: [], units: 1 },
      ],
    });
    const t1 = workloadGauge({ tasks: [board], people: [ana, khoi], calendar: none, today: TODAY, settings, scope: { kind: "team", teamId: "t1" } });
    expect(t1.loadHours).toBe(38); // Ana's 30 and the unassigned 8
    expect(t1.elsewhere).toEqual({ hours: 12, people: ["khoi"] });
    const t3 = workloadGauge({ tasks: [board], people: [ana, khoi], calendar: none, today: TODAY, settings, scope: { kind: "team", teamId: "t3" } });
    expect(t3).toMatchObject({ loadHours: 12, elsewhere: { hours: 0, people: [] } });
    // Someone in two teams, working on neither's board: half to each, as their hours are.
    const both: WorkloadPerson = { id: "bo", name: "Bo", weeklyHours: 40, teamIds: ["t3", "t4"] };
    const other = task({ id: "other", teamId: "t1", dueDate: "2026-12-09", hours: 10, parts: [{ label: "Bo's", hours: 10, dueDate: "2026-12-09", owners: ["bo"], units: 1 }] });
    const t4 = workloadGauge({ tasks: [other], people: [both], calendar: none, today: TODAY, settings, scope: { kind: "team", teamId: "t4" } });
    expect(t4.lines[0]).toMatchObject({ share: 0.5, counted: 5 });
  });

  it("shares a task among the owners whose hours count, and leave days take the team's share", () => {
    // A guest on the task carries none of it: Ana has it all.
    const withGuest = workloadGauge({ tasks: [task({ id: "g", dueDate: "2026-12-09", hours: 6, owners: ["ana", "guest"] })], people: [ana, ben], calendar: none, today: TODAY, settings, scope: { kind: "person", userId: "ana" } });
    expect(withGuest.lines[0]).toMatchObject({ share: 1, counted: 6 });
    // Ben is in two teams: a day of his leave is half a day off for each.
    const cal: WorkingCalendar = { holidays: [], leave: [{ id: "l", workspaceId: "w", userId: "ben", kind: "ANNUAL", status: "PLANNED", startsOn: "2026-12-08", endsOn: "2026-12-08", startHalf: false, endHalf: false } as never] };
    const team = workloadGauge({ tasks: [], people: [ben], calendar: cal, today: TODAY, settings, scope: { kind: "team", teamId: "t2" } });
    expect(team.people[0]).toMatchObject({ share: 0.5, away: 4, daysAway: 0.5 });
  });

  it("counts the part of a long task that falls in the window", () => {
    // Runs Mon 7 to Fri 18 Dec (10 working days); 5 of them are in the window.
    const gauge = workloadGauge({ tasks: [task({ id: "long", startDate: "2026-12-07", dueDate: "2026-12-18", hours: 20 })], people: [ana], calendar: none, today: TODAY, settings, scope: { kind: "person", userId: "ana" } });
    expect(gauge.lines[0]).toMatchObject({ bucket: "scheduled", inWindow: 0.5, counted: 10 });
    // One that starts after the window is not in it at all.
    const later = workloadGauge({ tasks: [task({ id: "later", startDate: "2026-12-14", dueDate: "2026-12-18" })], people: [ana], calendar: none, today: TODAY, settings, scope: { kind: "person", userId: "ana" } });
    expect(later.lines).toEqual([]);
  });

  it("takes leave and closures off the hours available", () => {
    const cal: WorkingCalendar = {
      holidays: [{ id: "h", workspaceId: "w", name: "Holiday", kind: "PUBLIC", startsOn: "2026-12-10", endsOn: "2026-12-10", halfDay: false } as never],
      leave: [{ id: "l", workspaceId: "w", userId: "ana", kind: "ANNUAL", status: "PLANNED", startsOn: "2026-12-08", endsOn: "2026-12-08", halfDay: false } as never],
    };
    const gauge = workloadGauge({ tasks: [task({ id: "due", dueDate: "2026-12-11", hours: 12 })], people: [ana], calendar: cal, today: TODAY, settings, scope: { kind: "person", userId: "ana" } });
    // The window now ends Mon 14 Dec (the holiday doesn't count): 6 weekdays = 48 h, less the holiday and a day's leave = 32 h.
    expect(gauge.window.to).toBe("2026-12-14");
    expect(gauge.people[0]).toMatchObject({ gross: 48, away: 16, daysAway: 2, hours: 32 });
    expect(gauge.fill).toBeCloseTo(12 / 32);
  });

  it("says Away with no hours to give, and No data with no estimates", () => {
    const away = workloadGauge({ tasks: [task({ id: "due", dueDate: "2026-12-10" })], people: [{ ...ana, weeklyHours: 0 }], calendar: none, today: TODAY, settings, scope: { kind: "person", userId: "ana" } });
    expect(away).toMatchObject({ level: "away", fill: null });
    const unknown = workloadGauge({ tasks: [task({ id: "due", dueDate: "2026-12-10", hours: null, source: { kind: "none" } })], people: [ana], calendar: none, today: TODAY, settings, scope: { kind: "person", userId: "ana" } });
    expect(unknown.level).toBe("unknown");
    const empty = workloadGauge({ tasks: [], people: [ana], calendar: none, today: TODAY, settings, scope: { kind: "person", userId: "ana" } });
    expect(empty).toMatchObject({ level: "idle", fill: 0, taskCount: 0 });
  });
});

describe("a team's gauge", () => {
  it("counts the team's boards in full; someone in two teams gives each the hours its work takes, and shares the rest", () => {
    const tasks = [task({ id: "t1a", dueDate: "2026-12-10", hours: 30 }), task({ id: "t2a", teamId: "t2", dueDate: "2026-12-10", hours: 30, owners: ["ben"] })];
    const team = workloadGauge({ tasks, people: [ana, ben], calendar: none, today: TODAY, settings, scope: { kind: "team", teamId: "t1" } });
    // Ben's 40 h: 30 h on t2's work, and his 10 spare hours half each. Ana's 40 h and Ben's 5 h; 30 h of the team's work.
    expect(team.capacityHours).toBeCloseTo(45);
    expect(team.loadHours).toBe(30);
    expect(team.group).toBe("team");
    expect(team.level).toBe("steady"); // 67% against team bounds 50 / 80
    // The other team: Ben's 30 h on its work and half his spare 10 h, and all 30 h of its work.
    const other = workloadGauge({ tasks, people: [ana, ben], calendar: none, today: TODAY, settings, scope: { kind: "team", teamId: "t2" } });
    expect(other.capacityHours).toBeCloseTo(35);
    expect(other).toMatchObject({ loadHours: 30, level: "busy" });
  });

  it("splits someone's hours equally between their teams when they have no work in the window, and by their work when it fills their hours", () => {
    const idle = workloadGauge({ tasks: [], people: [ana, ben], calendar: none, today: TODAY, settings, scope: { kind: "team", teamId: "t2" } });
    expect(idle.capacityHours).toBe(20); // half of Ben's 40 h
    const tasks = [task({ id: "a", dueDate: "2026-12-10", hours: 10, owners: ["ben"] }), task({ id: "b", teamId: "t2", dueDate: "2026-12-10", hours: 30, owners: ["ben"] })];
    const t1 = workloadGauge({ tasks, people: [ana, ben], calendar: none, today: TODAY, settings, scope: { kind: "team", teamId: "t1" } });
    const t2 = workloadGauge({ tasks, people: [ana, ben], calendar: none, today: TODAY, settings, scope: { kind: "team", teamId: "t2" } });
    // A quarter of Ben's work is t1's, three quarters t2's: 10 h and 30 h of his 40 h.
    expect(t1.capacityHours).toBe(50);
    expect(t2.capacityHours).toBe(30);
    expect(t2.fill).toBeCloseTo(1);
  });
});

describe("levels and settings", () => {
  it("reads a fill into a level with the bounds given", () => {
    const b = [10, 40, 75, 95, 120] as const;
    expect([0, 0.09, 0.1, 0.39, 0.4, 0.8, 0.95, 1.19, 1.2, 3].map((f) => workloadLevelOf(f, b))).toEqual(["idle", "idle", "light", "light", "steady", "busy", "stretched", "stretched", "overloaded", "overloaded"]);
  });

  it("falls back to the defaults for anything it can't use, and says what's wrong", () => {
    expect(normaliseWorkloadSettings(null)).toEqual(DEFAULT_WORKLOAD_SETTINGS);
    expect(normaliseWorkloadSettings({ windowDays: 15, person: [5, 30, 60, 90, 110], team: [9, 90, 80, 70, 60] })).toEqual({ ...DEFAULT_WORKLOAD_SETTINGS, windowDays: 15, person: [5, 30, 60, 90, 110] });
    // Saved before Idle: the four starts keep their places, Idle below them.
    expect(normaliseWorkloadSettings({ team: [45, 70, 95, 120], person: [8, 60, 90, 110] })).toMatchObject({ team: [10, 45, 70, 95, 120], person: [7, 8, 60, 90, 110] });
    expect(normaliseWorkloadSettings({ windowDays: 7 }).windowDays).toBe(10);
    expect(workloadBoundsProblem([10, 40, 75, 95, 120])).toBeNull();
    expect(workloadBoundsProblem([10, 40, 30, 95, 120])).toMatch(/above the one before/);
    expect(workloadBoundsProblem([0, 30, 50, 95, 120])).toMatch(/1 to 500/);
    expect(workloadBoundsProblem([40, 75, 95, 120])).toMatch(/every level/);
  });
});

describe("history", () => {
  it("lists the last weeks Monday to Sunday and the last months, the current one last", () => {
    expect(workloadPeriods("2026-12-09", "week", 3)).toEqual([
      { from: "2026-11-23", to: "2026-11-29" },
      { from: "2026-11-30", to: "2026-12-06" },
      { from: "2026-12-07", to: "2026-12-13" },
    ]);
    expect(workloadPeriods("2026-01-15", "month", 2)).toEqual([
      { from: "2025-12-01", to: "2025-12-31" },
      { from: "2026-01-01", to: "2026-01-31" },
    ]);
  });

  it("spreads each task over its working days and sets it against the hours people had", () => {
    const tasks: WorkloadHistoryTask[] = [
      // Mon 30 Nov to Fri 11 Dec: 10 working days, 2 h a day, 10 h in each week.
      { id: "long", teamId: "t1", startDate: "2026-11-30", parts: [{ owners: ["ana"], dueDate: "2026-12-11", hours: 20 }] },
      // Due Wed 2 Dec, no start: all of it that day; shared, so half is Ana's.
      { id: "shared", teamId: "t1", startDate: null, parts: [{ owners: ["ana", "ben"], dueDate: "2026-12-02", hours: 8 }] },
      { id: "guess", teamId: "t1", startDate: null, parts: [{ owners: ["ana"], dueDate: "2026-12-02", hours: null }] },
    ];
    const cal: WorkingCalendar = { holidays: [], leave: [{ id: "l", workspaceId: "w", userId: "ana", kind: "ANNUAL", status: "PLANNED", startsOn: "2026-12-07", endsOn: "2026-12-07", halfDay: false } as never] };
    const [last, now] = workloadHistory({ tasks, people: [ana, ben], calendar: cal, scope: { kind: "person", userId: "ana" }, periods: workloadPeriods("2026-12-09", "week", 2) });
    expect(last).toMatchObject({ loadHours: 14, capacityHours: 40, tasks: 2 });
    expect(last!.fill).toBeCloseTo(0.35);
    // A day of leave: 32 h available.
    expect(now).toMatchObject({ loadHours: 10, capacityHours: 32, tasks: 1 });
    // The team: all of both tasks; Ana, and of Ben's 40 h his 4 h on t1's work plus half his 36 spare.
    const [team] = workloadHistory({ tasks, people: [ana, ben], calendar: none, scope: { kind: "team", teamId: "t1" }, periods: workloadPeriods("2026-12-02", "week", 1) });
    expect(team!.loadHours).toBeCloseTo(18);
    expect(team!.capacityHours).toBeCloseTo(62);
  });
});
