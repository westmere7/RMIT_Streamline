import { beforeEach, describe, expect, it } from "vitest";
import { fixtureBookingFormTemplate } from "./helpers/booking-fixture";
import { createLocalRepositories } from "@/data/local";
import { SEED_WORKSPACE_ID } from "@/data/seed/seed-data";
import type { BookingBlock, BookingFormTemplate, BookingRequest } from "@/domain";
import { basicsEntryId, basicsLayout, bookingQuestionNumbers, overviewQuestionCount, templateQuestionCount } from "@/domain";
import { richTextToPlain } from "@/lib/rich-text";
import { createServices } from "@/services";
import { bookingFormTemplateSchema, composeBrief, normaliseBookingTemplate, validateBookingStep } from "@/services/booking";

/**
 * Step one with blocks of its own (v0.204.0): its questions sit among the task
 * name, Needed by with urgency, and the service, in an order the editor sets;
 * they are answered, checked and written into the brief like step two's.
 */

const BUDGET: BookingBlock = { id: "b-budget", kind: "short", label: "Budget code", description: null, required: true };
const NOTE: BookingBlock = { id: "b-note", kind: "text", level: "body", text: "Tell us early." };

function withStepOne(): BookingFormTemplate {
  const template = fixtureBookingFormTemplate();
  template.basics.blocks = [BUDGET, NOTE];
  template.basics.order = ["@service", "b-budget", "@title", "b-note", "@timing"];
  return template;
}

const DESIGN_ANSWERS: BookingRequest["answers"] = {
  "design-what": { kind: "text", text: "Six A1 posters." },
  "design-specs": { kind: "text", text: "A1 portrait." },
  "design-copy": { kind: "choice", values: ["Yes, final and approved"] },
};

const request = (answers: BookingRequest["answers"]): BookingRequest => ({
  requesterName: "Priya Nair",
  requesterEmail: "priya@rmit.edu.au",
  department: "Comm.",
  title: "Open Day posters",
  brief: "",
  assetTypes: [],
  assets: [],
  serviceTypeId: "svc-design",
  subServices: ["Print"],
  teamId: null,
  dueDate: "2026-12-20",
  priority: "High",
  referenceUrl: null,
  answers,
});

describe("step one's layout", () => {
  it("keeps the order it is given, and mends one with parts or blocks missing", () => {
    expect(basicsLayout(withStepOne().basics).map(basicsEntryId)).toEqual(["@service", "b-budget", "@title", "b-note", "@timing"]);
    // No order: the fixed parts as they always stood, blocks just before the service.
    expect(basicsLayout({ blocks: [BUDGET] }).map(basicsEntryId)).toEqual(["@title", "@timing", "b-budget", "@service"]);
    expect(basicsLayout({}).map(basicsEntryId)).toEqual(["@title", "@timing", "@service"]);
    // Gone ids are skipped, repeats kept once, missing parts put back.
    expect(basicsLayout({ blocks: [BUDGET], order: ["@service", "gone", "@service", "@timing"] }).map(basicsEntryId)).toEqual(["@title", "b-budget", "@service", "@timing"]);
  });

  it("stores a form as it was when step one has nothing of its own, and counts step one's questions", () => {
    const plain = fixtureBookingFormTemplate();
    plain.basics.blocks = [];
    plain.basics.order = ["@title", "@timing", "@service"];
    expect(normaliseBookingTemplate(plain)).toEqual(normaliseBookingTemplate(fixtureBookingFormTemplate()));
    expect(templateQuestionCount(withStepOne())).toBe(templateQuestionCount(fixtureBookingFormTemplate()) + 1);
  });

  it("refuses a step one block whose id a service uses too", () => {
    const template = withStepOne();
    template.basics.blocks = [{ ...BUDGET, id: "design-what" }];
    const parsed = bookingFormTemplateSchema.safeParse(template);
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.message).toMatch(/shares the block id/);
  });
});

