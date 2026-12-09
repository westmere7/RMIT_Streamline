import type { ColorToken, EntityId, Timestamps } from "@/domain/common/types";
import type { TagOption } from "@/domain/board/column";

/**
 * The shape of the booking form: four steps, and what each of them asks.
 *
 * A booking used to be one long page, and one page cannot ask a photographer
 * and a brand manager the same questions without asking both of them most of
 * the wrong ones. So the form branches. Step one settles who is asking and
 * *what kind of work this is*; the service type chosen there decides which
 * brief opens in step two. Everything after that — the deliverables, the recap
 * — is the same whichever branch was taken.
 *
 * All of it is the workspace's, not the app's. An administrator words every
 * question, adds and removes service types, and builds each service's brief
 * out of blocks (`BookingBlock`). Their version is stored on the workspace and
 * served to everyone from then on, the stakeholder portal included. Versions
 * worth keeping are saved by name as `BookingTemplate`s.
 *
 * Answers to step two do not each get a column of their own. They are one
 * document — the brief — composed as rich text and written to the "Brief"
 * column of the receiving board, where it opens as a popup and sits on the
 * task panel as one collapsible field. A brief is read as a whole or not at
 * all; twelve columns holding one sentence each is a board nobody can look at,
 * and the same words in the description as well is the same page printed twice.
 */

// ---- the blocks a brief is built from ---------------------------------------

/** How a single-choice question is answered: a row of chips, or a dropdown for choices too long to sit in one. */
export const BOOKING_CHOICE_DISPLAYS = ["chips", "dropdown"] as const;
export type BookingChoiceDisplay = (typeof BOOKING_CHOICE_DISPLAYS)[number];

export const BOOKING_CHOICE_DISPLAY_LABELS: Record<BookingChoiceDisplay, string> = { chips: "Chips", dropdown: "Dropdown" };

/** How loud a block of the team's own prose is. */
export const BOOKING_TEXT_LEVELS = ["heading", "subheading", "body"] as const;
export type BookingTextLevel = (typeof BOOKING_TEXT_LEVELS)[number];

export const BOOKING_TEXT_LEVEL_LABELS: Record<BookingTextLevel, string> = { heading: "Heading", subheading: "Subheading", body: "Body" };

export const BOOKING_BLOCK_KINDS = ["short", "long", "multi", "single", "link", "date", "ack", "separator", "text", "space"] as const;

/** How much room an empty space block leaves. */
export const BOOKING_SPACE_SIZES = ["small", "medium", "large"] as const;
export type BookingSpaceSize = (typeof BOOKING_SPACE_SIZES)[number];
export type BookingBlockKind = (typeof BOOKING_BLOCK_KINDS)[number];

interface BookingBlockBase {
  id: string;
}

/** Everything a block that expects an answer has in common. */
interface BookingQuestionBase extends BookingBlockBase {
  label: string;
  /** The explaining line under the question. Null when there is nothing to explain. */
  description: string | null;
  required: boolean;
}

export interface BookingShortBlock extends BookingQuestionBase {
  kind: "short";
  /** Answered in the formatting editor the Brief column uses, and kept formatted in the brief. Absent means plain text. */
  rich?: boolean;
}

export interface BookingLongBlock extends BookingQuestionBase {
  kind: "long";
  /** As on a short question. */
  rich?: boolean;
}

/** True when this question is answered with formatting (bold, lists, links…) that the brief keeps. */
export function isRichTextQuestion(block: BookingBlock): boolean {
  return (block.kind === "short" || block.kind === "long") && block.rich === true;
}

/**
 * One of a list, or several of it.
 *
 * Both wear chips by default; a single choice whose options are sentences
 * rather than words can ask to be a dropdown instead. Absent means chips.
 */
export interface BookingChoiceBlock extends BookingQuestionBase {
  kind: "multi" | "single";
  options: TagOption[];
  display?: BookingChoiceDisplay;
  /**
   * A multiple choice only: the requester may add choices of their own beside
   * the ones offered, for the answer the list did not think of. Absent means no.
   */
  allowOwn?: boolean;
  /**
   * Questions that only exist once a particular choice has been made, keyed by
   * the choice that opens them.
   *
   * "Are there people on camera?" → "Yes" → "Who is arranging their consent?"
   * is one question of the brief, not two, and asking the second of everybody
   * is how a form gets long enough that nobody reads it. A single choice is
   * the only block that carries these: one answer means one branch, and a
   * multiple choice would open four branches at once.
   *
   * Keyed by option *name*, the way a TAGS column keys its values — so the
   * editor remaps these when an option is renamed (see `renameFollowUpKey`).
   */
  followUps?: BookingFollowUps;
}

/** How many choices of their own a requester may add to one question, and how long each may be. */
export const MAX_OWN_CHOICES = 5;
export const MAX_OWN_CHOICE_LENGTH = 60;

/** True when this block lets the requester add choices of their own. */
export function allowsOwnChoices(block: BookingBlock): block is BookingChoiceBlock {
  return block.kind === "multi" && block.allowOwn === true;
}

/** The follow-ups of a single-choice question: option name → the questions it opens. */
export type BookingFollowUps = Record<string, BookingBlock[]>;

/** A URL the requester supplies, with their own words for it. */
export interface BookingLinkBlock extends BookingQuestionBase {
  kind: "link";
}

/**
 * A date, or a range of them, each with a time of day when the question asks
 * for one: "When is the shoot?", "Which days is the stand up?".
 */
export interface BookingDateBlock extends BookingQuestionBase {
  kind: "date";
  /** A start and an end rather than one day. Absent means one day. */
  range?: boolean;
  /** A time of day with each date. Absent means dates only. */
  time?: boolean;
}

/**
 * One statement the requester ticks to confirm: "The logo files attached are
 * the approved ones." Always required (a confirmation that may be skipped
 * confirms nothing), so the editor offers no switch for it and the server sets
 * it whatever the stored form says.
 */
export interface BookingAckBlock extends BookingQuestionBase {
  kind: "ack";
}

/** A rule between two groups of questions. Asks nothing, so it is never required. */
export interface BookingSeparatorBlock extends BookingBlockBase {
  kind: "separator";
}

/** Room between two blocks, and nothing else. Asks nothing. */
export interface BookingSpaceBlock extends BookingBlockBase {
  kind: "space";
  size: BookingSpaceSize;
}

/** The team's own words in the middle of the form: a heading, or a note. */
export interface BookingTextBlock extends BookingBlockBase {
  kind: "text";
  level: BookingTextLevel;
  text: string;
}

