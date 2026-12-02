"use client";

import { Extension, getMarkRange, Mark, mergeAttributes, type Range } from "@tiptap/core";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import Mention from "@tiptap/extension-mention";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import type { SuggestionKeyDownProps, SuggestionProps } from "@tiptap/suggestion";
import { AtSign, Bold, ChevronLeft, ChevronRight, Ellipsis, ExternalLink, Heading, Heading1, Heading2, Indent, Italic, Link2, List, ListChecks, ListOrdered, Loader2, Minus, Outdent, Palette, Pencil, Trash2, Underline, Users } from "lucide-react";
import * as React from "react";
import { RICH_TEXT_COLOR_CLASSES } from "@/components/shared/rich-text";
import { TAG_ICONS, TAG_KIND_HEADINGS, TAG_KIND_WORDS } from "@/components/shared/tag-chip";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { SimpleTooltip } from "@/components/ui/tooltip";
import type { User } from "@/domain";
import { GROUP_MENTION_NAMES, GROUP_MENTIONS } from "@/domain";
import { isTagKind, MAX_INDENT, normalizeLinkHref, RICH_TEXT_COLORS, type RichTextColor, type TagKind, type TagRef } from "@/lib/rich-text";
import { docToRichText, richTextToDoc } from "@/lib/rich-text-doc";
import { cn } from "@/lib/utils";

/** The swatch shown in the colour menu, and the colour it writes. */
const SWATCHES: Record<RichTextColor, string> = {
  red: "bg-red-500",
  orange: "bg-orange-500",
  green: "bg-green-600",
  blue: "bg-blue-600",
  purple: "bg-purple-600",
  grey: "bg-gray-400",
};

const MENTION_CLASS = "rounded bg-blue-50 px-1 font-medium text-blue-700 dark:bg-navy-500/40 dark:text-navy-100";
const TAG_CLASS = "rounded bg-violet-50 px-1 font-medium text-violet-800 dark:bg-violet-500/15 dark:text-violet-200";

/** One row of the "#" picker. */
export interface TagPickerOption {
  kind: TagKind;
  id: string;
  label: string;
  context: string | null;
}

/** What "@" browses after a category is picked: people, or one kind of thing to tag. */
export type PickerScope = TagKind | "people";

/**
 * Tagging in a composer, in the "@" picker beside the people. The parent
 * searches (it knows the workspace and who is reading); the editor only says
 * what was typed and shows what came back.
 */
export interface RichTextTagging {
  /** What was typed after "@", or null once the picker closes. */
  setQuery: (query: string | null) => void;
  options: readonly TagPickerOption[];
  /** A search is on its way: the picker says so rather than "No matches". */
  loading: boolean;
  /** The name a tag already in the text shows here (editing a posted update). */
  labelOf: (ref: TagRef) => string | null | undefined;
  /** The categories offered before anything is typed, with how many of each (null: searched). */
  categories: readonly { kind: TagKind; count: number | null }[];
  /** The category being browsed, or null for everything. Back to null when the picker closes. */
  scope: PickerScope | null;
  setScope: (scope: PickerScope | null) => void;
}

const tagKey = (ref: TagRef) => `${ref.kind}:${ref.id}`;

export interface RichTextEditorProps {
  value: string;
  onChange: (value: string) => void;
  /** Cmd/Ctrl + Enter. */
  onSubmit?: () => void;
  people: readonly User[];
  placeholder?: string;
  rows?: number;
  ariaLabel: string;
  testId?: string;
  autoFocus?: boolean;
  className?: string;
  /**
   * Take the height the parent gives and scroll the writing, not the chrome.
   *
   * Without it the box grows with what is typed, which is what a comment
   * composer wants. A brief is pages long, and scrolling the toolbar and the
   * Save button off the top of a dialog is how you end up hunting for them.
   */
  fill?: boolean;
  /**
   * A one-line box with no toolbar: the resting state of a composer nobody is
   * writing in yet. The parent decides when it opens up.
   */
  compact?: boolean;
  /**
   * Offer the checklist button. Only where the ticks have somewhere to live —
   * an update. A "[ ]" line typed anywhere else still reads as a box.
   */
  checklist?: boolean;
  /** Offer "@all", "@task" and "@board" in the picker, after the people. */
  groupMentions?: boolean;
  /** Offer tags in the "@" picker, by category. Without it a tag already in the text still shows and saves. */
  tagging?: RichTextTagging | null;
}

/** Text colour from the fixed palette, stored as {c:red}…{/c}. */
const TextColor = Mark.create({
  name: "textColor",
  addAttributes() {
    return {
      color: {
        default: "grey",
        parseHTML: (element) => element.getAttribute("data-color"),
        renderHTML: (attributes) => {
          const color = attributes.color as RichTextColor;
          return { "data-color": color, class: RICH_TEXT_COLOR_CLASSES[color] ?? RICH_TEXT_COLOR_CLASSES.grey };
        },
      },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-color]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes), 0];
  },
});

/**
 * Tab moves a block in, Shift-Tab moves it back out.
 *
 * Indentation is the one thing a brief needs that plain paragraphs cannot say:
 * a follow-up question belongs *under* the question that opened it, and saying
 * so with an extra heading level would run out of levels by the second one.
 * Three steps is the ceiling (MAX_INDENT) — past that a document is drawing a
 * diagram, not writing a sentence.
 *
 * Inside a list Tab keeps the meaning it has everywhere else and nests the
 * item; a person who presses it there is not asking to shove the bullet
 * sideways.
 */
