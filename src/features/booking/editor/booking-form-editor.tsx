"use client";

import { Archive, Boxes, CalendarClock, Check, Info, ChevronDown, CircleCheck, Copy, ExternalLink, Eye, EyeOff, FileDown, Link2, LoaderCircle, MessageSquareQuote, Palette, Pencil, Plus, Redo2, Rocket, Search, Settings2, Save, SkipForward, Split, SquareKanban, Trash2, Undo2, X } from "lucide-react";
import * as React from "react";
import { BOARD_ROW, TEAM_ROW } from "@/components/shared/team-board-rows";
import { createPortal } from "react-dom";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { restrictToParentElement } from "@dnd-kit/modifiers";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { toast } from "sonner";
import { ColorPicker } from "@/components/shared/color-picker";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { SimpleTooltip } from "@/components/ui/tooltip";
import { copyToClipboard } from "@/features/members/hooks";
import { DynamicIcon } from "@/components/shared/dynamic-icon";
import { IconPicker } from "@/components/shared/icon-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ContextActions, renderDropdown, useMenuFocusGuard, type MenuAction } from "@/components/layout/row-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { Board, BookingBlock, BookingForm as BookingFormData, BookingFormSchedule, BookingFormTemplate, BookingSavedBlock, BookingSavedService, BookingServiceType, BookingStandardField, BookingStandardKey, BookingTemplate, ColorToken, WorkType } from "@/domain";
import { activeSchedule, scheduleToday, upcomingSchedules } from "@/domain";
import { format, parseISO } from "date-fns";
import {
  BASICS_SLOT_KEYS,
  BOOKING_STANDARD_KEY_LABELS,
  MAX_WORK_TYPE_NAME,
  MAX_WORK_TYPES,
  bookingQuestionNumbers,
  basicsEntryId,
  basicsLayout,
  copyBlockWithNewIds,
  copyServiceWithNewIds,
  isQuestionBlock,
  isRequesterKey,
  newServiceType,
  newStandardField,
  normaliseWorkTypes,
  syncFormWorkTypes,
  type TagOption,
} from "@/domain";
import { colorClasses } from "@/lib/colors";
import { cn } from "@/lib/utils";
import { bookingFormTemplateSchema, normaliseBookingTemplate } from "@/services/booking";
import { AssetList, AssetTypePicker, Chip, ChipGroup, NumberBadge, SPAN, ServiceCardShell, StandardField, slug } from "../booking-fields";
import { PastBookingsList, samplePastBookings } from "../wizard/booking-wizard";
import { RmitPixel } from "@/features/auth/components/auth-shell";
import { emptyBookingRequest } from "@/services/booking";
import { BlocksBuilder, BriefBuilder, type FixedEntry, type SavedBlockActions } from "./brief-builder";
import { useDraftHistory } from "./editor-history";
import { findInForm, type FormFindResult } from "./find-in-form";
import { PreviewDialog } from "./preview-dialog";
import { ReceiptLinksOffPrompt } from "./receipt-links-prompt";
import { RoutingDialog } from "./routing-dialog";
import { PastFormsButton, PublishDialog, PublishedFormCard, ScheduledFormCard, type PublishedFormInfo } from "./published-form";
import { DragHandle, EDITOR_HOVER_OUTLINE, EditorCommonActions, EditorSection, Handle, TextBox, TRACKED, TrackedMark } from "./editor-controls";
import { TemplatesPanel } from "./templates-menu";
import { freeWorkTypeColor, useSaveWorkTypes } from "@/features/workspace/work-types-section";
import { newId } from "@/lib/ids";
import { editorZoom, useEditorSettings } from "./editor-settings";
import { SavedFormsDialog, type SavedFormsActions } from "./saved-forms-dialog";
import Link from "next/link";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { routes } from "@/lib/routes";
import { beginUnsavedWork } from "@/lib/unsaved-work";

/**
 * The form editor: four steps, edited in the order a stakeholder meets them.
 *
 * Nothing typed here reaches a stakeholder. The editor works on a draft stored
 * against the workspace — saved, closed and picked up again as often as it
 * takes — and the live form changes only when somebody publishes it. That
 * separation is the point: building a service's brief is an afternoon's work,
 * and for the whole of that afternoon people are still booking.
 *
 * Every control is in plain sight. The first version drew the finished form and
 * kept the handles for hovering; it looked right and edited badly, most of all
 * on the service cards, where a strip of controls floated over whichever card
 * was picked. Now a card is picked and its settings open in a panel underneath.
 */

const ALLOCATION_TEAM = "__allocation__";
/** "Auto-allocation…" in Bookings go to: opens its rules rather than choosing a team. */
/** A board picked directly in Bookings go to, as `board:<id>`. */
const BOARD = "board:";
const BY_WORK_TYPE = "__by_work_type__";


/** Tells the editor's form that work types changed from inside it (see followWorkTypes). */
const FollowWorkTypes = React.createContext<(list: readonly { name: string; color: ColorToken }[], renames: ReadonlyMap<string, string>) => void>(() => {});

/** Where this browser keeps the auto-save choice. */
const AUTOSAVE_KEY = "streamline.booking-template-autosave";
/** How long after the last change auto-save waits, so typing a word is one save. */
const AUTOSAVE_DELAY_MS = 1500;
/** Held here too, for a browser that refuses storage: on for this visit only. */
let autoSaveFallback = false;
const autoSaveListeners = new Set<() => void>();
function readAutoSave(): boolean {
  try {
    return window.localStorage.getItem(AUTOSAVE_KEY) === "1";
  } catch {
    return autoSaveFallback;
  }
}
function writeAutoSave(on: boolean) {
  autoSaveFallback = on;
  try {
    window.localStorage.setItem(AUTOSAVE_KEY, on ? "1" : "0");
  } catch {
    // Storage blocked: the fallback above carries it.
  }
  autoSaveListeners.forEach((listener) => listener());
}
function subscribeAutoSave(listener: () => void) {
  autoSaveListeners.add(listener);
  return () => void autoSaveListeners.delete(listener);
}
export interface BookingFormEditorProps {
  form: BookingFormData;
  /** The form stakeholders are being served right now; what "Publish" would replace. */
  live: BookingFormTemplate;
  /** What the editor opens on: the saved draft, or the live form when there is no draft. */
  initial: BookingFormTemplate;
  templates: BookingTemplate[];
  savedBlocks: BookingSavedBlock[];
  publishing: boolean;
  /** After a past form is published again from the published form card: the page refreshes what is live. */
  onRepublished?: () => Promise<void>;
  /** `keepDraft` leaves the saved draft alone: for a template published straight from the list. */
  onPublish: (template: BookingFormTemplate, name: string, options?: { keepDraft?: boolean }) => Promise<void>;
  /** The form stakeholders are using: its name, when it went live, how much it has been booked through. */
  published: Omit<PublishedFormInfo, "template">;
  /** The team's name, which a newly published form is named after unless someone types another. */
  teamName: string;
  onDiscardDraft: () => Promise<void>;
  /**
   * Keeps the form in the editor as the workspace's draft, so the preview page
   * can show it (/<workspace>/booking/preview?form=draft). Absent where the
   * page offers no preview link of the editor's form.
   */
  onSaveDraft?: (template: BookingFormTemplate) => Promise<void>;
  /** Leaves the editor, where the page has somewhere to go. */
  onClose?: () => void;
  onSaveTemplate: (input: { name: string; description: string | null; template: BookingFormTemplate }) => Promise<void>;
  onDeleteTemplate: (template: BookingTemplate) => Promise<void>;
  /** Scheduled windows, for the Saved forms dialog and the published card. */
  schedules?: BookingFormSchedule[];
  /** Publishing and scheduling saved forms; absent where the page offers neither. */
  savedFormActions?: Omit<SavedFormsActions, "onLoad">;
  onSaveBlock: (input: { name: string; block: BookingBlock }) => Promise<void>;
  onDeleteSavedBlock: (saved: BookingSavedBlock) => Promise<void>;
  onUpdateSavedBlock: (saved: BookingSavedBlock, input: { name: string; block: BookingBlock }) => Promise<void>;
  onDuplicateSavedBlock: (saved: BookingSavedBlock) => Promise<BookingSavedBlock>;
  /** Services stashed for the workspace, to add to this form or any other. */
  savedServices: BookingSavedService[];
  /** Keeps a copy of a service in the stash; `replaced` when one of the same name was there. */
  onStashService: (service: BookingServiceType) => Promise<{ replaced: boolean }>;
  onDeleteSavedService: (saved: BookingSavedService) => Promise<void>;
  /** Where the editing controls go. Given one, they sit beside the form rather than above it. */
  panelContainer?: HTMLElement | null;
  /** Where Undo, Redo and Find go: the side panel's toolbar. Without one, beside the step tabs. */
  toolsContainer?: HTMLElement | null;
}

const STEP_TABS = [
  { key: "basics", label: "Overview" },
  { key: "brief", label: "Details" },
  { key: "assets", label: "Assets" },
  { key: "review", label: "Confirm" },
] as const;

type StepTab = (typeof STEP_TABS)[number]["key"];