export type BookingQuestionBlock = BookingShortBlock | BookingLongBlock | BookingChoiceBlock | BookingLinkBlock | BookingDateBlock | BookingAckBlock;
export type BookingBlock = BookingQuestionBlock | BookingSeparatorBlock | BookingTextBlock | BookingSpaceBlock;

export const BOOKING_BLOCK_LABELS: Record<BookingBlockKind, string> = {
  short: "Short question",
  long: "Long question",
  multi: "Multiple choice",
  single: "Single choice",
  link: "Link",
  date: "Date",
  ack: "Acknowledgement",
  separator: "Separator",
  text: "Text",
  space: "Empty space",
};

// ---- switching a block's kind ----------------------------------------------------

/**
 * Kinds a block can become without being rebuilt: those whose wording carries
 * across whole. A short answer, a long one and a link are all "the question and
 * its line under it"; a single and a multiple choice are that plus the options.
 * Between the two groups the options would be lost or invented, so a switch
 * across is a new block, as it always was.
 */
const KIND_FAMILIES: readonly (readonly BookingBlockKind[])[] = [
  ["short", "long", "link"],
  ["single", "multi"],
];

/** The kinds this block can switch to, itself included, or just itself when it has no family. */
export function switchableKinds(kind: BookingBlockKind): readonly BookingBlockKind[] {
  return KIND_FAMILIES.find((family) => family.includes(kind)) ?? [kind];
}

export interface BlockConversion {
  block: BookingBlock;
  /** What the switch threw away that somebody had written, as a prompt would say it; empty when nothing. */
  dropped: string[];
}

/**
 * `block` as another kind of its family: same id, question, line under it,
 * required and options. The id staying is the point: an answer already given
 * still belongs to it, wherever its shape still fits (see `usableAnswer`).
 *
 * What does not cross is said in `dropped` when someone wrote it, so the editor
 * can ask first: a single choice's follow-up questions have nowhere to go on a
 * multiple choice. Its dropdown display goes too, but that is a setting, not
 * anything typed, and is not worth a prompt.
 */
export function convertBlock(block: BookingBlock, kind: BookingBlockKind): BlockConversion {
  if (block.kind === kind || !isQuestionBlock(block) || !switchableKinds(block.kind).includes(kind)) return { block, dropped: [] };
  const base = { id: block.id, label: block.label, description: block.description, required: block.required };
  if (kind === "single" || kind === "multi") {
    const options = block.kind === "single" || block.kind === "multi" ? block.options : [];
    const next: BookingChoiceBlock = { ...base, kind, options };
    const dropped: string[] = [];
    if (block.kind === "single") {
      const follows = allFollowUps(block).length;
      if (follows > 0) dropped.push(`${follows} follow-up ${follows === 1 ? "question" : "questions"}`);
    }
    return { block: next, dropped };
  }
  // Formatting crosses between a short and a long answer; a link has none.
  const rich = (kind === "short" || kind === "long") && isRichTextQuestion(block);
  return { block: { ...base, kind, ...(rich ? { rich: true } : {}) } as BookingQuestionBlock, dropped: [] };
}

/** True when the block expects an answer — which is also what earns it a number and a "required" switch. */
export function isQuestionBlock(block: BookingBlock): block is BookingQuestionBlock {
  return block.kind !== "separator" && block.kind !== "text" && block.kind !== "space";
}

// ---- follow-ups ---------------------------------------------------------------

/**
 * How deep a brief may branch: a question, and the questions its answer opens.
 *
 * One level, deliberately. Two would let an administrator build a decision tree
 * in a form editor, and a stakeholder meet a form whose length depends on a
 * choice they made three questions ago.
 */
export const MAX_FOLLOW_UP_DEPTH = 1;

/** True when this block may carry follow-ups at all: one answer, one branch. */
export function canHaveFollowUps(block: BookingBlock): block is BookingChoiceBlock {
  return block.kind === "single";
}

/** The follow-ups stored against one option, never undefined. */
export function followUpsForOption(block: BookingBlock, optionName: string): BookingBlock[] {
  return (canHaveFollowUps(block) ? block.followUps?.[optionName] : undefined) ?? [];
}

/** Every follow-up of a block, in option order — whichever option was chosen. */
export function allFollowUps(block: BookingBlock): BookingBlock[] {
  if (!canHaveFollowUps(block)) return [];
  return block.options.flatMap((option) => followUpsForOption(block, option.name));
}

/** The follow-ups an answer has actually opened. */
export function openFollowUps(block: BookingBlock, answer: BookingAnswer | undefined): BookingBlock[] {
  if (!canHaveFollowUps(block) || !answer || answer.kind !== "choice") return [];
  const chosen = answer.values[0];
  if (!chosen) return [];
  // Only an option the question still offers: renaming one leaves its old key
  // behind, and a brief must never ask a question nothing can reach.
  if (!block.options.some((option) => option.name === chosen)) return [];
  return followUpsForOption(block, chosen);
}

/** `followUps` with one option's key renamed, dropping keys no option answers to any more. */
export function renameFollowUpKey(followUps: BookingFollowUps | undefined, from: string, to: string): BookingFollowUps | undefined {
  if (!followUps || from === to || !followUps[from]) return followUps;
  const next: BookingFollowUps = {};
  for (const [key, blocks] of Object.entries(followUps)) next[key === from ? to : key] = blocks;
  return next;
}

/**
 * Every block of a brief, follow-ups included, in the order they are numbered.
 *
 * What the server checks answers against and what the editor counts: a question
 * behind a choice is still a question the form may ask.
 */
export function flattenBlocks(blocks: readonly BookingBlock[]): BookingBlock[] {
  return blocks.flatMap((block) => [block, ...flattenBlocks(allFollowUps(block))]);
}

/** The blocks a brief is showing right now, in reading order: what is asked of these answers. */
export function visibleBlocks(blocks: readonly BookingBlock[], answers: Record<string, BookingAnswer>): BookingBlock[] {
  return blocks.flatMap((block) => [block, ...visibleBlocks(openFollowUps(block, answers[block.id]), answers)]);
}

// ---- numbering ----------------------------------------------------------------

export interface NumberedQuestion {
  block: BookingQuestionBlock;
  /** "4" at the top level, "4a" for the first question its answer opens. */
  number: string;
  /** 0 for a question of the brief itself, 1 for one a choice opened. */
  depth: number;
}

