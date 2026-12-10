import { describe, expect, it } from "vitest";
import { compareAxisMax, compareTicks } from "@/features/workload/workload-compare";

describe("the workload comparison's scale", () => {
  it("runs to 150% at least, a quarter past the fullest row, and 300% at most", () => {
    expect(compareAxisMax([0.2, null, 0.9])).toBe(1.5);
    expect(compareAxisMax([1.62])).toBe(1.75);
    expect(compareAxisMax([2])).toBe(2);
    expect(compareAxisMax([7.4])).toBe(3);
    expect(compareAxisMax([])).toBe(1.5);
  });

  it("marks every 50%", () => {
    expect(compareTicks(1.5)).toEqual([0, 0.5, 1, 1.5]);
    expect(compareTicks(2.5)).toEqual([0, 0.5, 1, 1.5, 2, 2.5]);
  });

});