export function BookingFormEditor({
  form,
  live,
  initial,
  templates,
  savedBlocks,
  publishing,
  onRepublished,
  onPublish,
  published,
  teamName,
  onDiscardDraft,
  onSaveDraft,
  onClose,
  onSaveTemplate,
  onDeleteTemplate,
  schedules,
  savedFormActions,
  onSaveBlock,
  onDeleteSavedBlock,
  onUpdateSavedBlock,
  onDuplicateSavedBlock,
  savedServices,
  onStashService,
  onDeleteSavedService,
  panelContainer,
  toolsContainer,
}: BookingFormEditorProps) {
  const ws = useWorkspace();
  const editorSettings = useEditorSettings();
  const [draft, setDraft] = React.useState<BookingFormTemplate>(() => clone(initial));
  /**
   * What was last written down, as far as this editor is concerned.
   *
   * Kept here rather than read back from the query, because a save that
   * refetched and remounted the editor would throw away which step was open —
   * saving on step two and landing on step one is the sort of thing that stops
   * people saving.
   */
  const [saved, setSaved] = React.useState<BookingFormTemplate>(() => clone(initial));
  const [tab, setTab] = React.useState<StepTab>("basics");
  // A step opens at its top: switching scrolls whatever holds the editor back
  // up to it, instead of landing partway down the new step.
  const rootRef = React.useRef<HTMLDivElement>(null);
  const openStep = (key: StepTab) => {
    setTab(key);
    const root = rootRef.current;
    let scroller = root?.parentElement ?? null;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    if (!root) return;
    if (scroller) {
      const top = root.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
      if (scroller.scrollTop > top) scroller.scrollTo({ top: Math.max(0, top - 8) });
    } else if (root.getBoundingClientRect().top < 0) {
      window.scrollTo({ top: Math.max(0, window.scrollY + root.getBoundingClientRect().top - 8) });
    }
  };
  /** The service picked on step one and open on step two: one choice, both places. */
  const [selectedService, setSelectedService] = React.useState<string | null>(() => initial.services[0]?.id ?? null);
  const [removingService, setRemovingService] = React.useState<string | null>(null);
  const [confirmDrop, setConfirmDrop] = React.useState(false);
  // Which form the preview runs: the draft being edited, or the one people are booking through.
  const [previewing, setPreviewing] = React.useState<"draft" | "live" | "scheduled" | null>(null);
  const [confirmPublish, setConfirmPublish] = React.useState(false);
  /** A saved template on its way to going live straight from the list. */
  /**
   * The template the editor was last filled from, as it was saved, so its slot
   * can be written over in one click. Forgotten when the editor is filled from
   * anywhere else, or when that template is deleted.
   */
  const [fromTemplate, setFromTemplate] = React.useState<{ id: string; name: string; description: string | null; template: BookingFormTemplate } | null>(null);
  const [updatingTemplate, setUpdatingTemplate] = React.useState(false);
  /** A template just saved from the editor, until the list brings it back with its id. */
  const [justSaved, setJustSaved] = React.useState<{ name: string; description: string | null; template: BookingFormTemplate } | null>(null);
  if (justSaved) {
    const found = templates.find((t) => t.name.trim().toLowerCase() === justSaved.name.trim().toLowerCase());
    if (found) {
      setFromTemplate({ id: found.id, name: found.name, description: found.description ?? null, template: justSaved.template });
      setJustSaved(null);
    }
  }

  const check = bookingFormTemplateSchema.safeParse(draft);
  const problem = check.success ? null : (check.error.issues[0]?.message ?? "Something in the form is not right yet");
  // Three things can differ, and each has its own button. What is on screen
  // against what was last saved says whether there is anything to save; what is
  // on screen against what is live says whether there is anything to publish;
  // and what was last saved against what is live says whether a draft is
  // sitting there waiting, which is the one worth offering to throw away.
  // Each compared as it would be stored: a publish hands back the form in the
  // schema's key order with its defaults filled in, and a form that differs from
  // what is on screen only in that way is the same form.
  const draftKey = React.useMemo(() => formKey(draft), [draft]);
  const savedKey = React.useMemo(() => formKey(saved), [saved]);
  const liveKey = React.useMemo(() => formKey(live), [live]);
  const savedHere = draftKey === savedKey;
  // Still in the list: a template deleted since it was loaded has no slot to write back to.
  const template = fromTemplate && templates.some((t) => t.id === fromTemplate.id) ? fromTemplate : null;
  const templateChanged = !!template && draftKey !== formKey(template.template);

  const [autoStatus, setAutoStatus] = React.useState<"idle" | "saving" | "saved" | "error">("idle");
  const [autoSavedAt, setAutoSavedAt] = React.useState<number | null>(null);
  // Writes the editor's form into the template it was loaded from. Quiet when
  // auto-saving: the status line under the button says how it went.
  const updateTemplate = React.useCallback(
    async (quiet: boolean) => {
      if (!template) return;
      const snapshot = clone(draft);
      setUpdatingTemplate(true);
      if (quiet) setAutoStatus("saving");
      try {
        await onSaveTemplate({ name: template.name, description: template.description, template: snapshot });
        // What was written, not what is on screen now: an edit made while it was
        // saving still counts as a change, and is saved in turn.
        setFromTemplate({ ...template, template: snapshot });
        if (quiet) {
          setAutoStatus("saved");
          setAutoSavedAt(Date.now());
        } else toast.success(`“${template.name}” updated`);
      } catch (error) {
        if (quiet) setAutoStatus("error");
        else toast.error(error instanceof Error ? error.message : "Could not update the saved form");
      } finally {
        setUpdatingTemplate(false);
      }
    },
    [template, draft, onSaveTemplate],
  );

  // Auto-save, a choice kept in this browser: a template loaded into the editor
  // takes each change a moment after the typing stops, while the form is valid.
  // Off on the server and until this browser says otherwise.
  const autoSave = React.useSyncExternalStore(subscribeAutoSave, readAutoSave, () => false);
  const setAutoSave = writeAutoSave;
  const autoReady = autoSave && !!template && templateChanged && check.success && !updatingTemplate;
  React.useEffect(() => {
    if (!autoReady) return;
    const timer = window.setTimeout(() => void updateTemplate(true), AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [autoReady, draftKey, updateTemplate]);
  // Saved means the stored copy reads back the same as the editor, not only that
  // the write returned: until the list of templates comes back matching, it is
  // still being checked.
  const storedCopy = template ? templates.find((t) => t.id === template.id)?.template : undefined;
  const confirmed = !!template && !!storedCopy && formKey(storedCopy) === formKey(template.template);
  const templatePending = autoSave && !!template && (templateChanged || !confirmed);
  // Until then, leaving asks first: closing or reloading the tab, or a link out of the editor.
  React.useEffect(() => (templatePending ? beginUnsavedWork() : undefined), [templatePending]);
  const pendingName = templatePending ? template.name : null;
  React.useEffect(() => {
    if (!pendingName) return;
    const onClick = (event: MouseEvent) => {
      const link = (event.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || link.target === "_blank" || event.defaultPrevented) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      if (!window.confirm(`Changes to “${pendingName}” are not saved yet. Leave anyway?`)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [pendingName]);
  const matchesLive = draftKey === liveKey;
  const draftWaiting = savedKey !== liveKey;
  // Changes that are neither saved as the draft nor live would be lost by a
  // refresh (the new-version card's included) or by leaving the page, so while
  // there are any the browser asks first. Several people edit this form.
  const unsaved = !savedHere && !matchesLive;
  React.useEffect(() => (unsaved ? beginUnsavedWork() : undefined), [unsaved]);

  // The live form changed under the editor (a past form published again, or
  // someone else publishing): an editor that held the old live form and
  // nothing else moves to the new one; one holding changes keeps them.
  const [lastLive, setLastLive] = React.useState(liveKey);
  if (lastLive !== liveKey) {
    setLastLive(liveKey);
    if (draftKey === lastLive) {
      setDraft(clone(live));
      setSaved(clone(live));
      setFromTemplate(null);
      setSelectedService(live.services[0]?.id ?? null);
    }
  }

  // A work type renamed, recoloured or removed from the service panel: the form
  // in the editor follows at once, as every stored form does on the server.
  const followWorkTypes = React.useCallback(
    (list: readonly { name: string; color: ColorToken }[], renames: ReadonlyMap<string, string>) => setDraft((prev) => syncFormWorkTypes(prev, list, renames)),
    [],
  );
  const update = (fn: (t: BookingFormTemplate) => void) =>
    setDraft((prev) => {
      const next = clone(prev);
      fn(next);
      return next;
    });

  // Undo and redo, a step at a time: every change to the form, a burst of typing as one.
  const history = useDraftHistory(draft, draftKey, formKey);
  const undo = () => {
    const to = history.undo();
    if (to) setDraft(clone(to));
  };
  const redo = () => {
    const to = history.redo();
    if (to) setDraft(clone(to));
  };
  // Find keeps whether it is open to itself: opening it re-draws the search box, not every block of the form.
  const openFindRef = React.useRef<(() => void) | null>(null);
  const setFindOpen = (open: boolean) => {
    if (open) openFindRef.current?.();
  };
  // Ctrl+Z and Ctrl+Shift+Z (or Ctrl+Y) step through the form's changes; in a
  // field they stay the field's own. Ctrl+F finds in the form, not the workspace.
  const onEditorKey = React.useEffectEvent((event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    // Only while the editor is on screen: Portal and Booking keeps it loaded but hidden, and its keys stay the app's there.
    if (!rootRef.current || rootRef.current.getClientRects().length === 0) return;
    const key = event.key.toLowerCase();
    // Another dialog open over the editor: Ctrl+F still never opens the app's search here.
    const covered = !!document.querySelector('[role="dialog"][data-state="open"]:not([data-testid="editor-find-panel"]), [role="alertdialog"][data-state="open"]');
    if (key === "f") {
      // On this page Ctrl+F is the form's own Find, over the app's search.
      event.preventDefault();
      event.stopPropagation();
      if (!covered) setFindOpen(true);
      return;
    }
    if (covered) return;
    if (key !== "z" && key !== "y") return;
    if ((event.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) return;
    event.preventDefault();
    if (key === "z" && !event.shiftKey) undo();
    else redo();
  });
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => onEditorKey(event);
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);
  // A search result: its step, its service, and the block itself brought into view for a moment.
  const goToFound = (result: FormFindResult) => {
    if (result.serviceId) setSelectedService(result.serviceId);
    openStep(result.step);
    window.setTimeout(() => {
      const found = rootRef.current?.querySelector<HTMLElement>(result.target);
      if (!found) return;
      const card = found.closest<HTMLElement>("[data-editor-block]") ?? found;
      card.scrollIntoView({ block: "center", behavior: "smooth" });
      card.dataset.found = "true";
      card.animate?.([{ boxShadow: "0 0 0 3px var(--ring)" }, { boxShadow: "0 0 0 3px transparent" }], { duration: 1800, easing: "ease-out" });
      window.setTimeout(() => delete card.dataset.found, 1800);
    }, 80);
  };
  // A block copied or moved to another service, from its right-click menu: it goes to the end of that service's brief.
  const sendBlock = (fromId: string) => (block: BookingBlock, toId: string, move: boolean) => {
    const target = draft.services.find((s) => s.id === toId);
    if (!target) return;
    update((t) => {
      t.services.find((s) => s.id === toId)!.blocks.push(move ? clone(block) : copyBlockWithNewIds(block));
      if (move) {
        const from = t.services.find((s) => s.id === fromId)!;
        from.blocks = from.blocks.filter((b) => b.id !== block.id);
      }
    });
    toast.success(`${move ? "Moved" : "Copied"} to “${target.name || "Untitled service"}”`, { action: { label: "Open", onClick: () => setSelectedService(toId) } });
  };

  const service = draft.services.find((s) => s.id === selectedService) ?? draft.services[0] ?? null;
  const removing = draft.services.find((s) => s.id === removingService) ?? null;
  const patchService = (id: string, patch: Partial<BookingServiceType>) => update((t) => Object.assign(t.services.find((x) => x.id === id)!, patch));
  const addService = () => {
    const fresh = newServiceType("New service");
    update((t) => t.services.push(fresh));
    setSelectedService(fresh.id);
  };
  // From Details: a service is set up on Overview, so go there with it picked and its settings in view.
  const addServiceOnOverview = () => {
    addService();
    openStep("basics");
    window.setTimeout(() => document.querySelector('[data-testid^="editor-service-panel-"]')?.scrollIntoView({ block: "center", behavior: "smooth" }), 80);
  };
  const duplicateService = (id: string) =>
    update((t) => {
      const at = t.services.findIndex((x) => x.id === id);
      const source = t.services[at]!;
      // New ids throughout: the copy's questions are answered apart from the original's.
      const copy = { ...copyServiceWithNewIds(source), name: freeServiceName(t.services, `${source.name} copy`) };
      t.services.splice(at + 1, 0, copy);
      setSelectedService(copy.id);
    });
  const removeService = (id: string) => {
    update((t) => (t.services = t.services.filter((x) => x.id !== id)));
    if (selectedService === id) setSelectedService(draft.services.find((x) => x.id !== id)?.id ?? null);
  };
  const [renamingService, setRenamingService] = React.useState<string | null>(null);
  const renaming = draft.services.find((s) => s.id === renamingService) ?? null;
  const stashService = async (s: BookingServiceType) => {
    try {
      const { replaced } = await onStashService(clone(s));
      toast.success(replaced ? `Replaced the stashed “${s.name}”` : `Stashed “${s.name}”`, { description: "Add it to any form from Stashed, beside Add a service." });
    } catch (error) {
      toast.error(error instanceof Error && error.message ? `Could not stash it: ${error.message}` : "Could not stash it");
    }
  };
  // A stashed service comes in as a copy with ids of its own, its work types as they stand now.
  const addStashed = (saved: BookingSavedService) => {
    const copy = copyServiceWithNewIds(saved.service);
    copy.name = freeServiceName(draft.services, copy.name);
    const [synced] = syncFormWorkTypes({ ...draft, services: [copy] }, normaliseWorkTypes(ws.workspace.workTypes).workTypes).services;
    update((t) => t.services.push(synced!));
    setSelectedService(synced!.id);
    toast.success(`Added “${synced!.name}”`);
  };
  // Right-click on a service, on step one's cards and in step two's picker. A
  // pick that opens a dialog waits until the menu has let go of the focus.
  const menuGuard = useMenuFocusGuard();
  const serviceActions = (s: BookingServiceType): MenuAction[] => [
    { type: "item", label: "Rename", icon: <Pencil />, onSelect: () => menuGuard.run(() => setRenamingService(s.id)), testId: "service-menu-rename" },
    { type: "item", label: "Duplicate", icon: <Copy />, onSelect: () => duplicateService(s.id), testId: "service-menu-duplicate" },
    { type: "item", label: "Stash", icon: <Archive />, onSelect: () => void stashService(s), testId: "service-menu-stash" },
    { type: "separator" },
    { type: "item", label: "Delete", icon: <Trash2 />, destructive: true, disabled: draft.services.length === 1, hint: draft.services.length === 1 ? "The only one" : undefined, onSelect: () => menuGuard.run(() => setRemovingService(s.id)), testId: "service-menu-delete" },
  ];
  const serviceMenu: ServiceMenu = { actionsFor: serviceActions, onCloseAutoFocus: menuGuard.onCloseAutoFocus };

  const loadSaved = (t: BookingTemplate) => {
    // A saved form may name work types since renamed or removed: it comes in as the work types stand now.
    setDraft(clone(syncFormWorkTypes(t.template, normaliseWorkTypes(ws.workspace.workTypes).workTypes)));
    setFromTemplate({ id: t.id, name: t.name, description: t.description ?? null, template: clone(t.template) });
    setSelectedService(t.template.services[0]?.id ?? null);
    toast.success(`Loaded “${t.name}”`, { description: "Nothing is live until you publish it." });
  };
  // The scheduled form live today, if any: the default form waits behind it.
  const running = activeSchedule(schedules ?? [], scheduleToday());
  // The one after it, shown under the published form: just its name and days.
  const nextUp = upcomingSchedules(schedules ?? [], scheduleToday()).find((s) => s.id !== running?.id) ?? null;
  // Whole days until it starts, Vietnam days.
  const daysToNext = nextUp ? Math.round((Date.parse(nextUp.startsOn) - Date.parse(scheduleToday())) / 86_400_000) : 0;
  const [savedFormsOpen, setSavedFormsOpen] = React.useState(false);
  // ---- the form for stakeholders to look at: a PDF, or the preview page ------
  // When the form in the editor is not the published one, they are asked which.
  type Share = "preview" | "pdf" | "open" | "copy";
  const [asking, setAsking] = React.useState<Share | null>(null);
  const [pdfBusy, setPdfBusy] = React.useState(false);
  const previewUrl = (which: "draft" | "live") => `${window.location.origin}/${form.workspaceSlug}/booking/preview${which === "draft" ? "?form=draft" : ""}`;
  /** The editor's form, kept as the draft the preview page reads. */
  const keepAsDraft = async () => {
    const snapshot = clone(draft);
    await onSaveDraft!(snapshot);
    setSaved(snapshot);
  };
  const share = async (action: Share, which: "draft" | "live") => {
    if (action === "preview") {
      setPreviewing(which);
      return;
    }
    if (action === "pdf") {
      setPdfBusy(true);
      try {
        const { downloadBookingFormPdf } = await import("@/features/booking/booking-form-pdf");
        await downloadBookingFormPdf({ form, template: which === "draft" ? draft : live, bookingUrl: `${window.location.origin}/${form.workspaceSlug}/booking`, formName: which === "draft" ? (template?.name ?? null) : (published.name ?? null) });
      } catch (error) {
        toast.error(error instanceof Error && error.message ? `Could not make the PDF: ${error.message}` : "Could not make the PDF");
      } finally {
        setPdfBusy(false);
      }
      return;
    }
    // Opened before anything is awaited, so the browser counts it as the click's own window.
    const tab = action === "open" ? window.open("about:blank", "_blank") : null;
    try {
      if (which === "draft") await keepAsDraft();
      const url = previewUrl(which);
      if (tab) tab.location.href = url;
      else if (action === "open") window.open(url, "_blank", "noopener");
      else await copyToClipboard(url, "Preview link copied");
    } catch (error) {
      tab?.close();
      toast.error(error instanceof Error && error.message ? error.message : "Could not save the form for the preview");
    }
  };
  // The same form either way: no need to ask. A link to the editor's form needs somewhere to keep it.
  const ask = (action: Share) => (matchesLive || ((action === "open" || action === "copy") && !onSaveDraft) ? void share(action, matchesLive && action === "preview" ? "draft" : "live") : setAsking(action));

  // The controls: beside the form when the page offers a place for them, above it otherwise.
  const panel = (
    <div className="space-y-3">
      <section className="space-y-3 rounded-2xl border border-primary/30 bg-card p-4 shadow-xs" data-testid="booking-editor-panel">
        {/* A scheduled form whose days are running is the one people book through: it leads, and the default waits under it. */}
        {running && <ScheduledFormCard schedule={running} today={scheduleToday()} onOpen={() => setPreviewing("scheduled")} />}
        <PublishedFormCard info={{ ...published, template: live }} waitingFor={running} onOpen={() => setPreviewing("live")} />
        {nextUp && (
          <div className="rounded-xl border border-border/70 bg-surface/50 px-3 py-2.5" data-testid="booking-next-scheduled">
            <p className="flex items-center justify-between gap-2 text-2xs font-semibold tracking-wide text-muted-foreground uppercase">
              Next scheduled
              <span className="rounded-full bg-accent-soft px-1.5 py-0.5 font-medium tracking-normal normal-case text-accent-soft-foreground tabular" data-testid="booking-next-countdown">
                {daysToNext === 1 ? "in 1 day" : `in ${daysToNext} days`}
              </span>
            </p>
            <p className="mt-0.5 truncate text-[13px] font-medium" title={nextUp.name}>
              {nextUp.name}
            </p>
            <p className="mt-0.5 flex items-center gap-1.5 text-2xs text-muted-foreground">
              <CalendarClock className="size-3 shrink-0" aria-hidden />
              {nextUp.startsOn === nextUp.endsOn ? format(parseISO(nextUp.startsOn), "d MMM") : `${format(parseISO(nextUp.startsOn), "d MMM")} – ${format(parseISO(nextUp.endsOn), "d MMM")}`}
            </p>
          </div>
        )}
        {problem && (
          <p className="text-2xs text-destructive" role="alert" data-testid="booking-editor-problem">
            {problem}
          </p>
        )}
        <div className="grid gap-2">
          <Button type="button" onClick={() => setConfirmPublish(true)} disabled={publishing || !check.success || matchesLive} title={problem ?? undefined} data-testid="booking-editor-publish">
            {/* Says so when there is nothing to publish: what is on screen is what people get. */}
            {publishing ? <LoaderCircle className="animate-spin" /> : matchesLive ? <CircleCheck /> : <Rocket />} {matchesLive ? "Already published" : "Publish current form"}
          </Button>
          {/* The draft, run as the real thing (nothing it does is sent or kept); beside it, the same
              as a page of its own for stakeholders, opened or its link copied. */}
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="flex-1" onClick={() => ask("preview")} disabled={!check.success} title={problem ?? undefined} data-testid="booking-editor-preview">
              <Eye /> Preview the form
            </Button>
            <SimpleTooltip label="Open the preview page">
              <Button type="button" variant="outline" size="icon" onClick={() => ask("open")} disabled={!check.success} aria-label="Open the preview page" data-testid="booking-editor-open-preview">
                <ExternalLink />
              </Button>
            </SimpleTooltip>
            <SimpleTooltip label="Copy preview link">
              <Button type="button" variant="outline" size="icon" onClick={() => ask("copy")} disabled={!check.success} aria-label="Copy preview link" data-testid="booking-editor-copy-preview">
                <Copy />
              </Button>
            </SimpleTooltip>
          </div>
          <Button type="button" variant="outline" onClick={() => ask("pdf")} disabled={!check.success || pdfBusy} title={problem ?? "Every step, service and question, as a PDF"} data-testid="booking-editor-pdf">
            {pdfBusy ? <LoaderCircle className="animate-spin" /> : <FileDown />} Download PDF
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setDraft(clone(saved))} disabled={savedHere || publishing} data-testid="booking-editor-revert">
              <Undo2 /> Undo changes
            </Button>
            {onRepublished && <PastFormsButton onRepublished={onRepublished} className="ml-auto" />}
            {onClose && (
              <Button type="button" variant="ghost" size="sm" className="flex-1" onClick={onClose} disabled={publishing} data-testid="booking-editor-close">
                Done
              </Button>
            )}
          </div>
        </div>
        {running && (
          <p className="text-2xs text-muted-foreground" data-testid="booking-editor-scheduled-note">
            “{running.name}” is live until {format(parseISO(running.endsOn), "d MMM")}. Publishing changes the form that comes back after.
          </p>
        )}
        {draftWaiting && (
          <p className="flex flex-wrap items-center gap-x-1.5 text-2xs text-muted-foreground" data-testid="booking-editor-draft-waiting">
            A saved draft is waiting to be published.
            <button type="button" className="font-medium text-foreground/80 underline-offset-4 hover:underline" onClick={() => setConfirmDrop(true)} data-testid="booking-editor-drop-draft">
              Throw it away and start from the live form
            </button>
          </p>
        )}
      </section>
      {/* Saved forms, in their own panel: what the editor was filled from, and the ways to fill it. */}
      <TemplatesPanel
        templates={templates}
        current={draft}
        onLoad={loadSaved}
        onOpenSavedForms={savedFormActions ? () => setSavedFormsOpen(true) : undefined}
        onSaveTemplate={async (input) => {
          await onSaveTemplate(input);
          // Saved from here, the editor is now that template's: the picker names it and reload goes back to it.
          setJustSaved({ name: input.name, description: input.description, template: clone(input.template) });
        }}
        onDeleteTemplate={onDeleteTemplate}
        onLoadLive={() => {
          setDraft(clone(live));
          setFromTemplate(null);
          setSelectedService(live.services[0]?.id ?? null);
          toast.success("Loaded the published form");
        }}
        showingLive={matchesLive}
        loadedId={template?.id ?? null}
        loadedChanged={templateChanged}
      >
        {template && (
          // The picker above names the template; this is the way back into it.
          <div data-testid="booking-editor-loaded-template">
            {/* With auto-save on, the status line says it all. */}
            {!autoSave && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full min-w-0"
              disabled={!templateChanged || updatingTemplate || !check.success}
              title={templateChanged ? `Overwrite “${template.name}” with the form as it is now` : `Matches “${template.name}”`}
              onClick={() => void updateTemplate(false)}
              data-testid="booking-editor-update-template"
    >
              {updatingTemplate ? <LoaderCircle className="animate-spin" /> : <Save />}
              <span className="min-w-0 truncate">{templateChanged ? `Update “${template.name}”` : `“${template.name}” saved`}</span>
            </Button>
            )}
            {/* Auto-save, and how it is going. */}
            <div className={cn("flex items-center justify-between gap-2 px-1", !autoSave && "mt-2")} data-testid="template-autosave-row">
              <span className="min-w-0 truncate text-2xs text-muted-foreground" aria-live="polite" data-testid="template-autosave-status">
                {!autoSave
                  ? "Auto-save off"
                  : updatingTemplate || autoStatus === "saving"
                    ? "Saving…"
                    : templateChanged && !check.success
                      ? "Not saved until the form is fixed"
                      : autoStatus === "error"
                        ? "Could not save. Trying again on the next change"
                        : templateChanged
                          ? "Unsaved changes…"
                          : !confirmed
                            ? "Checking it saved…"
                            : autoSavedAt
                            ? `Saved ${new Date(autoSavedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
                            : "All changes saved"}
              </span>
              <label className="flex shrink-0 items-center gap-1.5 text-2xs font-medium">
                Auto-save
                <Switch size="sm" checked={autoSave} onCheckedChange={setAutoSave} data-testid="template-autosave" />
              </label>
            </div>
          </div>
        )}
      </TemplatesPanel>
    </div>
  );

  // On every part's right-click: Undo, Redo, Find in the form.
  const commonActions = (): MenuAction[] => [
    { type: "item", label: "Undo", icon: <Undo2 />, hint: "Ctrl+Z", disabled: !history.canUndo, onSelect: undo, testId: "block-menu-undo" },
    { type: "item", label: "Redo", icon: <Redo2 />, hint: "Ctrl+Shift+Z", disabled: !history.canRedo, onSelect: redo, testId: "block-menu-redo" },
    // Opened once the menu has let go of the focus, so the search box keeps it.
    { type: "item", label: "Find in the form", icon: <Search />, hint: "Ctrl+F", onSelect: () => window.setTimeout(() => setFindOpen(true), 0), testId: "block-menu-find" },
  ];
  const editorTools = <EditorTools canUndo={history.canUndo} canRedo={history.canRedo} onUndo={undo} onRedo={redo} openRef={openFindRef} draft={draft} onFound={goToFound} />;

  return (
    <FollowWorkTypes.Provider value={followWorkTypes}>
    <EditorCommonActions.Provider value={commonActions}>
    <div
      ref={rootRef}
      className="space-y-6"
      // The editor's own zoom (Editor settings): the form grows or shrinks, the page around it does not.
      style={editorZoom(editorSettings.zoom) !== 100 ? { zoom: editorZoom(editorSettings.zoom) / 100 } : undefined}
      data-testid="booking-editor"
      data-zoom={editorZoom(editorSettings.zoom)}
      data-focus-fade={editorSettings.fadeOthers ? "on" : undefined}
      data-fade-strength={editorSettings.fadeStrength}
    >
      {panelContainer ? createPortal(panel, panelContainer) : panel}
      {savedFormActions && (
        <SavedFormsDialog
          open={savedFormsOpen}
          onOpenChange={setSavedFormsOpen}
          templates={templates}
          schedules={schedules ?? []}
          defaultForm={{ template: live, name: published.name }}
          actions={{ ...savedFormActions, onLoad: loadSaved }}
        />
      )}

      {/* Pinned, like the bar it stands for: a form long enough to scroll is
          exactly when knowing which step is open matters. The four steps
          across the whole width, numbered, the open one filled as anything
          picked is: the strongest row on the page, so the service tabs
          under it on step two read as part of the step, not a second level
          of the same thing. */}
      <div className="sticky top-0 z-10 flex items-stretch gap-1.5 pt-1 pb-1 before:absolute before:-inset-x-10 before:-top-8 before:bottom-0 before:-z-10 before:bg-card">
        <div role="tablist" aria-label="The steps of the form" className="grid min-w-0 flex-1 grid-cols-2 gap-1 rounded-xl border border-border/70 bg-surface p-1 sm:grid-cols-4">
          {STEP_TABS.map(({ key, label }, index) => {
            const active = tab === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => openStep(key)}
                className={cn(
                  "flex h-11 min-w-0 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-ring/50",
                  // Open: the whole tab filled, as anything picked is; no badge-like colour on the number.
                  active ? "state-on shadow-xs" : "text-muted-foreground hover:bg-card/60 hover:text-foreground",
                )}
                data-testid={`editor-tab-${key}`}
              >
                {/* The step's place, set apart from the question numbers: plain monospaced figures, no badge. */}
                <span aria-hidden className="font-mono text-[11px] font-medium tabular opacity-55">{String(index + 1).padStart(2, "0")}</span>
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>
        {/* Undo, Redo and Find: in the side panel's toolbar when there is one, else here. */}
        {toolsContainer ? (
          createPortal(editorTools, toolsContainer)
        ) : (
          <div className="flex shrink-0 items-center gap-0.5 rounded-xl border border-border/70 px-1" data-testid="editor-tools">
            {editorTools}
          </div>
        )}
      </div>

      {tab === "basics" && (
        <BasicsPane
          form={form}
          draft={draft}
          update={update}
          selected={service?.id ?? null}
          onSelect={setSelectedService}
          onAddService={addService}
          onDuplicateService={duplicateService}
          onRemoveService={setRemovingService}
          menu={serviceMenu}
          savedServices={savedServices}
          onAddStashed={addStashed}
          onDeleteStashed={onDeleteSavedService}
          savedBlockActions={{ savedBlocks, onSaveBlock, onDeleteSavedBlock, onUpdateSavedBlock, onDuplicateSavedBlock }}
        />
      )}

      {tab === "brief" && (
        <div className="space-y-4">
          {/* One tab per service, in the same dress as the steps above: the
              brief branches here, and a row of tabs is what branching looks
              like. Adding and removing a service is offered here as well as on
              step one, because this is where the question "does Web need its
              own brief?" is actually asked. */}
          {/* Which service's brief is open: a picker rather than a row of tabs,
              which outgrew its line once a form had a few services with real
              names. The list adds and removes services too; removing asks first. */}
          {service && (
            <ServicePicker
              services={draft.services}
              selected={service}
              onSelect={setSelectedService}
              onAdd={addServiceOnOverview}
              onRemove={(id) => setRemovingService(id)}
              menu={serviceMenu}
            />
          )}

          {service ? (
            <BriefBuilder
              service={service}
              numbers={bookingQuestionNumbers(draft, service)}
              onPatch={(patch) => patchService(service.id, patch)}
              savedBlocks={savedBlocks}
              onSaveBlock={onSaveBlock}
              onDeleteSavedBlock={onDeleteSavedBlock}
              onUpdateSavedBlock={onUpdateSavedBlock}
              onDuplicateSavedBlock={onDuplicateSavedBlock}
              sendTo={{ services: draft.services.filter((s) => s.id !== service.id).map((s) => ({ id: s.id, name: s.name })), onSend: sendBlock(service.id) }}
            />
          ) : (
            <p className="text-[13px] text-muted-foreground">Add a service first.</p>
          )}
        </div>
      )}

      {tab === "assets" && <AssetsPane form={form} draft={draft} update={update} numbers={bookingQuestionNumbers(draft, service)} />}
      {tab === "review" && <ReviewPane draft={draft} update={update} ticketPrefix={form.ticketPrefix} />}

      <ConfirmDialog
        open={asking !== null}
        onOpenChange={(open) => !open && setAsking(null)}
        title="Which form?"
        description={asking === "pdf" ? "The form in the editor isn't the one published. Which one goes in the PDF?" : "The form in the editor isn't the one published. Which one should the preview show?"}
        confirmLabel="Form in the editor"
        secondaryLabel="Published form"
        onConfirm={() => {
          const action = asking!;
          setAsking(null);
          return share(action, "draft");
        }}
        onSecondary={() => {
          const action = asking!;
          setAsking(null);
          return share(action, "live");
        }}
      />
      <PreviewDialog
        open={previewing !== null}
        onOpenChange={(open) => !open && setPreviewing(null)}
        form={form}
        template={previewing === "live" ? live : previewing === "scheduled" && running ? running.template : draft}
        label={
          previewing === "scheduled" && running
            ? `the scheduled form “${running.name}”`
            : previewing === "live"
              ? `the published form${published.name ? ` “${published.name}”` : ""}`
            : template
              ? `“${template.name}”${templateChanged ? " with your changes" : ""}, open in the editor`
              : "the form open in the editor"
        }
      />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemovingService(null)}
        title={`Delete ${removing?.name || "this service"}?`}
        description={
          removing
            ? `Its ${removing.blocks.filter(isQuestionBlock).length === 1 ? "one question goes" : `${removing.blocks.filter(isQuestionBlock).length} questions go`} with it, and it leaves the form once you publish. Nothing already booked is touched.`
            : ""
        }
        confirmLabel="Delete service"
        destructive
        onConfirm={() => {
          if (removing) removeService(removing.id);
          setRemovingService(null);
        }}
      />
      <RenameServiceDialog
        service={renaming}
        onClose={() => setRenamingService(null)}
        onRename={(name) => {
          if (renaming) patchService(renaming.id, { name });
          setRenamingService(null);
        }}
      />
      <ConfirmDialog
        open={confirmDrop}
        onOpenChange={setConfirmDrop}
        title="Throw the draft away?"
        description="Everything saved but not published goes, and the editor starts again from the form people are using. That form is not affected either way."
        confirmLabel="Throw it away"
        destructive
        onConfirm={async () => {
          await onDiscardDraft();
          setDraft(clone(live));
          setSaved(clone(live));
          setSelectedService(live.services[0]?.id ?? null);
        }}
      />
      <PublishDialog
        open={confirmPublish}
        onOpenChange={setConfirmPublish}
        teamName={teamName}
        // What is live now is what was saved: publishing clears the draft.
        onPublish={(name) => onPublish(draft, name).then(() => setSaved(clone(draft)))}
      />
    </div>
    </EditorCommonActions.Provider>
    </FollowWorkTypes.Provider>
  );
}

// ---- step one --------------------------------------------------------------

function BasicsPane({
  form,
  draft,
  update,
  selected,
  onSelect,
  onAddService,
  onDuplicateService,
  onRemoveService,
  menu,
  savedServices,
  onAddStashed,
  onDeleteStashed,
  savedBlockActions,
}: {
  form: BookingFormData;
  draft: BookingFormTemplate;
  update: (fn: (t: BookingFormTemplate) => void) => void;
  selected: string | null;
  onSelect: (id: string) => void;
  onAddService: () => void;
  onDuplicateService: (id: string) => void;
  onRemoveService: (id: string) => void;
  menu: ServiceMenu;
  savedServices: BookingSavedService[];
  onAddStashed: (saved: BookingSavedService) => void;
  onDeleteStashed: (saved: BookingSavedService) => Promise<void>;
  savedBlockActions: SavedBlockActions;
}) {
  const { showNumbers } = useEditorSettings();
  const previewRequest = React.useMemo(() => emptyBookingRequest(), []);
  // The three about the requester are one block; everything else on this step
  // is a question in its own right.
  const requester = draft.basics.fields.filter((f) => isRequesterKey(f.key));
  const rest = draft.basics.fields.filter((f) => !isRequesterKey(f.key));
  const patchField = (id: string, patch: Partial<BookingStandardField>) => update((t) => Object.assign(t.basics.fields.find((f) => f.id === id)!, patch));
  const shown = draft.services.find((s) => s.id === selected) ?? draft.services[0] ?? null;
  const layout = basicsLayout(draft.basics);
  const fieldsOf = (keys: readonly BookingStandardKey[]) => rest.filter((f) => keys.includes(f.key));

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const onServiceDrag = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    update((t) => {
      const from = t.services.findIndex((x) => x.id === active.id);
      const to = t.services.findIndex((x) => x.id === over.id);
      if (from >= 0 && to >= 0) t.services = arrayMove(t.services, from, to);
    });
  };

  const fixed: FixedEntry[] = [
    {
      id: "@title",
      label: "the task name",
      title: <span className="text-xs font-medium text-muted-foreground">Task name</span>,
      aside: <span className="text-2xs text-muted-foreground">Always asked</span>,
      testId: "editor-title-block",
      children: (
        <div className="grid gap-2 sm:grid-cols-6">
          {fieldsOf(BASICS_SLOT_KEYS["@title"]).map((field) => (
            <StandardFieldEditor key={field.id} field={{ ...field, width: "full" }} form={form} previewRequest={previewRequest} onPatch={(patch) => patchField(field.id, patch)} />
          ))}
        </div>
      ),
    },
    {
      id: "@timing",
      label: "Needed by and urgency",
      title: <span className="text-xs font-medium text-muted-foreground">Needed by and urgency</span>,
      aside: (
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted-foreground">
          <span>Ask</span>
          {OPTIONAL_KEYS.map((key) => {
            const on = draft.basics.fields.some((f) => f.key === key);
            return (
              <label key={key} className="flex items-center gap-1.5">
                <Switch
                  size="sm"
                  checked={on}
                  // A wrapping <label> does not name this: Radix renders a
                  // button, and `for`/wrapping only label a form control.
                  aria-label={`Also ask for ${BOOKING_STANDARD_KEY_LABELS[key].toLowerCase()}`}
                  onCheckedChange={(next) =>
                    update((t) => {
                      if (next) t.basics.fields.push(newStandardField(key));
                      else t.basics.fields = t.basics.fields.filter((f) => f.key !== key);
                    })
                  }
                  data-testid={`editor-ask-${key}`}
                />
                {BOOKING_STANDARD_KEY_LABELS[key]}
              </label>
            );
          })}
        </span>
      ),
      testId: "editor-request-block",
      tracked: TRACKED.timing,
      actions: OPTIONAL_KEYS.map((key): MenuAction => {
        const on = draft.basics.fields.some((f) => f.key === key);
        return {
          type: "item",
          label: `${on ? "Stop asking" : "Ask"} ${BOOKING_STANDARD_KEY_LABELS[key].toLowerCase()}`,
          icon: on ? <EyeOff /> : <Eye />,
          onSelect: () =>
            update((t) => {
              if (!on) t.basics.fields.push(newStandardField(key));
              else t.basics.fields = t.basics.fields.filter((f) => f.key !== key);
            }),
          testId: `basics-menu-ask-${key}`,
        };
      }),
      children: fieldsOf(BASICS_SLOT_KEYS["@timing"]).length ? (
        <div className="grid gap-2 sm:grid-cols-6">
          {fieldsOf(BASICS_SLOT_KEYS["@timing"]).map((field) => (
            <StandardFieldEditor key={field.id} field={field} form={form} previewRequest={previewRequest} onPatch={(patch) => patchField(field.id, patch)} />
          ))}
        </div>
      ) : (
        <p className="text-2xs text-muted-foreground">Neither is asked.</p>
      ),
    },
    {
      id: "@service",
      label: "the service question",
      title: <span className="text-xs font-medium text-muted-foreground">Service</span>,
      aside: (
        <span className="flex items-center gap-1">
          <StashedServices saved={savedServices} onAdd={onAddStashed} onDelete={onDeleteStashed} />
          <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={onAddService} data-testid="editor-add-service">
            <Plus /> Add a service
          </Button>
        </span>
      ),
      testId: "editor-service-question",
      tracked: TRACKED.service,
      actions: [{ type: "item", label: "Add a service", icon: <Plus />, onSelect: onAddService, testId: "basics-menu-add-service" }],
      children: (
        <>
          <TextBox formatting value={draft.basics.serviceLabel} onChange={(v) => update((t) => (t.basics.serviceLabel = v))} ariaLabel="Service question" placeholder="What kind of work is this?" className="text-[13px] font-medium" testId="editor-service-label" />
          <TextBox formatting value={draft.basics.serviceHint ?? ""} onChange={(v) => update((t) => (t.basics.serviceHint = v || null))} ariaLabel="Service hint" placeholder="A line under it (optional)" className="text-2xs text-muted-foreground" testId="editor-service-hint" />

          {/* The chooser as the form shows it. Pick a card and its settings open underneath. */}
          <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictToParentElement]} onDragEnd={onServiceDrag}>
            <SortableContext items={draft.services.map((x) => x.id)} strategy={rectSortingStrategy}>
              {/* The form's own grid: as many to a row as fit at a width that
                  holds the name, then another row. Counting columns by the
                  window squeezed four into the editor's card and cut the names. */}
              <div className="mt-1 grid grid-cols-[repeat(auto-fill,minmax(min(17rem,100%),1fr))] gap-2" data-testid="editor-services">
                {draft.services.map((s) => (
                  <ServiceCard key={s.id} service={s} selected={s.id === shown?.id} onSelect={() => onSelect(s.id)} menu={menu} />
                ))}
              </div>
            </SortableContext>
          </DndContext>

          {shown && (
            <ServicePanel
              key={shown.id}
              service={shown}
              only={draft.services.length === 1}
              onPatch={(patch) => update((t) => Object.assign(t.services.find((x) => x.id === shown.id)!, patch))}
              onDuplicate={() => onDuplicateService(shown.id)}
              onRemove={() => onRemoveService(shown.id)}
            />
          )}
        </>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      {/* The card's header, as the booking page draws it. Who is signed in is the page's to say. */}
      <EditorSection title="Form header" testId="editor-form-header" hoverOutline>
        <div className="flex items-center gap-3">
          <RmitPixel className="size-9" />
          <div className="grid min-w-0 flex-1 gap-1">
            <TextBox
              value={draft.header?.title ?? ""}
              onChange={(v) => update((t) => (t.header = { ...t.header, title: v || null }))}
              ariaLabel="Form header title"
              placeholder={form.workspaceName}
              className="text-[15px] font-semibold tracking-tight"
              testId="editor-header-title"
            />
            <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
              <TextBox formatting
                value={draft.header?.subtitle ?? ""}
                onChange={(v) => update((t) => (t.header = { ...t.header, subtitle: v || null }))}
                ariaLabel="Form header subtitle"
                placeholder="Task booking"
                className="w-56 max-w-full min-w-0 text-xs text-muted-foreground"
                testId="editor-header-subtitle"
              />
              <span className="shrink-0 text-muted-foreground/60" title="Added by the page for whoever is signed in">
                · signed in as …
              </span>
            </span>
          </div>
        </div>
      </EditorSection>

      <EditorSection title="Heading of this step" testId="editor-basics-heading" hoverOutline>
        <TextBox value={draft.basics.title ?? ""} onChange={(v) => update((t) => (t.basics.title = v || null))} ariaLabel="Step one title" placeholder="A heading for this step (optional)" className="text-[15px] font-semibold tracking-tight" testId="editor-basics-title" />
        <TextBox formatting value={draft.basics.hint ?? ""} onChange={(v) => update((t) => (t.basics.hint = v || null))} ariaLabel="Step one hint" placeholder="A line under it (optional)" className="text-[13px] text-muted-foreground" testId="editor-basics-hint" />
      </EditorSection>

      {/* Who is asking: one block, three boxes, nothing to explain and nothing
          to turn off. Only its wording is anybody's to change. */}
      {requester.length > 0 && (
        <EditorSection
          hoverOutline
          title={
            <>
              {showNumbers && bookingQuestionNumbers(draft, null).get("@who") && <NumberBadge n={bookingQuestionNumbers(draft, null).get("@who")!} />}
              Who is asking
              <TrackedMark what={TRACKED.who} testId="editor-requester-block-tracked" />
            </>
          }
          aside={<span className="text-2xs text-muted-foreground">Always asked, always required</span>} testId="editor-requester-block">
          <div className="grid gap-3 sm:grid-cols-3">
            {requester.map((field) => (
              <div key={field.id} className="min-w-0 grid gap-1.5">
                <TextBox formatting value={field.label} onChange={(v) => patchField(field.id, { label: v })} ariaLabel={`Label for ${BOOKING_STANDARD_KEY_LABELS[field.key]}`} placeholder="Question" className="text-[13px] font-medium" testId={`editor-field-label-${field.id}`} />
                <FieldHintBox field={field} onPatch={(patch) => patchField(field.id, patch)} />
                <div className="pointer-events-none" aria-hidden>
                  <StandardField field={{ ...field, description: null }} form={form} draft={previewRequest} onChange={() => {}} preview hideLabel />
                </div>
              </div>
            ))}
          </div>
          <p className="text-2xs text-muted-foreground">Filled in from the account of anyone signed in, and still theirs to change.</p>
        </EditorSection>
      )}

      {/* Everything under Who is asking, in the form's order: the task's name,
          Needed by with urgency, and the service move but stay; the step's own
          blocks move, duplicate, go, and come from saved blocks, as on step two. */}
      <BlocksBuilder
        blocks={draft.basics.blocks ?? []}
        order={layout.map(basicsEntryId)}
        fixed={fixed}
        onChange={({ blocks, order }) =>
          update((t) => {
            t.basics.blocks = blocks;
            t.basics.order = order;
          })
        }
        numbered
        numbers={bookingQuestionNumbers(draft, null)}
        testIdPrefix="basics"
        {...savedBlockActions}
      />
    </div>
  );
}

/**
 * One of step one's fixed questions.
 *
 * Only its wording is anybody's business: the questions are the same handful
 * on every workspace's form, their order is the order they make sense in, and
 * which of the optional two are asked is a pair of switches in the title bar.
 */
function StandardFieldEditor({ field, form, previewRequest, onPatch }: { field: BookingStandardField; form: BookingFormData; previewRequest: ReturnType<typeof emptyBookingRequest>; onPatch: (patch: Partial<BookingStandardField>) => void }) {
  return (
    <div className={cn("col-span-6 grid min-w-0 gap-1.5", SPAN[field.width])} data-testid={`editor-field-${field.id}`}>
      <span className="flex items-center gap-1">
        <TextBox formatting value={field.label} onChange={(v) => onPatch({ label: v })} ariaLabel={`Label for ${BOOKING_STANDARD_KEY_LABELS[field.key]}`} placeholder="Question" className="min-w-0 flex-1 text-[13px] font-medium" testId={`editor-field-label-${field.id}`} />
        {field.required && (
          <span aria-hidden className="text-primary">
            *
          </span>
        )}
      </span>
      <FieldHintBox field={field} onPatch={onPatch} />
      {/* The control itself, inert: it belongs to whoever fills the form in. The hint is the box above. */}
      <div className="pointer-events-none" aria-hidden>
        <StandardField field={{ ...field, description: null }} form={form} draft={previewRequest} onChange={() => {}} preview hideLabel />
      </div>
    </div>
  );
}

/** The line under a fixed question, as the form prints it: editable, and left out when empty. */
function FieldHintBox({ field, onPatch }: { field: BookingStandardField; onPatch: (patch: Partial<BookingStandardField>) => void }) {
  return (
    <TextBox formatting
      value={field.description ?? ""}
      onChange={(v) => onPatch({ description: v.trim() ? v : null })}
      ariaLabel={`Hint for ${BOOKING_STANDARD_KEY_LABELS[field.key]}`}
      placeholder="A line under it (optional)"
      className="-mt-1 text-2xs text-muted-foreground"
      testId={`editor-field-hint-${field.id}`}
    />
  );
}

/** The two step one may or may not ask. Everything else on it is fixed. */
const OPTIONAL_KEYS: BookingStandardKey[] = ["priority", "dueDate"];

/** A service on the chooser, exactly as the form draws it, plus a grip to reorder by. */
function ServiceCard({ service, selected, onSelect, menu }: { service: BookingServiceType; selected: boolean; onSelect: () => void; menu: ServiceMenu }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: service.id });
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  return (
    <ContextActions actions={menu.actionsFor(service)} onCloseAutoFocus={menu.onCloseAutoFocus} isolate>
    <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={cn("relative min-w-0", isDragging && "z-10 opacity-90")}>
      <ServiceCardShell
        color={service.color}
        icon={service.icon}
        selected={selected}
        onSelect={onSelect}
        testId={`editor-service-${slug(service.name)}`}
        // The sortable wrapper is what the grid stretches; the card fills it, so a row's cards match.
        className="h-full pr-14"
        hideCheck
        name={<span className="block break-words">{service.name || "Untitled"}</span>}
        description={service.description ? <span className="text-2xs leading-relaxed text-muted-foreground">{service.description}</span> : undefined}
        chrome={
          <span className="absolute top-2 right-1.5 flex items-center gap-0.5">
            {/* The right-click menu, for anyone who doesn't right-click: shown on hover, and while open. */}
            <DropdownMenu open={settingsOpen} onOpenChange={setSettingsOpen}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={`Options for ${service.name || "this service"}`}
                  onClick={(event) => event.stopPropagation()}
                  onKeyDown={(event) => event.stopPropagation()}
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground/70 transition-[opacity,colors] hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring",
                    settingsOpen ? "opacity-100" : "opacity-0 group-hover/service:opacity-100",
                  )}
                  data-testid={`editor-service-settings-${slug(service.name)}`}
                >
                  <Settings2 className="size-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52" onCloseAutoFocus={menu.onCloseAutoFocus} onClick={(event) => event.stopPropagation()}>
                {renderDropdown(menu.actionsFor(service))}
              </DropdownMenuContent>
            </DropdownMenu>
            <DragHandle label={`Reorder ${service.name}`} testId={`editor-service-drag-${slug(service.name)}`} setRef={setActivatorNodeRef} listeners={listeners} attributes={attributes} />
          </span>
        }
      />
    </div>
    </ContextActions>
  );
}

/** The right-click menu of a service: the same entries on step one's cards and in step two's picker. */
interface ServiceMenu {
  actionsFor: (service: BookingServiceType) => MenuAction[];
  onCloseAutoFocus: (event: Event) => void;
}

/** `wanted`, or "<wanted> 2", "<wanted> 3"… when a service on the form already has that name. */
function freeServiceName(services: readonly BookingServiceType[], wanted: string): string {
  const taken = new Set(services.map((s) => s.name.trim().toLowerCase()));
  const base = wanted.trim().slice(0, 60) || "Service";
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n += 1) {
    const name = `${base.slice(0, 60 - ` ${n}`.length).trimEnd()} ${n}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/** A service's name in a small dialog of its own, from the right-click menu. */
function RenameServiceDialog({ service, onClose, onRename }: { service: BookingServiceType | null; onClose: () => void; onRename: (name: string) => void }) {
  const [name, setName] = React.useState("");
  const [lastId, setLastId] = React.useState<string | null>(null);
  if ((service?.id ?? null) !== lastId) {
    setLastId(service?.id ?? null);
    setName(service?.name ?? "");
  }
  const value = name.trim();
  return (
    <Dialog open={!!service} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="sm" data-testid="rename-service-dialog">
        <DialogHeader>
          <DialogTitle>Rename service</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (value) onRename(value);
          }}
        >
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Service name" autoFocus onFocus={(e) => e.currentTarget.select()} data-testid="rename-service-input" />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!value} data-testid="rename-service-save">
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The workspace's stashed services, beside Add a service: pick one to add a
 * copy to this form. Shown once anything is stashed. Deleting one asks first.
 */
function StashedServices({ saved, onAdd, onDelete }: { saved: BookingSavedService[]; onAdd: (saved: BookingSavedService) => void; onDelete: (saved: BookingSavedService) => Promise<void> }) {
  const [open, setOpen] = React.useState(false);
  const [deleting, setDeleting] = React.useState<BookingSavedService | null>(null);
  if (saved.length === 0 && !deleting) return null;
  const questions = (s: BookingServiceType) => s.blocks.filter(isQuestionBlock).length;
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" data-testid="editor-stashed-services">
            <Archive /> Stashed <span className="tabular text-2xs">{saved.length}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-[min(24rem,calc(100vw-2rem))] p-1.5" data-testid="stashed-services-list">
          <ul aria-label="Stashed services" className="scrollbar-thin max-h-80 space-y-0.5 overflow-y-auto">
            {saved.map((s) => (
              <ContextActions
                key={s.id}
                isolate
                actions={[
                  { type: "item", label: "Add to this form", icon: <Plus />, onSelect: () => { setOpen(false); onAdd(s); }, testId: "stashed-menu-add" },
                  { type: "separator" },
                  { type: "item", label: "Delete", icon: <Trash2 />, destructive: true, onSelect: () => { setOpen(false); setDeleting(s); }, testId: "stashed-menu-delete" },
                ]}
              >
              <li className="flex items-center gap-1 rounded-md pr-1 hover:bg-accent">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onAdd(s);
                  }}
                  className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-md px-2.5 text-left text-sm focus-visible:outline-2 focus-visible:outline-ring"
                  title={`Add “${s.name}” to this form`}
                  data-testid={`stashed-service-${slug(s.name)}`}
                >
                  <DynamicIcon name={s.service.icon} className={cn("size-4 shrink-0", colorClasses(s.service.color).text)} />
                  <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular">{questions(s.service) === 1 ? "1 question" : `${questions(s.service)} questions`}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setDeleting(s);
                  }}
                  aria-label={`Delete the stashed ${s.name}`}
                  title="Delete from the stash"
                  className="flex size-8 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-2 focus-visible:outline-ring"
                  data-testid={`stashed-service-delete-${slug(s.name)}`}
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
              </ContextActions>
            ))}
          </ul>
        </PopoverContent>
      </Popover>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(next) => !next && setDeleting(null)}
        title={`Delete the stashed “${deleting?.name ?? ""}”?`}
        description="It goes from the stash for everyone. Forms already using it keep their copy."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          const target = deleting;
          setDeleting(null);
          if (!target) return;
          try {
            await onDelete(target);
            toast.success(`Deleted “${target.name}” from the stash`);
          } catch (error) {
            toast.error(error instanceof Error && error.message ? error.message : "Could not delete it");
          }
        }}
      />
    </>
  );
}