/** a, b, … z, aa, ab — the suffix a follow-up wears under its question. */
function letterSuffix(index: number): string {
  let out = "";
  let n = index;
  do {
    out = String.fromCharCode(97 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

/**
 * The questions of a brief in order, numbered from one.
 *
 * The number is part of how a brief is read and talked about — "question four
 * is the one about print specs" — so it counts questions and nothing else.
 * Headings and rules are furniture; numbering them would put the fourth badge
 * beside the seventh question.
 *
 * Follow-ups take their question's number and a letter: 4a, 4b. Every one of
 * them is numbered, not only the ones the current answer opens, so the number
 * on a question is the same number whatever anybody answered.
 */
export function numberedQuestions(blocks: readonly BookingBlock[], start = 0): NumberedQuestion[] {
  const out: NumberedQuestion[] = [];
  const walk = (list: readonly BookingBlock[], prefix: string | null, depth: number) => {
    // One counter per level. Furniture never touches it: a heading counted as a
    // question would put the fourth badge beside the seventh question.
    let n = prefix === null ? start : 0;
    for (const block of list) {
      let number: string | null = null;
      if (isQuestionBlock(block)) {
        number = prefix === null ? String(++n) : `${prefix}${letterSuffix(n++)}`;
        out.push({ block, number, depth });
      }
      // Only a question can open a branch, so `number` is always set by here.
      const follows = allFollowUps(block);
      if (follows.length && number) walk(follows, number, depth + 1);
    }
  };
  walk(blocks, null, 0);
  return out;
}

/** The number this block wears, or null when it is furniture. */
export function questionNumber(blocks: readonly BookingBlock[], blockId: string): string | null {
  return numberedQuestions(blocks).find((q) => q.block.id === blockId)?.number ?? null;
}

/** Every question's number, keyed by block id: what a form and a brief look numbers up in. */
export function questionNumbers(blocks: readonly BookingBlock[]): Map<string, string> {
  return new Map(numberedQuestions(blocks).map((q) => [q.block.id, q.number]));
}

/**
 * The form's numbering, one count across its steps. On Overview every part is
 * a question: Who is asking, then everything under it in the form's order (the
 * task name, Needed by with urgency when either is asked, the service with its
 * work types as one question, and Overview's own questions). Details carries on
 * after. Keyed by block id, and by "@who" and the fixed parts' ids. The form
 * shows these numbers and the brief uses them.
 */
export function bookingQuestionNumbers(template: { basics: BookingBasicsStep; assets?: BookingAssetsStep } | null | undefined, service: { blocks: BookingBlock[] } | null | undefined): Map<string, string> {
  const out = new Map<string, string>();
  let n = 0;
  const basics = template?.basics;
  if (basics) {
    const asks = (keys: readonly BookingStandardKey[]) => basics.fields.some((f) => keys.includes(f.key));
    if (asks(BOOKING_REQUESTER_KEYS)) out.set("@who", String(++n));
    for (const entry of basicsLayout(basics)) {
      if (entry.kind === "block") {
        for (const q of numberedQuestions([entry.block], n)) out.set(q.block.id, q.number);
        if (isQuestionBlock(entry.block)) n += 1;
      } else if (entry.slot === "@service") out.set("@service", String(++n));
      else if (asks(BASICS_SLOT_KEYS[entry.slot])) out.set(entry.slot, String(++n));
    }
  }
  const details = numberedQuestions(service?.blocks ?? [], n);
  for (const q of details) out.set(q.block.id, q.number);
  n += details.filter((q) => q.depth === 0).length;
  // The Assets step, after the service's questions: the list, its types, the link.
  const assets = template?.assets;
  if (assets?.enabled) {
    out.set("@assets-list", String(++n));
    if (assets.askAssetTypes) out.set("@asset-types", String(++n));
    if (assets.askLink) out.set("@assets-link", String(++n));
  }
  return out;
}

/** The last number Overview uses: where Details starts counting from. */
export function overviewQuestionCount(template: { basics: BookingBasicsStep; assets?: BookingAssetsStep } | null | undefined): number {
  return Math.max(0, ...[...bookingQuestionNumbers(template ? { basics: template.basics } : null, null).values()].map((v) => Number.parseInt(v, 10)).filter(Number.isFinite));
}

// ---- what a stakeholder answers ---------------------------------------------

/**
 * One answer to one block.
 *
 * Deliberately not a `ColumnValue`. These answers are a brief, not a row: they
 * are read back as prose, they never have to line up with a column's type, and
 * giving them a shape of their own means a service's brief can be rebuilt
 * without anything on a board having to agree to it.
 */
export type BookingAnswer =
  | { kind: "text"; text: string }
  | { kind: "choice"; values: string[] }
  | { kind: "link"; url: string; label: string }
  /** `start` and `end` are "YYYY-MM-DD", or "YYYY-MM-DDTHH:mm" with a time; `end` is "" for one day. */
  | { kind: "date"; start: string; end: string }
  | { kind: "ack"; agreed: boolean };

/** The answer shape a block expects; anything else is a mismatch worth refusing. */
export function answerKindFor(kind: BookingQuestionBlock["kind"]): BookingAnswer["kind"] {
  if (kind === "link") return "link";
  if (kind === "date") return "date";
  if (kind === "ack") return "ack";
  return kind === "multi" || kind === "single" ? "choice" : "text";
}

/**
 * The answer to `block` when it still fits it, else nothing.
 *
 * A question can change kind after somebody answered it: a form republished
 * while they were filling it in, or a past booking opened again to book the
 * same thing. An answer of the old shape is then no answer: shown empty, asked
 * again if required, and left out of the brief, rather than refused with an
 * error whose cause the requester cannot see. A question that became a single
 * choice keeps the first of the choices made.
 */
export function usableAnswer(block: BookingQuestionBlock, answer: BookingAnswer | undefined): BookingAnswer | undefined {
  if (!answer || answer.kind !== answerKindFor(block.kind)) return undefined;
  if (block.kind === "single" && answer.kind === "choice" && answer.values.length > 1) return { kind: "choice", values: answer.values.slice(0, 1) };
  if (block.kind === "multi" && answer.kind === "choice") {
    // The choices offered, and the requester's own where the question allows
    // them: trimmed, no repeats, at most MAX_OWN_CHOICES. Anything else (a
    // choice since renamed, or own ones on a question that no longer takes
    // them) is not part of the answer.
    const offered = new Set(block.options.map((o) => o.name));
    const seen = new Set<string>();
    let own = 0;
    const values = answer.values.flatMap((raw) => {
      if (offered.has(raw)) return seen.has(raw) ? [] : (seen.add(raw), [raw]);
      if (!allowsOwnChoices(block)) return [];
      const value = raw.trim().slice(0, MAX_OWN_CHOICE_LENGTH);
      const key = value.toLowerCase();
      if (!value || own >= MAX_OWN_CHOICES || [...seen].some((v) => v.toLowerCase() === key)) return [];
      own += 1;
      seen.add(value);
      return [value];
    });
    return values.length === answer.values.length && values.every((v, i) => v === answer.values[i]) ? answer : { kind: "choice", values };
  }
  return answer;
}

/** A blank answer of the shape `kind` expects, so a control always has something to render. */
export function emptyAnswerFor(kind: BookingQuestionBlock["kind"]): BookingAnswer {
  const shape = answerKindFor(kind);
  if (shape === "choice") return { kind: "choice", values: [] };
  if (shape === "link") return { kind: "link", url: "", label: "" };
  if (shape === "date") return { kind: "date", start: "", end: "" };
  if (shape === "ack") return { kind: "ack", agreed: false };
  return { kind: "text", text: "" };
}

export function isAnswerEmpty(answer: BookingAnswer | undefined | null): boolean {
  if (!answer) return true;
  if (answer.kind === "text") return answer.text.trim() === "";
  if (answer.kind === "choice") return answer.values.length === 0;
  if (answer.kind === "ack") return !answer.agreed;
  if (answer.kind === "date") return answer.start.trim() === "" && answer.end.trim() === "";
  return answer.url.trim() === "";
}

/**
 * What a date answer still lacks for its question, or null when it is whole:
 * both ends of a range, a time where the question asks for one, an end that is
 * not before the start. An empty answer is the required check's business.
 */
export function dateAnswerProblem(block: Pick<BookingDateBlock, "range" | "time">, answer: { start: string; end: string }): string | null {
  const start = answer.start.trim();
  const end = answer.end.trim();
  if (!start && !end) return null;
  const hasTime = (v: string) => /T\d{2}:\d{2}/.test(v);
  if (!start) return "Add the start date";
  if (block.time && !hasTime(start)) return "Add a time";
  if (block.range) {
    if (!end) return "Add the end date";
    if (block.time && !hasTime(end)) return "Add the end time";
    if (end < start) return "The end is before the start";
  }
  return null;
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "12 Dec 2026", or "12 Dec 2026, 2:30 pm" with a time. */
export function formatAnswerDate(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value.trim());
  if (!m) return value.trim();
  const day = `${Number(m[3])} ${SHORT_MONTHS[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
  if (m[4] === undefined) return day;
  const hour = Number(m[4]);
  return `${day}, ${hour % 12 || 12}:${m[5]} ${hour < 12 ? "am" : "pm"}`;
}

/** A date answer in words: one day, or "12 Dec 2026 – 14 Dec 2026". */
export function formatDateAnswer(answer: { start: string; end: string }): string {
  const start = answer.start.trim();
  const end = answer.end.trim();
  if (!start) return "";
  return end ? `${formatAnswerDate(start)} – ${formatAnswerDate(end)}` : formatAnswerDate(start);
}

/** An answer as one line of the brief. */
export function formatBookingAnswer(answer: BookingAnswer): string {
  if (answer.kind === "text") return answer.text.trim();
  if (answer.kind === "choice") return answer.values.join(", ");
  if (answer.kind === "ack") return answer.agreed ? "Confirmed" : "";
  if (answer.kind === "date") return formatDateAnswer(answer);
  const url = answer.url.trim();
  const label = answer.label.trim();
  return label ? `${label} — ${url}` : url;
}

// ---- service types -----------------------------------------------------------

/**
 * One kind of work the team takes on, and the brief that goes with it.
 *
 * The main choice of step one and the only thing that changes step two. Brand,
 * Design and Production ship with the app; a workspace adds, renames and
 * removes them freely, and each one offers its own work types and its own
 * blocks, so rewriting Production's brief cannot disturb Design's.
 *
 * `teamId` is the routing this used to ask a stakeholder about directly. They
 * were being asked to know the team's own structure; naming the team behind
 * each service answers it once, in the editor, by somebody who knows.
 */
export interface BookingServiceType {
  id: string;
  name: string;
  /** A line under the name on the chooser, or null. */
  description: string | null;
  color: ColorToken;
  /** A Lucide icon name, as `DynamicIcon` takes them. */
  icon: string;
  /**
   * The work types this service offers, as chips under it: a subset of the
   * workspace's work types (Settings → Asset types), by name and colour, kept
   * in step with them by syncFormWorkTypes. Their answers go in the brief.
   */
  subServices: TagOption[];
  subServiceLabel: string;
  subServiceHint: string | null;
  /**
   * The heading over this service's brief, and the blocks it is built from.
   *
   * Nullable because a heading is the team's own words, not a fixture: a brief
   * that opens straight on its first question is a legitimate thing to want,
   * and anything more elaborate is a text block, which can be moved and removed
   * like the rest.
   */
  briefTitle: string | null;
  briefHint: string | null;
  blocks: BookingBlock[];
  /** The team whose board takes these bookings, or null for the allocation queue. */
  teamId: EntityId | null;
  /**
   * A board picked directly for these bookings, over the team's nominated
   * booking board (the team is then the board's own). No rules: one board.
   */
  boardId?: EntityId | null;
  /**
   * The board picked by the form itself rather than by the team's nominated
   * booking board: rules on the work types chosen, then a fallback. Absent or
   * switched off, bookings follow the team as before (routeBooking).
   */
  routing?: BookingRouting | null;
}

/** Where a booking goes: its team's nominated booking board, the allocation queue, or a board named here. */
/** Where a booking goes. A board may name the group it lands in; without one, or once that group is gone, its first group. */
export type BookingRouteTarget = { kind: "team" } | { kind: "allocation" } | { kind: "board"; boardId: EntityId; groupId?: EntityId | null };

/**
 * One rule: a booking whose work types match goes to this board. "any" (the
 * default, and what a rule saved before there was a choice means) matches a
 * booking that picked any of them, whatever else it picked; "exact" only one
 * that picked precisely these, no more and no fewer.
 */
export interface BookingRouteRule {
  id: string;
  workTypes: string[];
  boardId: EntityId;
  /** The group on that board it lands in; none means the board's first group. */
  groupId?: EntityId | null;
  match?: "any" | "exact";
}

/** Whether a booking that picked `picked` meets this rule. */
export function ruleMatches(rule: Pick<BookingRouteRule, "workTypes" | "match">, picked: readonly string[]): boolean {
  const wanted = new Set(rule.workTypes.map((w) => w.trim().toLowerCase()));
  const chosen = new Set(picked.map((w) => w.trim().toLowerCase()));
  if (wanted.size === 0) return false;
  if (rule.match === "exact") return wanted.size === chosen.size && [...wanted].every((w) => chosen.has(w));
  return [...wanted].some((w) => chosen.has(w));
}

/** A service's own routing: on or off, the rules in order (first match wins), and where everything else goes. */
export interface BookingRouting {
  enabled: boolean;
  rules: BookingRouteRule[];
  otherwise: BookingRouteTarget;
}

/**
 * Where a booking for `service` goes, given the work types picked: the first
 * rule naming any of them, else the fallback; with routing off (or none), the
 * team's nominated booking board. The server routes by this, and the form says
 * where a booking will go by this, so the two cannot disagree.
 */
export function routeBooking(service: Pick<BookingServiceType, "routing" | "boardId">, workTypes: readonly string[]): BookingRouteTarget {
  const routing = service.routing;
  if (!routing?.enabled) return service.boardId ? { kind: "board", boardId: service.boardId } : { kind: "team" };
  for (const rule of routing.rules) if (ruleMatches(rule, workTypes)) return { kind: "board", boardId: rule.boardId, ...(rule.groupId ? { groupId: rule.groupId } : {}) };
  return routing.otherwise;
}

// ---- the standard questions of step one --------------------------------------

export const BOOKING_STANDARD_KEYS = ["requesterName", "requesterEmail", "department", "title", "dueDate", "priority"] as const;
export type BookingStandardKey = (typeof BOOKING_STANDARD_KEYS)[number];

/**
 * Who is asking: three questions that are really one.
 *
 * A name, an address to reply to and the part of the university it is coming
 * from are a single fact about a single person, so they are one block on one
 * line — always asked, always required, and with nothing to explain. A hint
 * under "Your name" is noise, and a form that let one of the three be dropped
 * would produce requests nobody could answer.
 */
export const BOOKING_REQUESTER_KEYS: readonly BookingStandardKey[] = ["requesterName", "requesterEmail", "department"];

export function isRequesterKey(key: BookingStandardKey): boolean {
  return BOOKING_REQUESTER_KEYS.includes(key);
}

/** Questions step one cannot lose: without them there is no requester to answer and no task to name. */
export const BOOKING_LOCKED_KEYS: readonly BookingStandardKey[] = [...BOOKING_REQUESTER_KEYS, "title"];

export function isLockedStandardKey(key: BookingStandardKey): boolean {
  return BOOKING_LOCKED_KEYS.includes(key);
}

/**
 * How wide a question sits in step one.
 *
 * The row is six columns, so a question takes all of it, half of it, or a
 * third. Thirds exist for the three that belong together — who is asking, how
 * to reach them, and where they are from — which read as one question about one
 * person and should sit on one line.
 */
export const BOOKING_FIELD_WIDTHS = ["full", "half", "third"] as const;
export type BookingFieldWidth = (typeof BOOKING_FIELD_WIDTHS)[number];

/** Columns of the six-column row this width spans. */
export const BOOKING_WIDTH_SPAN: Record<BookingFieldWidth, number> = { full: 6, half: 3, third: 2 };

/** The next width the editor's toggle offers: all of it, half, a third, round again. */
export function nextFieldWidth(width: BookingFieldWidth): BookingFieldWidth {
  return width === "full" ? "half" : width === "half" ? "third" : "full";
}

/** One of the fixed questions of a `BookingRequest`, worded the workspace's way. */
export interface BookingStandardField {
  id: string;
  kind: "standard";
  key: BookingStandardKey;
  label: string;
  description: string | null;
  required: boolean;
  width: BookingFieldWidth;
}

export const BOOKING_STANDARD_KEY_LABELS: Record<BookingStandardKey, string> = {
  requesterName: "Requester's name",
  requesterEmail: "Requester's email",
  department: "School or department",
  title: "Task name",
  dueDate: "Needed by",
  priority: "Urgency",
};

// ---- the four steps ----------------------------------------------------------

export const BOOKING_STEPS = ["basics", "brief", "assets", "review"] as const;
export type BookingStep = (typeof BOOKING_STEPS)[number];

export interface BookingBasicsStep {
  /** Null when the step should open straight on its questions. */
  title: string | null;
  hint: string | null;
  fields: BookingStandardField[];
  /** Wording of the service chooser, which is not a field because nothing about it is optional. */
  serviceLabel: string;
  serviceHint: string | null;
  /**
   * The step's own questions and notes, built as a brief's blocks are and
   * answered into the same answers (ids never shared with a service's blocks).
   * Absent on a form that has none.
   */
  blocks?: BookingBlock[];
  /**
   * The order of everything under Who is asking: the three fixed parts
   * ("@title", "@timing", "@service") and the blocks, by id. Absent means the
   * fixed parts in that order, as every form was before step one had blocks.
   * Read through `basicsLayout`, which mends a missing or unknown entry.
   */
  order?: string[];
}

/** The fixed parts of step one under Who is asking: the task's name, Needed by with urgency, and the service. */
export const BASICS_SLOTS = ["@title", "@timing", "@service"] as const;
export type BasicsSlot = (typeof BASICS_SLOTS)[number];

/** One entry of step one under Who is asking, in the order the form asks them. */
export type BasicsEntry = { kind: "slot"; slot: BasicsSlot } | { kind: "block"; block: BookingBlock };

export function isBasicsSlot(id: string): id is BasicsSlot {
  return (BASICS_SLOTS as readonly string[]).includes(id);
}

/** The standard questions each fixed part of step one holds. */
export const BASICS_SLOT_KEYS: Record<Exclude<BasicsSlot, "@service">, readonly BookingStandardKey[]> = { "@title": ["title"], "@timing": ["dueDate", "priority"] };

/**
 * Step one under Who is asking, in order. Each fixed part appears exactly once
 * and each block once; a fixed part the order leaves out goes where it always
 * stood (before the service, or last), a block it leaves out goes just before
 * the service, and ids it names that are gone are skipped.
 */
export function basicsLayout(basics: Pick<BookingBasicsStep, "blocks" | "order">): BasicsEntry[] {
  const blocks = basics.blocks ?? [];
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const seen = new Set<string>();
  const entries: BasicsEntry[] = [];
  for (const id of basics.order ?? []) {
    if (seen.has(id)) continue;
    if (isBasicsSlot(id)) entries.push({ kind: "slot", slot: id });
    else if (byId.has(id)) entries.push({ kind: "block", block: byId.get(id)! });
    else continue;
    seen.add(id);
  }
  const serviceAt = () => {
    const at = entries.findIndex((e) => e.kind === "slot" && e.slot === "@service");
    return at < 0 ? entries.length : at;
  };
  for (const slot of ["@title", "@timing"] as const) if (!seen.has(slot)) entries.splice(serviceAt(), 0, { kind: "slot", slot });
  for (const block of blocks) if (!seen.has(block.id)) entries.splice(serviceAt(), 0, { kind: "block", block });
  if (!seen.has("@service")) entries.push({ kind: "slot", slot: "@service" });
  return entries;
}

/** The ids of a layout, as `order` keeps them. */
export function basicsEntryId(entry: BasicsEntry): string {
  return entry.kind === "slot" ? entry.slot : entry.block.id;
}

/**
 * The deliverables, and the two questions that live beside them.
 *
 * Every part of this step may be skipped — a stakeholder who has the list in a
 * spreadsheet should be able to paste the link and move on, and one who has not
 * worked it out yet should not be stopped here.
 */
export interface BookingAssetsStep {
  enabled: boolean;
  title: string;
  hint: string;
  /** The "Asset type" chips: what kinds of thing this is, for the team's own counting. */
  askAssetTypes: boolean;
  assetTypesLabel: string;
  /** The "already have the list somewhere?" link. */
  askLink: boolean;
  linkLabel: string;
  linkHint: string | null;
}

export interface BookingReviewStep {
  /** Null when the recap should open straight on the summary. */
  title: string | null;
  hint: string | null;
  submitLabel: string;
  /** The small print beside the submit button. */
  submitNote: string;
  /**
   * What the receipt says back, in the team's own words.
   *
   * The nearest thing to an acknowledgement a stakeholder gets: there is no
   * mail server behind this, so it is shown on the ticket rather than sent.
   * Written once by the team, shown after every booking.
   */
  autoReply: string;
  /** The receipt's Download PDF button. Absent means on, as it always was. */
  offerPdf?: boolean;
  /** That button's wording; absent or blank reads "Download PDF". */
  pdfLabel?: string;
  /**
   * The receipt lists the other bookings made with the same email. Off unless
   * switched on: anyone who types a colleague's email sees their bookings.
   */
  showPastBookings?: boolean;
  /**
   * The receipt gives a link to the task, read-only and public to whoever has
   * it, for as long as the task exists (src/domain/booking/task-link.ts). Off
   * unless switched on; switching it off closes every such link.
   */
  shareTaskLink?: boolean;
}

export interface BookingFormTemplate {
  version: 2;
  /**
   * The card's header: its name and the line under it. Blank keeps the page's
   * own (the workspace's or the portal's name, and "Task booking"). Who is
   * signed in is added by the page and is nobody's to word.
   */
  header?: { title?: string | null; subtitle?: string | null };
  basics: BookingBasicsStep;
  services: BookingServiceType[];
  assets: BookingAssetsStep;
  review: BookingReviewStep;
}

/** The header's title and line as a page shows them: the form's own words, else the page's. */
export function bookingHeaderOf(template: BookingFormTemplate | null | undefined, fallbackTitle: string): { title: string; subtitle: string } {
  return { title: template?.header?.title?.trim() || fallbackTitle, subtitle: template?.header?.subtitle?.trim() || "Task booking" };
}

/**
 * A form saved under a name, to be loaded again later.
 *
 * Belongs to the workspace and not to whoever saved it: one administrator
 * writing a summer form and another loading it is the point of these. The
 * description says what the form is for, which a name alone never does once
 * there are five of them.
 */
export interface BookingTemplate extends Timestamps {
  id: EntityId;
  workspaceId: EntityId;
  name: string;
  description: string | null;
  template: BookingFormTemplate;
  createdBy: EntityId;
}

export type BookingTemplateInput = Pick<BookingTemplate, "workspaceId" | "name" | "description" | "template" | "createdBy">;

/**
 * One publish of a workspace's booking form, for the past forms list
 * (migration 0127). The live form itself stays on the workspace row.
 */
export interface BookingFormPublication {
  id: EntityId;
  workspaceId: EntityId;
  /** What it was published as; null when it had no name. */
  name: string | null;
  /** The form as published; null for the built-in form. */
  template: BookingFormTemplate | null;
  publishedAt: string;
  publishedBy: EntityId | null;
}

export type BookingFormPublicationInput = Omit<BookingFormPublication, "id">;

export const MAX_BOOKING_TEMPLATE_NAME = 80;
export const MAX_BOOKING_TEMPLATE_DESCRIPTION = 280;

/**
 * One block kept under a name, to be dropped into any brief later.
 *
 * The same question turns up in most briefs — "where are the assets?", "has this
 * been through brand?" — and rebuilding it choice by choice each time is how
 * the copies drift apart. Saving it once keeps the wording and the choices
 * together; inserting it gives the brief a copy with an id of its own, so the
 * saved block and the brief can go their separate ways afterwards.
 */
export interface BookingSavedBlock extends Timestamps {
  id: EntityId;
  workspaceId: EntityId;
  name: string;
  block: BookingBlock;
  createdBy: EntityId;
}

export type BookingSavedBlockInput = Pick<BookingSavedBlock, "workspaceId" | "name" | "block" | "createdBy">;

export const MAX_BOOKING_SAVED_BLOCK_NAME = 80;

/**
 * A whole service kept aside for the workspace: its card, its work types, its
 * routing and its brief. Stashed from a form, it can go into any form later;
 * adding it back gives the form a copy with ids of its own.
 */
export interface BookingSavedService extends Timestamps {
  id: EntityId;
  workspaceId: EntityId;
  name: string;
  service: BookingServiceType;
  createdBy: EntityId;
}

export type BookingSavedServiceInput = Pick<BookingSavedService, "workspaceId" | "name" | "service" | "createdBy">;

// ---- the form every workspace starts with ------------------------------------

const std = (key: BookingStandardKey, label: string, rest: Partial<Omit<BookingStandardField, "kind" | "key" | "id" | "label">> = {}): BookingStandardField => ({
  kind: "standard",
  id: `std-${key}`,
  key,
  label,
  description: null,
  required: isLockedStandardKey(key),
  width: "full",
  ...rest,
});

let blockSeq = 0;

/** A block id, unique within one browser and stable once it is in a template. */
export function newBlockId(prefix = "b"): string {
  return `${prefix}-${Date.now().toString(36)}-${(++blockSeq).toString(36)}`;
}

/**
 * A deep copy of a block with every id in it freshly minted — the follow-ups
 * included.
 *
 * Duplicating a question, or dropping a saved one into a brief, has to produce
 * a block that shares nothing with the original: answers are keyed by block id,
 * and two questions with the same id would be one answer wearing two labels.
 */
export function copyBlockWithNewIds(block: BookingBlock): BookingBlock {
  const copy = structuredClone(block) as BookingBlock;
  copy.id = newBlockId();
  if (canHaveFollowUps(copy) && copy.followUps) {
    copy.followUps = Object.fromEntries(Object.entries(copy.followUps).map(([option, blocks]) => [option, blocks.map(copyBlockWithNewIds)]));
  }
  return copy;
}

/**
 * A deep copy of a service with every id in it new: the service's, its blocks'
 * (follow-ups included) and its routing rules'. A duplicated or stashed service
 * then shares no answer keys with the one it came from.
 */
export function copyServiceWithNewIds(service: BookingServiceType): BookingServiceType {
  const copy = structuredClone(service);
  copy.id = newBlockId("svc");
  copy.blocks = copy.blocks.map(copyBlockWithNewIds);
  if (copy.routing) copy.routing = { ...copy.routing, rules: copy.routing.rules.map((rule) => ({ ...rule, id: newBlockId("route") })) };
  return copy;
}

/**
 * A text block as rich text, whatever level it was saved at. Text blocks are
 * one rich text box now (headings, lists, links in the text itself); one saved
 * as a heading or subheading reads as that heading line, so nothing changes
 * for forms built before.
 */
export function textBlockBody(block: Pick<BookingTextBlock, "level" | "text">): string {
  const text = block.text.trim();
  if (!text || block.level === "body") return text;
  return `${block.level === "heading" ? "#" : "##"} ${text.replace(/\s*\n+\s*/g, " ")}`;
}

/** The heading lines of a text block, "# …" or "## …": what of it goes into the brief. */
export function textBlockHeadings(block: Pick<BookingTextBlock, "level" | "text">): string[] {
  return textBlockBody(block)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^#{1,2}\s+\S/.test(line));
}

/** A fresh block of `kind`, with sensible blanks, ready for the editor. */
export function newBookingBlock(kind: BookingBlockKind): BookingBlock {
  // Required unless someone says otherwise: an optional question is the one
  // that gets skipped, so leaving it optional should be the deliberate choice.
  const base = { id: newBlockId(), description: null, required: true };
  switch (kind) {
    case "short":
      return { ...base, kind, label: "Short question" };
    case "long":
      return { ...base, kind, label: "Long question" };
    case "multi":
      return { ...base, kind, label: "Pick any that apply", options: [{ name: "First choice", color: "blue" }, { name: "Second choice", color: "violet" }] };
    case "single":
      return { ...base, kind, label: "Pick one", options: [{ name: "First choice", color: "blue" }, { name: "Second choice", color: "violet" }] };
    case "link":
      return { ...base, kind, label: "A link" };
    case "date":
      return { ...base, kind, label: "When?" };
    case "ack":
      return { ...base, kind, label: "I confirm that…" };
    case "separator":
      return { id: base.id, kind };
    case "text":
      return { id: base.id, kind, level: "body", text: "A note for whoever is filling this in" };
    case "space":
      return { id: base.id, kind, size: "medium" };
  }
}

const tags = (...names: Array<[string, ColorToken]>): TagOption[] => names.map(([name, color]) => ({ name, color }));

/** What the question over a service's work types says until the team words it otherwise. */
export const WORK_TYPES_LABEL = "Work types";

/**
 * Keeps every service's work types to the workspace's own: a renamed work
 * type is renamed here (`renames`, old name to new), one that no longer
 * exists is dropped, and each takes the work type's colour. Names match
 * without regard to case. Returns the same template when nothing changed.
 */
export function syncFormWorkTypes(template: BookingFormTemplate, workTypes: readonly { name: string; color: ColorToken }[], renames: ReadonlyMap<string, string> = new Map()): BookingFormTemplate {
  const byName = new Map(workTypes.map((w) => [w.name.trim().toLowerCase(), w]));
  const lowerRenames = new Map([...renames].map(([from, to]) => [from.trim().toLowerCase(), to]));
  let changed = false;
  const services = template.services.map((service) => {
    const seen = new Set<string>();
    const next: TagOption[] = [];
    for (const option of service.subServices) {
      const name = lowerRenames.get(option.name.trim().toLowerCase()) ?? option.name;
      const match = byName.get(name.trim().toLowerCase());
      if (!match || seen.has(match.name)) continue;
      seen.add(match.name);
      next.push({ name: match.name, color: match.color });
    }
    // Rules name work types too: a renamed one is renamed in them, a removed one leaves them.
    const offered = new Set(next.map((o) => o.name));
    const routing = service.routing
      ? {
          ...service.routing,
          rules: service.routing.rules.map((rule) => ({
            ...rule,
            workTypes: [...new Set(rule.workTypes.map((w) => byName.get((lowerRenames.get(w.trim().toLowerCase()) ?? w).trim().toLowerCase())?.name ?? w))].filter((w) => offered.has(w)),
          })),
        }
      : service.routing;
    const sameRouting = JSON.stringify(routing) === JSON.stringify(service.routing);
    if (sameRouting && next.length === service.subServices.length && next.every((o, i) => o.name === service.subServices[i]!.name && o.color === service.subServices[i]!.color)) return service;
    changed = true;
    return { ...service, subServices: next, ...(routing === undefined ? {} : { routing }) };
  });
  return changed ? { ...template, services } : template;
}

/** A service type with nothing in its brief yet, as the editor's "Add a service" makes one. */
export function newServiceType(name: string): BookingServiceType {
  return {
    id: newBlockId("svc"),
    name,
    description: null,
    color: "blue",
    icon: "Shapes",
    subServices: [],
    subServiceLabel: WORK_TYPES_LABEL,
    subServiceHint: "Pick every one that applies.",
    briefTitle: `About the ${name.toLowerCase()} work`,
    briefHint: null,
    blocks: [],
    teamId: null,
  };
}

/**
 * The three services the app ships with, and the questions each of them asks.
 *
 * The work types offered are the workspace's own (none to start); the briefs are a starting point an
 * administrator is expected to rewrite. They are deliberately short — a first
 * brief that asks twelve questions teaches everybody to skim.
 */
function defaultServices(): BookingServiceType[] {
  return [
    {
      id: "svc-brand",
      name: "Brand",
      description: "Brand guardianship, approvals, and anything carrying the RMIT identity.",
      color: "violet",
      icon: "BadgeCheck",
      subServices: [],
      subServiceLabel: WORK_TYPES_LABEL,
      subServiceHint: "Pick every one that applies.",
      briefTitle: "About the brand work",
      briefHint: "The more precisely this is answered, the fewer rounds of review it takes.",
      teamId: null,
      blocks: [
        { id: "brand-what", kind: "long", label: "What are you asking for?", description: "What it is, who it is for, and what it has to achieve.", required: true },
        { id: "brand-audience", kind: "short", label: "Who is the audience?", description: "e.g. prospective students, staff, alumni", required: true },
        { id: "brand-sep", kind: "separator" },
        {
          id: "brand-history",
          kind: "single",
          label: "Has this been through brand before?",
          description: null,
          required: true,
          options: tags(["First time", "blue"], ["An update to something approved", "green"], ["Not sure", "gray"]),
        },
        { id: "brand-ref", kind: "link", label: "Anything we should look at first?", description: "A brief, a past campaign, a folder of references.", required: false },
      ],
    },
    {
      id: "svc-design",
      name: "Design",
      description: "Artwork, layouts and key visuals, from a single flyer to a campaign.",
      color: "blue",
      icon: "PenTool",
      subServices: [],
      subServiceLabel: WORK_TYPES_LABEL,
      subServiceHint: "Pick every one that applies.",
      briefTitle: "About the design work",
      briefHint: "Sizes, formats and copy are what hold a job up. Say what you know.",
      teamId: null,
      blocks: [
        { id: "design-what", kind: "long", label: "What are you asking for?", description: "What it is, who it is for, and what it has to achieve.", required: true },
        { id: "design-specs", kind: "long", label: "Sizes, formats and where it will run", description: "e.g. A1 portrait for print, plus 1080x1350 for Instagram.", required: true },
        {
          id: "design-copy",
          kind: "single",
          label: "Is the copy written?",
          description: null,
          required: true,
          options: tags(["Yes, final and approved", "green"], ["Drafted, not approved", "amber"], ["No — we need help with it", "rose"]),
        },
        { id: "design-sep", kind: "separator" },
        { id: "design-assets", kind: "link", label: "Where are the assets?", description: "Photography, logos, copy documents — a link to the folder is perfect.", required: false },
      ],
    },
    {
      id: "svc-production",
      name: "Production",
      description: "Photography and video, on location or in the studio.",
      color: "orange",
      icon: "Clapperboard",
      subServices: [],
      subServiceLabel: WORK_TYPES_LABEL,
      subServiceHint: "Pick every one that applies.",
      briefTitle: "About the shoot",
      briefHint: "A shoot is booked around a date and a place, so those two matter most.",
      teamId: null,
      blocks: [
        { id: "prod-what", kind: "long", label: "What needs shooting?", description: "What we are capturing, and what it is for.", required: true },
        { id: "prod-where", kind: "short", label: "Where is it?", description: "Campus, building and room, or the address.", required: true },
        { id: "prod-when", kind: "short", label: "When does it happen?", description: "A shoot cannot be moved the way a layout can — give us the date and time.", required: true },
        { id: "prod-sep", kind: "separator" },
        { id: "prod-people", kind: "single", label: "Are there people on camera?", description: "If so, we will need their consent before the day.", required: true, options: tags(["Yes", "amber"], ["No", "green"], ["Not sure yet", "gray"]) },
        { id: "prod-use", kind: "multi", label: "Where will it be used?", description: null, required: false, options: tags(["Social", "blue"], ["Website", "cyan"], ["Paid media", "rose"], ["Internal", "gray"], ["Print", "orange"]) },
      ],
    },
  ];
}

/** The form every workspace starts with; also what "Reset to default" restores. */
export function defaultBookingFormTemplate(): BookingFormTemplate {
  return {
    version: 2,
    basics: {
      title: "About you and your request",
      hint: "So we know who to come back to, and which of our teams picks this up.",
      fields: [
        // The three that are all one question about one person, on one line.
        std("requesterName", "Your name", { width: "third" }),
        std("requesterEmail", "Email", { width: "third" }),
        std("department", "School or department", { width: "third" }),
        std("title", "What should we call this?", { description: "e.g. Open Day 2026 wayfinding posters" }),
        std("priority", "How urgent?", { required: true, width: "half" }),
        std("dueDate", "Needed by", { required: true, width: "half" }),
      ],
      serviceLabel: "What kind of work is this?",
      serviceHint: "This decides what we ask you next.",
    },
    services: defaultServices(),
    assets: {
      enabled: true,
      title: "What are the deliverables?",
      hint: "Optional. List each one with its size or format and the team tracks them separately — or skip this and we will work it out with you.",
      askAssetTypes: true,
      assetTypesLabel: "Asset type",
      askLink: true,
      linkLabel: "Already have the list somewhere?",
      linkHint: "Paste a link to the spreadsheet or brief instead and the team will work from that.",
    },
    review: {
      title: "Check it over",
      hint: "Anything here can still be changed — step back and edit it.",
      submitLabel: "Book this task",
      submitNote: "You'll get a ticket to quote when following up.",
      autoReply: "Thanks — we have your request. A producer reads every booking and will come back to you within two working days, sooner if it is urgent.",
    },
  };
}

// ---- reading a template ------------------------------------------------------

export function serviceById(template: BookingFormTemplate, id: string | null | undefined): BookingServiceType | null {
  if (!id) return null;
  return template.services.find((s) => s.id === id) ?? null;
}

export function standardFieldFor(template: BookingFormTemplate, key: BookingStandardKey): BookingStandardField | null {
  return template.basics.fields.find((f) => f.key === key) ?? null;
}

/** Standard questions step one does not currently ask; the editor offers these to add back. */
export function missingStandardKeys(template: BookingFormTemplate): BookingStandardKey[] {
  const present = new Set(template.basics.fields.map((f) => f.key));
  return BOOKING_STANDARD_KEYS.filter((key) => !present.has(key));
}

/** A standard question added back with its default wording, required like every question added. */
export function newStandardField(key: BookingStandardKey): BookingStandardField {
  return { ...(standardFieldFor(defaultBookingFormTemplate(), key) ?? std(key, BOOKING_STANDARD_KEY_LABELS[key])), required: true };
}

/**
 * Every question of every service: what the editor's summary counts.
 *
 * Defensive about `services` because this is also pointed at whatever a
 * workspace has stored, and a form saved by an earlier version has no services
 * at all. A count is never worth a blank page.
 */
export function templateQuestionCount(template: (Pick<BookingFormTemplate, "services"> & { basics?: Pick<BookingFormTemplate["basics"], "blocks"> }) | null | undefined): number {
  const own = flattenBlocks(template?.basics?.blocks ?? []).filter(isQuestionBlock).length;
  return (template?.services ?? []).reduce((n, service) => n + flattenBlocks(service.blocks ?? []).filter(isQuestionBlock).length, own);
}
