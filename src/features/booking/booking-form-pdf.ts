import type { jsPDF as JsPdf } from "jspdf";
import type { BookingBlock, BookingForm, BookingFormTemplate, BookingServiceType } from "@/domain";
import { BASICS_SLOT_KEYS, basicsLayout, bookingHeaderOf, bookingQuestionNumbers, BOOKING_STANDARD_KEY_LABELS, isQuestionBlock, isRequesterKey, overviewQuestionCount, textBlockBody } from "@/domain";
import { loadPng } from "@/features/dashboard/export-pdf";
import { plainLabel } from "@/lib/rich-text";
import { fetchFont, INK, MARGIN, MUTED, NAVY, PAGE_H, PAGE_W, PdfWriter, RED, registerFont, RULE, slugOf, type PdfImage, type Run } from "./pdf-writer";

/** An empty space block's room on the page, in millimetres. */
const SPACE_MM = { small: 2, medium: 5, large: 10 } as const;

/**
 * The whole booking form on paper, for a stakeholder to read before booking:
 * every step, every service with its work types, and every question each
 * service asks (with the questions a choice opens), on A4.
 *
 * The first page and the last are headed with the RMIT logo and the app's;
 * the pages between carry a slim running header. Text throughout, so it can be
 * searched and copied, in Geist so Vietnamese comes out right.
 */

export interface BookingFormPdfInput {
  form: Pick<BookingForm, "workspaceName" | "workspaceSlug" | "departments" | "priorities" | "assetTypes" | "teams">;
  template: BookingFormTemplate;
  /** Where the form is booked through, for the link on the first and last page. */
  bookingUrl: string | null;
  /** The form's name, when it has one (a saved form). */
  formName?: string | null;
}

export interface BookingFormPdfAssets {
  font: () => Promise<Uint8Array | null>;
  logos?: () => Promise<{ rmit: PdfImage | null; app: PdfImage | null }>;
}

/** Room kept at the top of every page for its header. */
const BAND = 16;

export async function downloadBookingFormPdf(input: BookingFormPdfInput): Promise<void> {
  const doc = await buildBookingFormPdf(input, {
    font: fetchFont,
    logos: async () => {
      const [rmit, app] = await Promise.all([loadPng("/brand/rmit-logo.svg", 700), loadPng("/logo-light.svg", 900)]);
      return { rmit, app };
    },
  });
  doc.save(bookingFormFileName(input));
}

export async function buildBookingFormPdf(input: BookingFormPdfInput, assets: BookingFormPdfAssets): Promise<JsPdf> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  const [bytes, logos] = await Promise.all([assets.font().catch(() => null), assets.logos ? assets.logos().catch(() => null) : null]);
  const unicode = registerFont(doc, bytes);
  new BookingFormPdf(doc, unicode, logos?.rmit ?? null, logos?.app ?? null).draw(input);
  return doc;
}

/** central-creative-team-booking-form.pdf */
export function bookingFormFileName(input: Pick<BookingFormPdfInput, "form" | "template" | "formName">): string {
  const title = input.formName?.trim() || bookingHeaderOf(input.template, input.form.workspaceName).title;
  return `${slugOf(title) || "booking"}-booking-form.pdf`;
}

const plain = (text: string | null | undefined) => plainLabel(text ?? "").trim();

class BookingFormPdf extends PdfWriter {
  constructor(
    doc: JsPdf,
    unicode: boolean,
    private readonly rmitLogo: PdfImage | null,
    private readonly appLogo: PdfImage | null,
  ) {
    super(doc, unicode);
    this.top = MARGIN + BAND - 6;
  }