/** A labelled control in the service panel. */
function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid min-w-0 gap-1">
      <span className="label-quiet">{label}</span>
      {children}
    </div>
  );
}

/** The settings of the picked service: its words, its look, where it goes, and the work types it offers. */
function ServicePanel({
  service,
  only,
  onPatch,
  onDuplicate,
  onRemove,
}: {
  service: BookingServiceType;
  only: boolean;
  onPatch: (patch: Partial<BookingServiceType>) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const ws = useWorkspace();
  const [routingOpen, setRoutingOpen] = React.useState(false);
  const byWorkType = !!service.routing?.enabled;
  const allocationBoard = ws.boards.find((b) => b.system === "TASK_ALLOCATION") ?? null;
  // A board picked directly (ignored while Auto-allocation is on), and the board its team nominates if that is another.
  const directBoard = !byWorkType && service.boardId ? (ws.boardById(service.boardId) ?? null) : null;
  const directTeam = directBoard ? ws.teamById(directBoard.teamId) : undefined;
  const teamNominated = ws.boardById(directTeam?.bookingBoardId ?? null);
  const nominatedInstead = directBoard && teamNominated && teamNominated.id !== directBoard.id ? teamNominated : null;
  const boardGroups = React.useMemo(() => {
    const byTeam = new Map<string, Board[]>();
    for (const board of ws.boards) {
      if (board.system || board.archivedAt) continue;
      byTeam.set(board.teamId ?? "", [...(byTeam.get(board.teamId ?? "") ?? []), board]);
    }
    return [...byTeam.entries()]
      .map(([teamId, boards]) => ({ team: ws.teamById(teamId || null) ?? null, boards: boards.sort((a, b) => a.name.localeCompare(b.name)) }))
      .sort((a, b) => (a.team?.name ?? "~").localeCompare(b.team?.name ?? "~"));
  }, [ws]);
  // A team with no board of its own sends to the queue, marked for it.
  const queueTeam = !byWorkType && !directBoard && service.teamId && !ws.teamById(service.teamId)?.bookingBoardId ? ws.teamById(service.teamId) : undefined;
  // The picker's value: a team's nominated board stands for the team (it follows the nomination).
  const pickerValue = byWorkType
    ? BY_WORK_TYPE
    : directBoard
      ? directBoard.id === directTeam?.bookingBoardId
        ? directTeam.id
        : BOARD + directBoard.id
      : service.teamId && !queueTeam
        ? service.teamId
        : ALLOCATION_TEAM;
  // "Print → DOOH · Print + Key Visual only → Open Day · else → Task Allocation"
  const rulesSummary = React.useMemo(() => {
    const routing = service.routing;
    if (!routing?.enabled) return { all: "", glance: "" };
    const queue = allocationBoard?.name ?? "Task Allocation";
    const boardName = (id: string) => ws.boardById(id)?.name ?? "a board no longer there";
    const team = ws.teamById(service.teamId);
    const rest =
      routing.otherwise.kind === "board"
        ? boardName(routing.otherwise.boardId)
        : routing.otherwise.kind === "team" && team
          ? (ws.boardById(team.bookingBoardId ?? null)?.name ?? `${queue} (${team.name})`)
          : queue;
    const rules = routing.rules.map((rule) => {
      const exact = rule.match === "exact";
      return `${rule.workTypes.join(exact ? " + " : " / ") || "—"}${exact ? " only" : ""} → ${boardName(rule.boardId)}`;
    });
    const all = [...rules, `else → ${rest}`].join(" · ");
    // In the picker: one rule as it is; several as a count, every rule still on hover.
    return { all, glance: rules.length > 1 ? `${rules.length} rules · else → ${rest}` : all };
  }, [service.routing, service.teamId, allocationBoard, ws]);
  const key = slug(service.name);
  return (
    <EditorSection
      className="mt-1 border-foreground/20"
      testId={`editor-service-panel-${key}`}
      title={
        <>
          <DynamicIcon name={service.icon} className={cn("size-3.5", colorClasses(service.color).text)} />
          <span className="truncate">{service.name || "Untitled"}</span>
        </>
      }
      aside={
        <>
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" data-testid={`editor-service-look-${key}`}>
                <Palette /> Look
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 space-y-3 p-3">
              <ColorPicker value={service.color} onChange={(color) => onPatch({ color: color as ColorToken })} />
              <div className="scrollbar-thin max-h-52 overflow-y-auto">
                <IconPicker value={service.icon} onChange={(icon) => onPatch({ icon })} />
              </div>
            </PopoverContent>
          </Popover>
          <Handle label="Duplicate this service" onClick={onDuplicate} testId={`editor-service-copy-${key}`}>
            <Copy />
          </Handle>
          <Handle label={only ? "The form needs at least one service" : "Remove this service"} onClick={onRemove} disabled={only} destructive testId={`editor-service-remove-${key}`}>
            <Trash2 />
          </Handle>
        </>
      }
    >
      <Labeled label="Name">
        <TextBox value={service.name} onChange={(v) => onPatch({ name: v })} ariaLabel="Service name" placeholder="Service name" className="text-[13px] font-semibold" testId={`editor-service-name-${key}`} />
      </Labeled>
      <Labeled label="Description">
        <TextBox formatting value={service.description ?? ""} onChange={(v) => onPatch({ description: v || null })} ariaLabel="Service description" placeholder="A line on the card (optional)" className="text-[13px] text-muted-foreground" testId={`editor-service-description-${key}`} />
      </Labeled>

      <div className="grid gap-1.5 border-t border-border/60 pt-2.5">
        <span className="label-quiet">Work types, asked once this card is picked</span>
        <TextBox formatting value={service.subServiceLabel} onChange={(v) => onPatch({ subServiceLabel: v })} ariaLabel="Work types question" placeholder="Work types" className="text-[13px] font-medium" testId={`editor-service-sublabel-${key}`} />
        <TextBox formatting value={service.subServiceHint ?? ""} onChange={(v) => onPatch({ subServiceHint: v || null })} ariaLabel="Work types hint" placeholder="A line under it (optional)" className="text-2xs text-muted-foreground" />
        {/* The work types are the workspace's own; Settings is where they are kept (a right-click on one edits it here too). */}
        <Link href={routes.settings(ws.slug, "work-types")} className="w-fit text-2xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" data-testid={`editor-service-worktypes-settings-${key}`}>
          Add and edit work types in Settings
        </Link>
        <WorkTypeToggles selected={service.subServices} onChange={(subServices) => onPatch({ subServices })} testIdPrefix={`editor-service-worktypes-${key}`} />
      </div>

      {/* Where its bookings land, in one choice: the queue, a team (its own booking board), or rules on the
          work types picked. A line on the left says what it is for; beside it when the box has room. */}
      <section className="space-y-2 rounded-lg border border-border/60 bg-surface/40 p-2.5" aria-label="Bookings go to" data-testid={`editor-service-destination-${key}`}>
        <div className="min-w-0">
          <p className="text-[13px] font-medium">Bookings go to</p>
          <p className="text-2xs text-muted-foreground">Task Allocation, a team&apos;s board, any board, or auto-allocation by work type.</p>
        </div>
        <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <Select
                value={pickerValue}
                onValueChange={(v) => {
                  // Rules are set in their own dialog, opened once this menu has closed (or the closing
                  // menu dismisses it); the choice changes only when the rules are saved there.
                  if (v === BY_WORK_TYPE) return void window.setTimeout(() => setRoutingOpen(true), 0);
                  // Off Auto-allocation, the rules are switched off and kept, for next time.
                  const rulesOff = service.routing ? { routing: { ...service.routing, enabled: false } } : {};
                  // A board directly: it and its team; no rules.
                  if (v.startsWith(BOARD)) {
                    const board = ws.boardById(v.slice(BOARD.length));
                    return onPatch({ boardId: board?.id ?? null, teamId: board?.teamId ?? null, ...rulesOff });
                  }
                  // The queue, or a team and the board it nominates.
                  onPatch({ teamId: v === ALLOCATION_TEAM ? null : v, boardId: null, ...rulesOff });
                }}
              >
                <SelectTrigger
                  className="h-9 min-w-0 flex-1 bg-card text-[13px]"
                  aria-label={`Where ${service.name} bookings go`}
                  title={byWorkType ? rulesSummary.all : undefined}
                  data-testid={`editor-service-team-${key}`}
                >
                  {byWorkType ? (
                    // The rules at a glance, after the name; the whole of them on hover.
                    <span className="flex min-w-0 items-center gap-2">
                      <Split className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="shrink-0">Auto-allocation</span>
                      <span className="min-w-0 truncate text-muted-foreground" data-testid={`editor-service-routing-summary-${key}`}>
                        {rulesSummary.glance}
                      </span>
                    </span>
                  ) : queueTeam ? (
                    <span className="flex min-w-0 items-center gap-2">
                      <DynamicIcon name={allocationBoard?.icon ?? "Inbox"} className={cn("size-3.5 shrink-0", colorClasses(allocationBoard?.color ?? "red").text)} />
                      <span className="truncate">{allocationBoard?.name ?? "Task Allocation"}</span>
                      <span className="truncate text-muted-foreground">for {queueTeam.name}</span>
                    </span>
                  ) : directBoard && pickerValue.startsWith(BOARD) ? (
                    <span className="flex min-w-0 items-center gap-2">
                      <DynamicIcon name={directBoard.icon} className={cn("size-3.5 shrink-0", colorClasses(directBoard.color).text)} />
                      <span className="truncate">{directBoard.name}</span>
                      <span className="truncate text-muted-foreground">{ws.teamById(directBoard.teamId)?.name ?? "board"}</span>
                    </span>
                  ) : (
                    <SelectValue />
                  )}
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALLOCATION_TEAM}>
                    <span className="flex min-w-0 items-center gap-2">
                      <DynamicIcon name={allocationBoard?.icon ?? "Inbox"} className={cn("size-3.5 shrink-0", colorClasses(allocationBoard?.color ?? "red").text)} />
                      <span className="truncate">{allocationBoard?.name ?? "Task Allocation"}</span>
                      <span className="truncate text-muted-foreground">a manager places them</span>
                    </span>
                  </SelectItem>
                  <SelectItem value={BY_WORK_TYPE} data-testid={`editor-service-routing-${key}`}>
                    <span className="flex min-w-0 items-center gap-2">
                      <Split className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="truncate">Auto-allocation…</span>
                      <span className="truncate text-muted-foreground">by work type</span>
                    </span>
                  </SelectItem>
                  {/* Every board, by team. The one a team nominates stands for the team, and follows it if the
                      team nominates another; any other board is picked directly, over the team's choice. */}
                  {boardGroups.map(({ team, boards }) => (
                    <React.Fragment key={team?.id ?? "none"}>
                      <SelectSeparator />
                      <SelectGroup>
                        <SelectLabel className={TEAM_ROW}>{team?.name ?? "No team"}</SelectLabel>
                        {boards.map((board) => {
                          const nominated = !!team && team.bookingBoardId === board.id;
                          return (
                            <SelectItem key={board.id} value={nominated ? team!.id : BOARD + board.id} className={BOARD_ROW} data-testid={`editor-service-board-${key}-${board.slug}`}>
                              <span className="flex min-w-0 items-center gap-2">
                                <SquareKanban className="size-3.5 shrink-0 text-muted-foreground" />
                                <span className="truncate">{board.name}</span>
                                {nominated && <span className="truncate text-muted-foreground">{team!.name}&apos;s booking board</span>}
                              </span>
                            </SelectItem>
                          );
                        })}
                      </SelectGroup>
                    </React.Fragment>
                  ))}
                </SelectContent>
              </Select>
              {byWorkType && (
                <Button type="button" variant="outline" size="sm" className="h-9 shrink-0" onClick={() => setRoutingOpen(true)} data-testid={`editor-service-routing-edit-${key}`}>
                  Edit rules
                </Button>
              )}
            </div>
            {/* Picked over what its team nominates: say so, so nobody wonders why the team's board stays empty. */}
            {directBoard && nominatedInstead && (
              <p className="mt-1.5 flex items-start gap-1.5 text-2xs text-amber-700 dark:text-amber-300" data-testid={`editor-service-board-note-${key}`}>
                <Info className="mt-px size-3 shrink-0" aria-hidden />
                <span>
                  {directTeam!.name} nominates {nominatedInstead.name} for its bookings; these go to {directBoard.name} instead.
                </span>
              </p>
            )}
        </div>
        <RoutingDialog service={service} open={routingOpen} onOpenChange={setRoutingOpen} onSave={({ routing, teamId }) => onPatch({ routing, teamId, boardId: null })} />
      </section>
    </EditorSection>
  );
}

