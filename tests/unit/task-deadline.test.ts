import { describe, expect, it } from "vitest";
import type { BoardColumn, DateState, DateTrio } from "@/domain";
import { assetsDueAfter, deadlineWritesTo, earlierDeadlineOf, keepsAssetDeadlines, latestAssetDue, taskDeadline } from "@/domain";

/** A task is never due before its own assets: every case the rule has to hold in. */
const col = (id: string, type: BoardColumn["type"]) => ({ id, type, name: id, boardId: "b", position: 0, settings: {}, removed: false }) as unknown as BoardColumn;
const full: DateTrio = { due: col("due", "DATE"), timeline: col("tl", "TIMELINE"), start: col("start", "START_DATE") };
const timelineOnly: DateTrio = { due: null, timeline: col("tl", "TIMELINE"), start: null };
const state = (over: Partial<DateState> = {}): DateState => ({ start: null, due: null, timelineStart: null, timelineEnd: null, ...over });
const lines = (...dates: Array<string | null>) => dates.map((dueDate, i) => ({ id: `a${i}`, dueDate }));

describe("the latest asset and the task's deadline", () => {
  it("takes the latest dated line, ignoring undated ones", () => {
    expect(latestAssetDue(lines("2026-12-10", null, "2026-12-18", "2026-12-01"))).toBe("2026-12-18");
    expect(latestAssetDue(lines(null, null))).toBeNull();
    expect(latestAssetDue([])).toBeNull();
  });
  it("reads the deadline from the Due date, else the Timeline's end", () => {
    expect(taskDeadline(state({ due: "2026-12-20", timelineEnd: "2026-12-15" }))).toBe("2026-12-20");
    expect(taskDeadline(state({ timelineEnd: "2026-12-15" }))).toBe("2026-12-15");
    expect(taskDeadline(state())).toBeNull();
  });
  it("lists the lines due after a deadline, not those due on it", () => {
    expect(assetsDueAfter(lines("2026-12-10", "2026-12-14", "2026-12-15", null), "2026-12-14").map((l) => l.dueDate)).toEqual(["2026-12-15"]);
  });
});

describe("keeping the rule", () => {
  it("holds when every set date is on or after the latest asset", () => {
    expect(keepsAssetDeadlines(state({ due: "2026-12-18" }), lines("2026-12-18", "2026-12-10"))).toBe(true);
    expect(keepsAssetDeadlines(state({ due: "2026-12-19", timelineEnd: "2026-12-18" }), lines("2026-12-18"))).toBe(true);
  });
  it("breaks when the Due date or the Timeline's end is before an asset", () => {
    expect(keepsAssetDeadlines(state({ due: "2026-12-17" }), lines("2026-12-18"))).toBe(false);
    expect(keepsAssetDeadlines(state({ due: "2026-12-20", timelineEnd: "2026-12-17" }), lines("2026-12-18"))).toBe(false);
  });
  it("has nothing to keep without a deadline or without dated assets", () => {
    expect(keepsAssetDeadlines(state(), lines("2026-12-18"))).toBe(true);
    expect(keepsAssetDeadlines(state({ due: "2026-12-01" }), lines(null, null))).toBe(true);
    expect(keepsAssetDeadlines(state({ due: "2026-12-01" }), [])).toBe(true);
  });
});

describe("moving a deadline out to an asset", () => {
  it("moves the Due date and the Timeline's end, keeping the start", () => {
    const writes = deadlineWritesTo(full, state({ due: "2026-12-10", timelineStart: "2026-12-01", timelineEnd: "2026-12-10" }), "2026-12-18");
    expect(writes.map((w) => [w.column.id, w.value])).toEqual([
      ["due", { type: "DATE", date: "2026-12-18" }],
      ["tl", { type: "TIMELINE", start: "2026-12-01", end: "2026-12-18" }],
    ]);
  });
  it("never moves a date in, and leaves empty ones empty", () => {
    expect(deadlineWritesTo(full, state({ due: "2026-12-20", timelineEnd: "2026-12-20" }), "2026-12-18")).toEqual([]);
    expect(deadlineWritesTo(full, state({ due: "2026-12-10" }), "2026-12-18").map((w) => w.column.id)).toEqual(["due"]);
    expect(deadlineWritesTo(full, state(), "2026-12-18")).toEqual([]);
  });
  it("moves the Timeline's end on a board with no Due date column", () => {
    expect(deadlineWritesTo(timelineOnly, state({ timelineStart: "2026-12-01", timelineEnd: "2026-12-10" }), "2026-12-18")).toEqual([{ column: timelineOnly.timeline, value: { type: "TIMELINE", start: "2026-12-01", end: "2026-12-18" } }]);
  });
});

describe("a write that brings the deadline in", () => {
  it("is caught for the Due date and the Timeline's end, only when earlier", () => {
    expect(earlierDeadlineOf(full, "due", { type: "DATE", date: "2026-12-10" }, { type: "DATE", date: "2026-12-18" })).toBe("2026-12-10");
    expect(earlierDeadlineOf(full, "due", { type: "DATE", date: "2026-12-20" }, { type: "DATE", date: "2026-12-18" })).toBeNull();
    expect(earlierDeadlineOf(full, "tl", { type: "TIMELINE", start: "2026-12-01", end: "2026-12-10" }, { type: "TIMELINE", start: "2026-12-01", end: "2026-12-18" })).toBe("2026-12-10");
    expect(earlierDeadlineOf(timelineOnly, "tl", { type: "TIMELINE", start: null, end: "2026-12-10" }, undefined)).toBe("2026-12-10");
  });
  it("counts a first deadline as earlier than none, and ignores clearing and other columns", () => {
    expect(earlierDeadlineOf(full, "due", { type: "DATE", date: "2026-12-10" }, undefined)).toBe("2026-12-10");
    expect(earlierDeadlineOf(full, "due", { type: "DATE", date: null }, { type: "DATE", date: "2026-12-18" })).toBeNull();
    expect(earlierDeadlineOf(full, "start", { type: "START_DATE", date: "2026-12-10" }, undefined)).toBeNull();
    expect(earlierDeadlineOf(full, "other", { type: "DATE", date: "2026-12-10" }, undefined)).toBeNull();
  });
});