  draw({ form, template, bookingUrl, formName }: BookingFormPdfInput) {
    const header = bookingHeaderOf(template, form.workspaceName);

    // ---- first page: the brand, what this is, and where to book ----------------
    this.y = this.logos(MARGIN - 4) + 6;
    this.text(form.workspaceName, MARGIN, this.y + 3, 9, MUTED);
    this.text("Booking form", PAGE_W - MARGIN, this.y + 3, 9, MUTED, { align: "right" });
    this.y += 10;
    this.paragraph([{ text: header.title, bold: true }], { size: 20, colour: NAVY, lineGap: 1.2 });
    this.paragraph([{ text: formName?.trim() ? `${header.subtitle} · ${formName.trim()}` : header.subtitle }], { size: 11, colour: MUTED });
    this.y += 3;
    this.paragraph([{ text: "Everything the form asks, step by step and service by service, so you can have your answers ready before you book." }], { size: 10 });
    if (bookingUrl) {
      this.y += 1;
      this.paragraph([{ text: "Book at " }, { text: bookingUrl, href: bookingUrl }], { size: 10 });
    }
    this.y += 2;
    this.rule();

    // ---- 1. About you and your request -------------------------------------------
    const basics = template.basics;
    this.step(1, plain(basics.title) || "About you and your request", plain(basics.hint));
    // Who is asking first, then the rest in the form's own order, its own questions among them.
    const fieldsOf = (keys: readonly string[]) => basics.fields.filter((f) => keys.includes(f.key));
    const askField = (field: (typeof basics.fields)[number], number: string | null = null) => {
      const label = plain(field.label) || BOOKING_STANDARD_KEY_LABELS[field.key];
      const answer =
        field.key === "department"
          ? form.departments.length
            ? `Choose one: ${form.departments.map((d) => d.name).join(", ")}`
            : "Your school or department"
          : field.key === "priority"
            ? form.priorities.length
              ? `Choose one: ${form.priorities.map((p) => p.name).join(", ")}`
              : "How urgent it is"
            : field.key === "dueDate"
              ? "A date"
              : field.key === "requesterEmail"
                ? "An email address"
                : "A short answer";
      this.question(number ? `${number}.` : null, label, field.required, plain(field.description), answer, 0);
    };
    // The form's numbers: one to each part, on its first question; Details carries on after Overview.
    const numbers = bookingQuestionNumbers(template, null);
    const numberOf = (id: string) => numbers.get(id) ?? null;
    basics.fields.filter((f) => isRequesterKey(f.key)).forEach((f, i) => askField(f, i === 0 ? numberOf("@who") : null));
    for (const entry of basicsLayout(basics)) {
      if (entry.kind === "block") this.block(entry.block, Number(numberOf(entry.block.id) ?? 1) - 1, 0, isQuestionBlock(entry.block));
      else if (entry.slot !== "@service") fieldsOf(BASICS_SLOT_KEYS[entry.slot]).forEach((f, i) => askField(f, i === 0 ? numberOf(entry.slot) : null));
      else {
        this.question(numberOf("@service") ? `${numberOf("@service")}.` : null, plain(basics.serviceLabel) || "What kind of work is this?", true, plain(basics.serviceHint), "Choose one of the services below", 0);
        for (const service of template.services) this.listItem("circle", [{ text: service.name, bold: true }, ...(plain(service.description) ? [{ text: ` — ${plain(service.description)}` }] : [])], 6);
      }
    }

    // ---- 2. The brief, service by service -----------------------------------------
    this.step(2, "The brief, by service", "The questions depend on the service chosen in step 1.");
    template.services.forEach((service, i) => this.service(service, i, form, overviewQuestionCount(template)));

    // ---- 3. Assets ---------------------------------------------------------------
    let number = 3;
    if (template.assets.enabled) {
      const a = template.assets;
      this.step(number++, plain(a.title) || "Assets", plain(a.hint));
      this.question(null, "The deliverables", false, null, "A list: each one's name, how many, and its specs", 0);
      if (a.askAssetTypes) this.question(null, plain(a.assetTypesLabel) || "Asset types", false, null, form.assetTypes.length ? `Choose any: ${form.assetTypes.map((t) => t.name).join(", ")}` : "Choose any", 0);
      if (a.askLink) this.question(null, plain(a.linkLabel) || "A link", false, plain(a.linkHint), "A link", 0);
    }

    // ---- 4. Confirm ----------------------------------------------------------------
    const review = template.review;
    this.step(number, plain(review.title) || "Confirm", plain(review.hint));
    const note = plain(review.submitNote);
    this.paragraph([{ text: note || "Check your answers and book. You get a ticket straight away." }], { size: 10 });

    // ---- the close: where to book --------------------------------------------------
    if (bookingUrl) {
      this.y += 6;
      this.ensure(24);
      // At the top of a page the header's own line is enough.
      if (this.y > this.top + 0.5) this.rule();
      this.paragraph([{ text: "Ready to book?", bold: true }], { size: 13, colour: NAVY });
      this.paragraph([{ text: "Open " }, { text: bookingUrl, href: bookingUrl }, { text: " and follow the steps. You get a ticket straight away, and can follow the work as it moves." }], { size: 10 });
    }

    this.frame(form.workspaceName, header.title);
  }

  // ---- parts ---------------------------------------------------------------------

  /** A step's heading: its number in a red disc, its title, and the line under it. */
  private step(n: number, title: string, hint: string) {
    this.y += 7;
    this.ensure(18);
    const cy = this.y + 3.2;
    this.doc.setFillColor(RED);
    this.doc.circle(MARGIN + 3.2, cy, 3.2, "F");
    this.text(String(n), MARGIN + 3.2 - (this.unicode ? 0.9 : 0.8), cy + 1.4, 9, "#ffffff", { bold: true });
    this.text(title, MARGIN + 9, cy + 1.7, 13, NAVY, { bold: true });
    this.y += 9;
    if (hint) this.paragraph([{ text: hint }], { size: 9.5, colour: MUTED });
    this.y += 1.5;
  }

