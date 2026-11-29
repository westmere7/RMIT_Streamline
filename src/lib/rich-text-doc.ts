/**
 * Converts between the markup an update is stored in (see ./rich-text) and the
 * JSON document the WYSIWYG composer edits.
 *
 * Reading uses the same parser as the renderer, so the composer shows exactly
 * what a posted update will look like. Writing walks the document and emits the
 * markup again, so what is stored stays the same legible text it always was.
 */

import { indentPrefix, isRichTextColor, isTagKind, parseInline, parseRichText, tagToken, type BlockNode, type InlineNode, type RichTextColor, type TagRef } from "@/lib/rich-text";

/** The name a tag shows in the composer, when the reader may see what it names. Only ever shown, never stored. */
export type TagLabelLookup = (ref: TagRef) => string | null | undefined;

/** The shape of a ProseMirror/TipTap JSON node — only what we need. */
export interface DocNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  text?: string;
}

const EMPTY_DOC: DocNode = { type: "doc", content: [{ type: "paragraph" }] };

// ---------------------------------------------------------------------------
// Markup → document

function inlineToNodes(nodes: InlineNode[], marks: NonNullable<DocNode["marks"]> = [], tagLabel?: TagLabelLookup): DocNode[] {
  const out: DocNode[] = [];
  for (const node of nodes) {
    switch (node.type) {
      case "text":
        if (node.text) out.push(marks.length ? { type: "text", text: node.text, marks } : { type: "text", text: node.text });
        break;
      case "bold":
        out.push(...inlineToNodes(node.children, [...marks, { type: "bold" }], tagLabel));
        break;
      case "italic":
        out.push(...inlineToNodes(node.children, [...marks, { type: "italic" }], tagLabel));
        break;
      case "underline":
        out.push(...inlineToNodes(node.children, [...marks, { type: "underline" }], tagLabel));
        break;
      case "color":
        out.push(...inlineToNodes(node.children, [...marks, { type: "textColor", attrs: { color: node.color } }], tagLabel));
        break;
      case "link":
        out.push({ type: "text", text: node.label, marks: [...marks, { type: "link", attrs: { href: node.href } }] });
        break;
      case "mention":
        out.push({ type: "mention", attrs: { id: node.name, label: node.name } });
        break;
      case "tag":
        out.push({ type: "entityTag", attrs: { kind: node.kind, id: node.id, label: tagLabel?.(node) ?? null } });
        break;
    }
  }
  return out;
}

function paragraph(nodes: InlineNode[], tagLabel?: TagLabelLookup): DocNode {
  const content = inlineToNodes(nodes, [], tagLabel);
  return content.length ? { type: "paragraph", content } : { type: "paragraph" };
}

/** The indent attribute, left off entirely when a block sits at the margin. */
function indentAttr(indent: number | undefined): Record<string, unknown> {
  return indent ? { indent } : {};
}

function blockToNode(block: BlockNode, tagLabel?: TagLabelLookup): DocNode {
  switch (block.type) {
    case "rule":
      return { type: "horizontalRule" };
    case "paragraph": {
      const node = paragraph(block.children, tagLabel);
      return block.indent ? { ...node, attrs: indentAttr(block.indent) } : node;
    }
    case "heading": {
      const content = inlineToNodes(block.children, [], tagLabel);
      return { type: "heading", attrs: { level: block.level, ...indentAttr(block.indent) }, ...(content.length ? { content } : {}) };
    }
    case "list": {
      // No `attrs` key at all when there is nothing to put in it: an empty one
      // is noise in a stored document and in a diff of two of them.
      const attrs = { ...(block.ordered ? { start: 1 } : {}), ...indentAttr(block.indent) };
      return {
        type: block.ordered ? "orderedList" : "bulletList",
        ...(Object.keys(attrs).length ? { attrs } : {}),
        content: block.items.map((item) => ({ type: "listItem", content: [paragraph(item, tagLabel)] })),
      };
    }
    case "checklist":
      // Never ticked in the composer: the ticks live beside the update, not in it.
      return {
        type: "taskList",
        ...(block.indent ? { attrs: indentAttr(block.indent) } : {}),
        content: block.items.map((item) => ({ type: "taskItem", attrs: { checked: false }, content: [paragraph(item.children, tagLabel)] })),
      };
  }
}

