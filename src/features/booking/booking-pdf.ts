import type { jsPDF as JsPdf } from "jspdf";
import type { BookingFormTemplate, BookingReceipt, BookingRequest } from "@/domain";
import { formatAssetLine, serviceById } from "@/domain";
import { loadPng } from "@/features/dashboard/export-pdf";
import { parseRichText, plainLabel, type BlockNode, type InlineNode } from "@/lib/rich-text";
import { composeBrief } from "@/services/booking";
import { CONTENT_W, fetchFont, INK, MARGIN, MUTED, NAVY, PAGE_H, PAGE_W, PdfWriter, RED, registerFont, RULE, slugOf, type PdfImage, type Run } from "./pdf-writer";

export type { PdfImage } from "./pdf-writer";

/**
 * A booking as a PDF, for the person who made it: the ticket, what was asked
 * for, the brief as the team will read it, and the deliverables, on A4 pages.
 *
 * Drawn as text, not a picture of the screen, so it can be searched and
 * copied. The PDF format's own fonts cannot write Vietnamese, and a booking
 * is full of people's names and their own words, so the text is set in Geist
 * (public/fonts, SIL Open Font License), which can; it has no bold, so bold is
 * drawn by outlining the letters. If the font cannot be loaded, the built-in
 * font is used and letters it lacks lose their accents rather than vanish.
 *
 * The page is headed by the RMIT logo (public/brand/rmit-logo.svg) and the
 * app's (public/logo-light.svg), drawn into PNGs in the browser; either is
 * simply left out when it cannot be loaded.
 */

/** What the document needs from outside: the font's bytes and the two logos. Either may come back empty. */
export interface BookingPdfAssets {
  font: () => Promise<Uint8Array | null>;
  logos?: () => Promise<{ rmit: PdfImage | null; app: PdfImage | null }>;
}

export interface BookingPdfInput {
  receipt: BookingReceipt;
  request: BookingRequest;
  template: BookingFormTemplate;
  workspaceName: string;
}

export async function downloadBookingPdf(input: BookingPdfInput): Promise<void> {
  const doc = await buildBookingPdf(input, {
    font: fetchFont,
    logos: async () => {
      const [rmit, app] = await Promise.all([loadPng("/brand/rmit-logo.svg", 700), loadPng("/logo-light.svg", 900)]);
      return { rmit, app };
    },
  });
  doc.save(fileName(input.receipt));
}

/** The document, drawn. A font that cannot be had falls back to the built-in one; a missing logo is left out. */
export async function buildBookingPdf(input: BookingPdfInput, assets: BookingPdfAssets): Promise<JsPdf> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  const [bytes, logos] = await Promise.all([assets.font().catch(() => null), assets.logos ? assets.logos().catch(() => null) : null]);
  const unicode = registerFont(doc, bytes);
  new BookingPdf(doc, unicode, logos?.rmit ?? null, logos?.app ?? null).draw(input);
  return doc;
}

/** CP_014-open-day-posters.pdf */
export function fileName(receipt: Pick<BookingReceipt, "ticket" | "itemName">): string {
  const slug = slugOf(receipt.itemName);
  return `${receipt.ticket || "booking"}${slug ? `-${slug}` : ""}.pdf`;
}

function runsOf(nodes: InlineNode[], bold = false): Run[] {
  const runs: Run[] = [];
  for (const node of nodes) {
    switch (node.type) {
      case "text":
        runs.push({ text: node.text, bold });
        break;
      case "bold":
        runs.push(...runsOf(node.children, true));
        break;
      case "italic":
      case "underline":
      case "color":
        runs.push(...runsOf(node.children, bold));
        break;
      case "link":
        runs.push({ text: node.label || node.href, href: node.href, bold });
        break;
      case "mention":
        runs.push({ text: `@${node.name}`, bold: true });
        break;
      case "tag":
        runs.push({ text: `#${node.kind}`, bold });
        break;
    }
  }
  return runs;
}

class BookingPdf extends PdfWriter {
  constructor(
    doc: JsPdf,
    unicode: boolean,
    private readonly rmitLogo: PdfImage | null = null,
    private readonly appLogo: PdfImage | null = null,
  ) {
    super(doc, unicode);
  }