  private service(service: BookingServiceType, index: number, form: BookingFormPdfInput["form"], numberFrom = 0) {
    this.y += 5;
    this.ensure(22);
    // A coloured bar down the service's title, in RMIT red.
    const top = this.y;
    this.paragraph([{ text: `${String.fromCharCode(65 + (index % 26))}. ${service.name}`, bold: true }], { x: MARGIN + 4, size: 12, colour: INK });
    this.doc.setFillColor(RED);
    this.doc.rect(MARGIN, top + 0.5, 1.2, this.y - top - 0.5, "F");
    if (plain(service.description)) this.paragraph([{ text: plain(service.description) }], { x: MARGIN + 4, size: 9.5, colour: MUTED });
    const team = service.teamId ? form.teams.find((t) => t.id === service.teamId)?.name : null;
    if (team) this.paragraph([{ text: "Handled by " }, { text: team, bold: true }], { x: MARGIN + 4, size: 9.5, colour: MUTED });
    this.y += 2;

    if (service.subServices.length) {
      this.question(null, plain(service.subServiceLabel) || "Work types", false, plain(service.subServiceHint), `Choose any: ${service.subServices.map((s) => s.name).join(", ")}`, 4);
    }
    if (plain(service.briefTitle) || plain(service.briefHint)) {
      this.y += 1;
      // The heading stays with its line and the first question under it.
      this.ensure(24);
      if (plain(service.briefTitle)) this.paragraph([{ text: plain(service.briefTitle), bold: true }], { x: MARGIN + 4, size: 10.5, colour: NAVY });
      if (plain(service.briefHint)) this.paragraph([{ text: plain(service.briefHint) }], { x: MARGIN + 4, size: 9.5, colour: MUTED });
      this.y += 1;
    }
    let n = numberFrom;
    for (const block of service.blocks) n = this.block(block, n, 4);
    if (!service.blocks.length && !service.subServices.length) this.paragraph([{ text: "No further questions." }], { x: MARGIN + 4, size: 9.5, colour: MUTED });
  }

