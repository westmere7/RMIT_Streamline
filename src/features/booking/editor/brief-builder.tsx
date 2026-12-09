"use client";

import { DndContext, PointerSensor, closestCenter, pointerWithin, useSensor, useSensors, type CollisionDetection, type DragEndEvent } from "@dnd-kit/core";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AlignLeft, ArrowDown, ArrowRightLeft, ArrowUp, Asterisk, Bookmark, BookmarkPlus, CalendarDays, ChevronDown, CircleDot, Copy, CopyPlus, CornerDownRight, Link2, ListChecks, LoaderCircle, Minus, Pencil, Plus, SquareCheck, TextCursorInput, Trash2, Type, UnfoldVertical } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { ColorDot } from "@/components/shared/label-pill";
import { colorClasses } from "@/lib/colors";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { SimpleTooltip, Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { BookingBlock, BookingBlockKind, BookingChoiceBlock, BookingQuestionBlock, BookingChoiceDisplay, BookingFollowUps, BookingSavedBlock, BookingServiceType, ColorToken, TagOption } from "@/domain";
import { BOOKING_BLOCK_LABELS, BOOKING_SPACE_SIZES, BOOKING_CHOICE_DISPLAYS, BOOKING_CHOICE_DISPLAY_LABELS, MAX_BOOKING_SAVED_BLOCK_NAME, convertBlock, copyBlockWithNewIds, isQuestionBlock, newBookingBlock, questionNumbers, renameFollowUpKey, sameJson, switchableKinds, textBlockBody } from "@/domain";
import { cn } from "@/lib/utils";
import { ContextActions, useMenuFocusGuard, type MenuAction } from "@/components/layout/row-menu";
import { RichTextEditor } from "@/components/shared/rich-text-editor";

const NO_PEOPLE: readonly never[] = [];
import { useEditorSettings } from "./editor-settings";

/**
 * Deleting a block, through Editor settings' "Ask before deleting": `ask`
 * runs the delete at once, or after a confirm. Follow-ups use it too.
 */
const DeleteGuard = React.createContext<(name: string, run: () => void) => void>((_name, run) => run());

/** What a block is called in a confirm or a collapsed title bar. */
function blockName(block: BookingBlock): string {
  if (isQuestionBlock(block)) return plainLabel(block.label) || BOOKING_BLOCK_LABELS[block.kind];
  if (block.kind === "text") return plainLabel(textBlockBody(block).split("\n").find((l) => l.trim())?.replace(/^\s*#{1,2}\s+/, "") ?? "") || BOOKING_BLOCK_LABELS.text;
  return BOOKING_BLOCK_LABELS[block.kind];
}

/** A saved block goes by its question (or its words, for text): the name it is stored under follows. */
function savedName(block: BookingBlock): string {
  return blockName(block).slice(0, MAX_BOOKING_SAVED_BLOCK_NAME).trim();
}
import { NumberBadge, SPACE_HEIGHT, slug } from "../booking-fields";
import { ChoiceChips } from "./choice-chips";
import { EditorCommonActions, DragHandle, EDITOR_HOVER_OUTLINE, EditorSection, Handle, Segmented, TextBox, TrackedMark } from "./editor-controls";
import { plainLabel } from "@/lib/rich-text";

/**
 * The builder for one service's brief: step two, block by block.
 *
 * Each block is a card with its controls in plain sight — the question, the
 * help text, the choices, and in the title bar whether it is required and what
 * can be done to it. An earlier version drew the finished form and hid the
 * controls until hovered; it looked like the form and edited like a puzzle.
 * "Preview the form" is where the finished form is looked at now.
 */

export const BLOCK_ICONS: Record<BookingBlockKind, React.ComponentType<{ className?: string }>> = {
  short: TextCursorInput,
  long: AlignLeft,
  multi: ListChecks,
  single: CircleDot,
  link: Link2,
  date: CalendarDays,
  ack: SquareCheck,
  separator: Minus,
  text: Type,
  space: UnfoldVertical,
};

/** What each kind is for, in a line: the instant tip on the add buttons. */
const BLOCK_HINTS: Record<BookingBlockKind, string> = {
  short: "One line: a name, a number, a code.",
  long: "A paragraph or more, with formatting if you allow it.",
  multi: "Pick as many choices as apply.",
  single: "Pick one choice. A choice can open follow-up questions.",
  link: "A web address, checked before they can go on.",
  date: "One date or a range, with a time if you want one.",
  ack: "A box they must tick to go on.",
  text: "A heading or a note. Asks nothing.",
  separator: "A line across the form. Asks nothing.",
  space: "Room between blocks. Asks nothing.",
};

/** The order the "add" row offers them in: the two that carry most briefs first. */
const ADD_ORDER: BookingBlockKind[] = ["short", "long", "multi", "single", "link", "date", "ack", "text", "separator", "space"];

export interface BriefBuilderProps {
  service: BookingServiceType;
  onPatch: (patch: Partial<BookingServiceType>) => void;
  /** Blocks the workspace keeps by name, for dropping in here. */
  savedBlocks: BookingSavedBlock[];
  onSaveBlock: (input: { name: string; block: BookingBlock }) => Promise<void>;
  onDeleteSavedBlock: (saved: BookingSavedBlock) => Promise<void>;
  onUpdateSavedBlock: (saved: BookingSavedBlock, input: { name: string; block: BookingBlock }) => Promise<void>;
  onDuplicateSavedBlock: (saved: BookingSavedBlock) => Promise<BookingSavedBlock>;
}

/** The other services a block can be copied or moved to, from its right-click menu. */
export interface BlockSendTo {
  services: { id: string; name: string }[];
  onSend: (block: BookingBlock, serviceId: string, move: boolean) => void;
}

export function BriefBuilder({ service, onPatch, savedBlocks, onSaveBlock, onDeleteSavedBlock, onUpdateSavedBlock, onDuplicateSavedBlock, numbers, sendTo }: BriefBuilderProps & { numbers?: Map<string, string>; sendTo?: BlockSendTo }) {
  return (
    <div className="space-y-3" data-testid="brief-builder">
      {/* The heading of the step, which the form only shows when there is one. */}
      <EditorSection title="Heading of this step" testId="editor-brief-heading" hoverOutline>
        <TextBox value={service.briefTitle ?? ""} onChange={(v) => onPatch({ briefTitle: v || null })} ariaLabel="Brief heading" placeholder="A heading for this step (optional)" className="text-[15px] font-semibold tracking-tight" testId="editor-brief-title" />
        <TextBox formatting value={service.briefHint ?? ""} onChange={(v) => onPatch({ briefHint: v || null })} ariaLabel="Brief hint" placeholder="A line under it (optional)" className="text-[13px] text-muted-foreground" testId="editor-brief-hint" />
      </EditorSection>
      <BlocksBuilder
        blocks={service.blocks}
        onChange={({ blocks }) => onPatch({ blocks })}
        numbered
        numbers={numbers}
        testIdPrefix="brief"
        empty={<>Nothing here yet. Add the first question below — it is what {service.name || "this service"} asks and nobody else.</>}
        savedBlocks={savedBlocks}
        onSaveBlock={onSaveBlock}
        onDeleteSavedBlock={onDeleteSavedBlock}
        onUpdateSavedBlock={onUpdateSavedBlock}
        onDuplicateSavedBlock={onDuplicateSavedBlock}
        sendTo={sendTo}
      />
    </div>
  );
}

/**
 * A part of a list of blocks that is not a block: it moves with the rest, by
 * its handle, but is never duplicated or removed. Step one's task name, its
 * Needed by and urgency, and its service question.
 */
export interface FixedEntry {
  id: string;
  /** For the handle: "Reorder <label>". */
  label: string;
  title: React.ReactNode;
  aside?: React.ReactNode;
  children: React.ReactNode;
  testId: string;
  /** What the Dashboard reads from it, when it reads anything: a tracked mark beside its title. */
  tracked?: string;
  /** Its own entries in the right-click menu, after Move up and Move down. */
  actions?: MenuAction[];
}

export type SavedBlockActions = Pick<BriefBuilderProps, "savedBlocks" | "onSaveBlock" | "onDeleteSavedBlock" | "onUpdateSavedBlock" | "onDuplicateSavedBlock">;

/**
 * Blocks in an order, to add to, reorder, duplicate, remove and save: the body
 * of step two's brief, and of step one, where `fixed` parts sit among them.
 * `order` names every entry by id (the fixed parts' and the blocks'); absent,
 * the blocks are in their own order. Every change hands back the blocks in the
 * order they now stand, with that order.
 */
export function BlocksBuilder({
  blocks,
  order,
  fixed = [],
  onChange,
  numbered,
  numbers: given,
  testIdPrefix,
  empty,
  savedBlocks,
  onSaveBlock,
  onDeleteSavedBlock,
  onUpdateSavedBlock,
  onDuplicateSavedBlock,
  sendTo,
}: SavedBlockActions & {
  /** Copy to and Move to another service, in each block's menu. */
  sendTo?: BlockSendTo;
  blocks: BookingBlock[];
  order?: string[];
  fixed?: FixedEntry[];
  onChange: (next: { blocks: BookingBlock[]; order: string[] }) => void;
  numbered: boolean;
  /** The form's own numbers (bookingQuestionNumbers), when the count doesn't start at these blocks. */
  numbers?: Map<string, string>;
  testIdPrefix: string;
  empty?: React.ReactNode;
}) {
  const settings = useEditorSettings();
  const numbers = !numbered || !settings.showNumbers ? new Map<string, string>() : (given ?? questionNumbers(blocks));
  const [deleting, setDeleting] = React.useState<{ name: string; run: () => void } | null>(null);
  const askDelete = React.useCallback((name: string, run: () => void) => (settings.confirmDelete ? setDeleting({ name, run }) : run()), [settings.confirmDelete]);
  // Dragged with the pointer; from the keyboard a grip's arrow keys move its entry one place (moveBy).
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  // Saved at once, under the question itself; saving the same question again updates it.
  const saveAsBlock = async (block: BookingBlock) => {
    const name = savedName(block);
    const updates = savedBlocks.some((b) => b.name.trim().toLowerCase() === name.toLowerCase());
    try {
      await onSaveBlock({ name, block });
      toast.success(updates ? `Updated the saved “${name}”` : `Saved “${name}”`, { description: "Add it to any step from Saved blocks." });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the block");
    }
  };
  const fixedById = new Map(fixed.map((f) => [f.id, f]));
  const blockById = new Map(blocks.map((b) => [b.id, b]));
  const ids = order ?? blocks.map((b) => b.id);

  const commit = (nextIds: string[], nextBlocks: Map<string, BookingBlock>) =>
    onChange({ order: nextIds, blocks: nextIds.flatMap((id) => (nextBlocks.has(id) ? [nextBlocks.get(id)!] : [])) });
  const withBlock = (block: BookingBlock) => new Map(blockById).set(block.id, block);
  const patchBlock = (id: string, patch: Partial<BookingBlock>) => commit(ids, withBlock({ ...blockById.get(id)!, ...patch } as BookingBlock));
  const replaceBlock = (next: BookingBlock) => commit(ids, withBlock(next));
  const removeBlock = (id: string) => commit(ids.filter((x) => x !== id), blockById);
  const insertAt = (index: number, block: BookingBlock) => {
    const next = ids.slice();
    next.splice(index, 0, block.id);
    commit(next, withBlock(block));
  };
  // Every id in the copy is new, follow-ups included: two blocks sharing an id
  // would share the answer given to either of them.
  const duplicateBlock = (id: string) => insertAt(ids.indexOf(id) + 1, copyBlockWithNewIds(blockById.get(id)!));
  const add = (kind: BookingBlockKind) => insertAt(ids.length, newBookingBlock(kind));
  // A copy with an id of its own: the brief and the saved block part ways here.
  const insertSaved = (saved: BookingSavedBlock) => insertAt(ids.length, copyBlockWithNewIds(saved.block));
  const moveBy = (id: string, step: -1 | 1) => {
    const from = ids.indexOf(id);
    const to = from + step;
    if (from < 0 || to < 0 || to >= ids.length) return;
    commit(arrayMove(ids, from, to), blockById);
  };
  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    commit(arrayMove(ids, from, to), blockById);
  };
  const shown = ids.filter((id) => fixedById.has(id) || blockById.has(id));

  return (
    <DeleteGuard.Provider value={askDelete}>
    <div className="space-y-3" data-testid={`${testIdPrefix}-blocks`}>
      <DndContext sensors={sensors} collisionDetection={underPointerFirst} modifiers={[restrictToVerticalAxis]} onDragEnd={onDragEnd} accessibility={{ screenReaderInstructions: { draggable: "Press the up or down arrow to move it one place, or drag it." } }}>
        <SortableContext items={shown} strategy={verticalListSortingStrategy}>
          <div className="space-y-4">
            {shown.map((id, index) => {
              const at = ids.indexOf(id);
              // The gap above every entry takes an insertion; the last takes one below as well.
              const insertAbove = <InsertLine position="top" saved={savedBlocks} onInsert={(b) => insertAt(at, b)} testId={`${testIdPrefix}-insert-${index}`} />;
              const insertBelow = index === shown.length - 1 ? <InsertLine position="bottom" saved={savedBlocks} onInsert={(b) => insertAt(at + 1, b)} testId={`${testIdPrefix}-insert-${index + 1}`} /> : null;
              const entry = fixedById.get(id);
              const canMove = { up: index > 0, down: index < shown.length - 1 };
              if (entry) return <FixedEditor key={id} entry={entry} number={numbers.get(id) ?? null} onMove={(step) => moveBy(id, step)} canMove={canMove} insertAbove={insertAbove} insertBelow={insertBelow} />;
              const block = blockById.get(id)!;
              return (
                <BlockEditor
                  key={id}
                  block={block}
                  number={numbers.get(id) ?? null}
                  onPatch={(patch) => patchBlock(id, patch)}
                  onReplace={replaceBlock}
                  onDuplicate={() => duplicateBlock(id)}
                  onRemove={() => askDelete(blockName(block), () => removeBlock(id))}
                  onSave={() => void saveAsBlock(block)}
                  sendActions={sendTo && sendTo.services.length > 0 ? sendActions(sendTo, block) : []}
                  onMove={(step) => moveBy(id, step)}
                  canMove={canMove}
                  insertAbove={insertAbove}
                  insertBelow={insertBelow}
                />
              );
            })}
          </div>
        </SortableContext>
      </DndContext>

      {shown.length === 0 && empty && (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-[13px] text-muted-foreground" data-testid={`${testIdPrefix}-builder-empty`}>
          {empty}
        </p>
      )}

      {/* One row, always at the bottom, always the same seven, and the saved
          blocks beside them. A menu would hide the choice behind a click and
          make the shape of a brief harder to learn; these are cheap to show. */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border/70 bg-surface/40 p-2" data-testid={`${testIdPrefix}-builder-add`}>
        {ADD_ORDER.map((kind) => {
          const Icon = BLOCK_ICONS[kind];
          return (
            <SimpleTooltip key={kind} label={BLOCK_HINTS[kind]} instant>
              <Button type="button" variant="ghost" size="sm" onClick={() => add(kind)} className="text-muted-foreground hover:text-foreground" data-testid={`${testIdPrefix}-add-${kind}`}>
                <Icon /> {BOOKING_BLOCK_LABELS[kind]}
              </Button>
            </SimpleTooltip>
          );
        })}
        <span aria-hidden className="mx-1 h-5 w-px bg-border/70" />
        <SavedBlocksMenu saved={savedBlocks} onInsert={insertSaved} onDelete={onDeleteSavedBlock} onUpdate={onUpdateSavedBlock} onDuplicate={onDuplicateSavedBlock} testIdPrefix={testIdPrefix} />
      </div>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete “${deleting?.name ?? ""}”?`}
        description="Its choices and follow-ups go with it. Undo (Ctrl+Z) brings it back."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          deleting?.run();
          setDeleting(null);
        }}
      />
    </div>
    </DeleteGuard.Provider>
  );
}

/**
 * The entry under the pointer, else the nearest by centre (and always the
 * latter from the keyboard). Nearest-centre alone sends a short block dragged
 * to the top of a tall entry past it, to the entry above.
 */
const underPointerFirst: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : closestCenter(args);
};

/**
 * A grip's arrow keys: up or down one place, the grip keeping the focus and
 * staying in view. dnd-kit's own keyboard dragging went astray in a scrolled
 * editor and beside an entry much taller than itself (step one's service part).
 */
function arrowMove(onMove: (step: -1 | 1) => void) {
  return (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const grip = event.currentTarget;
    onMove(event.key === "ArrowUp" ? -1 : 1);
    requestAnimationFrame(() => grip.scrollIntoView({ block: "nearest" }));
  };
}

/** A fixed part among the blocks: a handle to move it by, its own controls, and no Duplicate or Remove. */
function FixedEditor({ entry, number, onMove, canMove, insertAbove, insertBelow }: { entry: FixedEntry; number: string | null; onMove: (step: -1 | 1) => void; canMove: { up: boolean; down: boolean }; insertAbove?: React.ReactNode; insertBelow?: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: entry.id });
  const common = React.useContext(EditorCommonActions)();
  const actions: MenuAction[] = [...moveActions(onMove, canMove), ...(entry.actions?.length ? [{ type: "separator" } as const, ...entry.actions] : []), ...(common.length ? [{ type: "separator" } as const, ...common] : [])];
  return (
    <ContextActions actions={actions} fieldsKeepMenu isolate>
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition: [transition, "margin 150ms ease"].filter(Boolean).join(", ") }}
      className={cn("relative", EDITOR_HOVER_OUTLINE, isDragging && "z-10 opacity-90")}
      data-editor-block
      data-fade-unit
    >
      {!isDragging && insertAbove}
      {!isDragging && insertBelow}
      <EditorSection
        className={cn(isDragging && "shadow-lg")}
        testId={entry.testId}
        title={
          <>
            <DragHandle label={`Reorder ${entry.label}`} testId={`${entry.testId}-drag`} setRef={setActivatorNodeRef} listeners={{ ...listeners, onKeyDown: arrowMove(onMove) }} attributes={attributes} className="-ml-1" />
            {number !== null && <NumberBadge n={number} />}
            {entry.title}
            {entry.tracked && <TrackedMark what={entry.tracked} testId={`${entry.testId}-tracked`} />}
          </>
        }
        aside={entry.aside}
      >
        {entry.children}
      </EditorSection>
    </div>
    </ContextActions>
  );
}

/** Copy to and Move to, each a list of the other services. */
function sendActions(sendTo: BlockSendTo, block: BookingBlock): MenuAction[] {
  const list = (move: boolean): MenuAction[] =>
    sendTo.services.map((s) => ({ type: "item", label: s.name || "Untitled service", onSelect: () => sendTo.onSend(block, s.id, move), testId: `block-menu-${move ? "move" : "copy"}-to-${s.id}` }));
  return [
    { type: "sub", label: "Copy to", icon: <CopyPlus />, items: list(false), contentClassName: "scrollbar-thin max-h-80 w-52 overflow-y-auto" },
    { type: "sub", label: "Move to", icon: <ArrowRightLeft />, items: list(true), contentClassName: "scrollbar-thin max-h-80 w-52 overflow-y-auto" },
  ];
}

/** Move up and Move down, for any entry of the list. */
function moveActions(onMove: (step: -1 | 1) => void, canMove: { up: boolean; down: boolean }): MenuAction[] {
  return [
    { type: "item", label: "Move up", icon: <ArrowUp />, disabled: !canMove.up, onSelect: () => onMove(-1), testId: "block-menu-up" },
    { type: "item", label: "Move down", icon: <ArrowDown />, disabled: !canMove.down, onSelect: () => onMove(1), testId: "block-menu-down" },
  ];
}

/** Required on or off, for a question; an acknowledgement is always required. */
function requiredAction(block: BookingBlock, onPatch: (patch: Partial<BookingBlock>) => void): MenuAction[] {
  if (!isQuestionBlock(block)) return [];
  const always = block.kind === "ack";
  return [{ type: "item", label: always ? "Always required" : block.required ? "Make optional" : "Make required", icon: <Asterisk />, disabled: always, onSelect: () => onPatch({ required: !block.required } as Partial<BookingBlock>), testId: "block-menu-required" }];
}

function BlockEditor({
  block,
  number,
  onPatch,
  onReplace,
  onDuplicate,
  onRemove,
  onSave,
  sendActions = [],
  onMove,
  canMove,
  insertAbove,
  insertBelow,
}: {
  block: BookingBlock;
  /** Copy to and Move to another service. */
  sendActions?: MenuAction[];
  number: string | null;
  onPatch: (patch: Partial<BookingBlock>) => void;
  onReplace: (block: BookingBlock) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onSave: () => void;
  onMove: (step: -1 | 1) => void;
  canMove: { up: boolean; down: boolean };
  insertAbove?: React.ReactNode;
  insertBelow?: React.ReactNode;
  /** The gap above (or, for the last block, below) is held open while its plus is pointed at. */
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: block.id });
  const question = isQuestionBlock(block);
  const name = question ? plainLabel(block.label) || "this question" : BOOKING_BLOCK_LABELS[block.kind];
  // Save as a block opens a dialog: it waits until the menu has let go of the focus.
  const guard = useMenuFocusGuard();
  const common = React.useContext(EditorCommonActions)();
  const actions: MenuAction[] = [
    ...moveActions(onMove, canMove),
    { type: "separator" },
    ...requiredAction(block, onPatch),
    { type: "item", label: "Duplicate", icon: <Copy />, onSelect: onDuplicate, testId: "block-menu-duplicate" },
    ...sendActions,
    ...(block.kind !== "separator" && block.kind !== "space" ? [{ type: "item", label: "Save as a block", icon: <BookmarkPlus />, onSelect: () => guard.run(onSave), testId: "block-menu-save" } as const] : []),
    { type: "separator" },
    { type: "item", label: "Delete", icon: <Trash2 />, destructive: true, onSelect: onRemove, testId: "block-menu-delete" },
    ...(common.length ? [{ type: "separator" } as const, ...common] : []),
  ];

  return (
    // The sortable node is the wrapper, so the insert lines in its margins move with the card.
    <ContextActions actions={actions} onCloseAutoFocus={guard.onCloseAutoFocus} fieldsKeepMenu isolate>
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        transition: [transition, "margin 150ms ease"].filter(Boolean).join(", "),
      }}
      className={cn("relative", EDITOR_HOVER_OUTLINE, isDragging && "z-10 opacity-90")}
      data-editor-block
      data-fade-unit
    >
      {!isDragging && insertAbove}
      {!isDragging && insertBelow}
    <EditorSection
      className={cn(isDragging && "shadow-lg")}
      testId={`editor-block-${block.id}`}
      title={
        <>
          <DragHandle label={`Reorder ${name}`} testId={`editor-block-drag-${block.id}`} setRef={setActivatorNodeRef} listeners={{ ...listeners, onKeyDown: arrowMove(onMove) }} attributes={attributes} className="-ml-1" />
          {number !== null && <NumberBadge n={number} />}
          <KindSwitch block={block} onReplace={onReplace} />
        </>
      }
      aside={
        <>
          {question && <RequiredSwitch block={block} onPatch={onPatch} />}
          {block.kind === "space" && <SpaceSizePicker block={block} onPatch={onPatch} />}
          {block.kind !== "separator" && block.kind !== "space" && (
            <Handle label="Save as a block" onClick={onSave} testId={`editor-block-save-${block.id}`}>
              <BookmarkPlus />
            </Handle>
          )}
          <Handle label="Duplicate" onClick={onDuplicate} testId={`editor-block-copy-${block.id}`}>
            <Copy />
          </Handle>
          <Handle label="Remove" onClick={onRemove} destructive testId={`editor-block-remove-${block.id}`}>
            <Trash2 />
          </Handle>
        </>
      }
    >
      {/* A separator is its title bar and nothing else; a space shows the room it leaves. */}
      {block.kind === "space" ? (
        <div aria-hidden className={cn("rounded-md border border-dashed border-border bg-muted/40", SPACE_HEIGHT[block.size] ?? SPACE_HEIGHT.medium)} data-testid={`editor-space-preview-${block.id}`} />
      ) : (
        block.kind !== "separator" && <BlockBody block={block} onPatch={onPatch} />
      )}
    </EditorSection>
    </div>
    </ContextActions>
  );
}

/**
 * The line that appears in the gap between two blocks, with a plus on it.
 *
 * Hovering the gap is how somebody says "here"; the bottom row of buttons only
 * ever says "at the end", and a brief being reworked is rarely added to at the
 * end. The menu it opens is the same seven kinds and the saved blocks. The
 * blocks either side stay where they are.
 */
function InsertLine({
  position,
  saved,
  onInsert,
  testId,
}: {
  position: "top" | "bottom";
  saved: BookingSavedBlock[];
  onInsert: (block: BookingBlock) => void;
  testId?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const insert = (block: BookingBlock) => {
    onInsert(block);
    setOpen(false);
  };
  return (
    <div
      className={cn("group/insert absolute inset-x-0 z-[1] flex h-4 items-center", position === "top" ? "-top-4" : "-bottom-4")}
      data-testid={testId}
    >
      <div className={cn("flex w-full items-center transition-opacity", open ? "opacity-100" : "opacity-0 group-hover/insert:opacity-100 focus-within:opacity-100")}>
        <span aria-hidden className="h-px flex-1 bg-ring/70" />
        <Popover open={open} onOpenChange={setOpen}>
          <SimpleTooltip label="Add a block here">
            <PopoverTrigger asChild>
              <button type="button" aria-label="Add a block here" className="flex size-7 items-center justify-center rounded-full bg-ring text-background shadow-sm transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-ring/50" data-testid={testId ? `${testId}-button` : undefined}>
                <Plus className="size-4" />
              </button>
            </PopoverTrigger>
          </SimpleTooltip>
          <PopoverContent align="center" className="w-56 p-1.5">
            <div className="grid gap-0.5">
              {ADD_ORDER.map((kind) => {
                const Icon = BLOCK_ICONS[kind];
                return (
                  <SimpleTooltip key={kind} label={BLOCK_HINTS[kind]} side="right" instant>
                    <button type="button" onClick={() => insert(newBookingBlock(kind))} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-accent" data-testid={testId ? `${testId}-${kind}` : undefined}>
                      <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                      {BOOKING_BLOCK_LABELS[kind]}
                    </button>
                  </SimpleTooltip>
                );
              })}
            </div>
            {saved.length > 0 && (
              <>
                <p className="mt-1.5 border-t border-border/60 px-2 pt-2 pb-1 label-quiet">Saved blocks</p>
                <ul className="scrollbar-thin max-h-48 overflow-y-auto">
                  {saved.map((entry) => {
                    const Icon = BLOCK_ICONS[entry.block.kind];
                    return (
                      <li key={entry.id}>
                        {/* The name is cut to the menu's width; the whole of it on hover. */}
                        <SimpleTooltip label={<SavedBlockTip entry={entry} />} side="right">
                          <button type="button" onClick={() => insert(copyBlockWithNewIds(entry.block))} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-accent" data-testid={testId ? `${testId}-saved-${entry.id}` : undefined}>
                            <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                            <span className="truncate">{blockName(entry.block)}</span>
                          </button>
                        </SimpleTooltip>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </PopoverContent>
        </Popover>
        <span aria-hidden className="h-px flex-1 bg-ring/70" />
      </div>
    </div>
  );
}

/** Small, medium or large: how much room the space leaves on the form. */
function SpaceSizePicker({ block, onPatch }: { block: Extract<BookingBlock, { kind: "space" }>; onPatch: (patch: Partial<BookingBlock>) => void }) {
  return (
    <div role="radiogroup" aria-label="Space size" className="inline-flex rounded-md border border-border/70 bg-surface p-0.5">
      {BOOKING_SPACE_SIZES.map((size) => (
        <button
          key={size}
          type="button"
          role="radio"
          aria-checked={block.size === size}
          onClick={() => onPatch({ size } as Partial<BookingBlock>)}
          className={cn("rounded px-2 py-0.5 text-2xs font-medium capitalize transition-colors", block.size === size ? "state-on" : "text-muted-foreground hover:text-foreground")}
          data-testid={`editor-space-size-${size}-${block.id}`}
        >
          {size}
        </button>
      ))}
    </div>
  );
}

function BlockBody({ block, onPatch, nested }: { block: BookingBlock; onPatch: (patch: Partial<BookingBlock>) => void; nested?: boolean }) {
  if (block.kind === "separator" || block.kind === "space") return null;
  if (block.kind === "text") {
    // Rich text: headings, lists, colours and links, as the form shows it. A
    // heading written here also heads its part of the brief.
    return (
      <RichTextEditor
        value={textBlockBody(block)}
        onChange={(v) => onPatch({ text: v, level: "body" } as Partial<BookingBlock>)}
        people={NO_PEOPLE}
        rows={3}
        ariaLabel="Text"
        placeholder="Write something for whoever is filling this in"
        testId={`editor-block-text-${block.id}`}
      />
    );
  }
  const choice = block.kind === "multi" || block.kind === "single";
  // One level only, so a branch never sprouts a branch of its own.
  const branching = block.kind === "single" && !nested;
  const followUps = (branching ? block.followUps : undefined) ?? {};
  const setFor = (option: string, blocks: BookingBlock[]) => {
    const next: BookingFollowUps = { ...followUps };
    if (blocks.length) next[option] = blocks;
    else delete next[option];
    onPatch({ followUps: next } as Partial<BookingBlock>);
  };

  return (
    <>
      <TextBox formatting={block.kind !== "ack"}
        value={block.label}
        onChange={(v) => onPatch({ label: v } as Partial<BookingBlock>)}
        ariaLabel={block.kind === "ack" ? "Statement" : "Question"}
        placeholder={block.kind === "ack" ? "What are they confirming?" : "What are you asking?"}
        className="text-[13px] font-medium"
        testId={`editor-block-label-${block.id}`}
      />
      <TextBox formatting
        value={block.description ?? ""}
        onChange={(v) => onPatch({ description: v || null } as Partial<BookingBlock>)}
        ariaLabel="Help text"
        placeholder="Help text under the question (optional)"
        className="text-2xs text-muted-foreground"
        testId={`editor-block-description-${block.id}`}
      />
      {(block.kind === "short" || block.kind === "long") && (
        <label className="flex w-fit items-center gap-2 text-[13px] text-muted-foreground">
          <Switch
            size="sm"
            checked={block.rich === true}
            onCheckedChange={(on) => onPatch({ rich: on || undefined } as Partial<BookingBlock>)}
            aria-label="Allow rich text formatting"
            data-testid={`editor-block-rich-${block.id}`}
          />
          Allow rich text formatting
        </label>
      )}
      {/* One day or a span of them, with a time of day or without. */}
      {block.kind === "date" && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Segmented
            options={[
              { value: "single", label: "One date" },
              { value: "range", label: "Date range" },
            ]}
            value={block.range ? "range" : "single"}
            onChange={(v: "single" | "range") => onPatch({ range: v === "range" || undefined } as Partial<BookingBlock>)}
            label="One date or a range"
            testId={`editor-block-date-range-${block.id}`}
          />
          <label className="flex w-fit items-center gap-2 text-[13px] text-muted-foreground">
            <Switch
              size="sm"
              checked={block.time === true}
              onCheckedChange={(on) => onPatch({ time: on || undefined } as Partial<BookingBlock>)}
              aria-label="Include a time"
              data-testid={`editor-block-date-time-${block.id}`}
            />
            Include a time
          </label>
        </div>
      )}
      {choice && (
        <div className="mt-1 grid gap-2">
          <ChoiceChips
            options={block.options}
            onChange={(options) => onPatch(patchOptions(block, options))}
            layout={block.kind === "single" && block.display === "dropdown" ? "list" : "chips"}
            testIdPrefix={`editor-block-options-${block.id}`}
            // The branch hangs off the choice it belongs to, rather than off a
            // second copy of the list further down the card.
            renderExtra={
              branching
                ? (index) => {
                    const name = block.options[index]?.name.trim();
                    if (!name) return null;
                    const branch = followUps[name] ?? [];
                    return (
                      <AddFollowUp
                        count={branch.length}
                        optionName={name}
                        onAdd={(created) => setFor(name, [...branch, created])}
                        testId={`editor-followup-add-${block.id}-${slug(name)}`}
                      />
                    );
                  }
                : undefined
            }
          />
          {/* Chips for a few words each; a dropdown for choices that are sentences. */}
          {block.kind === "single" && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="label-quiet">Answered with</span>
              <Segmented
                options={BOOKING_CHOICE_DISPLAYS.map((display) => ({ value: display, label: BOOKING_CHOICE_DISPLAY_LABELS[display] }))}
                value={block.display ?? "chips"}
                onChange={(display: BookingChoiceDisplay) => onPatch({ display } as Partial<BookingBlock>)}
                label="How the choice is answered"
                testId={`editor-block-display-${block.id}`}
              />
            </div>
          )}
          {block.kind === "multi" && (
            <label className="flex w-fit items-center gap-2 text-[13px] text-muted-foreground">
              <Switch
                size="sm"
                checked={block.allowOwn === true}
                onCheckedChange={(on) => onPatch({ allowOwn: on || undefined } as Partial<BookingBlock>)}
                aria-label="Let them add their own"
                data-testid={`editor-block-allow-own-${block.id}`}
              />
              Let them add their own
            </label>
          )}
          {branching && <FollowUpTree block={block} followUps={followUps} setFor={setFor} />}
        </div>
      )}
    </>
  );
}

/**
 * The choices, changed — and the follow-ups kept pointing at the right one.
 *
 * Follow-ups are keyed by the words of the choice that opens them, the way a
 * TAGS column keys its values, so renaming "Yes" to "Yes, confirmed" has to
 * carry its branch across or the branch becomes unreachable. A rename is the
 * only edit that leaves the list the same length, and that is how it is told
 * from the others: a removal read as a rename would hand one choice's questions
 * to whichever choice happened to slide up into its place.
 */
function patchOptions(block: BookingChoiceBlock, next: TagOption[]): Partial<BookingBlock> {
  let followUps = block.followUps;
  if (!followUps) return { options: next } as Partial<BookingBlock>;
  if (next.length === block.options.length) {
    for (const [index, option] of block.options.entries()) {
      const to = next[index]!.name;
      if (option.name !== to) followUps = renameFollowUpKey(followUps, option.name, to);
    }
  }
  const live = new Set(next.map((option) => option.name));
  const kept = Object.fromEntries(Object.entries(followUps ?? {}).filter(([name]) => live.has(name)));
  return { options: next, followUps: kept } as Partial<BookingBlock>;
}

/** The kinds a follow-up may be. A rule inside a two-question branch is furniture nobody needs. */
const FOLLOW_UP_ORDER: BookingBlockKind[] = ["short", "long", "multi", "single", "link", "ack", "text"];

/**
 * The questions each choice opens, under the choices themselves.
 *
 * Only the branches that exist are drawn, each one headed by its own choice and
 * bracketed by the rule the stakeholder's form draws around the same questions.
 * An earlier version listed every choice again under the chips, with an empty
 * "when this is picked" row for each — which meant reading the same six choices
 * twice to find the one branch that had anything in it, and made a question with
 * no follow-ups at all look like a question with six empty ones. Where a branch
 * is added from is the chip; where it is edited is here.
 */
function FollowUpTree({ block, followUps, setFor }: { block: BookingChoiceBlock; followUps: BookingFollowUps; setFor: (option: string, blocks: BookingBlock[]) => void }) {
  // Deleting a follow-up asks first too, when Editor settings say so.
  const askDelete = React.useContext(DeleteGuard);
  const branches = block.options.filter((option) => option.name.trim() && (followUps[option.name]?.length ?? 0) > 0);
  if (branches.length === 0) return null;

  return (
    <div className="mt-1 rounded-lg border border-border/60 bg-surface/30 p-2 sm:p-2.5" data-testid={`editor-followups-${block.id}`}>
      <p className="mb-1.5 flex items-center gap-1.5 label-quiet">
        <CornerDownRight className="size-3 shrink-0" aria-hidden />
        <span className="min-w-0 truncate">Asked only after</span>
      </p>
      <div className="grid gap-2">
        {branches.map((option) => {
          const branch = followUps[option.name] ?? [];
          const line = colorClasses(option.color).dot;
          return (
            <div key={option.name} data-testid={`editor-followup-${block.id}-${slug(option.name)}`}>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex h-6 min-w-0 items-center gap-1.5 rounded-full border border-border bg-card px-2 text-2xs">
                  <ColorDot color={option.color} />
                  <span className="max-w-40 truncate sm:max-w-56">{option.name}</span>
                </span>
                <AddFollowUp
                  count={0}
                  optionName={option.name}
                  onAdd={(created) => setFor(option.name, [...branch, created])}
                  testId={`editor-followup-more-${block.id}-${slug(option.name)}`}
                />
              </div>
              {/* The questions hang off the chip above them, on a line in the
                  chip's own colour: 12px from the left puts it under the middle
                  of the colour dot (px-2 of padding, then half of a size-2.5
                  dot), so the branch visibly descends from the answer that opens
                  it rather than from a grey rule shared with every other answer.
                  Each row carries its own segment — full height plus the gap
                  below it, except the last, which stops at its own elbow. The
                  line therefore ends by pointing into the last question rather
                  than running on past it into nothing. */}
              <div className="relative grid gap-1.5 pl-7">
                {branch.map((child, index) => (
                  <div key={child.id} className="relative">
                    <span aria-hidden className={cn("absolute -left-4 top-0 w-0.5 rounded-full", line, index === branch.length - 1 ? "h-[1.1rem]" : "h-[calc(100%+0.375rem)]")} />
                    <span aria-hidden className={cn("absolute top-[1.1rem] -left-4 h-0.5 w-4 rounded-full", line)} />
                    <FollowUpBlockEditor
                      block={child}
                      color={option.color}
                      onPatch={(patch) => setFor(option.name, branch.map((b) => (b.id === child.id ? ({ ...b, ...patch } as BookingBlock) : b)))}
                      onReplace={(next) => setFor(option.name, branch.map((b) => (b.id === next.id ? next : b)))}
                      onDuplicate={() => setFor(option.name, [...branch.slice(0, index + 1), copyBlockWithNewIds(child), ...branch.slice(index + 1)])}
                      onRemove={() => askDelete(blockName(child), () => setFor(option.name, branch.filter((b) => b.id !== child.id)))}
                    />
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The branch control that lives on a choice: quiet with nothing behind it, and
 * wearing the count once there is.
 *
 * On the chip it is how a branch is started, which is why it sits there and not
 * in a panel of its own — the thing you want to ask something *after* is the
 * thing you click.
 */
function AddFollowUp({ count, optionName, onAdd, testId }: { count: number; optionName: string; onAdd: (block: BookingBlock) => void; testId?: string }) {
  const [open, setOpen] = React.useState(false);
  const label = count > 0 ? `${count} ${count === 1 ? "question" : "questions"} after “${optionName}”; ask another` : `Ask something after “${optionName}”`;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          title={label}
          className={cn(
            "inline-flex h-5 shrink-0 items-center gap-0.5 rounded-full px-1 text-2xs transition-colors",
            count > 0 ? "bg-ring/15 text-ring hover:bg-ring/25" : "text-muted-foreground/70 hover:bg-accent hover:text-foreground",
          )}
          data-testid={testId}
        >
          <CornerDownRight className="size-3" aria-hidden />
          {count > 0 && <span className="tabular">{count}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(14rem,calc(100vw-2rem))] p-1.5">
        <p className="px-2 pt-1 pb-1.5 label-quiet">
          <span className="truncate">Asked after “{optionName}”</span>
        </p>
        <div className="grid gap-0.5">
          {FOLLOW_UP_ORDER.map((kind) => {
            const Icon = BLOCK_ICONS[kind];
            return (
              <button
                key={kind}
                type="button"
                onClick={() => {
                  onAdd(newBookingBlock(kind));
                  setOpen(false);
                }}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-accent"
                data-testid={testId ? `${testId}-${kind}` : undefined}
              >
                <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 truncate">{BOOKING_BLOCK_LABELS[kind]}</span>
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * One question inside a branch.
 *
 * The same card as a question of the brief, without the drag handle, the insert
 * lines or the bookmark: a branch holds two questions at the outside, and
 * reordering or saving one of them is not worth four more controls on a card
 * that is already indented twice.
 */
function FollowUpBlockEditor({
  block,
  color,
  onPatch,
  onReplace,
  onDuplicate,
  onRemove,
}: {
  block: BookingBlock;
  color: ColorToken;
  onPatch: (patch: Partial<BookingBlock>) => void;
  onReplace: (block: BookingBlock) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const actions: MenuAction[] = [
    ...requiredAction(block, onPatch),
    { type: "item", label: "Duplicate", icon: <Copy />, onSelect: onDuplicate, testId: "block-menu-duplicate" },
    { type: "separator" },
    { type: "item", label: "Delete", icon: <Trash2 />, destructive: true, onSelect: onRemove, testId: "block-menu-delete" },
  ];
  return (
    <ContextActions actions={actions} fieldsKeepMenu isolate>
    <div>
    <EditorSection
      className="bg-card"
      bodyClassName="p-2.5"
      // The title bar is tinted with the choice that opens it, so a card read
      // on its own still says which answer it belongs to — the line only says
      // that while you can see the chip at the top of it.
      headerClassName={colorClasses(color).soft}
      testId={`editor-block-${block.id}`}
      title={<KindSwitch block={block} onReplace={onReplace} />}
      aside={
        <>
          {isQuestionBlock(block) && <RequiredSwitch block={block} onPatch={onPatch} />}
          <Handle label="Duplicate" onClick={onDuplicate} testId={`editor-block-copy-${block.id}`}>
            <Copy />
          </Handle>
          <Handle label="Remove" onClick={onRemove} destructive testId={`editor-block-remove-${block.id}`}>
            <Trash2 />
          </Handle>
        </>
      }
    >
      <BlockBody block={block} onPatch={onPatch} nested />
    </EditorSection>
    </div>
    </ContextActions>
  );
}

/**
 * The kind in a block's title bar, and the way to change it.
 *
 * Kinds that carry the same wording switch in place (convertBlock): a short
 * answer that turned out to need a paragraph is not a question to type again.
 * When the switch would throw away something written, the follow-ups of a
 * single choice, it asks first. A kind with nothing to switch to is a label.
 */
function KindSwitch({ block, onReplace }: { block: BookingBlock; onReplace: (block: BookingBlock) => void }) {
  const [asking, setAsking] = React.useState<{ kind: BookingBlockKind; next: BookingBlock; dropped: string[] } | null>(null);
  const kinds = switchableKinds(block.kind);
  const Icon = BLOCK_ICONS[block.kind];
  if (kinds.length < 2) {
    return (
      <>
        <Icon className="size-3 shrink-0" aria-hidden />
        <span className="truncate">{BOOKING_BLOCK_LABELS[block.kind]}</span>
      </>
    );
  }
  const choose = (kind: BookingBlockKind) => {
    if (kind === block.kind) return;
    const { block: next, dropped } = convertBlock(block, kind);
    if (dropped.length) setAsking({ kind, next, dropped });
    else onReplace(next);
  };
  return (
    <>
      <Select value={block.kind} onValueChange={(v) => choose(v as BookingBlockKind)}>
        <SelectTrigger className="h-6 w-auto min-w-11 shrink gap-1 border-transparent bg-transparent px-1 text-2xs font-medium shadow-none hover:bg-accent/60" aria-label="Question kind" data-testid={`editor-block-kind-${block.id}`}>
          <Icon className="size-3 shrink-0" aria-hidden />
          <span className="truncate">{BOOKING_BLOCK_LABELS[block.kind]}</span>
        </SelectTrigger>
        <SelectContent>
          {kinds.map((kind) => {
            const KindIcon = BLOCK_ICONS[kind];
            return (
              <SelectItem key={kind} value={kind} data-testid={`editor-block-kind-${block.id}-${kind}`}>
                <span className="flex items-center gap-2">
                  <KindIcon className="size-3.5 text-muted-foreground" aria-hidden />
                  {BOOKING_BLOCK_LABELS[kind]}
                </span>
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
      <ConfirmDialog
        open={asking !== null}
        onOpenChange={(open) => !open && setAsking(null)}
        title={`Switch to ${asking ? BOOKING_BLOCK_LABELS[asking.kind] : ""}?`}
        description={asking ? `Its ${asking.dropped.join(" and ")} will be removed.` : undefined}
        confirmLabel="Switch"
        destructive
        onConfirm={() => {
          if (asking) onReplace(asking.next);
          setAsking(null);
        }}
      />
    </>
  );
}

/** The Required switch of a question; an acknowledgement is always required, so its switch stays on. */
function RequiredSwitch({ block, onPatch }: { block: BookingQuestionBlock; onPatch: (patch: Partial<BookingBlock>) => void }) {
  const always = block.kind === "ack";
  return (
    <label className="mr-1 flex items-center gap-1.5 text-2xs text-muted-foreground" title={always ? "Always required" : undefined}>
      <Switch
        size="sm"
        checked={always || block.required}
        disabled={always}
        aria-label="Required"
        onCheckedChange={(on) => onPatch({ required: on } as Partial<BookingBlock>)}
        data-testid={`editor-block-required-${block.id}`}
      />
      Required
    </label>
  );
}

// ---- saved blocks -------------------------------------------------------------


/**
 * The workspace's saved blocks, ready to drop into the brief. Each can be
 * duplicated, deleted, or edited in a pop-up with Save and Discard; the menu
 * comes back when the pop-up closes.
 */
function SavedBlocksMenu({
  saved,
  onInsert,
  onDelete,
  onUpdate,
  onDuplicate,
  testIdPrefix = "brief",
}: {
  saved: BookingSavedBlock[];
  onInsert: (saved: BookingSavedBlock) => void;
  onDelete: (saved: BookingSavedBlock) => Promise<void>;
  onUpdate: (saved: BookingSavedBlock, input: { name: string; block: BookingBlock }) => Promise<void>;
  onDuplicate: (saved: BookingSavedBlock) => Promise<BookingSavedBlock>;
  testIdPrefix?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [deleting, setDeleting] = React.useState<BookingSavedBlock | null>(null);
  const [editing, setEditing] = React.useState<{ id: string; block: BookingBlock } | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  // Edit and Delete open a dialog: they wait until the row's menu has let go of the focus.
  const rowGuard = useMenuFocusGuard();
  const editedEntry = editing ? saved.find((b) => b.id === editing.id) ?? null : null;
  const dirty = editing !== null && editedEntry !== null && !sameJson(editing.block, editedEntry.block);
  // Gone from the list (deleted elsewhere): nothing left to edit.
  if (editing && !editedEntry) setEditing(null);

  const startEditing = (entry: BookingSavedBlock) => {
    setOpen(false);
    setEditing({ id: entry.id, block: entry.block });
  };
  // Back to the menu the block was opened from.
  const stopEditing = () => {
    setEditing(null);
    setOpen(true);
  };
  const patchEditing = (patch: Partial<BookingBlock>) => setEditing((e) => (e ? { ...e, block: { ...e.block, ...patch } as BookingBlock } : e));
  const saveEditing = async () => {
    if (!editing || !editedEntry) return;
    setBusy(editing.id);
    try {
      await onUpdate(editedEntry, { name: savedName(editing.block), block: editing.block });
      toast.success(`Saved “${savedName(editing.block)}”`);
      stopEditing();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the block");
    } finally {
      setBusy(null);
    }
  };
  const duplicate = async (entry: BookingSavedBlock) => {
    setBusy(entry.id);
    try {
      const copy = await onDuplicate(entry);
      toast.success(`Duplicated as “${copy.name}”`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not duplicate the block");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground" data-testid={`${testIdPrefix}-saved-blocks`}>
            <Bookmark /> Saved blocks
            {saved.length > 0 && <span className="text-2xs tabular">{saved.length}</span>}
            <ChevronDown className="opacity-60" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" side="top" className="w-[min(30rem,calc(100vw-2rem))] p-2" data-testid={`${testIdPrefix}-saved-blocks-menu`}>
          {saved.length === 0 ? (
            <p className="px-2 py-3 text-center text-[13px] text-muted-foreground">
              Nothing saved yet. The bookmark on any block keeps it here for every brief.
            </p>
          ) : (
            <ul className="scrollbar-thin max-h-[min(28rem,60vh)] space-y-0.5 overflow-y-auto">
              {saved.map((entry) => {
                const Icon = BLOCK_ICONS[entry.block.kind];
                return (
                  // The whole name on hover, beside the row: a tip on the name alone covered its buttons.
                  <Tooltip key={entry.id}>
                  <ContextActions
                    isolate
                    onCloseAutoFocus={rowGuard.onCloseAutoFocus}
                    actions={[
                      { type: "item", label: "Insert", icon: <Plus />, onSelect: () => { onInsert(entry); setOpen(false); }, testId: "saved-block-menu-insert" },
                      { type: "item", label: "Edit", icon: <Pencil />, disabled: busy !== null, onSelect: () => rowGuard.run(() => startEditing(entry)), testId: "saved-block-menu-edit" },
                      { type: "item", label: "Duplicate", icon: <Copy />, disabled: busy !== null, onSelect: () => void duplicate(entry), testId: "saved-block-menu-duplicate" },
                      { type: "separator" },
                      { type: "item", label: "Delete", icon: <Trash2 />, destructive: true, disabled: busy !== null, onSelect: () => rowGuard.run(() => setDeleting(entry)), testId: "saved-block-menu-delete" },
                    ]}
                  >
                  <TooltipTrigger asChild>
                  <li className="flex items-center gap-0.5 rounded-md pr-1 hover:bg-accent" data-testid={`saved-block-${entry.id}`}>
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-[13px]"
                        onClick={() => {
                          onInsert(entry);
                          setOpen(false);
                        }}
                        data-testid={`saved-block-insert-${entry.id}`}
                      >
                        <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="min-w-0 flex-1 truncate">{blockName(entry.block)}</span>
                      </button>
                    <Handle label={`Edit saved block ${blockName(entry.block)}`} onClick={() => startEditing(entry)} disabled={busy !== null} testId={`saved-block-edit-${entry.id}`}>
                      <Pencil />
                    </Handle>
                    <Handle label={`Duplicate saved block ${blockName(entry.block)}`} onClick={() => void duplicate(entry)} disabled={busy !== null} testId={`saved-block-copy-${entry.id}`}>
                      {busy === entry.id ? <LoaderCircle className="animate-spin" /> : <Copy />}
                    </Handle>
                    <Handle label={`Delete saved block ${blockName(entry.block)}`} onClick={() => setDeleting(entry)} destructive disabled={busy !== null} testId={`saved-block-delete-${entry.id}`}>
                      <Trash2 />
                    </Handle>
                  </li>
                  </TooltipTrigger>
                  </ContextActions>
                  <TooltipContent side="right">
                    <SavedBlockTip entry={entry} />
                  </TooltipContent>
                  </Tooltip>
                );
              })}
            </ul>
          )}
        </PopoverContent>
      </Popover>
      <Dialog
        open={editing !== null}
        onOpenChange={(next) => {
          if (next) return;
          // Unsaved changes keep it open: they are saved or discarded, never lost to a stray click.
          if (dirty) {
            toast("Save or discard the changes first");
            return;
          }
          stopEditing();
        }}
      >
        <DialogContent size="lg" data-testid="saved-block-edit-dialog">
          <DialogHeader>
            <DialogTitle>Edit saved block</DialogTitle>
            <DialogDescription>Briefs that already use it keep their copy.</DialogDescription>
          </DialogHeader>
          {editing && (
            <SavedBlockEditor
              block={editing.block}
              dirty={dirty}
              busy={busy === editing.id}
              onPatch={patchEditing}
              onReplace={(block) => setEditing((e) => (e ? { ...e, block } : e))}
              onSave={() => void saveEditing()}
              onDiscard={stopEditing}
              testId={`saved-block-editor-${editing.id}`}
            />
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(next) => !next && setDeleting(null)}
        title={`Delete “${deleting ? blockName(deleting.block) : ""}”?`}
        description="The saved block goes for everyone. Briefs it was dropped into keep their copy."
        confirmLabel="Delete block"
        destructive
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await onDelete(deleting);
            toast.success(`Deleted “${blockName(deleting.block)}”`);
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not delete the block");
          }
          setDeleting(null);
        }}
      />
    </>
  );
}

/** Names a block and keeps it. Opens with the block's own words as the name, which is usually right. */
/**
 * A saved block opened for editing: its name, then the same card a block has in
 * the brief (kind, required, the question, its choices), with Save and Discard.
 */
function SavedBlockEditor({
  block,
  dirty,
  busy,
  onPatch,
  onReplace,
  onSave,
  onDiscard,
  testId,
}: {
  block: BookingBlock;
  dirty: boolean;
  busy: boolean;
  onPatch: (patch: Partial<BookingBlock>) => void;
  onReplace: (block: BookingBlock) => void;
  onSave: () => void;
  onDiscard: () => void;
  testId: string;
}) {
  const question = isQuestionBlock(block);
  return (
    <div className="space-y-4" data-testid={testId}>
      <div className="space-y-2 rounded-xl border border-border/70 bg-surface/40 p-3">
      <div className="flex items-center gap-1.5">
        <KindSwitch block={block} onReplace={onReplace} />
        <span className="flex-1" />
        {question && <RequiredSwitch block={block} onPatch={onPatch} />}
      </div>
      <BlockBody block={block} onPatch={onPatch} />
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDiscard} disabled={busy} data-testid={`${testId}-discard`}>
          Discard
        </Button>
        <Button type="button" onClick={onSave} disabled={!dirty || !savedName(block) || busy} data-testid={`${testId}-save`}>
          {busy && <LoaderCircle className="animate-spin" />} Save
        </Button>
      </DialogFooter>
    </div>
  );
}

/** A saved block in full: its whole question, on one line where it fits. */
function SavedBlockTip({ entry }: { entry: BookingSavedBlock }) {
  return (
    <span className="block max-w-72 whitespace-normal" data-testid="saved-block-tip">
      {blockName(entry.block)}
    </span>
  );
}