describe("the form's numbers (v0.206.0)", () => {
  it("numbers every part that asks for something, in the form's order, and carries on through Details and Assets", () => {
    const template = withStepOne();
    const design = template.services.find((s) => s.id === "svc-design")!;
    const numbers = bookingQuestionNumbers(template, design);
    expect(["@who", "@service", "b-budget", "@title", "@timing"].map((id) => numbers.get(id))).toEqual(["1", "2", "3", "4", "5"]);
    // A note asks nothing: no number.
    expect(numbers.has("b-note")).toBe(false);
    expect(numbers.get("design-what")).toBe("6");
    // Assets after Details' last question.
    const lastDetails = Math.max(...design.blocks.flatMap((b) => (numbers.get(b.id) ? [Number.parseInt(numbers.get(b.id)!, 10)] : [])));
    expect(numbers.get("@assets-list")).toBe(String(lastDetails + 1));
    // Needed by with urgency is not counted when neither is asked.
    const quiet = withStepOne();
    quiet.basics.fields = quiet.basics.fields.filter((f) => f.key !== "dueDate" && f.key !== "priority");
    const fewer = bookingQuestionNumbers(quiet, null);
    expect(fewer.has("@timing")).toBe(false);
    expect(overviewQuestionCount(quiet)).toBe(4);
  });
});

describe("answering step one's own questions", () => {
  it("asks for them on Overview and writes them into the brief in the form's order and numbering", () => {
    const template = withStepOne();
    expect(validateBookingStep("basics", request(DESIGN_ANSWERS), template)["b-budget"]).toBe("Budget code is required");
    const answered = request({ ...DESIGN_ANSWERS, "b-budget": { kind: "text", text: "MKT-204" } });
    expect(validateBookingStep("basics", answered, template)).toEqual({});
    const brief = richTextToPlain(composeBrief(answered, template));
    expect(brief).toContain("Budget code");
    expect(brief).toContain("MKT-204");
    // In the form's order and numbering: Who is asking 1, the service 2, Budget code 3, the task
    // name 4, Needed by 5; Details carries on from 6.
    expect(brief).toContain("3. Budget code");
    expect(brief).toContain("6. What are you asking for?");
    expect(brief.indexOf("MKT-204")).toBeLessThan(brief.indexOf("6. What are you asking for?"));
    // A note to whoever fills the form in is not part of the brief.
    expect(brief).not.toContain("Tell us early.");
  });

  let services: ReturnType<typeof createServices>;
  beforeEach(async () => {
    services = createServices(createLocalRepositories({ databaseName: `step-one-${Date.now()}-${Math.random()}` }));
    await services.booking.publishForm(SEED_WORKSPACE_ID, withStepOne());
  });

  it("books with the answer kept and the brief carrying it, and refuses a booking without it", async () => {
    const key = (await services.repos.workspaces.getById(SEED_WORKSPACE_ID))!.bookingKey!;
    await expect(services.booking.submit({ workspaceSlug: "rmit", key, request: request(DESIGN_ANSWERS) })).rejects.toThrow(/Budget code is required/);
    const receipt = await services.booking.submit({ workspaceSlug: "rmit", key, request: request({ ...DESIGN_ANSWERS, "b-budget": { kind: "text", text: "MKT-204" } }) });
    const item = (await services.repos.items.getById(receipt.itemId))!;
    const columns = await services.repos.boards.listColumns(item.boardId);
    const brief = columns.find((c) => c.type === "RICH_TEXT") ?? columns.find((c) => c.name.toLowerCase() === "brief");
    const value = brief ? (await services.repos.items.listValuesByItem(item.id)).find((v) => v.columnId === brief.id)?.value : undefined;
    const stored = (value && "text" in value ? value.text : null) ?? item.description ?? "";
    expect(richTextToPlain(stored)).toContain("MKT-204");
  });
});