const BlockIndent = Extension.create({
  name: "blockIndent",
  addOptions() {
    return { types: ["paragraph", "heading", "bulletList", "orderedList", "taskList"] };
  },
  addGlobalAttributes() {
    return [
      {
        types: this.options.types as string[],
        attributes: {
          indent: {
            default: 0,
            parseHTML: (element: HTMLElement) => Number(element.getAttribute("data-indent")) || 0,
            renderHTML: (attributes: Record<string, unknown>) => {
              const indent = Number(attributes.indent) || 0;
              return indent ? { "data-indent": String(indent) } : {};
            },
          },
        },
      },
    ];
  },
  addKeyboardShortcuts() {
    const step = (delta: number) => (): boolean => {
      const editor = this.editor;
      if (editor.isActive("listItem")) return delta > 0 ? editor.commands.sinkListItem("listItem") : editor.commands.liftListItem("listItem");
      // A checklist is one level deep: Tab moves the whole list, like a paragraph.
      const types = this.options.types as string[];
      const type = types.find((name) => editor.isActive(name)) ?? "paragraph";
      const current = Number(editor.getAttributes(type).indent) || 0;
      const next = Math.min(MAX_INDENT, Math.max(0, current + delta));
      if (next === current) return delta > 0; // Tab is swallowed at the ceiling; Shift-Tab at zero is not.
      return editor.commands.updateAttributes(type, { indent: next });
    };
    return { Tab: step(1), "Shift-Tab": step(-1) };
  },
});

/** "@all", "@task", "@board" as picker rows: shaped like a person so the list can hold both. */
const GROUP_ROWS: User[] = GROUP_MENTIONS.map((group) => ({ id: `group:${group.key}`, displayName: group.key, firstName: group.key, jobTitle: group.hint, deactivatedAt: null }) as unknown as User);
const isGroupRow = (person: User) => person.id.startsWith("group:");

/** The picker's rows: the people who fit, then the groups whose word starts with what was typed. */
function rankMentions(people: readonly User[], rawQuery: string, groups: boolean, limit = 6): User[] {
  const found = rankPeople(people, rawQuery, limit);
  if (!groups) return found;
  const query = rawQuery.toLowerCase().trim();
  return [...found, ...GROUP_ROWS.filter((row) => row.displayName.startsWith(query))];
}

/** Ranks people for the "@" picker: a name that starts with what was typed comes first. */
function rankPeople(people: readonly User[], rawQuery: string, limit = 6): User[] {
  const query = rawQuery.toLowerCase().trim();
  const active = people.filter((person) => person.deactivatedAt === null);
  if (!query) return active.slice(0, limit);
  // Someone typing "@jun" means Jun, not the Junior Designer: a name that
  // starts with what was typed comes first, then any other name, and only
  // then a job title that happens to contain it.
  const rank = (person: User): number => {
    const name = person.displayName.toLowerCase();
    if (name.startsWith(query)) return 0;
    if (name.split(/\s+/).some((part) => part.startsWith(query))) return 1;
    if (name.includes(query)) return 2;
    if ((person.jobTitle ?? "").toLowerCase().includes(query)) return 3;
    return 4;
  };
  return active
    .map((person) => ({ person, rank: rank(person) }))
    .filter((entry) => entry.rank < 4)
    .sort((a, b) => a.rank - b.rank || a.person.displayName.localeCompare(b.person.displayName))
    .slice(0, limit)
    .map((entry) => entry.person);
}

type MentionState = { query: string; range: Range; command: (attrs: { id: string; label: string }) => void };
/** A row in the "@" picker: a person, a category to browse, or something to tag. */
export type PickerRow = { type: "person"; person: User } | { type: "category"; scope: PickerScope; count: number | null } | { type: "option"; option: TagPickerOption };

/** The tallest the "@" picker grows, where there is room for it. */
const PICKER_MAX_HEIGHT = 420;

/** People shown before the categories, and beside what is typed: enough to reach someone quickly, few enough to keep the list short. */
const QUICK_PEOPLE = 4;

/**
 * A tag in the composer. A mention node of its own type, so the two stored
 * forms never meet: it is written back as {#kind:id}, and its label is only
 * what it shows here. It is put in by the "@" picker; "#" opens nothing.
 */
const EntityTag = Mention.extend({
  name: "entityTag",
  addAttributes() {
    return {
      ...this.parent?.(),
      kind: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-kind"),
        renderHTML: (attributes: Record<string, unknown>) => (attributes.kind ? { "data-kind": String(attributes.kind) } : {}),
      },
    };
  },
});

function tagText(attrs: Record<string, unknown>): string {
  const kind = String(attrs.kind ?? "");
  return `#${String(attrs.label ?? "") || (isTagKind(kind) ? TAG_KIND_WORDS[kind] : "tag")}`;
}
type LinkCardState = { href: string; from: number; to: number; left: number; top: number };

/**
 * The update composer: a small WYSIWYG editor. Bold shows as bold while you
 * type, lists are real lists, links are underlined, and a name picker appears
 * as soon as you type "@". What is stored is still the plain markup that
 * ./rich-text.ts reads, so nothing about posted updates changes.
 */
