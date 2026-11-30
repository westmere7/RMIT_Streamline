"use client";

import { Extension, getMarkRange, Mark, mergeAttributes } from "@tiptap/core";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import Mention from "@tiptap/extension-mention";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import type { SuggestionKeyDownProps, SuggestionProps } from "@tiptap/suggestion";
import { Bold, ExternalLink, Hash, Heading1, Heading2, Indent, Italic, Link2, List, ListChecks, ListOrdered, Loader2, Minus, Outdent, Palette, Pencil, Trash2, Underline, Users } from "lucide-react";
import * as React from "react";
import { RICH_TEXT_COLOR_CLASSES } from "@/components/shared/rich-text";
import { TAG_ICONS, TAG_KIND_WORDS } from "@/components/shared/tag-chip";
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

/**
 * Tagging in a composer: the "#" picker. The parent searches (it knows the
 * workspace and who is reading); the editor only says what was typed and shows
 * what came back.
 */
export interface RichTextTagging {
  /** What was typed after "#", or null once the picker closes. */
  setQuery: (query: string | null) => void;
  options: readonly TagPickerOption[];
  /** A search is on its way: the picker says so rather than "No matches". */
  loading: boolean;
  /** The name a tag already in the text shows here (editing a posted update). */
  labelOf: (ref: TagRef) => string | null | undefined;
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
  /** Offer "#" tags. Without it a tag already in the text still shows and saves. */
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
function rankMentions(people: readonly User[], rawQuery: string, groups: boolean): User[] {
  const found = rankPeople(people, rawQuery);
  if (!groups) return found;
  const query = rawQuery.toLowerCase().trim();
  return [...found, ...GROUP_ROWS.filter((row) => row.displayName.startsWith(query))];
}

/** Ranks people for the "@" picker: a name that starts with what was typed comes first. */
function rankPeople(people: readonly User[], rawQuery: string): User[] {
  const query = rawQuery.toLowerCase().trim();
  const active = people.filter((person) => person.deactivatedAt === null);
  if (!query) return active.slice(0, 6);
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
    .slice(0, 6)
    .map((entry) => entry.person);
}

type MentionState = { items: User[]; command: (attrs: { id: string; label: string }) => void };
type TagState = { query: string; command: (attrs: { id: string; label: string; kind: TagKind }) => void };

/**
 * A tag in the composer. A mention node of its own type, so the two pickers
 * and the two stored forms never meet: it is written back as {#kind:id}, and
 * its label is only what it shows here.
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
  const [tag, setTag] = React.useState<TagState | null>(null);
  const [tagHighlighted, setTagHighlighted] = React.useState(0);
  const [colorsOpen, setColorsOpen] = React.useState(false);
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
  const tagRef = React.useRef<TagState | null>(null);
  const tagHighlightedRef = React.useRef(0);
  const tagDismissedRef = React.useRef(false);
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
    tagRef.current = tag;
    tagHighlightedRef.current = tagHighlighted;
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
      // eslint-disable-next-line react-hooks/refs -- the refs are only read inside editor event callbacks, never during render
      Mention.configure({
        HTMLAttributes: { class: MENTION_CLASS, "data-testid": "mention" },
        renderText: ({ node }) => `@${node.attrs.label ?? node.attrs.id}`,
        deleteTriggerWithBackspace: true,
        suggestion: {
          char: "@",
          allowSpaces: true,
          items: ({ query }) => rankMentions(peopleRef.current, query, groupsRef.current),
          render: () => {
            const show = (props: SuggestionProps<User>) => {
              if (dismissedRef.current) return;
              setMention({ items: props.items, command: props.command });
              setHighlighted(0);
            };
            return {
              onStart: (props) => {
                dismissedRef.current = false;
                show(props);
              },
              onUpdate: show,
              onExit: () => {
                dismissedRef.current = false;
                setMention(null);
              },
              onKeyDown: ({ event }: SuggestionKeyDownProps) => {
                const current = mentionRef.current;
                if (!current || current.items.length === 0) return false;
                if (event.key === "ArrowDown") {
                  setHighlighted((index) => (index + 1) % current.items.length);
                  return true;
                }
                if (event.key === "ArrowUp") {
                  setHighlighted((index) => (index - 1 + current.items.length) % current.items.length);
                  return true;
                }
                if (event.key === "Enter" || event.key === "Tab") {
                  const person = current.items[Math.min(highlightedRef.current, current.items.length - 1)]!;
                  current.command({ id: person.id, label: person.displayName });
                  return true;
                }
                if (event.key === "Escape") {
                  dismissedRef.current = true;
                  setMention(null);
                  return true;
                }
                return false;
              },
            };
          },
        },
      }),
      // eslint-disable-next-line react-hooks/refs -- the refs are only read inside editor event callbacks, never during render
      EntityTag.configure({
        HTMLAttributes: { class: TAG_CLASS, "data-testid": "tag-chip-editor" },
        renderText: ({ node }) => tagText(node.attrs),
        // The attributes come merged (class, data-type, data-id, data-kind).
        renderHTML: ({ options, node }) => ["span", options.HTMLAttributes, tagText(node.attrs)],
        deleteTriggerWithBackspace: true,
        suggestion: {
          char: "#",
          // Names have spaces in them. A line that runs on past a hashtag closes the picker once nothing matches (see tagListOpen).
          allowSpaces: true,
          items: () => [],
          // Only in a composer that offers tags, and only where a tag can go.
          allow: ({ state, range }) => {
            if (!taggingRef.current) return false;
            const type = state.schema.nodes.entityTag;
            return !!type && !!state.doc.resolve(range.from).parent.type.contentMatch.matchType(type);
          },
          render: () => {
            const show = (props: SuggestionProps<unknown, { id: string; label: string; kind: TagKind }>) => {
              if (tagDismissedRef.current) return;
              if (tagRef.current?.query !== props.query) setTagHighlighted(0);
              setTag({ query: props.query, command: props.command });
              taggingRef.current?.setQuery(props.query);
            };
            return {
              onStart: (props) => {
                tagDismissedRef.current = false;
                show(props);
              },
              onUpdate: show,
              onExit: () => {
                tagDismissedRef.current = false;
                setTag(null);
                taggingRef.current?.setQuery(null);
              },
              onKeyDown: ({ event }: SuggestionKeyDownProps) => {
                const current = tagRef.current;
                const options = taggingRef.current?.options ?? [];
                if (!current) return false;
                if (event.key === "Escape") {
                  tagDismissedRef.current = true;
                  setTag(null);
                  taggingRef.current?.setQuery(null);
                  return true;
                }
                if (options.length === 0) return false;
                if (event.key === "ArrowDown") {
                  setTagHighlighted((index) => (index + 1) % options.length);
                  return true;
                }
                if (event.key === "ArrowUp") {
                  setTagHighlighted((index) => (index - 1 + options.length) % options.length);
                  return true;
                }
                if (event.key === "Enter" || event.key === "Tab") {
                  const option = options[Math.min(tagHighlightedRef.current, options.length - 1)]!;
                  tagLabelsRef.current.set(tagKey(option), option.label);
                  current.command({ id: option.id, label: option.label, kind: option.kind });
                  return true;
                }
                return false;
              },
            };
          },
        },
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

  const chooseMention = (person: User) => {
    mention?.command({ id: person.id, label: person.displayName });
    setMention(null);
  };

  const chooseTag = (option: TagPickerOption) => {
    tagLabelsRef.current.set(tagKey(option), option.label);
    tag?.command({ id: option.id, label: option.label, kind: option.kind });
    setTag(null);
  };

  /** The toolbar's Tag button: types the "#" that opens the picker, after a space if the word before needs one. */
  const startTag = () => {
    if (!editor) return;
    const { from } = editor.state.selection;
    const before = from > 1 ? editor.state.doc.textBetween(from - 1, from, " ", " ") : "";
    editor.chain().focus().insertContent(before && !/\s/.test(before) ? " #" : "#").run();
  };

