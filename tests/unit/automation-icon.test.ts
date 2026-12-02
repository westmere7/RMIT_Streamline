import { describe, expect, it } from "vitest";
import type { AutomationRule } from "@/domain";
import { runsByItself } from "@/features/automations/hooks";

/** The board's automation icon shows only for a rule that runs by itself (v0.192.1), never for quick runs alone. */
const rule = (trigger: AutomationRule["trigger"], enabled = true) => ({ enabled, trigger });

describe("the board's automation icon", () => {
  it("is off with no rules, or only quick runs", () => {
    expect(runsByItself([])).toBe(false);
    expect(runsByItself([rule({ kind: "manual" }), rule({ kind: "manual" })])).toBe(false);
  });

  it("is on for a rule that runs by itself, but not one switched off", () => {
    const daily = { kind: "recurring", recurrence: "daily", atHour: 9 } as AutomationRule["trigger"];
    expect(runsByItself([rule({ kind: "manual" }), rule(daily)])).toBe(true);
    expect(runsByItself([rule(daily, false)])).toBe(false);
  });
});