export function RichTextEditor({ value, onChange, onSubmit, people, placeholder, rows = 3, ariaLabel, testId, autoFocus, className, fill, compact = false, checklist = false, groupMentions = false, tagging = null }: RichTextEditorProps) {
  const [mention, setMention] = React.useState<MentionState | null>(null);
  const [highlighted, setHighlighted] = React.useState(0);
  // One toolbar menu open at a time: the headings, the lists, the colours, or the rest.
  const [menu, setMenu] = React.useState<"heading" | "list" | "color" | "more" | null>(null);
  const toolbarRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!menu) return;
    const away = (event: MouseEvent) => {
      if (!toolbarRef.current?.contains(event.target as Node)) setMenu(null);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [menu]);
  const toggleMenu = (which: NonNullable<typeof menu>) => setMenu((open) => (open === which ? null : which));
  /** A menu's choice: done, and the menu closes. */
  const run = (action: () => void) => () => {
    action();
    setMenu(null);
  };
  const [linkOpen, setLinkOpen] = React.useState(false);

  // The extensions are created once, so anything they call goes through a ref.
  const onSubmitRef = React.useRef(onSubmit);
  const peopleRef = React.useRef(people);
  const mentionRef = React.useRef<MentionState | null>(null);
  const highlightedRef = React.useRef(0);
  const dismissedRef = React.useRef(false);
  const mentionNames = React.useMemo(() => [...people.map((person) => person.displayName), ...(groupMentions ? GROUP_MENTION_NAMES : [])], [people, groupMentions]);
  const groupsRef = React.useRef(groupMentions);
  const namesRef = React.useRef(mentionNames);
  const taggingRef = React.useRef(tagging);
  const rowsRef = React.useRef<readonly PickerRow[]>([]);
  const pickRef = React.useRef<(row: PickerRow) => void>(() => undefined);
  /** Names of the tags picked here, so a tag keeps its name if the text is set again. */
  const tagLabelsRef = React.useRef(new Map<string, string>());
  // Read when the editor is created, and on any later setContent.
  const tagLabel = React.useCallback((ref: TagRef) => tagLabelsRef.current.get(tagKey(ref)) ?? taggingRef.current?.labelOf(ref) ?? null, []);
  React.useLayoutEffect(() => {
    onSubmitRef.current = onSubmit;
    peopleRef.current = people;
    mentionRef.current = mention;
    highlightedRef.current = highlighted;
    namesRef.current = mentionNames;
    groupsRef.current = groupMentions;
    taggingRef.current = tagging;
  });

  const extensions = React.useMemo(
    () => [
      StarterKit.configure({
        heading: { levels: [1, 2] },
        hardBreak: false,
        blockquote: false,
        code: false,
        codeBlock: false,
        strike: false,
        dropcursor: false,
        gapcursor: false,
        link: {
          openOnClick: false,
          autolink: true,
          linkOnPaste: true,
          defaultProtocol: "https",
          HTMLAttributes: { rel: "noreferrer noopener", target: "_blank" },
        },
      }),
      TextColor,
      // One level, no nesting: the ticks are kept by each box's words (checklistKey), not by where it sits.
      TaskList,
      TaskItem.configure({ nested: false }),
      BlockIndent,
      Placeholder.configure({ placeholder: placeholder ?? "" }),
      Extension.create({
        name: "submitShortcut",
        addKeyboardShortcuts() {
          return {
            "Mod-Enter": () => {
              onSubmitRef.current?.();
              return true;
            },
          };
        },
      }),
      Mention.configure({
        HTMLAttributes: { class: MENTION_CLASS, "data-testid": "mention" },
        renderText: ({ node }) => `@${node.attrs.label ?? node.attrs.id}`,
        deleteTriggerWithBackspace: true,
        suggestion: {
          char: "@",
          allowSpaces: true,
          // The rows are worked out while rendering (people, categories, tags); the query and the range are what count here.
          items: () => [],
          render: () => {
            const show = (props: SuggestionProps<User>) => {
              if (dismissedRef.current) return;
              if (mentionRef.current?.query !== props.query) setHighlighted(0);
              setMention({ query: props.query, range: props.range, command: props.command });
              taggingRef.current?.setQuery(props.query);
            };
            const close = () => {
              setMention(null);
              taggingRef.current?.setQuery(null);
            };
            return {
              onStart: (props) => {
                dismissedRef.current = false;
                show(props);
              },
              onUpdate: show,
              onExit: () => {
                dismissedRef.current = false;
                close();
              },
              onKeyDown: ({ event }: SuggestionKeyDownProps) => {
                const current = mentionRef.current;
                const rows = rowsRef.current;
                const scope = taggingRef.current?.scope;
                if (!current) return false;
                if (event.key === "Escape") {
                  dismissedRef.current = true;
                  close();
                  return true;
                }
                // Backspace on nothing typed steps back out of a category before it takes the "@".
                if (event.key === "Backspace" && current.query === "" && scope) {
                  taggingRef.current?.setScope(null);
                  setHighlighted(0);
                  return true;
                }
                if (rows.length === 0) return false;
                if (event.key === "ArrowDown") {
                  setHighlighted((index) => (index + 1) % rows.length);
                  return true;
                }
                if (event.key === "ArrowUp") {
                  setHighlighted((index) => (index - 1 + rows.length) % rows.length);
                  return true;
                }
                if (event.key === "Enter" || event.key === "Tab") {
                  pickRef.current(rows[Math.min(highlightedRef.current, rows.length - 1)]!);
                  return true;
                }
                return false;
              },
            };
          },
        },
      }),
      EntityTag.configure({
        HTMLAttributes: { class: TAG_CLASS, "data-testid": "tag-chip-editor" },
        renderText: ({ node }) => tagText(node.attrs),
        // The attributes come merged (class, data-type, data-id, data-kind).
        renderHTML: ({ options, node }) => ["span", options.HTMLAttributes, tagText(node.attrs)],
        deleteTriggerWithBackspace: true,
        // Tags are put in from the "@" picker. "#" stays a character: a hashtag is words.
        suggestion: { char: "#", allow: () => false, items: () => [] },
      }),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- placeholder is fixed for the life of a composer
    [],
  );

  const editor = useEditor(
    {
      immediatelyRender: false,
      extensions,
      // Nothing has been picked yet when it is created: the names come from the reader's lookup alone.
      content: richTextToDoc(value, mentionNames, tagging?.labelOf),
      autofocus: autoFocus ? "end" : false,
      onUpdate: ({ editor }) => onChange(docToRichText(editor.getJSON())),
      editorProps: {
        attributes: {
          class: "w-full px-3 py-2.5 text-[13px] transition-[min-height] duration-200 ease-out focus:outline-none motion-reduce:transition-none",
          // Through a variable, so a compact composer can take the height down
          // to one line without rebuilding the editor.
          style: `min-height: var(--rte-min-height, ${rows * 1.5 + 1.25}rem)`,
          role: "textbox",
          "aria-multiline": "true",
          "aria-label": ariaLabel,
          ...(testId ? { "data-testid": testId } : {}),
        },
      },
    },
    [extensions],
  );

  // When the value is changed from outside (cleared after posting, say), show it.
  React.useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (docToRichText(editor.getJSON()) === value) return;
    editor.commands.setContent(richTextToDoc(value, namesRef.current, tagLabel), { emitUpdate: false });
  }, [editor, value, tagLabel]);

  // A tag already in the text shows its kind until its name has been read; then its name.
  const labelOf = tagging?.labelOf;
  React.useEffect(() => {
    if (!editor || editor.isDestroyed || !labelOf) return;
    const tr = editor.state.tr;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name !== "entityTag" || node.attrs.label) return;
      const kind = String(node.attrs.kind ?? "");
      const label = isTagKind(kind) ? labelOf({ kind, id: String(node.attrs.id ?? "") }) : null;
      if (label) tr.setNodeMarkup(pos, undefined, { ...node.attrs, label });
    });
    if (tr.docChanged) editor.view.dispatch(tr.setMeta("addToHistory", false));
  }, [editor, labelOf]);

  const EMPTY_STATE = { bold: false, italic: false, underline: false, h1: false, h2: false, bullets: false, numbers: false, tasks: false, link: false, indent: 0, color: null as RichTextColor | null };
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e?.isActive("bold") ?? false,
      italic: e?.isActive("italic") ?? false,
      underline: e?.isActive("underline") ?? false,
      h1: e?.isActive("heading", { level: 1 }) ?? false,
      h2: e?.isActive("heading", { level: 2 }) ?? false,
      bullets: e?.isActive("bulletList") ?? false,
      numbers: e?.isActive("orderedList") ?? false,
      tasks: e?.isActive("taskList") ?? false,
      indent: Number(e?.getAttributes(e?.isActive("heading") ? "heading" : "paragraph").indent) || 0,
      link: e?.isActive("link") ?? false,
      color: (e?.getAttributes("textColor").color as RichTextColor | undefined) ?? null,
    }),
  }) ?? EMPTY_STATE;

  /**
   * The small card under a link, offering to edit or remove it.
   *
   * Shown on hover and on hover alone. It used to appear whenever the caret sat
   * inside a link too, which meant that after clicking near one it stayed on
   * screen with nothing to dismiss it — floating over whatever was underneath,
   * and following nothing. Editing the link the caret is in is what the
   * toolbar's Link button already does, so nothing is lost by leaving the card
   * to the mouse.
   */
  const rootRef = React.useRef<HTMLDivElement>(null);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const [linkCard, setLinkCard] = React.useState<LinkCardState | null>(null);
  const overCardRef = React.useRef(false);
  const hideTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelHide = () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = null;
  };
  /**
   * A moment's grace before it goes, so the pointer can travel the few pixels
   * from the link to the card without it vanishing on the way.
   */
  const hideSoon = React.useCallback(() => {
    cancelHide();
    hideTimer.current = setTimeout(() => {
      if (!overCardRef.current) setLinkCard(null);
    }, 220);
  }, []);

  const cardFor = React.useCallback(
    (from: number, to: number): LinkCardState | null => {
      // Measured against the outer wrapper, not the writing area: that area
      // scrolls and clips its overflow, so a card placed inside it slid under
      // the toolbar and off the bottom edge.
      const host = rootRef.current;
      if (!editor || !host) return null;
      const box = host.getBoundingClientRect();
      const href = String(editor.state.doc.rangeHasMark(from, to, editor.schema.marks.link!) ? (editor.state.doc.resolve(from + 1).marks().find((m) => m.type.name === "link")?.attrs.href ?? "") : "");
      if (!href) return null;
      const start = editor.view.coordsAtPos(from);
      const end = editor.view.coordsAtPos(to);
      // `coordsAtPos` answers in viewport pixels; `left`/`top` are written in
      // the element's own. A dialog opens with a zoom transform on it, so those
      // two are not the same unit and the card landed a line too high, on top
      // of the link it was pointing at. Convert through the scale in force.
      const scale = host.offsetWidth ? box.width / host.offsetWidth : 1;
      const own = (value: number) => (scale > 0 ? value / scale : value);
      return { href, from, to, left: Math.max(0, own(start.left - box.left)), top: own(end.bottom - box.top) + 4 };
    },
    [editor],
  );

  // The card is anchored to a place in the text, so a selection change or a
  // scroll leaves it pointing at nothing. Take it away rather than chase it.
  React.useEffect(() => {
    if (!editor) return;
    const drop = () => setLinkCard(null);
    editor.on("selectionUpdate", drop);
    const host = contentRef.current;
    host?.addEventListener("scroll", drop, { passive: true });
    return () => {
      editor.off("selectionUpdate", drop);
      host?.removeEventListener("scroll", drop);
      cancelHide();
    };
  }, [editor]);

  const onContentMouseOver = (event: React.MouseEvent) => {
    if (!editor) return;
    const anchor = (event.target as HTMLElement).closest("a");
    if (!anchor || !contentRef.current?.contains(anchor)) return;
    const pos = editor.view.posAtDOM(anchor, 0);
    const $pos = editor.state.doc.resolve(Math.min(pos + 1, editor.state.doc.content.size));
    const range = getMarkRange($pos, editor.schema.marks.link!);
    if (!range) return;
    cancelHide();
    setLinkCard(cardFor(range.from, range.to));
  };

  const onContentMouseLeave = () => hideSoon();

  const editLink = () => {
    if (!editor || !linkCard) return;
    editor.chain().focus().setTextSelection({ from: linkCard.from, to: linkCard.to }).run();
    setLinkOpen(true);
    setLinkCard(null);
  };

  const removeLink = () => {
    if (!editor || !linkCard) return;
    editor.chain().focus().setTextSelection({ from: linkCard.from, to: linkCard.to }).unsetLink().run();
    setLinkCard(null);
  };

  /** The toolbar's @ button: types the "@" that opens the picker, after a space if the word before needs one. */
  const startPicker = () => {
    if (!editor) return;
    const { from } = editor.state.selection;
    const before = from > 1 ? editor.state.doc.textBetween(from - 1, from, " ", " ") : "";
    editor.chain().focus().insertContent(before && !/\s/.test(before) ? " @" : "@").run();
  };

  const setScope = (scope: PickerScope | null) => {
    tagging?.setScope(scope);
    setHighlighted(0);
  };

  const pick = (row: PickerRow) => {
    if (!mention) return;
    if (row.type === "category") return setScope(row.scope);
    if (row.type === "person") {
      mention.command({ id: row.person.id, label: row.person.displayName });
      setMention(null);
      return;
    }
    const { option } = row;
    tagLabelsRef.current.set(tagKey(option), option.label);
    editor
      ?.chain()
      .focus()
      .insertContentAt(mention.range, [
        { type: "entityTag", attrs: { id: option.id, label: option.label, kind: option.kind } },
        { type: "text", text: " " },
      ])
      .run();
    setMention(null);
  };

  // The rows. Without tagging: the people who fit. With it, before anything is
  // typed: a few people, then the categories; typed: a few people, then a few
  // of each kind; inside a category: that alone.
  const scope = tagging ? tagging.scope : null;
  const query = mention?.query ?? "";
  const activePeople = people.filter((person) => person.deactivatedAt === null).length;
  const pickerRows: PickerRow[] = (() => {
    if (!mention) return [];
    const person = (p: User): PickerRow => ({ type: "person", person: p });
    if (!tagging || scope === "people") return rankMentions(people, query, groupMentions, tagging ? people.length : 6).map(person);
    if (scope) return tagging.options.map((option): PickerRow => ({ type: "option", option }));
    // "@all", "@task" and "@board" come up when typed; before that they wait under People.
    const quick = rankMentions(people, query, groupMentions && query.trim() !== "", QUICK_PEOPLE).map(person);
    if (query.trim() === "") {
      return [
        ...quick,
        ...(activePeople > 0 ? [{ type: "category", scope: "people", count: activePeople } satisfies PickerRow] : []),
        ...tagging.categories.map((category): PickerRow => ({ type: "category", scope: category.kind, count: category.count })),
      ];
    }
    return [...quick, ...tagging.options.map((option): PickerRow => ({ type: "option", option }))];
  })();
  React.useLayoutEffect(() => {
    rowsRef.current = pickerRows;
    pickRef.current = pick;
  });
  const pickerLoading = !!tagging?.loading && !!mention && scope !== "people";
  // Open while there is something to show or still to come. An "@" in a
  // sentence runs on past the first space; once nothing fits, it is words.
  const pickerOpen = !!mention && (pickerRows.length > 0 || pickerLoading || !!scope);

  /**
   * The picker floats in its own layer, anchored to the box: above it where
   * the window has room, else below, and never taller than that room. Drawn
   * inside the box's own container, a panel or pop-up could cut it off.
   */

  return (
    <Popover open={pickerOpen}>
    <PopoverAnchor asChild>
    <div ref={rootRef} className={cn("rich-text-editor relative", fill && "flex min-h-0 flex-col", className)} style={compact ? ({ "--rte-min-height": "2.5rem" } as React.CSSProperties) : undefined} data-compact={compact || undefined}>
      <div className={cn("overflow-hidden rounded-lg border border-border bg-card transition-[border-color,box-shadow] duration-150 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20", fill && "flex min-h-0 flex-1 flex-col")}>
      {/* One row: what is used most stands on its own, the rest folds into small menus. */}
      <div
        ref={toolbarRef}
        className={cn("flex flex-wrap items-center gap-0.5 border-b border-border/60 bg-surface/50 px-1.5 py-1", fill && "shrink-0", compact && "hidden")}
        role="toolbar"
        aria-label="Formatting"
      >
        <ToolButton label="Bold" pressed={state.bold} onClick={() => editor?.chain().focus().toggleBold().run()} testId="format-bold">
          <Bold className="size-3.5" />
        </ToolButton>
        <ToolButton label="Italic" pressed={state.italic} onClick={() => editor?.chain().focus().toggleItalic().run()} testId="format-italic">
          <Italic className="size-3.5" />
        </ToolButton>
        <ToolButton label="Underline" pressed={state.underline} onClick={() => editor?.chain().focus().toggleUnderline().run()} testId="format-underline">
          <Underline className="size-3.5" />
        </ToolButton>
        <ToolMenu
          open={menu === "heading"}
          trigger={
            <ToolButton label="Heading" pressed={state.h1 || state.h2 || menu === "heading"} onClick={() => toggleMenu("heading")} testId="format-heading-menu">
              {state.h2 ? <Heading2 className="size-3.5" /> : state.h1 ? <Heading1 className="size-3.5" /> : <Heading className="size-3.5" />}
            </ToolButton>
          }
        >
          {/* Body is neither of them pressed: pressing the one that is on turns it back. */}
          <ToolButton label="Heading" pressed={state.h1} onClick={run(() => editor?.chain().focus().toggleHeading({ level: 1 }).run())} testId="format-h1">
            <Heading1 className="size-3.5" />
          </ToolButton>
          <ToolButton label="Subheading" pressed={state.h2} onClick={run(() => editor?.chain().focus().toggleHeading({ level: 2 }).run())} testId="format-h2">
            <Heading2 className="size-3.5" />
          </ToolButton>
        </ToolMenu>
        <ToolMenu
          open={menu === "list"}
          trigger={
            <ToolButton label="List" pressed={state.bullets || state.numbers || state.tasks || menu === "list"} onClick={() => toggleMenu("list")} testId="format-list-menu">
              {state.numbers ? <ListOrdered className="size-3.5" /> : state.tasks ? <ListChecks className="size-3.5" /> : <List className="size-3.5" />}
            </ToolButton>
          }
        >
          <ToolButton label="Bulleted list" pressed={state.bullets} onClick={run(() => editor?.chain().focus().toggleBulletList().run())} testId="format-bullets">
            <List className="size-3.5" />
          </ToolButton>
          <ToolButton label="Numbered list" pressed={state.numbers} onClick={run(() => editor?.chain().focus().toggleOrderedList().run())} testId="format-numbers">
            <ListOrdered className="size-3.5" />
          </ToolButton>
          {checklist && (
            <ToolButton label="Checklist" pressed={state.tasks} onClick={run(() => editor?.chain().focus().toggleTaskList().run())} testId="format-checklist">
              <ListChecks className="size-3.5" />
            </ToolButton>
          )}
        </ToolMenu>
        <span aria-hidden className="mx-0.5 h-4 w-px bg-border/70" />
        <Popover open={linkOpen} onOpenChange={setLinkOpen}>
          <PopoverAnchor asChild>
            <span className="inline-flex">
              <ToolButton label="Link" pressed={state.link || linkOpen} onClick={() => setLinkOpen((open) => !open)} testId="format-link">
                <Link2 className="size-3.5" />
              </ToolButton>
            </span>
          </PopoverAnchor>
          {editor && linkOpen && <LinkPopover editor={editor} onClose={() => setLinkOpen(false)} />}
        </Popover>
        {(people.length > 0 || tagging) && (
          <ToolButton label={tagging ? "Mention or tag" : "Mention"} onClick={startPicker} testId="format-mention">
            <AtSign className="size-3.5" />
          </ToolButton>
        )}
        <ToolMenu
          open={menu === "color"}
          trigger={
            <ToolButton label="Colour" onClick={() => toggleMenu("color")} testId="format-color" pressed={menu === "color" || !!state.color}>
              <Palette className="size-3.5" />
            </ToolButton>
          }
        >
          <div className="flex items-center gap-1 px-0.5" data-testid="color-palette">
            {RICH_TEXT_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={color}
                aria-pressed={state.color === color}
                data-testid={`color-${color}`}
                onClick={() => {
                  setMenu(null);
                  editor?.chain().focus().setMark("textColor", { color }).run();
                }}
                className={cn(
                  "size-4 rounded-full ring-offset-1 ring-offset-popover transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-ring",
                  SWATCHES[color],
                  state.color === color && "ring-2 ring-ring",
                )}
              />
            ))}
            <button
              type="button"
              aria-label="No colour"
              data-testid="color-none"
              onClick={() => {
                setMenu(null);
                editor?.chain().focus().unsetMark("textColor").run();
              }}
              className="size-4 rounded-full border border-border bg-transparent transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-ring"
            />
          </div>
        </ToolMenu>
        <ToolMenu
          open={menu === "more"}
          align="end"
          trigger={
            <ToolButton label="More" pressed={menu === "more" || state.indent > 0} onClick={() => toggleMenu("more")} testId="format-more">
              <Ellipsis className="size-3.5" />
            </ToolButton>
          }
        >
          {/* Tab and Shift-Tab do the same thing; these are here because nothing
              about a toolbar says that Tab is a formatting key. */}
          <ToolButton label="Move out" onClick={run(() => editor?.commands.keyboardShortcut("Shift-Tab"))} testId="format-outdent">
            <Outdent className="size-3.5" />
          </ToolButton>
          <ToolButton label="Move in" pressed={state.indent > 0} onClick={run(() => editor?.commands.keyboardShortcut("Tab"))} testId="format-indent">
            <Indent className="size-3.5" />
          </ToolButton>
          <ToolButton label="Separator" onClick={run(() => editor?.chain().focus().setHorizontalRule().run())} testId="format-rule">
            <Minus className="size-3.5" />
          </ToolButton>
        </ToolMenu>
      </div>

      <div ref={contentRef} className={cn("relative", fill && "scrollbar-thin min-h-0 flex-1 overflow-y-auto")} onMouseOver={onContentMouseOver} onMouseLeave={onContentMouseLeave}>
        <EditorContent editor={editor} />
      </div>
      </div>

      {linkCard && !linkOpen && (
        <div
          role="group"
          aria-label="Link"
          data-testid="link-card"
          onMouseEnter={() => {
            overCardRef.current = true;
            cancelHide();
          }}
          onMouseLeave={() => {
            overCardRef.current = false;
            hideSoon();
          }}
          style={{ left: linkCard.left, top: linkCard.top }}
          className="absolute z-50 flex max-w-72 items-center gap-1 rounded-lg border border-border/70 bg-popover p-1 text-2xs shadow-lg"
        >
          <a
            href={linkCard.href}
            target="_blank"
            rel="noreferrer noopener"
            className="flex min-w-0 items-center gap-1 rounded px-1.5 py-1 text-ring hover:bg-accent"
            title={linkCard.href}
          >
            <ExternalLink className="size-3 shrink-0" />
            <span className="truncate">{linkCard.href.replace(/^https?:\/\//, "")}</span>
          </a>
          <span aria-hidden className="h-4 w-px bg-border/70" />
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={editLink} data-testid="link-card-edit" className="flex items-center gap-1 rounded px-1.5 py-1 hover:bg-accent">
            <Pencil className="size-3" /> Edit
          </button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={removeLink} data-testid="link-card-remove" className="flex items-center gap-1 rounded px-1.5 py-1 text-destructive hover:bg-accent">
            <Trash2 className="size-3" /> Remove
          </button>
        </div>
      )}
    </div>
    </PopoverAnchor>
      {pickerOpen && (
        <PopoverContent
          side="top"
          align="start"
          collisionPadding={8}
          // The typing stays in the box: the picker never takes the focus, and the box decides when it closes.
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onInteractOutside={(event) => {
            if (rootRef.current?.contains(event.target as Node)) event.preventDefault();
          }}
          // The layer hears Escape before the editor does (and the editor then ignores it): it closes the picker
          // here, as the editor's own Escape would, and goes no further (a pop-up around the box stays open).
          onEscapeKeyDown={(event) => {
            event.preventDefault();
            dismissedRef.current = true;
            setMention(null);
            taggingRef.current?.setQuery(null);
          }}
          className="w-(--radix-popover-trigger-width) min-w-64 overflow-visible p-0"
          data-testid="mention-layer"
        >
          <Picker
            rows={pickerRows}
            scope={scope}
            loading={pickerLoading}
            highlighted={Math.min(highlighted, Math.max(0, pickerRows.length - 1))}
            floating
            maxHeight={`min(${PICKER_MAX_HEIGHT}px, var(--radix-popover-content-available-height))`}
            onHighlight={setHighlighted}
            onPick={pick}
            onBack={() => setScope(null)}
          />
        </PopoverContent>
      )}
    </Popover>
  );
}

