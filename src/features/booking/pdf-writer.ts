import type { jsPDF as JsPdf } from "jspdf";
import { pdfSafe } from "@/features/dashboard/export-pdf";

/**
 * What the booking PDFs share: A4 in millimetres, the palette, Geist for text
 * (public/fonts, SIL Open Font License, so Vietnamese names and words come out
 * right), bold drawn by outlining the letters (Geist here has no bold), and a
 * writer that lays runs of text out word by word, onto new pages as needed.
 * The receipt (booking-pdf.ts) and the form overview (booking-form-pdf.ts)
 * are both drawn with it.
 */

/** A PNG as a data URL, and its height over its width. */
export interface PdfImage {
  data: string;
  ratio: number;
}

export const RED = "#e61e2a";
export const NAVY = "#000054";
export const INK = "#262630";
export const MUTED = "#686c7a";
export const RULE = "#dee0e8";

export const PAGE_W = 210;
export const PAGE_H = 297;
export const MARGIN = 18;
export const BOTTOM = PAGE_H - 20;
export const CONTENT_W = PAGE_W - MARGIN * 2;
export const PT = 0.3528; // mm per point

export interface Run {
  text: string;
  bold?: boolean;
  href?: string;
}

export function lineHeight(size: number): number {
  return size * PT * 1.45;
}

export async function fetchFont(): Promise<Uint8Array | null> {
  const response = await fetch("/fonts/Geist-Regular.ttf");
  return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
}

/** Geist into the document; false when it cannot be had, and the built-in font is used. */
export function registerFont(doc: JsPdf, bytes: Uint8Array | null): boolean {
  if (!bytes) return false;
  try {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    doc.addFileToVFS("Geist-Regular.ttf", btoa(binary));
    doc.addFont("Geist-Regular.ttf", "Geist", "normal");
    return true;
  } catch {
    return false;
  }
}

/** A file name from words: lower case, accents off, hyphens between. */
export function slugOf(text: string, max = 60): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max);
}

/** The drawing: a cursor down the page, and text, rules and lists at it. */
export class PdfWriter {
  y = MARGIN;
  /** Where a new page's content starts. */
  protected top = MARGIN;

  constructor(
    protected readonly doc: JsPdf,
    protected readonly unicode: boolean,
  ) {}

  protected listItem(marker: string, runs: Run[], indent: number, size = 10) {
    this.ensure(lineHeight(size));
    const x = MARGIN + indent;
    const baseline = this.y + size * PT * 0.95;
    if (marker === "box") {
      this.doc.setDrawColor(MUTED);
      this.doc.setLineWidth(0.25);
      this.doc.rect(x + 0.6, baseline - 2.6, 2.8, 2.8);
    } else if (marker === "circle") {
      this.doc.setDrawColor(MUTED);
      this.doc.setLineWidth(0.25);
      this.doc.circle(x + 2, baseline - 1.2, 1.4);
    } else {
      this.text(marker, x, baseline, size, MUTED);
    }
    this.paragraph(runs, { x: x + 6, width: CONTENT_W - indent - 6, size });
    this.y += 0.6;
  }

  protected section(title: string, colour = RED) {
    this.y += 5;
    this.ensure(14);
    this.text(title, MARGIN, this.y + 4, 11, colour, { bold: true });
    this.y += 6.5;
  }

  protected rule(colour = RULE) {
    this.doc.setDrawColor(colour);
    this.doc.setLineWidth(0.3);
    this.doc.line(MARGIN, this.y, PAGE_W - MARGIN, this.y);
    this.y += 3;
  }

  /** Runs laid out word by word across `width`, wrapping onto new lines and pages. */
  protected paragraph(runs: Run[], options: { x?: number; width?: number; size?: number; colour?: string; lineGap?: number } = {}) {
    const x0 = options.x ?? MARGIN;
    const width = options.width ?? CONTENT_W;
    const size = options.size ?? 10;
    const colour = options.colour ?? INK;
    const height = lineHeight(size) * (options.lineGap ?? 1);
    this.setFont(size);

    // Words with the spaces after them, each keeping its run's style; a line break in the text ends the line.
    const tokens: Array<Run & { width: number; newline?: boolean }> = [];
    for (const run of runs) {
      const text = this.safe(run.text);
      for (const piece of text.split(/(\n)/)) {
        if (piece === "\n") {
          tokens.push({ text: "", width: 0, newline: true });
          continue;
        }
        for (const word of piece.split(/(?<=\s)/)) if (word) tokens.push({ ...run, text: word, width: this.doc.getTextWidth(word) });
      }
    }

    const lines: Array<typeof tokens> = [[]];
    let used = 0;
    for (const token of tokens) {
      const line = lines[lines.length - 1]!;
      if (token.newline) {
        lines.push([]);
        used = 0;
        continue;
      }
      if (used + token.width > width && line.length && token.text.trim()) {
        lines.push([]);
        used = 0;
      }
      const current = lines[lines.length - 1]!;
      if (!current.length && !token.text.trim()) continue;
      // A single word wider than the line is cut to fit rather than run off the page.
      if (token.width > width) {
        let piece = "";
        for (const ch of token.text) {
          if (this.doc.getTextWidth(piece + ch) > width && piece) {
            current.push({ ...token, text: piece, width: this.doc.getTextWidth(piece) });
            lines.push([]);
            piece = "";
          }
          piece += ch;
        }
        lines[lines.length - 1]!.push({ ...token, text: piece, width: this.doc.getTextWidth(piece) });
        used = this.doc.getTextWidth(piece);
        continue;
      }
      current.push(token);
      used += token.width;
    }

    for (const line of lines) {
      this.ensure(height);
      const baseline = this.y + size * PT * 0.95;
      let x = x0;
      for (const token of line) {
        const tint = token.href ? NAVY : colour;
        this.put(token.text, x, baseline, size, tint, token.bold ?? false);
        if (token.href) {
          const w = this.doc.getTextWidth(token.text.trimEnd());
          this.doc.setDrawColor(tint);
          this.doc.setLineWidth(0.15);
          this.doc.line(x, baseline + 0.6, x + w, baseline + 0.6);
          this.doc.link(x, baseline - size * PT, w, size * PT * 1.2, { url: token.href });
        }
        x += token.width;
      }
      this.y += height;
    }
  }

  protected text(value: string, x: number, y: number, size: number, colour: string, options: { bold?: boolean; align?: "left" | "right" } = {}) {
    this.setFont(size);
    const text = this.safe(value);
    const at = options.align === "right" ? x - this.doc.getTextWidth(text) : x;
    this.put(text, at, y, size, colour, options.bold ?? false);
  }

  /** One piece of text; bold is the letters outlined in their own colour, as the font has no bold. */
  protected put(text: string, x: number, y: number, size: number, colour: string, bold: boolean) {
    this.setFont(size);
    this.doc.setTextColor(colour);
    if (bold) {
      this.doc.setDrawColor(colour);
      this.doc.setLineWidth(size * 0.012);
      this.doc.text(text, x, y, { renderingMode: "fillThenStroke" });
    } else {
      this.doc.text(text, x, y);
    }
  }

  protected setFont(size: number) {
    this.doc.setFont(this.unicode ? "Geist" : "helvetica", "normal");
    this.doc.setFontSize(size);
  }

  protected safe(text: string): string {
    return this.unicode ? text : pdfSafe(text);
  }

  protected ensure(height: number) {
    if (this.y + height <= BOTTOM) return;
    this.doc.addPage();
    this.y = this.top;
  }
}