  const tagOptions = tagging?.options ?? [];
  // Open while there is something to show or still to come. A hashtag in a
  // sentence ("#RMITGrad2027 was great") runs on past the first space; once it
  // has and nothing matches, it is words, not a tag, and the picker steps aside.
  const tagListOpen = !!tagging && !!tag && (tagOptions.length > 0 || tagging.loading || !/\s/.test(tag.query));

  /**
   * The picker opens above the box, unless whatever scrolls around the box
   * would cut it off there (a description at the top of a panel): then below.
   */
  const [mentionBelow, setMentionBelow] = React.useState(false);
  const mentionOpen = (!!mention && mention.items.length > 0) || tagListOpen;
  const mentionCount = tagListOpen ? Math.max(2, tagOptions.length + 1) : (mention?.items.length ?? 0);
  React.useLayoutEffect(() => {
    if (!mentionOpen) return;
    const root = rootRef.current;
    if (!root) return;
    const box = root.getBoundingClientRect();
    let top = 0;
    let bottom = window.innerHeight;
    for (let el = root.parentElement; el; el = el.parentElement) {
      const overflow = getComputedStyle(el).overflowY;
      if (overflow === "visible") continue;
      const r = el.getBoundingClientRect();
      top = Math.max(top, r.top);
      bottom = Math.min(bottom, r.bottom);
    }
    const needed = Math.min(224, mentionCount * 34 + 10) + 8;
    const above = box.top - top;
    const below = bottom - box.bottom;
    setMentionBelow(above < needed && below > above);
  }, [mentionOpen, mentionCount]);

