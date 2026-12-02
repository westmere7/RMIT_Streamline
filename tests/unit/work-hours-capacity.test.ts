import { describe, expect, it } from "vitest";
import { dailyWorkHours, weeklyWorkHours, workHoursProblem } from "@/domain";

describe("capacity from work hours", () => {
  it("counts the whole span of someone's work hours, five days a week", () => {
    expect(dailyWorkHours({ workHoursStart: "09:00", workHoursEnd: "17:00" })).toBe(8);
    expect(dailyWorkHours({ workHoursStart: "08:30", workHoursEnd: "17:30" })).toBe(9);
    expect(weeklyWorkHours({ workHoursStart: "08:00", workHoursEnd: "12:30" })).toBe(22.5);
  });

  it("uses 9am to 5pm when the hours are missing or don't make a day", () => {
    expect(dailyWorkHours(null)).toBe(8);
    expect(dailyWorkHours({ workHoursStart: null, workHoursEnd: null })).toBe(8);
    expect(dailyWorkHours({ workHoursStart: "09:00", workHoursEnd: null })).toBe(8);
    expect(dailyWorkHours({ workHoursStart: "17:00", workHoursEnd: "09:00" })).toBe(8);
    expect(dailyWorkHours({ workHoursStart: "nine", workHoursEnd: "five" })).toBe(8);
    expect(weeklyWorkHours(undefined)).toBe(40);
  });

  it("requires both times, the end after the start", () => {
    expect(workHoursProblem("09:00", "17:00")).toBeNull();
    expect(workHoursProblem("", "17:00")).toMatch(/starts and ends/);
    expect(workHoursProblem("09:00", null)).toMatch(/starts and ends/);
    expect(workHoursProblem("17:00", "09:00")).toMatch(/end after it starts/);
    expect(workHoursProblem("09:00", "09:00")).toMatch(/end after it starts/);
  });
});