/**
 * The workspace's work types as chips to switch on and off for one service.
 * Nothing else can be offered: the work types are one list, kept in
 * Settings → Asset types, and a rename or removal there reaches every form.
 */
function WorkTypeToggles({ selected, onChange, testIdPrefix }: { selected: readonly TagOption[]; onChange: (next: TagOption[]) => void; testIdPrefix: string }) {
  const ws = useWorkspace();
  const workTypes = React.useMemo(() => normaliseWorkTypes(ws.workspace.workTypes).workTypes, [ws.workspace.workTypes]);
  const saveWorkTypes = useSaveWorkTypes();
  const follow = React.useContext(FollowWorkTypes);
  const guard = useMenuFocusGuard();
  const [naming, setNaming] = React.useState<{ id: string | null; name: string } | null>(null);
  const [deleting, setDeleting] = React.useState<WorkType | null>(null);
  const chosen = new Set(selected.map((s) => s.name.toLowerCase()));
  const offer = (list: readonly WorkType[], names: ReadonlySet<string>) => onChange(list.filter((w) => names.has(w.name.toLowerCase())).map((w) => ({ name: w.name, color: w.color })));
  // Always in the work types' own order, and only work types that exist: any toggle also clears a stale one.
  const toggle = (name: string) => {
    const key = name.toLowerCase();
    const next = new Set(chosen);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    offer(workTypes, next);
  };
  // The workspace's list saved as a whole (Settings saves the same way); the editor's form follows.
  const saveList = async (list: WorkType[], done: string) => {
    try {
      const { saved, renames } = await saveWorkTypes.mutateAsync(list);
      follow(saved.workTypes, renames);
      toast.success(done);
      return saved.workTypes;
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : "Could not save the work types");
      return null;
    }
  };
  const submitName = async (name: string) => {
    const target = naming;
    setNaming(null);
    if (!target) return;
    if (target.id === null) {
      // New: added to the workspace and offered here at once.
      const fresh: WorkType = { id: newId(), name, color: freeWorkTypeColor(workTypes) };
      const saved = await saveList([...workTypes, fresh], `Added “${name}” to the workspace's work types`);
      if (saved) offer(saved, new Set([...chosen, name.toLowerCase()]));
      return;
    }
    await saveList(workTypes.map((w) => (w.id === target.id ? { ...w, name } : w)), `Renamed to “${name}”`);
  };
  const recolor = (w: WorkType, color: ColorToken) => void saveList(workTypes.map((x) => (x.id === w.id ? { ...x, color } : x)), `Recoloured “${w.name}”`);
  const actions = (w: WorkType): MenuAction[] => {
    const on = chosen.has(w.name.toLowerCase());
    return [
      { type: "item", label: on ? "Stop offering here" : "Offer here", icon: on ? <X /> : <Check />, onSelect: () => toggle(w.name), testId: "worktype-menu-offer" },
      { type: "separator" },
      { type: "item", label: "Rename", icon: <Pencil />, onSelect: () => guard.run(() => setNaming({ id: w.id, name: w.name })), testId: "worktype-menu-rename" },
      { type: "sub", label: "Colour", icon: <Palette />, contentClassName: "w-64 p-3", content: <ColorPicker value={w.color} onChange={(color) => recolor(w, color as ColorToken)} /> },
      { type: "separator" },
      { type: "item", label: "Delete from the workspace", icon: <Trash2 />, destructive: true, onSelect: () => guard.run(() => setDeleting(w)), testId: "worktype-menu-delete" },
    ];
  };

  return (
    <div className="space-y-1.5">
      {/* The booking form's own chips, so an offered work type looks here the way a
          picked one looks to whoever books. A right-click edits one for the whole workspace. */}
      <ChipGroup ariaLabel="Work types offered">
        {workTypes.map((w) => (
          <ContextActions key={w.id} actions={actions(w)} onCloseAutoFocus={guard.onCloseAutoFocus} isolate>
            <span className="inline-flex">
              <Chip color={w.color} active={chosen.has(w.name.toLowerCase())} onClick={() => toggle(w.name)} testId={`${testIdPrefix}-${slug(w.name)}`}>
                {w.name}
              </Chip>
            </span>
          </ContextActions>
        ))}
        {/* Full: says why rather than only greying out (the Dashboard's radar takes so many). */}
        <SimpleTooltip label={`${MAX_WORK_TYPES} is the most a workspace can have, so the Dashboard's radar stays readable. Delete one to add another.`} disabled={workTypes.length < MAX_WORK_TYPES} instant>
          <span className="inline-flex" tabIndex={workTypes.length >= MAX_WORK_TYPES ? 0 : undefined} data-testid={`${testIdPrefix}-new-wrap`}>
            <button
              type="button"
              onClick={() => setNaming({ id: null, name: "" })}
              disabled={saveWorkTypes.isPending || workTypes.length >= MAX_WORK_TYPES}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed border-border px-3 text-[13px] text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
              data-testid={`${testIdPrefix}-new`}
            >
              {saveWorkTypes.isPending ? <LoaderCircle className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />} New work type
            </button>
          </span>
        </SimpleTooltip>
      </ChipGroup>
      <WorkTypeNameDialog naming={naming} taken={workTypes} onClose={() => setNaming(null)} onSubmit={(name) => void submitName(name)} />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete “${deleting?.name ?? ""}” from the workspace?`}
        description="It leaves every service and saved form, its asset types lose it, and the Dashboard stops counting it."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          const target = deleting;
          setDeleting(null);
          if (target) await saveList(workTypes.filter((w) => w.id !== target.id), `Deleted “${target.name}”`);
        }}
      />
    </div>
  );
}

/** A work type's name, new or renamed, in a small dialog; one already taken is refused. */
function WorkTypeNameDialog({ naming, taken, onClose, onSubmit }: { naming: { id: string | null; name: string } | null; taken: readonly WorkType[]; onClose: () => void; onSubmit: (name: string) => void }) {
  const [name, setName] = React.useState("");
  const [seen, setSeen] = React.useState<typeof naming>(null);
  if (naming !== seen) {
    setSeen(naming);
    setName(naming?.name ?? "");
  }
  const value = name.trim();
  const clash = taken.find((w) => w.id !== naming?.id && w.name.toLowerCase() === value.toLowerCase());
  return (
    <Dialog open={naming !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="sm" data-testid="worktype-name-dialog">
        <DialogHeader>
          <DialogTitle>{naming?.id ? "Rename work type" : "New work type"}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (value && !clash) onSubmit(value);
          }}
        >
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_WORK_TYPE_NAME} aria-label="Work type name" placeholder="e.g. Motion graphics" autoFocus onFocus={(e) => e.currentTarget.select()} data-testid="worktype-name-input" />
          {clash && <p className="text-2xs text-destructive">There is already a work type called “{clash.name}”.</p>}
          {/* What it touches beyond this form, said before it happens. */}
          <ul className="list-disc space-y-0.5 pl-4 text-2xs text-muted-foreground marker:text-muted-foreground/60" data-testid="worktype-name-notes">
            {naming?.id ? (
              <>
                <li>Renamed for the whole workspace at once.</li>
                <li>Every form, saved form and routing rule follows.</li>
                <li>Tasks already booked keep the old name.</li>
              </>
            ) : (
              <>
                <li>Added to the whole workspace at once.</li>
                <li>Offered in this service; switch it on in others.</li>
                <li>Bookers see it once this form is published.</li>
                <li>The Dashboard radar gets a spoke, empty until asset types join it in Settings.</li>
                <li>Up to {MAX_WORK_TYPES} per workspace.</li>
              </>
            )}
          </ul>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!value || !!clash} data-testid="worktype-name-save">
              {naming?.id ? "Save" : "Add"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---- steps three and four ---------------------------------------------------

/** Numbered on from the picked service's questions, as the form counts them. */
function AssetsPane({ form, draft, update, numbers }: { form: BookingFormData; draft: BookingFormTemplate; update: (fn: (t: BookingFormTemplate) => void) => void; numbers: Map<string, string> }) {
  const { showNumbers } = useEditorSettings();
  const badge = (id: string) => (showNumbers && numbers.get(id) ? <NumberBadge n={numbers.get(id)!} /> : null);
  const step = draft.assets;
  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2 text-[13px]">
        <Switch size="sm" checked={step.enabled} aria-label="Show the deliverables step" onCheckedChange={(on) => update((t) => (t.assets.enabled = on))} data-testid="editor-assets-toggle" />
        <Boxes className={cn("size-3.5 shrink-0 text-muted-foreground", !step.enabled && "opacity-50")} aria-hidden />
        {step.enabled ? "This step is shown" : "This step is skipped altogether"}
      </label>

      <div className={cn("space-y-4", !step.enabled && "pointer-events-none opacity-50")}>
        <EditorSection
          hoverOutline
          title={
            <>
              {badge("@assets-list")}
              The deliverables
              <TrackedMark what={TRACKED.assetsList} testId="editor-assets-list-tracked" />
            </>
          }
          aside={
            <span className="inline-flex items-center gap-1.5 text-2xs text-muted-foreground">
              <SkipForward className="size-3.5" aria-hidden /> Always skippable
            </span>
          }
          testId="editor-assets-heading"
        >
          <TextBox value={step.title} onChange={(v) => update((t) => (t.assets.title = v))} ariaLabel="Assets title" placeholder="A heading for this step" className="text-[15px] font-semibold tracking-tight" testId="editor-assets-title" />
          <TextBox formatting value={step.hint} onChange={(v) => update((t) => (t.assets.hint = v))} ariaLabel="Assets hint" placeholder="Explain what to list here (optional)" className="text-[13px] text-muted-foreground" multiline testId="editor-assets-hint" />
        </EditorSection>

        {/* Fixed, but a block like the others: outlined under the pointer,
            while the list itself stays inert. */}
        <div className={cn("p-1", EDITOR_HOVER_OUTLINE)} aria-hidden data-testid="editor-assets-list">
          <div className="pointer-events-none">
            <AssetList rows={[]} onChange={() => {}} options={form.assetTypes} preview />
          </div>
        </div>

        <EditorSection
          hoverOutline
          title={
            <>
              {badge("@asset-types")}
              Asset types
              <TrackedMark what={TRACKED.assetTypes} testId="editor-assets-types-tracked" />
            </>
          }
          aside={
            <label className="flex items-center gap-1.5 text-2xs text-muted-foreground">
              <Switch size="sm" checked={step.askAssetTypes} aria-label="Ask for asset types" onCheckedChange={(on) => update((t) => (t.assets.askAssetTypes = on))} data-testid="editor-assets-types-toggle" />
              Asked
            </label>
          }
          className={cn(!step.askAssetTypes && "opacity-50")}
          testId="editor-assets-types"
        >
          <TextBox value={step.assetTypesLabel} onChange={(v) => update((t) => (t.assets.assetTypesLabel = v))} ariaLabel="Asset types label" placeholder="Asset type" className="text-[13px] font-medium" testId="editor-assets-types-label" />
          <div className="pointer-events-none" aria-hidden>
            <AssetTypePicker options={form.assetTypes} value={[]} onChange={() => {}} disabled />
          </div>
        </EditorSection>

        <EditorSection
          hoverOutline
          title={
            <>
              {badge("@assets-link") ?? <Link2 className="size-3" aria-hidden />} A link instead
            </>
          }
          aside={
            <label className="flex items-center gap-1.5 text-2xs text-muted-foreground">
              <Switch size="sm" checked={step.askLink} aria-label="Offer a link instead of a list" onCheckedChange={(on) => update((t) => (t.assets.askLink = on))} data-testid="editor-assets-link-toggle" />
              Offered
            </label>
          }
          className={cn(!step.askLink && "opacity-50")}
          testId="editor-assets-link"
        >
          <TextBox value={step.linkLabel} onChange={(v) => update((t) => (t.assets.linkLabel = v))} ariaLabel="Link label" placeholder="Already have the list somewhere?" className="text-[13px] font-medium" testId="editor-assets-link-label" />
          <TextBox formatting value={step.linkHint ?? ""} onChange={(v) => update((t) => (t.assets.linkHint = v || null))} ariaLabel="Link hint" placeholder="A line under it (optional)" className="text-2xs text-muted-foreground" />
          <Input readOnly placeholder="https://" className="pointer-events-none text-muted-foreground/60" tabIndex={-1} aria-hidden />
        </EditorSection>
      </div>
    </div>
  );
}

function ReviewPane({ draft, update, ticketPrefix }: { draft: BookingFormTemplate; update: (fn: (t: BookingFormTemplate) => void) => void; ticketPrefix: string }) {
  // Switched off: ask whether the links already given go too (each task's Share settings, 0165).
  const [askLinksOff, setAskLinksOff] = React.useState(false);
  return (
    <div className="space-y-4">
      <ReceiptLinksOffPrompt open={askLinksOff} onOpenChange={setAskLinksOff} />
      <EditorSection title="Heading of this step" testId="editor-review-heading" hoverOutline>
        <TextBox value={draft.review.title ?? ""} onChange={(v) => update((t) => (t.review.title = v || null))} ariaLabel="Recap title" placeholder="A heading for this step (optional)" className="text-[15px] font-semibold tracking-tight" testId="editor-review-title" />
        <TextBox formatting value={draft.review.hint ?? ""} onChange={(v) => update((t) => (t.review.hint = v || null))} ariaLabel="Recap hint" placeholder="A line under it (optional)" className="text-[13px] text-muted-foreground" testId="editor-review-hint" />
      </EditorSection>

      {/* What the recap looks like: the step's own cards, so the heading above
          is read in the place it will be read. */}
      <div className="space-y-2 select-none" aria-hidden>
        {["The request", "The brief", "Assets"].map((title) => (
          // Fixed, and outlined under the pointer like any other block; only
          // what is inside is dimmed, so the outline is not.
          <section key={title} className={cn("rounded-xl border border-border/60 bg-surface/40 p-3", EDITOR_HOVER_OUTLINE)} data-testid="editor-review-sample">
            <div className="opacity-70">
              <div className="mb-1.5 flex items-center gap-2">
                <h3 className="min-w-0 flex-1 text-[13px] font-semibold tracking-tight">{title}</h3>
                <span className="text-2xs text-muted-foreground">Change</span>
              </div>
              <p className="text-[13px] text-muted-foreground">What they answered, laid out to be read over.</p>
            </div>
          </section>
        ))}
      </div>

      {/* The bar at the foot of the wizard, as they meet it. */}
      <EditorSection title="The button" testId="editor-review-bar" hoverOutline>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <TextBox formatting value={draft.review.submitNote} onChange={(v) => update((t) => (t.review.submitNote = v))} ariaLabel="Note beside the submit button" placeholder="Small print beside the button (optional)" className="flex-1 text-2xs text-muted-foreground" />
          <TextBox value={draft.review.submitLabel} onChange={(v) => update((t) => (t.review.submitLabel = v))} ariaLabel="Submit button label" className="h-10 rounded-lg border-transparent bg-primary px-4.5 text-center text-sm font-medium text-primary-foreground sm:w-44 focus:bg-primary" testId="editor-submit-label" />
        </div>
      </EditorSection>

      {/* And the ticket, which is the last thing anybody sees. */}
      <EditorSection
        hoverOutline
        title={
          <>
            <MessageSquareQuote className="size-3" aria-hidden /> On the ticket
          </>
        }
        aside={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted-foreground">
            <span>Also show</span>
            <label className="flex items-center gap-1.5">
              <Switch size="sm" checked={draft.review.offerPdf !== false} aria-label="Show Download PDF on the ticket" onCheckedChange={(on) => update((t) => (t.review.offerPdf = on))} data-testid="editor-offer-pdf" />
              Download PDF
            </label>
            <label className="flex items-center gap-1.5" title="Anyone who types an email sees that person's bookings">
              <Switch size="sm" checked={draft.review.showPastBookings === true} aria-label="Show past bookings of the same email on the ticket" onCheckedChange={(on) => update((t) => (t.review.showPastBookings = on))} data-testid="editor-show-past" />
              Past bookings of this email
            </label>
            <label className="flex items-center gap-1.5" title="Shares each booked task with anyone who has the link; the task's Share settings decide after that">
              <Switch
                size="sm"
                checked={draft.review.shareTaskLink === true}
                aria-label="Show a link to the task on the ticket"
                onCheckedChange={(on) => {
                  update((t) => (t.review.shareTaskLink = on));
                  if (!on) setAskLinksOff(true);
                }}
                data-testid="editor-share-task-link"
              />
              Link to the task
            </label>
          </span>
        }
        testId="editor-review-reply"
      >
        <TextBox formatting value={draft.review.autoReply} onChange={(v) => update((t) => (t.review.autoReply = v))} ariaLabel="Automatic reply" placeholder="Thanks — we have your request…" className="text-[13px]" multiline rows={3} testId="editor-auto-reply" />
        <p className="text-2xs text-muted-foreground">Shown with the ticket once a booking is in. Say what happens next and how long it usually takes.</p>
        {/* What the two switches add to the ticket. Example rows: there is nobody's bookings to show here. */}
        {(draft.review.showPastBookings === true || draft.review.offerPdf !== false) && (
          <div className="mt-1 grid gap-3" data-testid="editor-ticket-extras">
            {draft.review.showPastBookings === true && (
              <div className="pointer-events-none" aria-hidden>
                <PastBookingsList rows={samplePastBookings(ticketPrefix)} />
              </div>
            )}
            {draft.review.offerPdf !== false && (
              // The button's wording is the team's; what it does is not.
              <span className="flex h-9 w-60 max-w-full items-center gap-1.5 rounded-lg border border-border bg-card pl-3 text-sm font-medium shadow-xs">
                <FileDown className="size-4 shrink-0" aria-hidden />
                <TextBox
                  value={draft.review.pdfLabel ?? "Download PDF"}
                  onChange={(v) => update((t) => (t.review.pdfLabel = v))}
                  ariaLabel="Download PDF button label"
                  placeholder="Download PDF"
                  className="min-w-0 flex-1 border-transparent px-1 py-0.5"
                  testId="editor-pdf-label"
                />
              </span>
            )}
          </div>
        )}
      </EditorSection>
    </div>
  );
}

/** Undo, Redo and Find, as icons: in the side panel's toolbar, or beside the step tabs. */
const EditorTools = React.memo(function EditorTools({ canUndo, canRedo, onUndo, onRedo, openRef, draft, onFound }: {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** Filled with the way to open Find, for Ctrl+F and the right-click menus. */
  openRef: React.RefObject<(() => void) | null>;
  draft: BookingFormTemplate;
  onFound: (result: FormFindResult) => void;
}) {
  const [findOpen, onFindOpenChange] = React.useState(false);
  React.useEffect(() => {
    openRef.current = () => onFindOpenChange(true);
    return () => {
      openRef.current = null;
    };
  }, [openRef]);
  // Opened from a right-click, the closing menu hands the focus back to where it was after the box has opened: take it again once it has.
  const inputRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (!findOpen) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 200);
    return () => window.clearTimeout(timer);
  }, [findOpen]);
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState(0);
  const results = React.useMemo(() => findInForm(draft, query), [draft, query]);
  const pick = (result: FormFindResult | undefined) => {
    if (!result) return;
    onFindOpenChange(false);
    onFound(result);
  };
  const button = "size-9 text-muted-foreground hover:text-foreground";
  return (
    <>
      <SimpleTooltip label="Undo (Ctrl+Z)">
        <Button type="button" variant="ghost" size="icon-sm" className={button} onClick={onUndo} disabled={!canUndo} aria-label="Undo" data-testid="editor-undo">
          <Undo2 />
        </Button>
      </SimpleTooltip>
      <SimpleTooltip label="Redo (Ctrl+Shift+Z)">
        <Button type="button" variant="ghost" size="icon-sm" className={button} onClick={onRedo} disabled={!canRedo} aria-label="Redo" data-testid="editor-redo">
          <Redo2 />
        </Button>
      </SimpleTooltip>
      <SimpleTooltip label="Find in the form (Ctrl+F)">
        <Button type="button" variant="ghost" size="icon-sm" className={button} onClick={() => onFindOpenChange(true)} aria-label="Find in the form" data-testid="editor-find">
          <Search />
        </Button>
      </SimpleTooltip>
      {/* Centred over the editor, the page dimmed a little behind it: the search box is the one thing to look at. */}
      <Dialog open={findOpen} onOpenChange={onFindOpenChange}>
        <DialogContent size="lg" hideClose overlayClassName="bg-black/20" className="top-[14%] translate-y-0 gap-0 overflow-hidden p-0" aria-describedby={undefined} data-testid="editor-find-panel">
          <DialogTitle className="sr-only">Find in the form</DialogTitle>
          <div className="flex h-15 items-center gap-3 px-5">
            <Search className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            <input
              ref={inputRef}
              autoFocus
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  if (results.length) setActive((i) => (i + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length);
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  pick(results[active]);
                }
              }}
              placeholder="Find a question, choice or service"
              aria-label="Find in the form"
              className="h-15 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground"
              data-testid="editor-find-input"
            />
            <kbd className="hidden shrink-0 rounded-md border border-border/70 px-1.5 py-0.5 font-mono text-2xs text-muted-foreground sm:block">Esc</kbd>
          </div>
          {query.trim() !== "" && (
            <div role="listbox" aria-label="Found" className="scrollbar-thin max-h-[min(24rem,55dvh)] overflow-y-auto border-t border-border/70 p-1.5">
              {results.length === 0 ? (
                <p className="px-3 py-6 text-center text-[13px] text-muted-foreground" data-testid="editor-find-none">Nothing matches.</p>
              ) : (
                results.map((result, index) => (
                  <button
                    key={result.key}
                    type="button"
                    role="option"
                    aria-selected={index === active}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => pick(result)}
                    className={cn("flex w-full min-w-0 items-center gap-3 rounded-lg px-3 py-2 text-left", index === active && "bg-accent")}
                    data-testid={`editor-find-result-${index}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium">{result.title}</span>
                      {result.match && <span className="block truncate text-2xs text-muted-foreground">{result.match}</span>}
                    </span>
                    <span className="max-w-40 shrink-0 truncate text-2xs text-muted-foreground">{result.where}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
});

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** A form as it would be stored; one the schema refuses is compared as it stands. */
function formKey(template: BookingFormTemplate): string {
  try {
    return JSON.stringify(normaliseBookingTemplate(template));
  } catch {
    return JSON.stringify(template);
  }
}