  return (
    <div ref={rootRef} className={cn("rich-text-editor relative", fill && "flex min-h-0 flex-col", className)} style={compact ? ({ "--rte-min-height": "2.5rem" } as React.CSSProperties) : undefined} data-compact={compact || undefined}>
      <div className={cn("overflow-hidden rounded-lg border border-border bg-card transition-[border-color,box-shadow] duration-150 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20", fill && "flex min-h-0 flex-1 flex-col")}>
      <div className={cn("flex flex-wrap items-center gap-0.5 border-b border-border/60 bg-surface/50 px-1.5 py-1", fill && "shrink-0", compact && "hidden")} role="toolbar" aria-label="Formatting">
        <ToolButton label="Bold" pressed={state.bold} onClick={() => editor?.chain().focus().toggleBold().run()} testId="format-bold">
          <Bold className="size-3.5" />
        </ToolButton>
        <ToolButton label="Italic" pressed={state.italic} onClick={() => editor?.chain().focus().toggleItalic().run()} testId="format-italic">
          <Italic className="size-3.5" />
        </ToolButton>
        {/* The three sizes. Body is neither of them pressed, so it needs no
            button of its own: pressing the one that is on turns it back. */}
        <ToolButton label="Heading" pressed={state.h1} onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()} testId="format-h1">
          <Heading1 className="size-3.5" />
        </ToolButton>
        <ToolButton label="Subheading" pressed={state.h2} onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()} testId="format-h2">
          <Heading2 className="size-3.5" />
        </ToolButton>
        <ToolButton label="Underline" pressed={state.underline} onClick={() => editor?.chain().focus().toggleUnderline().run()} testId="format-underline">
          <Underline className="size-3.5" />
        </ToolButton>
        <span aria-hidden className="mx-0.5 h-4 w-px bg-border/70" />
        <ToolButton label="Bulleted list" pressed={state.bullets} onClick={() => editor?.chain().focus().toggleBulletList().run()} testId="format-bullets">
          <List className="size-3.5" />
        </ToolButton>
        <ToolButton label="Numbered list" pressed={state.numbers} onClick={() => editor?.chain().focus().toggleOrderedList().run()} testId="format-numbers">
          <ListOrdered className="size-3.5" />
        </ToolButton>
        {checklist && (
          <ToolButton label="Checklist" pressed={state.tasks} onClick={() => editor?.chain().focus().toggleTaskList().run()} testId="format-checklist">
            <ListChecks className="size-3.5" />
          </ToolButton>
        )}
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
        {tagging && (
          <ToolButton label="Tag" onClick={startTag} testId="format-tag">
            <Hash className="size-3.5" />
          </ToolButton>
        )}
        <ToolButton label="Separator" onClick={() => editor?.chain().focus().setHorizontalRule().run()} testId="format-rule">
          <Minus className="size-3.5" />
        </ToolButton>
        <span aria-hidden className="mx-0.5 h-4 w-px bg-border/70" />
        {/* Tab and Shift-Tab do the same thing; these are here because nothing
            about a toolbar says that Tab is a formatting key. */}
        <ToolButton label="Move out" onClick={() => editor?.commands.keyboardShortcut("Shift-Tab")} testId="format-outdent">
          <Outdent className="size-3.5" />
        </ToolButton>
        <ToolButton label="Move in" pressed={state.indent > 0} onClick={() => editor?.commands.keyboardShortcut("Tab")} testId="format-indent">
          <Indent className="size-3.5" />
        </ToolButton>
        <span aria-hidden className="mx-0.5 h-4 w-px bg-border/70" />
        <div className="relative">
          <ToolButton label="Colour" onClick={() => setColorsOpen((open) => !open)} testId="format-color" pressed={colorsOpen || !!state.color}>
            <Palette className="size-3.5" />
          </ToolButton>
          {colorsOpen && (
            <div className="absolute top-full left-0 z-20 mt-1 flex items-center gap-1 rounded-lg border border-border/70 bg-popover p-1.5 shadow-lg" data-testid="color-palette">
              {RICH_TEXT_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={color}
                  aria-pressed={state.color === color}
                  data-testid={`color-${color}`}
                  onClick={() => {
                    setColorsOpen(false);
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
                  setColorsOpen(false);
                  editor?.chain().focus().unsetMark("textColor").run();
                }}
                className="size-4 rounded-full border border-border bg-transparent transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-ring"
              />
            </div>
          )}
        </div>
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
      {tagListOpen && tag && (
        <TagPickerList
          options={tagOptions}
          loading={!!tagging?.loading}
          highlighted={Math.min(tagHighlighted, Math.max(0, tagOptions.length - 1))}
          below={mentionBelow}
          onHighlight={setTagHighlighted}
          onChoose={chooseTag}
        />
      )}
      {!tagListOpen && mention && mention.items.length > 0 && (
        <ul
          className={cn("absolute right-0 left-0 z-30 max-h-56 overflow-y-auto rounded-xl border border-border/70 bg-popover p-1 shadow-lg", mentionBelow ? "top-full mt-1" : "bottom-full mb-1")}
          role="listbox"
          aria-label="People to mention"
          data-testid="mention-list"
        >
          {mention.items.map((person, index) => (
            <li key={person.id}>
              <button
                type="button"
                role="option"
                aria-selected={index === highlighted}
                onMouseDown={(event) => {
                  // Choosing must not blur the editor first.
                  event.preventDefault();
                  chooseMention(person);
                }}
                // Deliberately mousemove, not mouseenter: the list opens under
                // wherever the cursor was left, and an idle mouse must not steal
                // the highlight from the keyboard.
                onMouseMove={() => setHighlighted(index)}
                className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px]", index === highlighted ? "bg-accent" : "hover:bg-accent/60")}
              >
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
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The "#" picker: rows grouped by kind, and a line saying a search is on its way. */
function TagPickerList({ options, loading, highlighted, below, onHighlight, onChoose }: { options: readonly TagPickerOption[]; loading: boolean; highlighted: number; below: boolean; onHighlight: (index: number) => void; onChoose: (option: TagPickerOption) => void }) {
  return (
    <div
      className={cn("absolute right-0 left-0 z-30 max-h-72 overflow-y-auto rounded-xl border border-border/70 bg-popover p-1 shadow-lg", below ? "top-full mt-1" : "bottom-full mb-1")}
      role="listbox"
      aria-label="Things to tag"
      aria-busy={loading || undefined}
      data-testid="tag-list"
    >
      {options.map((option, index) => {
        const Icon = TAG_ICONS[option.kind];
        const heading = index === 0 || options[index - 1]!.kind !== option.kind;
        return (
          <React.Fragment key={`${option.kind}:${option.id}`}>
            {heading && <div className="px-2 pt-1.5 pb-0.5 text-2xs font-medium text-muted-foreground">{option.kind === "asset" ? "Assets on this task" : option.kind === "block" ? "Blocks on this task" : `${TAG_KIND_WORDS[option.kind]}s`}</div>}
            <button
              type="button"
              role="option"
              aria-selected={index === highlighted}
              data-testid="tag-option"
              data-kind={option.kind}
              onMouseDown={(event) => {
                // Choosing must not blur the editor first.
                event.preventDefault();
                onChoose(option);
              }}
              onMouseMove={() => onHighlight(index)}
              className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px]", index === highlighted ? "bg-accent" : "hover:bg-accent/60")}
            >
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
        options.length === 0 && (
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