const SCOPE_HEADINGS: Record<PickerScope, string> = { people: "People", ...TAG_KIND_HEADINGS };

/**
 * The "@" picker: people first, then categories (before anything is typed) or
 * things to tag grouped by kind, and a line saying a search is on its way.
 * Inside a category, a back row and that alone. `inline` draws it in place
 * (a Links cell's editor) instead of floating over the composer.
 */
export function Picker({
  rows,
  scope,
  loading,
  highlighted,
  below = false,
  maxHeight,
  inline = false,
  floating = false,
  label = "People and things to tag",
  testId = "mention-list",
  onHighlight,
  onPick,
  onBack,
}: {
  rows: readonly PickerRow[];
  scope: PickerScope | null;
  loading: boolean;
  highlighted: number;
  below?: boolean;
  maxHeight: number | string;
  inline?: boolean;
  /** Inside a layer of its own (the composer's PopoverContent), which draws the frame. */
  floating?: boolean;
  label?: string;
  testId?: string;
  onHighlight: (index: number) => void;
  onPick: (row: PickerRow) => void;
  onBack: () => void;
}) {
  const rowClass = (index: number) => cn("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px]", index === highlighted ? "bg-accent" : "hover:bg-accent/60");
  // Choosing must not blur the editor first. Deliberately mousemove, not
  // mouseenter: the list opens under wherever the cursor was left, and an idle
  // mouse must not steal the highlight from the keyboard.
  const handlers = (row: PickerRow, index: number) => ({
    onMouseDown: (event: React.MouseEvent) => {
      event.preventDefault();
      onPick(row);
    },
    onMouseMove: () => onHighlight(index),
  });
  // The highlighted row stays in view as the arrow keys move past the edge of the list.
  const listRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    listRef.current?.querySelector('[role="option"][aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [highlighted, rows.length]);
  return (
    <div
      ref={listRef}
      style={{ maxHeight }}
      className={cn(
        "scrollbar-thin overflow-y-auto overscroll-contain",
        inline ? "-mx-1" : floating ? "p-1" : cn("absolute right-0 left-0 z-30 rounded-xl border border-border/70 bg-popover p-1 shadow-lg", below ? "top-full mt-1" : "bottom-full mb-1"),
      )}
      role="listbox"
      aria-label={label}
      aria-busy={loading || undefined}
      data-testid={testId}
      data-scope={scope ?? undefined}
    >
      {scope && (
        <button
          type="button"
          onMouseDown={(event) => {
            event.preventDefault();
            onBack();
          }}
          className="flex w-full items-center gap-1 rounded-lg px-1.5 py-1 text-left text-2xs font-medium text-muted-foreground hover:bg-accent/60 hover:text-foreground"
          data-testid="tag-scope-back"
        >
          <ChevronLeft className="size-3.5" aria-hidden /> {SCOPE_HEADINGS[scope]}
        </button>
      )}
      {rows.map((row, index) => {
        const previous = rows[index - 1];
        // A line between the people and what follows them, when nothing else heads it.
        const rule = !scope && previous?.type === "person" && row.type === "category";
        if (row.type === "person") {
          const { person } = row;
          return (
            <button key={person.id} type="button" role="option" aria-selected={index === highlighted} data-testid="mention-option" {...handlers(row, index)} className={rowClass(index)}>
              {isGroupRow(person) ? (
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/12 text-primary" aria-hidden>
                  <Users className="size-3" />
                </span>
              ) : (
                <UserAvatar user={person} size="xs" tooltip={false} />
              )}
              <span className="min-w-0 flex-1 truncate">{person.displayName}</span>
              {person.jobTitle && <span className="hidden truncate text-2xs text-muted-foreground sm:block">{person.jobTitle}</span>}
            </button>
          );
        }
        if (row.type === "category") {
          const Icon = row.scope === "people" ? AtSign : TAG_ICONS[row.scope];
          return (
            <React.Fragment key={`category:${row.scope}`}>
              {rule && <div aria-hidden className="mx-2 my-1 h-px bg-border/70" />}
              <button type="button" role="option" aria-selected={index === highlighted} data-testid="tag-category" data-kind={row.scope} {...handlers(row, index)} className={rowClass(index)}>
                <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{SCOPE_HEADINGS[row.scope]}</span>
                {row.count !== null && <span className="text-2xs text-muted-foreground tabular-nums">{row.count}</span>}
                <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            </React.Fragment>
          );
        }
        const { option } = row;
        const Icon = TAG_ICONS[option.kind];
        const heading = !scope && (previous?.type !== "option" || previous.option.kind !== option.kind);
        return (
          <React.Fragment key={`${option.kind}:${option.id}`}>
            {heading && <div className="px-2 pt-1.5 pb-0.5 text-2xs font-medium text-muted-foreground">{TAG_KIND_HEADINGS[option.kind]}</div>}
            <button type="button" role="option" aria-selected={index === highlighted} data-testid="tag-option" data-kind={option.kind} {...handlers(row, index)} className={rowClass(index)}>
              <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
              {option.context && <span className="hidden max-w-[45%] truncate text-2xs text-muted-foreground sm:block">{option.context}</span>}
            </button>
          </React.Fragment>
        );
      })}
      {loading ? (
        <div className="flex items-center gap-2 px-2 py-1.5 text-2xs text-muted-foreground" data-testid="tag-list-loading">
          <Loader2 className="size-3.5 animate-spin" aria-hidden /> Searching…
        </div>
      ) : (
        rows.length === 0 && (
          <div className="px-2 py-1.5 text-2xs text-muted-foreground" data-testid="tag-list-empty">
            No matches
          </div>
        )
      )}
    </div>
  );
}

/**
 * The small window the Link button opens. It checks the address is a real
 * web or mail address before anything is inserted, and can take a link off.
 */
function LinkPopover({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const existingHref = (editor.getAttributes("link").href as string | undefined) ?? "";
  const { from, to, empty } = editor.state.selection;
  const selectedText = empty ? "" : editor.state.doc.textBetween(from, to, " ");
  const needsLabel = empty && !existingHref;

  const [href, setHref] = React.useState(existingHref);
  const [label, setLabel] = React.useState(selectedText);
  const [touched, setTouched] = React.useState(false);

  const normalized = normalizeLinkHref(href);
  const invalid = normalized === null;
  // Only complain once the person has finished with the field or tried to
  // apply; a half-typed address is not a mistake yet.
  const showError = invalid && touched;

  const apply = () => {
    setTouched(true);
    if (!normalized) return;
    const chain = editor.chain().focus();
    if (existingHref || !empty) {
      chain.extendMarkRange("link").setLink({ href: normalized }).run();
    } else {
      const text = label.trim() || normalized;
      // The space after the link is a plain text node, so typing on continues outside the link.
      chain
        .insertContent([
          { type: "text", text, marks: [{ type: "link", attrs: { href: normalized } }] },
          { type: "text", text: " " },
        ])
        .run();
    }
    onClose();
  };

  const remove = () => {
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
    onClose();
  };

  return (
    <PopoverContent
      align="start"
      className="w-72 p-3"
      data-testid="link-popover"
      onOpenAutoFocus={(event) => {
        // Put the caret in the address field straight away.
        event.preventDefault();
        (event.currentTarget as HTMLElement | null)?.querySelector<HTMLInputElement>("[data-testid=link-href]")?.focus();
      }}
    >
      {/* Not a <form>: the composer around the editor is one already, and a
          submit bubbling up through the portal would post the update instead. */}
      <div
        className="space-y-2.5"
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          event.stopPropagation();
          apply();
        }}
      >
        <div className="grid gap-1">
          <Label htmlFor="link-href" className="text-2xs">
            Address
          </Label>
          <Input
            id="link-href"
            value={href}
            onChange={(event) => setHref(event.target.value)}
            onBlur={() => href.trim() && setTouched(true)}
            placeholder="https://example.com"
            aria-invalid={showError ? true : undefined}
            className="h-8 text-[13px]"
            data-testid="link-href"
            autoComplete="off"
            spellCheck={false}
          />
          {showError ? (
            <p className="text-2xs text-destructive" role="alert" data-testid="link-error">
              {href.trim() ? "That is not a web address. Try something like https://example.com" : "Enter a web address such as https://example.com"}
            </p>
          ) : normalized && normalized !== href.trim() ? (
            <p className="text-2xs text-muted-foreground">Will link to {normalized}</p>
          ) : null}
        </div>
        {needsLabel && (
          <div className="grid gap-1">
            <Label htmlFor="link-label" className="text-2xs">
              Text to show
            </Label>
            <Input id="link-label" value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Optional" className="h-8 text-[13px]" data-testid="link-label" />
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          {existingHref ? (
            <Button type="button" variant="ghost" size="sm" onClick={remove} data-testid="link-remove">
              <Trash2 /> Remove
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-1.5">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="button" size="sm" onClick={apply} data-testid="link-apply">
              {existingHref ? "Save" : "Add link"}
            </Button>
          </div>
        </div>
      </div>
    </PopoverContent>
  );
}

/** A toolbar button that opens a small row of more buttons under it. */
function ToolMenu({ open, trigger, align = "start", children }: { open: boolean; trigger: React.ReactNode; align?: "start" | "end"; children: React.ReactNode }) {
  return (
    <div className="relative">
      {trigger}
      {open && (
        <div role="group" className={cn("absolute top-full z-20 mt-1 flex items-center gap-0.5 rounded-lg border border-border/70 bg-popover p-1 shadow-lg", align === "end" ? "right-0" : "left-0")}>
          {children}
        </div>
      )}
    </div>
  );
}

function ToolButton({ label, onClick, children, testId, pressed }: { label: string; onClick: () => void; children: React.ReactNode; testId: string; pressed?: boolean }) {
  return (
    <SimpleTooltip label={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        data-testid={testId}
        // mousedown, not click, so the editor's selection is not lost first.
        onMouseDown={(event) => {
          event.preventDefault();
          onClick();
        }}
        className={cn(
          "flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
          pressed && "bg-accent text-foreground",
        )}
      >
        {children}
      </button>
    </SimpleTooltip>
  );
}