  draw({ receipt, request, template, workspaceName }: BookingPdfInput) {
    const service = serviceById(template, request.serviceTypeId);

    // Header: the RMIT logo and the app's, whose form it was, the ticket to quote, and the task.
    const logoTop = this.y - 4;
    let logoBottom = this.y;
    if (this.rmitLogo) {
      const w = 30;
      const h = w * this.rmitLogo.ratio;
      this.doc.addImage(this.rmitLogo.data, "PNG", MARGIN, logoTop, w, h);
      logoBottom = Math.max(logoBottom, logoTop + h);
    }
    if (this.appLogo) {
      const w = 28;
      const h = w * this.appLogo.ratio;
      // Level with the middle of the RMIT logo, or the top line when there is none.
      const top = this.rmitLogo ? logoTop + (30 * this.rmitLogo.ratio - h) / 2 : logoTop;
      this.doc.addImage(this.appLogo.data, "PNG", PAGE_W - MARGIN - w, top, w, h);
      logoBottom = Math.max(logoBottom, top + h);
    }
    if (this.rmitLogo || this.appLogo) this.y = logoBottom + 5;
    this.text(workspaceName, MARGIN, this.y + 3, 9, MUTED);
    this.text("Booking", PAGE_W - MARGIN, this.y + 3, 9, MUTED, { align: "right" });
    this.y += 12;
    this.text(receipt.ticket, MARGIN, this.y, 22, RED, { bold: true });
    this.y += 8;
    this.paragraph([{ text: request.title || receipt.itemName, bold: true }], { size: 15, colour: NAVY, lineGap: 1.3 });
    this.y += 3;
    this.rule();

    // The facts, as the recap step listed them.
    const facts: Array<[string, Run[]]> = [];
    const plain = (text: string): Run[] => [{ text }];
    facts.push(["From", plain(request.requesterName || "—")]);
    if (request.requesterEmail) facts.push(["Email", plain(request.requesterEmail)]);
    if (request.department?.trim()) facts.push(["Department", plain(request.department.trim())]);
    if (service) facts.push(["Service", plain(service.name)]);
    if (request.subServices.length) facts.push([plainLabel(service?.subServiceLabel ?? "") || "Work types", plain(request.subServices.join(", "))]);
    if (request.priority) facts.push(["Urgency", plain(request.priority)]);
    if (request.dueDate) facts.push(["Needed by", plain(formatDay(request.dueDate))]);
    facts.push(["Going to", plain(receipt.teamName ? `${receipt.teamName} (${receipt.boardName})` : "The allocation queue")]);
    facts.push(["Booked", plain(formatWhen(receipt.submittedAt))]);
    if (request.referenceUrl) facts.push(["Reference", [{ text: request.referenceUrl, href: request.referenceUrl }]]);
    this.y += 2;
    for (const [label, value] of facts) {
      this.ensure(6);
      const top = this.y;
      this.text(label, MARGIN, top + 3.4, 9.5, MUTED);
      this.paragraph(value, { x: MARGIN + 32, width: CONTENT_W - 32, size: 10 });
      this.y = Math.max(this.y, top + 6);
    }

    // The brief, as the team will read it.
    // Without its opening lines: the facts table above has them.
    const blocks = parseRichText(composeBrief(request, template, undefined, { header: false }));
    if (blocks.length) {
      this.section("Brief");
      for (const block of blocks) this.block(block);
    }

    // The deliverables, one line each.
    if (request.assets.length) {
      this.section(request.assets.length === 1 ? "1 asset" : `${request.assets.length} assets`);
      request.assets.forEach((line, i) => this.listItem(`${i + 1}.`, [{ text: formatAssetLine(line) }], 0));
    }

    this.footers(workspaceName, receipt);
  }

  // ---- blocks -------------------------------------------------------------

  private block(block: BlockNode) {
    const indent = "indent" in block ? (block.indent ?? 0) * 5 : 0;
    switch (block.type) {
      case "heading":
        this.y += block.level === 1 ? 3 : 2;
        this.ensure(10);
        this.paragraph(runsOf(block.children, true), { x: MARGIN + indent, width: CONTENT_W - indent, size: block.level === 1 ? 12.5 : 10.5, colour: block.level === 1 ? NAVY : INK });
        this.y += 0.8;
        break;
      case "paragraph":
        this.paragraph(runsOf(block.children), { x: MARGIN + indent, width: CONTENT_W - indent, size: 10 });
        this.y += 1.2;
        break;
      case "list":
        block.items.forEach((item, i) => this.listItem(block.ordered ? `${i + 1}.` : "•", runsOf(item), indent));
        this.y += 1;
        break;
      case "checklist":
        for (const item of block.items) this.listItem("box", runsOf(item.children), indent);
        this.y += 1;
        break;
      case "rule":
        this.y += 1.5;
        this.rule();
        break;
    }
  }

  private footers(workspaceName: string, receipt: BookingReceipt) {
    const pages = this.doc.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
      this.doc.setPage(page);
      this.doc.setDrawColor(RULE);
      this.doc.setLineWidth(0.3);
      this.doc.line(MARGIN, PAGE_H - 14, PAGE_W - MARGIN, PAGE_H - 14);
      this.text(`${receipt.ticket} · Booked with ${workspaceName}`, MARGIN, PAGE_H - 9.5, 8, MUTED);
      this.text(`Page ${page} of ${pages}`, PAGE_W - MARGIN, PAGE_H - 9.5, 8, MUTED, { align: "right" });
    }
  }
}

/** "Wed 2 Dec 2026" */
function formatDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(new Date(y!, (m ?? 1) - 1, d ?? 1));
}

/** "20 Nov 2026, 2:15 pm", in the reader's own time. */
function formatWhen(iso: string): string {
  return new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}
