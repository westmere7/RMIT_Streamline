import type { BookingBlock, BookingFormTemplate } from "@/domain";
import { plainLabel } from "@/lib/rich-text";

/** One place in the form a search found: where it is, and how to get the editor there. */
export interface FormFindResult {
  /** Unique among the results. */
  key: string;
  /** The step it is on. */
  step: "basics" | "brief" | "assets" | "review";
  /** The service to have open, on Details or for a service's own settings. */
  serviceId: string | null;
  /** Where it is, for the reader: "Overview · Form header", a service's name. */
  where: string;
  /** What it is: the question's words, or the words that matched. */
  title: string;
  /** The words that matched, when they are not in the title (a choice, a hint). */
  match: string | null;
  /** What to bring into view, as a selector inside the editor. */
  target: string;
}

const MAX_RESULTS = 50;

/** The words a block is found by: its question, its line under it, its choices. */
function blockTexts(block: BookingBlock): { title: string; extra: string[] } {
  if (block.kind === "text") return { title: plainLabel(block.text) || "Text", extra: [] };
  if (block.kind === "separator" || block.kind === "space") return { title: "", extra: [] };
  const extra: string[] = [];
  if (block.description) extra.push(plainLabel(block.description));
  if (block.kind === "single" || block.kind === "multi") for (const option of block.options) extra.push(option.name);
  return { title: plainLabel(block.label), extra };
}

/** Every block of a list, follow-ups included, each with the top-level block it sits under. */
function* walk(blocks: readonly BookingBlock[], top?: BookingBlock): Generator<{ block: BookingBlock; top: BookingBlock }> {
  for (const block of blocks) {
    const root = top ?? block;
    yield { block, top: root };
    if ((block.kind === "single" || block.kind === "multi") && block.followUps) {
      for (const followUps of Object.values(block.followUps)) yield* walk(followUps, root);
    }
  }
}

/**
 * Everything in the form whose words contain `query`, case and accents
 * ignored, in the order the form asks it: the questions, their choices and
 * follow-ups, and every piece of wording the editor lets you change, the
 * locked parts' included (the header, step headings, the standard questions,
 * the service question, the buttons and the auto-reply).
 */
export function findInForm(template: BookingFormTemplate, query: string): FormFindResult[] {
  const words = fold(query.trim());
  if (!words) return [];
  const hit = (text: string | null | undefined) => !!text && fold(plainLabel(text)).includes(words);
  const results: FormFindResult[] = [];
  const push = (result: FormFindResult) => {
    if (results.length < MAX_RESULTS && !results.some((r) => r.key === result.key)) results.push(result);
  };
  /** A piece of wording: found by its own words, shown with what part of the form it is. */
  const wording = (key: string, step: FormFindResult["step"], where: string, text: string | null | undefined, target: string, serviceId: string | null = null) => {
    if (hit(text)) push({ key, step, serviceId, where, title: plainLabel(text!), match: null, target });
  };
  const blocks = (list: readonly BookingBlock[], step: FormFindResult["step"], serviceId: string | null, where: string) => {
    for (const { block, top } of walk(list)) {
      const { title, extra } = blockTexts(block);
      const matched = hit(title) ? null : extra.find((text) => hit(text));
      if (!hit(title) && matched === undefined) continue;
      push({ key: `block:${block.id}`, step, serviceId, where, title: title || "Untitled question", match: matched ?? null, target: `[data-testid="editor-block-${top.id}"]` });
    }
  };

  // Step one: the header, its heading, the standard questions, the service question, its blocks.
  const basics = template.basics;
  wording("header-title", "basics", "Overview · Form header", template.header?.title, '[data-testid="editor-header-title"]');
  wording("header-subtitle", "basics", "Overview · Form header", template.header?.subtitle, '[data-testid="editor-header-subtitle"]');
  wording("basics-title", "basics", "Overview · Heading", basics.title, '[data-testid="editor-basics-title"]');
  wording("basics-hint", "basics", "Overview · Heading", basics.hint, '[data-testid="editor-basics-hint"]');
  for (const field of basics.fields) {
    const title = plainLabel(field.label);
    if (hit(field.label) || hit(field.description)) {
      push({ key: `field:${field.id}`, step: "basics", serviceId: null, where: "Overview", title, match: hit(field.label) ? null : plainLabel(field.description!), target: `[data-testid="editor-field-label-${field.id}"]` });
    }
  }
  wording("service-label", "basics", "Overview · Service question", basics.serviceLabel, '[data-testid="editor-service-label"]');
  wording("service-hint", "basics", "Overview · Service question", basics.serviceHint, '[data-testid="editor-service-hint"]');
  blocks(basics.blocks ?? [], "basics", null, "Overview");

  // Each service: its card on step one, then its brief on step two.
  const panel = '[data-testid^="editor-service-panel-"]';
  for (const service of template.services) {
    const name = service.name || "Untitled service";
    if (hit(service.name) || hit(service.description)) {
      push({ key: `service:${service.id}`, step: "basics", serviceId: service.id, where: "Service", title: name, match: hit(service.name) ? null : plainLabel(service.description!), target: panel });
    }
    wording(`service-sublabel:${service.id}`, "basics", `${name} · Work types`, service.subServiceLabel, panel, service.id);
    wording(`service-subhint:${service.id}`, "basics", `${name} · Work types`, service.subServiceHint, panel, service.id);
    for (const option of service.subServices) wording(`service-sub:${service.id}:${option.name}`, "basics", `${name} · Work types`, option.name, panel, service.id);
    wording(`brief-title:${service.id}`, "brief", `${name} · Heading`, service.briefTitle, '[data-testid="editor-brief-heading"]', service.id);
    wording(`brief-hint:${service.id}`, "brief", `${name} · Heading`, service.briefHint, '[data-testid="editor-brief-heading"]', service.id);
    blocks(service.blocks, "brief", service.id, name);
  }

  // Assets, then Confirm: every line they let you word.
  const assets = template.assets;
  wording("assets-title", "assets", "Assets · Heading", assets.title, '[data-testid="editor-assets-title"]');
  wording("assets-hint", "assets", "Assets · Heading", assets.hint, '[data-testid="editor-assets-hint"]');
  wording("assets-types", "assets", "Assets · Asset types", assets.assetTypesLabel, '[data-testid="editor-assets-types-label"]');
  wording("assets-link", "assets", "Assets · Link", assets.linkLabel, '[data-testid="editor-assets-link-label"]');
  wording("assets-link-hint", "assets", "Assets · Link", assets.linkHint, '[data-testid="editor-assets-link-label"]');
  const review = template.review;
  wording("review-title", "review", "Confirm · Heading", review.title, '[data-testid="editor-review-title"]');
  wording("review-hint", "review", "Confirm · Heading", review.hint, '[data-testid="editor-review-hint"]');
  wording("review-submit", "review", "Confirm · Submit button", review.submitLabel, '[data-testid="editor-submit-label"]');
  wording("review-note", "review", "Confirm · Submit button", review.submitNote, '[data-testid="editor-submit-label"]');
  wording("review-pdf", "review", "Confirm · PDF button", review.pdfLabel, '[data-testid="editor-pdf-label"]');
  wording("review-reply", "review", "Confirm · Auto-reply", review.autoReply, '[data-testid="editor-auto-reply"]');
  return results;
}

/** Lower case, accents off, runs of spaces as one: "Thiết kế" finds "thiet ke". */
function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase().replace(/\s+/g, " ");
}
