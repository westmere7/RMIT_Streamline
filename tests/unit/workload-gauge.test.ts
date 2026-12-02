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

const task = (over: Partial<WorkloadTask> & { id: string }): WorkloadTask => ({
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
  ...over,
});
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
    expect(workloadBuckets(gauge).map((b) => [b.bucket, b.tasks, b.hours])).toEqual([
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
  it("counts the team's boards in full, and someone in two teams half", () => {
    const tasks = [task({ id: "t1a", dueDate: "2026-12-10", hours: 30 }), task({ id: "t2a", teamId: "t2", dueDate: "2026-12-10", hours: 30, owners: ["ben"] })];
    const team = workloadGauge({ tasks, people: [ana, ben], calendar: none, today: TODAY, settings, scope: { kind: "team", teamId: "t1" } });
    // Ana's 40 h and half of Ben's 40 h = 60 h; 30 h of the team's work.
    expect(team.capacityHours).toBe(60);
    expect(team.loadHours).toBe(30);
    expect(team.group).toBe("team");
    expect(team.level).toBe("steady"); // 50% against team bounds 50 / 80
    // The other team: the other half of Ben, and all 30 h of its work.
    const other = workloadGauge({ tasks, people: [ana, ben], calendar: none, today: TODAY, settings, scope: { kind: "team", teamId: "t2" } });
    expect(other).toMatchObject({ capacityHours: 20, loadHours: 30, level: "overloaded" });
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
      { id: "long", teamId: "t1", owners: ["ana"], startDate: "2026-11-30", dueDate: "2026-12-11", hours: 20 },
      // Due Wed 2 Dec, no start: all of it that day; shared, so half is Ana's.
      { id: "shared", teamId: "t1", owners: ["ana", "ben"], startDate: null, dueDate: "2026-12-02", hours: 8 },
      { id: "guess", teamId: "t1", owners: ["ana"], startDate: null, dueDate: "2026-12-02", hours: null },
    ];
    const cal: WorkingCalendar = { holidays: [], leave: [{ id: "l", workspaceId: "w", userId: "ana", kind: "ANNUAL", status: "PLANNED", startsOn: "2026-12-07", endsOn: "2026-12-07", halfDay: false } as never] };
    const [last, now] = workloadHistory({ tasks, people: [ana, ben], calendar: cal, scope: { kind: "person", userId: "ana" }, periods: workloadPeriods("2026-12-09", "week", 2) });
    expect(last).toMatchObject({ loadHours: 14, capacityHours: 40, tasks: 2 });
    expect(last!.fill).toBeCloseTo(0.35);
    // A day of leave: 32 h available.
    expect(now).toMatchObject({ loadHours: 10, capacityHours: 32, tasks: 1 });
    // The team: all of both tasks, and Ana with half of Ben.
    const [team] = workloadHistory({ tasks, people: [ana, ben], calendar: none, scope: { kind: "team", teamId: "t1" }, periods: workloadPeriods("2026-12-02", "week", 1) });
    expect(team).toMatchObject({ loadHours: 18, capacityHours: 60 });
  });
});
