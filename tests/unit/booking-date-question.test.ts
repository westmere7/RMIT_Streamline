import { describe, expect, it } from "vitest";
import type { BookingAnswer, BookingDateBlock, BookingRequest } from "@/domain";
import { dateAnswerProblem, defaultBookingFormTemplate, emptyAnswerFor, formatAnswerDate, formatBookingAnswer, isAnswerEmpty, newBookingBlock, switchableKinds } from "@/domain";
import { bookingRequestSchema, composeBrief, normaliseBookingTemplate, readBookingBlock, validateBookingStep } from "@/services/booking";

/**
 * A date question (v0.201): one date or a range, each with a time of day or
 * without. Answered as "YYYY-MM-DD" or "YYYY-MM-DDTHH:mm" for each end.
 */
const question = (patch: Partial<BookingDateBlock> = {}): BookingDateBlock => ({ id: "when", kind: "date", label: "When is the shoot?", description: null, required: true, ...patch });

function formWith(block: BookingDateBlock) {
  const template = defaultBookingFormTemplate();
  template.services.find((s) => s.id === "svc-design")!.blocks = [block];
  return normaliseBookingTemplate(template);
}

const request = (answer?: BookingAnswer): BookingRequest => ({
  requesterName: "Priya",
  requesterEmail: "priya@rmit.edu.au",
  department: "Comm.",
  title: "Open Day shoot",
  brief: "",
  assetTypes: [],
  assets: [],
  serviceTypeId: "svc-design",
  subServices: [],
  teamId: null,
  dueDate: null,
  priority: null,
  referenceUrl: null,
  answers: answer ? { when: answer } : {},
  itemId: null,
});

describe("a date question", () => {
  it("is added as one date, required, and switches to nothing else", () => {
    expect(newBookingBlock("date")).toMatchObject({ kind: "date", required: true, label: "When?" });
    expect(switchableKinds("date")).toEqual(["date"]);
    expect(emptyAnswerFor("date")).toEqual({ kind: "date", start: "", end: "" });
  });

  it("is kept with its range and time settings, in the form and as a saved block", () => {
    const stored = formWith(question({ range: true, time: true })).services.find((s) => s.id === "svc-design")!.blocks[0];
    expect(stored).toMatchObject({ kind: "date", range: true, time: true });
    expect(readBookingBlock(question({ range: true }))).toMatchObject({ kind: "date", range: true });
  });

  it("holds the step until it is answered, when required", () => {
    const template = formWith(question());
    expect(validateBookingStep("brief", request(), template)).toEqual({ when: "When is the shoot? is required" });
    expect(validateBookingStep("brief", request({ kind: "date", start: "2026-12-12", end: "" }), template)).toEqual({});
  });

  it("asks for both ends of a range, a time where it wants one, and an end after the start", () => {
    expect(dateAnswerProblem({ range: true }, { start: "2026-12-12", end: "" })).toBe("Add the end date");
    expect(dateAnswerProblem({ range: true }, { start: "", end: "2026-12-14" })).toBe("Add the start date");
    expect(dateAnswerProblem({ range: true }, { start: "2026-12-14", end: "2026-12-12" })).toBe("The end is before the start");
    expect(dateAnswerProblem({ time: true }, { start: "2026-12-12", end: "" })).toBe("Add a time");
    expect(dateAnswerProblem({ range: true, time: true }, { start: "2026-12-12T09:00", end: "2026-12-12" })).toBe("Add the end time");
    expect(dateAnswerProblem({ range: true, time: true }, { start: "2026-12-12T09:00", end: "2026-12-12T17:30" })).toBeNull();
    // Same day, end before start by the clock.
    expect(dateAnswerProblem({ range: true, time: true }, { start: "2026-12-12T17:00", end: "2026-12-12T09:00" })).toBe("The end is before the start");
    // Even an optional question, once started, has to be whole.
    const optional = formWith(question({ required: false, range: true }));
    expect(validateBookingStep("brief", request(), optional)).toEqual({});
    expect(validateBookingStep("brief", request({ kind: "date", start: "2026-12-12", end: "" }), optional)).toEqual({ when: "Add the end date" });
  });

  it("reads in the brief as a day, a day and a time, or a span", () => {
    expect(formatAnswerDate("2026-12-02")).toBe("2 Dec 2026");
    expect(formatAnswerDate("2026-12-02T14:05")).toBe("2 Dec 2026, 2:05 pm");
    expect(formatAnswerDate("2026-12-02T00:30")).toBe("2 Dec 2026, 12:30 am");
    expect(formatBookingAnswer({ kind: "date", start: "2026-12-12T09:00", end: "2026-12-14T17:30" })).toBe("12 Dec 2026, 9:00 am – 14 Dec 2026, 5:30 pm");
    const template = formWith(question({ range: true }));
    const brief = composeBrief(request({ kind: "date", start: "2026-12-12", end: "2026-12-14" }), template);
    expect(brief).toContain("## 1. When is the shoot?\n12 Dec 2026 – 14 Dec 2026");
  });

  it("counts as unanswered only with neither end, and the server takes nothing but dates", () => {
    expect(isAnswerEmpty({ kind: "date", start: "", end: "" })).toBe(true);
    expect(isAnswerEmpty({ kind: "date", start: "2026-12-12", end: "" })).toBe(false);
    const base = { ...request(), requesterName: "Priya Nair" };
    expect(bookingRequestSchema.safeParse({ ...base, answers: { when: { kind: "date", start: "2026-12-12T09:00", end: "" } } }).success).toBe(true);
    expect(bookingRequestSchema.safeParse({ ...base, answers: { when: { kind: "date", start: "next Tuesday", end: "" } } }).success).toBe(false);
  });
});
