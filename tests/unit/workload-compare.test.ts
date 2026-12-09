import { describe, expect, it } from "vitest";
import { compareAxisMax, compareTicks, compareZones } from "@/features/workload/workload-compare";

describe("the workload comparison's scale", () => {
  it("runs to 150% at least, a quarter past the fullest row, and 300% at most", () => {
    expect(compareAxisMax([0.2, null, 0.9])).toBe(1.5);
    expect(compareAxisMax([1.62])).toBe(1.75);
    expect(compareAxisMax([2])).toBe(2);
    expect(compareAxisMax([7.4])).toBe(3);
    expect(compareAxisMax([])).toBe(1.5);
  });

  it("marks every 25% up to 150%, every 50% beyond", () => {
    expect(compareTicks(1.5)).toEqual([0, 0.25, 0.5, 0.75, 1, 1.25, 1.5]);
    expect(compareTicks(2.5)).toEqual([0, 0.5, 1, 1.5, 2, 2.5]);
  });

  it("lays the levels along it from the level starts, cut at the end of the scale", () => {
    const zones = compareZones([20, 50, 80, 100, 120], 1.5);
    expect(zones.map((z) => z.level)).toEqual(["idle", "light", "steady", "busy", "stretched", "overloaded"]);
    expect(zones[0]).toMatchObject({ from: 0, to: 0.2 });
    expect(zones.at(-1)).toMatchObject({ level: "overloaded", from: 1.2, to: 1.5 });
    // A level that starts past the end isn't drawn.
    expect(compareZones([20, 50, 80, 100, 200], 1.5).map((z) => z.level)).not.toContain("overloaded");
  });
});