/** The service whose brief is open, picked from a list that can also add one or remove any (with a confirm, outside). */
function ServicePicker({
  services,
  selected,
  onSelect,
  onAdd,
  onRemove,
  menu,
}: {
  services: BookingServiceType[];
  selected: BookingServiceType;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
  menu: ServiceMenu;
}) {
  const [open, setOpen] = React.useState(false);
  const questions = (s: BookingServiceType) => s.blocks.filter(isQuestionBlock).length;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-sm font-medium text-muted-foreground">Details for</span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="flex h-12 w-full max-w-xl min-w-0 items-center gap-2.5 rounded-xl border border-border bg-card px-4 text-left text-base font-semibold shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-ring sm:w-auto sm:min-w-96"
            aria-label={`Details for ${selected.name || "Untitled"}. Change service`}
            data-testid="editor-brief-service-picker"
          >
            <DynamicIcon name={selected.icon} className={cn("size-5 shrink-0", colorClasses(selected.color).text)} />
            <span className="min-w-0 flex-1 truncate">{selected.name || "Untitled"}</span>
            <span className="shrink-0 text-[13px] font-normal text-muted-foreground tabular">{questions(selected) === 1 ? "1 question" : `${questions(selected)} questions`}</span>
            <ChevronDown className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] min-w-80 p-1.5">
          <ul role="listbox" aria-label="Services" className="scrollbar-thin max-h-80 overflow-y-auto">
            {services.map((s) => {
              const active = s.id === selected.id;
              const name = s.name || "Untitled";
              return (
                <ContextActions key={s.id} actions={menu.actionsFor(s)} onCloseAutoFocus={menu.onCloseAutoFocus} isolate>
                <li className={cn("flex items-center gap-1 rounded-md pr-1", active && "state-on")}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      onSelect(s.id);
                      setOpen(false);
                    }}
                    className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-md px-2.5 text-left text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
                    data-testid={`editor-brief-service-${slug(s.name)}`}
                  >
                    <DynamicIcon name={s.icon} className={cn("size-4 shrink-0", colorClasses(s.color).text)} />
                    <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular">{questions(s)}</span>
                    {active && <Check className="size-4 shrink-0" aria-hidden />}
                  </button>
                  {services.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onRemove(s.id);
                      }}
                      aria-label={`Remove ${name}`}
                      title={`Remove ${name}`}
                      className="flex size-8 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-2 focus-visible:outline-ring"
                      data-testid={`editor-brief-remove-service-${slug(s.name)}`}
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </li>
                </ContextActions>
              );
            })}
          </ul>
          <div className="mt-1 border-t border-border/60 pt-1">
            <button
              type="button"
              onClick={() => {
                onAdd();
                setOpen(false);
              }}
              className="flex h-11 w-full items-center gap-2.5 rounded-md px-2.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              data-testid="editor-brief-add-service"
            >
              <Plus className="size-4" /> Add a service
            </button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