/** The document the composer should show for a stored update. */
export function richTextToDoc(body: string, mentionNames: readonly string[] = [], tagLabel?: TagLabelLookup): DocNode {
  const blocks = parseRichText(body, mentionNames);
  if (blocks.length === 0) return EMPTY_DOC;
  return { type: "doc", content: blocks.map((block) => blockToNode(block, tagLabel)) };
}

// ---------------------------------------------------------------------------
// Document → markup

type MarkKind = "link" | "textColor" | "bold" | "italic" | "underline";
/** Outermost first: a coloured bold link serialises as [{c:red}**text**{/c}](href). */
const MARK_ORDER: MarkKind[] = ["link", "textColor", "bold", "italic", "underline"];

function markOf(node: DocNode, kind: MarkKind) {
  return node.marks?.find((m) => m.type === kind) ?? null;
}

/** Two marks of the same kind are the same run when their attributes agree. */
function sameMark(a: ReturnType<typeof markOf>, b: ReturnType<typeof markOf>, kind: MarkKind): boolean {
  if (!a || !b) return a === b;
  if (kind === "link") return a.attrs?.href === b.attrs?.href;
  if (kind === "textColor") return a.attrs?.color === b.attrs?.color;
  return true;
}

function withoutMark(node: DocNode, kind: MarkKind): DocNode {
  return { ...node, marks: node.marks?.filter((m) => m.type !== kind) };
}

function wrapRun(kind: MarkKind, mark: NonNullable<ReturnType<typeof markOf>>, inner: string): string {
  if (!inner) return "";
  switch (kind) {
    case "link": {
      const href = String(mark.attrs?.href ?? "");
      if (!href) return inner;
      // A bare address needs no label, and is written as the address it is.
      return inner === href || inner === escapeText(href) ? href : `[${inner}](${href})`;
    }
    case "textColor": {
      const color = String(mark.attrs?.color ?? "");
      return isRichTextColor(color) ? `{c:${color}}${inner}{/c}` : inner;
    }
    case "bold":
      return `**${inner}**`;
    case "italic":
      return `*${inner}*`;
    case "underline":
      return `__${inner}__`;
  }
}

/**
 * Words as words: the characters that would otherwise be read as markup get a
 * backslash, the same ones a booking escapes in what a requester typed
 * (composeBrief), so a brief opened in the editor and saved unchanged is stored
 * as it was. A backslash is doubled only where it would hide the next character.
 */