  /** One block of a brief; questions are numbered, returning the next number. */
  private block(block: BookingBlock, n: number, indent: number, numbered = true): number {
    switch (block.kind) {
      case "space":
        this.y += SPACE_MM[block.size] ?? SPACE_MM.medium;
        return n;
      case "separator":
        this.y += 1;
        this.doc.setDrawColor(RULE);
        this.doc.setLineWidth(0.25);
        this.doc.line(MARGIN + indent, this.y, PAGE_W - MARGIN, this.y);
        this.y += 3;
        return n;
      case "text": {
        // Line by line: a heading bold, the rest as the note it is.
        const lines = textBlockBody(block).split("\n").map((line) => line.trim()).filter(Boolean);
        if (!lines.length) return n;
        for (const line of lines) {
          const heading = /^(#{1,2})\s+(.*)$/.exec(line);
          const text = plain(heading ? heading[2] : line.replace(/^[-*]\s+|^\d+\.\s+/, "• "));
          if (!text) continue;
          this.y += heading ? 2 : 0.5;
          this.paragraph([{ text, bold: !!heading }], { x: MARGIN + indent, size: heading ? (heading[1]!.length === 1 ? 11.5 : 10.5) : 9.5, colour: heading ? NAVY : MUTED });
        }
        this.y += 1;
        return n;
      }
      default: {
        const next = numbered ? n + 1 : n;
        const label = plain(block.label);
        const description = plain(block.description);
        const answer =
          block.kind === "short"
            ? "A short answer"
            : block.kind === "long"
              ? "A longer answer"
              : block.kind === "link"
                ? "A link"
                : block.kind === "date"
                  ? `${block.range ? "A date range" : "A date"}${block.time ? ", with times" : ""}`
                : block.kind === "ack"
                  ? "Tick to confirm"
                  : block.kind === "single"
                    ? "Choose one"
                    : block.allowOwn
                      ? "Choose any, or add your own"
                      : "Choose any";
        this.question(numbered ? `${next}.` : null, label, block.kind === "ack" ? true : block.required, description, answer, indent);
        if (block.kind === "single" || block.kind === "multi") {
          for (const option of block.options) {
            this.listItem(block.kind === "single" ? "circle" : "box", [{ text: option.name }], indent + 6, 9.5);
            // The questions this choice opens, under it.
            const followUps = block.kind === "single" ? (block.followUps?.[option.name] ?? []) : [];
            if (followUps.length) {
              this.paragraph([{ text: `If “${option.name}”:`, bold: true }], { x: MARGIN + indent + 12, size: 9, colour: MUTED });
              for (const follow of followUps) this.block(follow, 0, indent + 12, false);
            }
          }
        }
        return next;
      }
    }
  }

  /** A question: its number, label (with a red * when required), the line under it, and what kind of answer it takes. */
  private question(marker: string | null, label: string, required: boolean, description: string | null, answer: string, indent: number) {
    this.y += 1.5;
    // The label, the line under it and the kind of answer stay on one page.
    this.ensure(description ? 17 : 12);
    const x = MARGIN + indent;
    const runs: Run[] = [{ text: label || "Untitled question", bold: true }];
    if (required) runs.push({ text: " *" });
    if (marker) this.text(marker, x, this.y + 10 * 0.3528 * 0.95, 10, MUTED);
    const inner = marker ? 6 : 0;
    const start = this.y;
    this.paragraph(runs, { x: x + inner, width: PAGE_W - MARGIN - x - inner, size: 10 });
    // The star in red: drawn over the plain one, at the end of the last line.
    if (required) this.redStar(runs, x + inner, start);
    if (description) this.paragraph([{ text: description }], { x: x + inner, width: PAGE_W - MARGIN - x - inner, size: 9, colour: MUTED });
    this.paragraph([{ text: answer }], { x: x + inner, width: PAGE_W - MARGIN - x - inner, size: 9, colour: "#9497a3" });
  }

  /** Colours the trailing " *" of a one-line label red. Longer labels keep it in ink. */
  private redStar(runs: Run[], x: number, top: number) {
    this.setFont(10);
    const label = this.safe(runs[0]!.text);
    const width = this.doc.getTextWidth(label);
    if (x + width + 4 > PAGE_W - MARGIN) return;
    if (this.y - top > 10 * 0.3528 * 1.45 + 0.1) return;
    const baseline = top + 10 * 0.3528 * 0.95;
    this.doc.setFillColor("#ffffff");
    this.doc.rect(x + width + this.doc.getTextWidth(" ") - 0.1, baseline - 3, 2.6, 3.6, "F");
    this.put("*", x + width + this.doc.getTextWidth(" "), baseline, 10, RED, false);
  }

  /** The logos, side by side from `top`; the bottom of the taller one. */
  private logos(top: number, scale = 1): number {
    let bottom = top;
    const rw = 30 * scale;
    if (this.rmitLogo) {
      const h = rw * this.rmitLogo.ratio;
      this.doc.addImage(this.rmitLogo.data, "PNG", MARGIN, top, rw, h);
      bottom = Math.max(bottom, top + h);
    }
    if (this.appLogo) {
      const w = 28 * scale;
      const h = w * this.appLogo.ratio;
      const at = this.rmitLogo ? top + (rw * this.rmitLogo.ratio - h) / 2 : top;
      this.doc.addImage(this.appLogo.data, "PNG", PAGE_W - MARGIN - w, at, w, h);
      bottom = Math.max(bottom, at + h);
    }
    return bottom;
  }

  /** Headers and footers once every page is drawn: logos atop the last page, a running header between, page numbers below. */
  private frame(workspaceName: string, title: string) {
    const pages = this.doc.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
      this.doc.setPage(page);
      if (page > 1 && page === pages) {
        const bottom = this.logos(MARGIN - 6, 0.7);
        this.doc.setDrawColor(RULE);
        this.doc.setLineWidth(0.3);
        this.doc.line(MARGIN, Math.max(bottom + 2, MARGIN + 3), PAGE_W - MARGIN, Math.max(bottom + 2, MARGIN + 3));
      } else if (page > 1) {
        this.text(`${title} · Booking form`, MARGIN, MARGIN - 1, 8, MUTED);
        this.doc.setDrawColor(RULE);
        this.doc.setLineWidth(0.3);
        this.doc.line(MARGIN, MARGIN + 1.5, PAGE_W - MARGIN, MARGIN + 1.5);
      }
      this.doc.setDrawColor(RULE);
      this.doc.setLineWidth(0.3);
      this.doc.line(MARGIN, PAGE_H - 14, PAGE_W - MARGIN, PAGE_H - 14);
      this.text(`${workspaceName} · Booking form`, MARGIN, PAGE_H - 9.5, 8, MUTED);
      this.text(`Page ${page} of ${pages}`, PAGE_W - MARGIN, PAGE_H - 9.5, 8, MUTED, { align: "right" });
    }
  }
}
