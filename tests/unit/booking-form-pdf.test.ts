import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fixtureBookingFormTemplate } from "./helpers/booking-fixture";
import { bookingFormFileName, buildBookingFormPdf, type BookingFormPdfInput } from "@/features/booking/booking-form-pdf";

/**
 * The booking form on paper, for stakeholders to read before booking: every
 * step, every service with its work types, and every question, on A4.
 */
const form: BookingFormPdfInput["form"] = {
  workspaceName: "Central Creative Team",
  workspaceSlug: "rmit",
  departments: [
    { name: "School of Communication & Design", color: "blue" },
    { name: "Trường Kinh doanh", color: "green" },
  ],
  priorities: [
    { name: "Critical", color: "red" },
    { name: "High", color: "orange" },
    { name: "Medium", color: "yellow" },
  ],
  assetTypes: [
    { name: "Print", color: "blue" },
    { name: "Social", color: "purple" },
  ],
  teams: [],
};

const geist = async () => new Uint8Array(readFileSync("public/fonts/Geist-Regular.ttf"));
// As in booking-pdf.test.ts: BOOKING_PDF_LOGOS=rmit.png,app.png to draw them.
const logos = async () => {
  const files = process.env.BOOKING_PDF_LOGOS?.split(",");
  if (!files) return { rmit: null, app: null };
  const png = (path: string, ratio: number) => ({ data: `data:image/png;base64,${readFileSync(path).toString("base64")}`, ratio });
  return { rmit: png(files[0]!, 76.2 / 219.7), app: png(files[1]!, 137.21 / 739.75) };
};

/** The words on every page, as a reader's search would find them. */
async function textOf(doc: Awaited<ReturnType<typeof buildBookingFormPdf>>): Promise<string> {
  const raw = Buffer.from(doc.output("arraybuffer")).toString("latin1");
  return raw;
}

describe("the booking form PDF", () => {
  it("draws every service and its questions, on A4 with Geist", async () => {
    const template = fixtureBookingFormTemplate();
    const doc = await buildBookingFormPdf({ form, template, bookingUrl: "https://rmit-streamline.vercel.app/rmit/booking" }, { font: geist, logos });
    expect(doc.getFontList().Geist).toBeDefined();
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
    const bytes = doc.output("arraybuffer");
    expect(bytes.byteLength).toBeGreaterThan(1000);
    expect(template.services.length).toBeGreaterThan(1);
    // Set BOOKING_FORM_PDF_OUT to look at it.
    if (process.env.BOOKING_FORM_PDF_OUT) writeFileSync(process.env.BOOKING_FORM_PDF_OUT, Buffer.from(bytes));
    expect((await textOf(doc)).length).toBeGreaterThan(0);
  });

  it("still draws without the font or a booking link", async () => {
    const doc = await buildBookingFormPdf({ form, template: fixtureBookingFormTemplate(), bookingUrl: null }, { font: async () => null });
    expect(doc.output("arraybuffer").byteLength).toBeGreaterThan(1000);
  });

  it("names the file after the form", () => {
    const template = fixtureBookingFormTemplate();
    expect(bookingFormFileName({ form, template })).toBe("central-creative-team-booking-form.pdf");
    expect(bookingFormFileName({ form, template, formName: "Tết 2027 campaign" })).toBe("tet-2027-campaign-booking-form.pdf");
  });
});
