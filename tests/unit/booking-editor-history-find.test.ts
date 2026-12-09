import { describe, expect, it } from "vitest";
import { defaultBookingFormTemplate, newBookingBlock, newServiceType, type BookingBlock, type BookingChoiceBlock, type BookingFormTemplate } from "@/domain";
import { DraftHistory, HISTORY_LIMIT, HISTORY_MERGE_MS } from "@/features/booking/editor/editor-history";
import { findInForm } from "@/features/booking/editor/find-in-form";

describe("the editor's undo history", () => {
  const make = () => new DraftHistory<string>("a", "a", (v) => v);

  it("steps back and forward a change at a time", () => {
    const h = make();
    h.record("b", "b", 1_000);
    h.record("c", "c", 5_000);
    expect(h.snapshot()).toEqual({ canUndo: true, canRedo: false });
    expect(h.undo()).toBe("b");
    expect(h.undo()).toBe("a");
    expect(h.undo()).toBeNull();
    expect(h.redo()).toBe("b");
    expect(h.redo()).toBe("c");
    expect(h.redo()).toBeNull();
  });

  it("keeps a burst of changes as one step, and a change that makes no difference as none", () => {
    const h = make();
    h.record("ab", "ab", 1_000);
    h.record("abc", "abc", 1_000 + HISTORY_MERGE_MS - 1);
    h.record("abc", "abc", 9_000);
    expect(h.undo()).toBe("a");
    expect(h.undo()).toBeNull();
  });

  it("forgets what was undone once something new is done, and starts a new step after undoing", () => {
    const h = make();
    h.record("b", "b", 1_000);
    expect(h.undo()).toBe("a");
    // The editor puts "a" back: no change.
    h.record("a", "a", 1_100);
    h.record("x", "x", 1_200);
    expect(h.snapshot().canRedo).toBe(false);
    expect(h.undo()).toBe("a");
  });

  it("goes back at most so far", () => {
    const h = make();
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) h.record(`v${i}`, `v${i}`, i * 10_000);
    let steps = 0;
    while (h.undo() !== null) steps++;
    expect(steps).toBe(HISTORY_LIMIT);
  });
});

describe("finding in the form", () => {
  const form = (): BookingFormTemplate => {
    const t = defaultBookingFormTemplate();
    const web = newServiceType("Web banners");
    const q = newBookingBlock("single") as BookingChoiceBlock;
    q.label = "Which **platform**?";
    q.options = [{ name: "Thiết kế", color: "blue" }, { name: "Facebook", color: "blue" }];
    const follow = newBookingBlock("short") as Extract<BookingBlock, { kind: "short" | "long" }>;
    follow.label = "Which page handle";
    q.followUps = { Facebook: [follow] };
    web.blocks = [q];
    t.services = [...t.services, web];
    return t;
  };

  it("finds questions by their words, choices and follow-ups, under the service they are in", () => {
    const t = form();
    const web = t.services.at(-1)!;
    const question = web.blocks[0]!;
    const byTitle = findInForm(t, "platform");
    expect(byTitle).toHaveLength(1);
    expect(byTitle[0]).toMatchObject({ step: "brief", serviceId: web.id, where: "Web banners", title: "Which platform?", match: null, target: `[data-testid="editor-block-${question.id}"]` });
    // A choice, accents ignored.
    expect(findInForm(t, "thiet ke")[0]).toMatchObject({ title: "Which platform?", match: "Thiết kế" });
    // A follow-up points at the question it follows.
    expect(findInForm(t, "page handle")[0]).toMatchObject({ title: "Which page handle", target: `[data-testid="editor-block-${question.id}"]` });
  });

  it("finds services by name and step one's questions, and nothing for nothing", () => {
    const t = form();
    expect(findInForm(t, "web BANNERS")[0]).toMatchObject({ step: "basics", where: "Service", title: "Web banners" });
    const field = t.basics.fields[0]!;
    expect(findInForm(t, field.label.replace(/[*_#]/g, "").slice(0, 6))).toEqual(expect.arrayContaining([expect.objectContaining({ step: "basics", where: "Overview" })]));
    expect(findInForm(t, "   ")).toEqual([]);
    expect(findInForm(t, "zzzz nothing")).toEqual([]);
  });

  it("finds the wording of the locked parts too: the header, the buttons, the auto-reply, work types", () => {
    const t = form();
    t.header = { title: "Marketing requests", subtitle: null };
    t.review.autoReply = "We reply within two days.";
    t.services.at(-1)!.subServices = [{ name: "Motion", color: "blue" }];
    expect(findInForm(t, "marketing req")[0]).toMatchObject({ step: "basics", where: "Overview · Form header", target: '[data-testid="editor-header-title"]' });
    expect(findInForm(t, "two days")[0]).toMatchObject({ step: "review", where: "Confirm · Auto-reply" });
    expect(findInForm(t, t.review.submitLabel)[0]).toMatchObject({ step: "review", where: "Confirm · Submit button" });
    expect(findInForm(t, "motion")[0]).toMatchObject({ step: "basics", serviceId: t.services.at(-1)!.id, where: "Web banners · Work types" });
    expect(findInForm(t, t.assets.title)[0]).toMatchObject({ step: "assets" });
  });
});