function escapeText(text: string): string {
  return text
    .replace(/\\(?=[\\*_#[\](){}`~|>-]|$)/g, "\\\\")
    .replace(/[*_#[\]]/g, "\\$&")
    .replace(/\{(?=\/?c[:}])/g, "\\{");
}

/**
 * A paragraph that would start like a bullet or be a rule of dashes, kept a
 * paragraph. Headings need nothing: every # is escaped already.
 */
function escapeLineStart(line: string): string {
  return /^-(\s|-{2,}\s*$)/.test(line) ? `\\${line}` : line;
}

/** Serialises inline content, splitting it into runs of each mark in turn. */
function serializeInline(nodes: DocNode[], order: MarkKind[] = MARK_ORDER, escape = true): string {
  if (order.length === 0) {
    return nodes
      .map((node) => {
        if (node.type === "text") return escape ? escapeText(node.text ?? "") : (node.text ?? "");
        if (node.type === "mention") return `@${String(node.attrs?.label ?? node.attrs?.id ?? "")}`;
        if (node.type === "entityTag") {
          // The id alone: the label was only for showing.
          const kind = String(node.attrs?.kind ?? "");
          const id = String(node.attrs?.id ?? "");
          return isTagKind(kind) && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? tagToken({ kind, id }) : "";
        }
        if (node.type === "hardBreak") return " ";
        return node.content ? serializeInline(node.content, MARK_ORDER, escape) : "";
      })
      .join("");
  }
  const [kind, ...rest] = order as [MarkKind, ...MarkKind[]];
  let out = "";
  let index = 0;
  while (index < nodes.length) {
    const first = nodes[index]!;
    const mark = first.type === "text" ? markOf(first, kind) : null;
    let end = index + 1;
    while (end < nodes.length) {
      const candidate = nodes[end]!;
      const candidateMark = candidate.type === "text" ? markOf(candidate, kind) : null;
      if (!sameMark(mark, candidateMark, kind)) break;
      end++;
    }
    const run = nodes.slice(index, end);
    if (mark) {
      // Whitespace at the edges of a run goes outside the markers, so "**bold **"
      // never happens and the stored text reads cleanly.
      const inner = serializeInline(run.map((n) => withoutMark(n, kind)), rest, escape);
      const leading = inner.match(/^\s*/)?.[0] ?? "";
      const trailing = inner.match(/\s*$/)?.[0] ?? "";
      const core = inner.slice(leading.length, inner.length - trailing.length);
      out += kind === "link" ? wrapRun(kind, mark, inner) : `${leading}${wrapRun(kind, mark, core)}${trailing}`;
    } else {
      out += serializeInline(run, rest, escape);
    }
    index = end;
  }
  return out;
}

function listItemText(item: DocNode): string {
  // An item holds one paragraph; anything nested is flattened onto the line.
  return (item.content ?? []).map((child) => serializeInline(child.content ?? [])).join(" ").trim();
}

/** The markup to store for what the composer shows. */
export function docToRichText(doc: DocNode): string {
  const lines: string[] = [];
  let previous: string | null = null;
  for (const block of doc.content ?? []) {
    let text: string;
    const pad = indentPrefix(Number(block.attrs?.indent) || 0);
    switch (block.type) {
      case "horizontalRule":
        text = "---";
        break;
      case "heading": {
        const level = Number(block.attrs?.level) === 1 ? 1 : 2;
        text = `${pad}${"#".repeat(level)} ${serializeInline(block.content ?? []).trim()}`;
        break;
      }
      case "bulletList":
        text = (block.content ?? []).map((item) => `${pad}- ${listItemText(item)}`).join("\n");
        break;
      case "taskList":
        text = (block.content ?? []).map((item) => `${pad}- [ ] ${listItemText(item)}`.trimEnd()).join("\n");
        break;
      case "orderedList": {
        const start = Number(block.attrs?.start) || 1;
        text = (block.content ?? []).map((item, i) => `${pad}${start + i}. ${listItemText(item)}`).join("\n");
        break;
      }
      default: {
        // Nothing on the line means nothing on the line: two spaces of indent
        // on an empty paragraph is trailing whitespace the parser has to trim
        // again, and the database has to store.
        const inline = serializeInline(block.content ?? []);
        text = inline ? `${pad}${escapeLineStart(inline)}` : "";
      }
    }
    // Two paragraphs in a row need a blank line between them, or the parser
    // would run them together into one; other blocks start their own line.
    if (previous === "paragraph" && block.type === "paragraph") lines.push("");
    lines.push(text);
    previous = block.type;
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export type { RichTextColor };

// ---------------------------------------------------------------------------
// Inline only: the form editor's small boxes

/**
 * A line of inline markup per paragraph and nothing else — bold, italic,
 * underline and links. The booking form editor's hints and notes are short
 * lines, so a "1." or a "- " at the start of one is the words, never a list.
 */
export function inlineTextToDoc(text: string): DocNode {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  return { type: "doc", content: lines.map((line) => paragraph(parseInline(line))) };
}

/** The other way: one line per paragraph, trailing empty lines dropped. */
export function docToInlineText(doc: DocNode): string {
  return (doc.content ?? [])
    // As typed, as these boxes always stored it: a short line of form text, never escaped.
    .map((block) => serializeInline(block.content ?? [], MARK_ORDER, false))
    .join("\n")
    .replace(/\s+$/, "");
}
