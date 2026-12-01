"use client";

import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { restrictToParentElement, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDownUp, CalendarSearch, ClipboardPen, ClipboardX, GripVertical, Hourglass, Inbox, Rows3, SearchX, Undo2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import * as React from "react";
import { FullPageLoader } from "@/components/layout/full-page-loader";
import { Button } from "@/components/ui/button";
import { ColorDot } from "@/components/shared/label-pill";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { BOARD_VIEWS, PORTAL_GROUPINGS, type Activity, type BoardViewKind, type ColumnLabel, type PortalBoardPayload, type PortalGrouping } from "@/domain";
import { BoardContextProvider, type BoardContextValue } from "@/features/boards/board-context";
import { buildBoardModel } from "@/features/boards/board-model";
import { BoardToolbar } from "@/features/boards/components/board-toolbar";
import { MobileBoardTools } from "@/features/boards/components/mobile/mobile-board-tools";
import { MobileKanbanView } from "@/features/boards/components/mobile/mobile-kanban-view";
import { MobileTableView } from "@/features/boards/components/mobile/mobile-table-view";
import { useMobileViewPref } from "@/features/boards/components/mobile/mobile-view-prefs";
import { BoardTable } from "@/features/boards/components/table/board-table";
import { CalendarView } from "@/features/boards/components/views/calendar-view";
import { GanttView } from "@/features/boards/components/views/gantt-view";
import { KanbanView } from "@/features/boards/components/views/kanban-view";
import { TimelineView } from "@/features/boards/components/views/timeline-view";
import { useViewSettingsFor } from "@/features/boards/components/views/view-settings";
import { feedOptionsOf, feedSettingsPatch, TABLE_VIEW_DEFAULTS, type TableViewSettings } from "@/features/boards/table-view-settings";
import { WorkloadView } from "@/features/boards/components/views/workload-view";
import { useBoardMutations } from "@/features/boards/hooks/use-board-mutations";
import { useBoardSnapshot } from "@/features/boards/hooks/use-board-snapshot";
import { ItemDetailPanel, ItemPanelSkeleton } from "@/features/items/item-detail-panel";
import { applyPortalGrouping, orderStatusLabels, withTeamColumn } from "@/features/portal/portal-grouping";
import { ShareGuestProviders } from "@/features/share/share-shell";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { activeFilterCount, useBoardUi, useBoardUiStore, type ItemOpenMode } from "@/stores/board-ui-store";

/**
 * A department's requests, as a board.
 *
 * The portal used to draw its own list, its own cards and its own detail panel
 * — three things the application already has, done again, worse. This renders
 * the real ones: the board toolbar with its search, filters, sort and grouping,
 * all six views, and the item panel a member of staff sees, on a board that
 * exists only for this department (`buildPortalBoard`).
 *
 * The mechanism is the one the public board link uses. `ShareGuestProviders`
 * builds a read-only data layer over the payload, so every component below
 * reads through the ordinary hooks and none of them knows it is in a portal.
 * Read-only is not a matter of hiding buttons: the repositories underneath
 * refuse to write, and `canEdit` is false, so there is nothing to press.
 */
export function PortalBoardScreen({
  token,
  home,
  payload,
  bookHref,
  rangePicker,
  defaultView,
  onSearchChange,
  searchingAllYears,
  showItemGroups,
  refreshing = false,
  loadJourney,
  onShowAll,
  taskPanel = "own",
  linksStayHere = true,
  itemMenu,
  onOpenModeChange,
}: {
  /** Where tasks open (the toolbar's view setting), for a page that draws the opened task itself. */
  onOpenModeChange?: (mode: ItemOpenMode) => void;
  /** The page's own entries on a task's menu, in place of the reading extras (the internal portal). */
  itemMenu?: BoardContextValue["itemMenu"];
  /**
   * Who draws an opened task. "own" is the portal's read-only panel; "outside"
   * leaves it to the page, which opens the app's real one (the internal portal).
   */
  taskPanel?: "own" | "outside";
  /** Off inside the app, where links out of the board are the app's own. */
  linksStayHere?: boolean;
  /** Widens the read to every request, offered when the period on screen holds none; absent when it is already everything. */
  onShowAll?: () => void;
  /** One request's journey events, fetched when its Task journey is opened. */
  loadJourney?: (itemId: string) => Promise<Activity[]>;
  token: string;
  /** The portal's own address (short or by token), for the links its board makes. */
  home?: string;
  payload: PortalBoardPayload;
  /** True while a newer read of the board is on its way. */
  refreshing?: boolean;
  /**
   * Whether the boards' own groups are on offer. Off, the portal groups by
   * status and a link asking for "board" is read as status too.
   */
  showItemGroups: boolean;
  /**
   * Where booking happens, null when the link has been set to reading only,
   * false for no booking at all (All work), or what opens the app's own
   * booking pop-up (a member on Requests).
   */
  bookHref: PortalBook;
  /** How far back the board reads, placed on the toolbar before the view. */
  rangePicker?: React.ReactNode;
  /** The view a bare link lands on, chosen by the team. */
  defaultView: BoardViewKind;
  /**
   * What the board's search box holds, reported upward.
   *
   * The box belongs to the board toolbar and filters what is already loaded.
   * The page needs the term as well, because a search has to reach every year
   * rather than the one on screen — so it widens the request while this is set.
   */
  onSearchChange?: (term: string) => void;
  /** True while the term above has widened the read to every year. */
  searchingAllYears?: boolean;
}) {
  const searchParams = useSearchParams();
  const asked = searchParams.get("group");
  const fallback: PortalGrouping = showItemGroups ? "board" : "status";
  const groupings: readonly PortalGrouping[] = showItemGroups ? PORTAL_GROUPINGS : PORTAL_GROUPINGS.filter((g) => g !== "board");
  const grouping = isGrouping(asked) && groupings.includes(asked) ? asked : fallback;
  // The order of the status groups is the visitor's own, kept in this browser
  // for this portal: a preference about reading, not a fact about the work.
  const [statusOrder, setStatusOrder] = React.useState<string[]>(() => readStatusOrder(token));
  const saveStatusOrder = (next: string[]) => {
    setStatusOrder(next);
    writeStatusOrder(token, next);
  };
  // Regrouped before the read-only data layer is built over it, so every
  // component below reads the arrangement through the ordinary hooks and none
  // of them needs to know the visitor chose it.
  const shown = React.useMemo(() => withTeamColumn(applyPortalGrouping(payload, grouping, statusOrder, payload.teamOfItem)), [payload, grouping, statusOrder]);
  const statusLabels = React.useMemo(() => {
    const column = payload.columns.find((c) => c.type === "STATUS");
    return column && column.settings.kind === "status" ? orderStatusLabels(column.settings.labels, statusOrder) : [];
  }, [payload, statusOrder]);

  return (
    <ShareGuestProviders payload={shown} path={home ?? `/portal/${encodeURIComponent(token)}`} activityFor={loadJourney} linksStayHere={linksStayHere}>
      <PortalBoard payload={shown} itemMenu={itemMenu} onOpenModeChange={onOpenModeChange} ownPanel={taskPanel === "own"} bookHref={bookHref} rangePicker={rangePicker} statusOrder={grouping === "status" && statusLabels.length > 1 ? { labels: statusLabels, onApply: saveStatusOrder } : null} defaultView={defaultView} grouping={grouping} groupings={groupings} onSearchChange={onSearchChange} searchingAllYears={searchingAllYears} refreshing={refreshing} awaiting={payload.awaiting} sentBack={payload.sentBack} onShowAll={onShowAll} />
    </ShareGuestProviders>
  );
}

/**
 * Where a request is while nobody has picked it up yet.
 *
 * Every booking lands on Task Allocation first and waits there for a manager to
 * place it with a team. Until then the stakeholder is looking at a task with no
 * status of its own and nobody on it, which reads as lost; this says it arrived
 * and who has it, and stands out so it is the first thing read.
 */
function SentBackNotice() {
  return (
    <div
      role="status"
      className="mx-4 mt-3 flex shrink-0 items-start gap-3 rounded-xl border border-amber-400/60 bg-amber-50 px-3.5 py-3 text-[13px] dark:border-amber-400/30 dark:bg-amber-500/10"
      data-testid="portal-sent-back"
    >
      <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-amber-500 text-white">
        <Undo2 className="size-4" />
      </span>
      <div className="min-w-0">
        <p className="font-semibold text-amber-950 dark:text-amber-100">Sent back for more information</p>
        <p className="mt-0.5 text-amber-900/80 dark:text-amber-200/70">The requester has a link to add what&apos;s missing. The latest update says what.</p>
      </div>
    </div>
  );
}

function AwaitingAllocation({ teamName }: { teamName: string | null }) {
  return (
    <div
      role="status"
      className="mx-4 mt-3 flex shrink-0 items-start gap-3 rounded-xl border border-amber-400/60 bg-amber-50 px-3.5 py-3 text-[13px] dark:border-amber-400/30 dark:bg-amber-500/10"
      data-testid="portal-awaiting-allocation"
    >
      <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-amber-400/25 text-amber-700 dark:text-amber-300">
        <Hourglass className="size-4" />
      </span>
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 font-semibold text-amber-950 dark:text-amber-100">
          Waiting for allocation
          <span className="rounded-full bg-amber-500 px-2 py-0.5 text-2xs font-semibold text-white dark:bg-amber-400 dark:text-amber-950">With {teamName ?? "the admins"}</span>
        </p>
        <p className="mt-0.5 text-amber-900/80 dark:text-amber-200/80">Received. It moves to a team once a manager picks it up.</p>
      </div>
    </div>
  );
}

function isViewKind(value: string | null): value is BoardViewKind {
  return !!value && (BOARD_VIEWS as readonly string[]).includes(value);
}

function isGrouping(value: string | null): value is PortalGrouping {
  return !!value && (PORTAL_GROUPINGS as readonly string[]).includes(value);
}

function PortalBoard({
  payload,
  itemMenu,
  onOpenModeChange,
  ownPanel,
  bookHref,
  rangePicker,
  statusOrder,
  defaultView,
  grouping,
  groupings,
  onSearchChange,
  searchingAllYears,
  refreshing,
  awaiting,
  sentBack,
  onShowAll,
}: {
  onShowAll?: () => void;
  payload: PortalBoardPayload;
  itemMenu?: BoardContextValue["itemMenu"];
  onOpenModeChange?: (mode: ItemOpenMode) => void;
  /** False when the page draws the opened task itself. */
  ownPanel: boolean;
  refreshing: boolean;
  /** The requests still waiting on Task Allocation, and the team holding them. */
  awaiting: PortalBoardPayload["awaiting"] | undefined;
  sentBack: PortalBoardPayload["sentBack"] | undefined;
  bookHref: PortalBook;
  rangePicker?: React.ReactNode;
  /** The status groups in their current order and where a new order goes; null when not grouped by status. */
  statusOrder: { labels: ColumnLabel[]; onApply: (names: string[]) => void } | null;
  defaultView: BoardViewKind;
  grouping: PortalGrouping;
  /** The groupings on offer. */
  groupings: readonly PortalGrouping[];
  onSearchChange?: (term: string) => void;
  searchingAllYears?: boolean;
}) {
  const board = payload.board;
  // The server's list, as a set; a new one only when the list itself changes.
  const sentBackKey = (sentBack?.ids ?? []).join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the ids, not the array the payload re-creates
  const sentBackItemIds = React.useMemo<ReadonlySet<string>>(() => new Set(sentBack?.ids ?? []), [sentBackKey]);
  // Requests not yet placed with a team show Waiting allocation in place of their status.
  const awaitingKey = (awaiting?.ids ?? []).join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the ids, not the array the payload re-creates
  const waitingItemIds = React.useMemo<ReadonlySet<string>>(() => new Set(awaiting?.ids ?? []), [awaitingKey]);
  const router = useRouter();
  const searchParams = useSearchParams();
  const snapshot = useBoardSnapshot(board.id);
  const mutations = useBoardMutations(board.id);
  const [now] = React.useState(() => new Date());
  // Where a task opens, beside the board or over it, as on a board in the app:
  // a view setting, kept with a saved view (kanban has its own).
  const [tableSettings, updateTableSettings] = useViewSettingsFor<TableViewSettings>(board.id, "table", TABLE_VIEW_DEFAULTS);
  const preferredOpen: ItemOpenMode = tableSettings.openIn === "popup" ? "popup" : "panel";
  // A card that asked for one way (kanban's own setting) wins for the task it opened.
  const [askedMode, setAskedMode] = React.useState<ItemOpenMode | null>(null);
  const popup = (askedMode ?? preferredOpen) === "popup";
  React.useEffect(() => {
    onOpenModeChange?.(preferredOpen);
  }, [preferredOpen, onOpenModeChange]);
  const isMobile = useIsMobile();
  const [tableMode, setTableMode] = useMobileViewPref<"cards" | "grid">(`table-mode:${board.id}`, "cards");

  // The URL wins, so a link somebody was sent still opens where it says; the
  // department's own default is what a bare link lands on.
  const view: BoardViewKind = isViewKind(searchParams.get("view")) ? (searchParams.get("view") as BoardViewKind) : defaultView;
  // `task` rather than `item`: the portal has always deep-linked a request that
  // way, and links people were sent must keep working.
  const openTaskId = searchParams.get("task");

  const replaceParams = React.useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(window.location.search);
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === "" || (key === "view" && value === defaultView) || (key === "group" && value === "board")) next.delete(key);
        else next.set(key, value);
      }
      const query = next.toString();
      router.replace(`${window.location.pathname}${query ? `?${query}` : ""}`, { scroll: false });
    },
    [router, defaultView],
  );
  const openItem = React.useCallback(
    (id: string | null, mode?: ItemOpenMode) => {
      setAskedMode(id ? (mode ?? null) : null);
      replaceParams({ task: id });
    },
    [replaceParams],
  );
  const rememberOpenMode = React.useCallback(
    (openIn: ItemOpenMode) => {
      if (view === "kanban") return;
      setAskedMode(null);
      updateTableSettings({ openIn });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- updateTableSettings is stable per board
    [view],
  );

  const setOpenItemId = useBoardUiStore((s) => s.setOpenItemId);
  React.useEffect(() => {
    setOpenItemId(openTaskId);
    return () => setOpenItemId(null);
  }, [openTaskId, setOpenItemId]);

  const ui = useBoardUi(board.id);
  // The board's own box filters what is loaded; the page needs the term too, so
  // it can widen the read past the year on screen while somebody is searching.
  React.useEffect(() => {
    onSearchChange?.(ui.search);
  }, [ui.search, onSearchChange]);
  const model = React.useMemo(
    () =>
      snapshot.data
        ? buildBoardModel(snapshot.data, {
            search: ui.search,
            filters: ui.filters,
            sort: ui.sort,
            now,
            userName: (id) => payload.users.find((u) => u.id === id)?.displayName,
          })
        : null,
    [snapshot.data, ui.search, ui.filters, ui.sort, now, payload.users],
  );

  const contextValue = React.useMemo<BoardContextValue | null>(
    () =>
      model
        ? {
            board,
            model,
            mutations,
            users: payload.users,
            canEdit: false,
            canManage: false,
            openItem,
            openItemUpdates: openItem,
            openEditLabels: () => undefined,
            now,
            showTicket: tableSettings.showTicket,
            setShowTicket: (showTicket) => updateTableSettings({ showTicket }),
            rememberOpenMode,
            openMode: preferredOpen,
            feedOptions: feedOptionsOf(tableSettings),
            setFeedOptions: (patch) => updateTableSettings(feedSettingsPatch(patch)),
            updates: new Map(),
            itemMenu,
            sentBackItemIds,
            waitingItemIds,
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- updateTableSettings is stable per board
    [board, model, mutations, payload.users, openItem, now, tableSettings.showTicket, itemMenu, rememberOpenMode, preferredOpen, tableSettings, sentBackItemIds, waitingItemIds],
  );

  if (!contextValue) return <FullPageLoader label="Opening your requests…" />;

  // A task named in the link that this read does not have yet — one booked a
  // moment ago, opened before the board has read it again — waits in a loading
  // panel while a newer read is on its way, rather than saying it is not there.
  const pending = !!openTaskId && refreshing && !model?.itemById.has(openTaskId);
  // Nothing to show: a blank table says nothing, so it says why and what to do.
  const shownCount = model ? [...model.itemsByGroup.values()].reduce((sum, items) => sum + items.length, 0) : 0;
  const empty = model && shownCount === 0 ? <PortalEmpty search={ui.search} filtered={activeFilterCount(ui.filters) > 0} onShowAll={onShowAll} bookHref={bookHref || null} /> : null;
  // Sent back says more than "waiting for allocation": it is with the requester now.
  const notice = openTaskId && sentBackItemIds.has(openTaskId) ? <SentBackNotice /> : openTaskId && awaiting?.ids.includes(openTaskId) ? <AwaitingAllocation teamName={awaiting.teamName} /> : undefined;

  return (
    <BoardContextProvider value={contextValue}>
      {isMobile ? (
        <>
          <div className="shrink-0 space-y-2 border-b border-border/70 px-3 py-2">
            {/* On a phone the period and Book a task get a row of their own, and
                the grouping joins the chips, which scroll. All of them beside the
                chips were one unbreakable block wider than the screen, which
                wrapped over the chips. */}
            <div className="flex items-center gap-2" data-testid="portal-mobile-controls">
              {rangePicker}
              <AllYearsMark on={searchingAllYears} />
              <span className="ml-auto">
                {bookHref !== false && <BookButton href={bookHref} />}
              </span>
            </div>
            <MobileBoardTools
              view={view}
              onViewChange={(next) => replaceParams({ view: next })}
              extraChips={
                <>
                  <GroupByControl grouping={grouping} groupings={groupings} onChange={(next) => replaceParams({ group: next })} />
                  {statusOrder && <StatusOrderControl labels={statusOrder.labels} onApply={statusOrder.onApply} />}
                </>
              }
            />
          </div>
          {empty ?? (view === "table" ? (
            <MobileTableView mode={tableMode} onModeChange={setTableMode} />
          ) : view === "kanban" ? (
            <MobileKanbanView />
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <OtherView view={view} />
            </div>
          ))}
          {ownPanel && openTaskId && (pending ? <ItemPanelSkeleton onClose={() => openItem(null)} /> : <ItemDetailPanel itemId={openTaskId} onClose={() => openItem(null)} hideMenu notice={notice} />)}
        </>
      ) : (
        <>
          <BoardToolbar
            view={view}
            onViewChange={(next) => replaceParams({ view: next })}
            searchAlways
            leading={
              <>
                {bookHref !== false && <BookButton href={bookHref} />}
                {rangePicker}
              </>
            }
            actions={
              <>
                <AllYearsMark on={searchingAllYears} />
                <GroupByControl grouping={grouping} groupings={groupings} onChange={(next) => replaceParams({ group: next })} />
                {statusOrder && <StatusOrderControl labels={statusOrder.labels} onApply={statusOrder.onApply} />}
              </>
            }
          />
          <div className="relative flex min-h-0 flex-1">
            <div className="flex min-w-0 flex-1 flex-col">
              {empty ?? (
                <>
                  {view === "table" && <BoardTable />}
                  {view === "kanban" && <KanbanView />}
                  <OtherView view={view} />
                </>
              )}
            </div>
            {ownPanel &&
              openTaskId &&
              (pending ? (
                <ItemPanelSkeleton onClose={() => openItem(null)} overlay={view === "kanban"} />
              ) : (
                <ItemDetailPanel itemId={openTaskId} onClose={() => openItem(null)} overlay={view === "kanban"} popup={popup} hideMenu notice={notice} />
              ))}
          </div>
        </>
      )}
    </BoardContextProvider>
  );
}

/**
 * How the board is divided, as a view setting rather than something the team
 * decides for everyone.
 *
 * "Board" answers who has the work; "Status" answers where it is up to, which
 * is the question most visitors arrive with. The choice is in the URL beside
 * the view, so a link a stakeholder forwards opens the same way it looked.
 */
const GROUPING_LABELS: Record<PortalGrouping, string> = { board: "Board", team: "Team", status: "Status", stakeholder: "Department" };

/**
 * Says that the search has left the year behind.
 *
 * The year selector is still showing a year while this is up, and without a
 * word here the extra results would look like a fault in it.
 */
function AllYearsMark({ on }: { on?: boolean }) {
  if (!on) return null;
  return (
    <span className="shrink-0 rounded-full bg-surface-strong/70 px-2 py-1 text-2xs font-medium text-muted-foreground" data-testid="portal-all-years">
      Searching every year
    </span>
  );
}

function GroupByControl({ grouping, groupings, onChange }: { grouping: PortalGrouping; groupings: readonly PortalGrouping[]; onChange: (next: PortalGrouping) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-2xs" data-testid="portal-group-by">
          <Rows3 className="size-3.5" aria-hidden />
          Group: {GROUPING_LABELS[grouping]}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={grouping} onValueChange={(value) => onChange(value as PortalGrouping)}>
          {groupings.map((option) => (
            <DropdownMenuRadioItem key={option} value={option} data-testid={`portal-group-by-${option}`}>
              {GROUPING_LABELS[option]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Where this browser keeps the visitor's order of the status groups, per portal. */
const statusOrderKey = (token: string) => `streamline.portal-status-order:${token}`;

function readStatusOrder(token: string): string[] {
  try {
    const raw = window.localStorage.getItem(statusOrderKey(token));
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function writeStatusOrder(token: string, order: string[]): void {
  try {
    if (order.length === 0) window.localStorage.removeItem(statusOrderKey(token));
    else window.localStorage.setItem(statusOrderKey(token), JSON.stringify(order));
  } catch {
    // Storage blocked: the order holds for this page and no longer.
  }
}

/**
 * The order of the status groups, for the visitor to change.
 *
 * A small list to drag, and nothing moves on the board until Apply: reordering
 * live would have the groups jumping under the list while it is being used.
 * Discard puts the list back as the board has it.
 */
function StatusOrderControl({ labels, onApply }: { labels: ColumnLabel[]; onApply: (names: string[]) => void }) {
  const [open, setOpen] = React.useState(false);
  const [draft, setDraft] = React.useState<ColumnLabel[]>(labels);
  // Opened fresh each time, from the order the board is showing.
  const [seen, setSeen] = React.useState(labels);
  if (seen !== labels) {
    setSeen(labels);
    setDraft(labels);
  }
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = draft.findIndex((l) => l.id === active.id);
    const to = draft.findIndex((l) => l.id === over.id);
    if (from >= 0 && to >= 0) setDraft(arrayMove(draft, from, to));
  };
  const dirty = draft.some((l, i) => l.id !== labels[i]?.id);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setDraft(labels);
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-2xs" data-testid="portal-status-order">
          <ArrowDownUp className="size-3.5" aria-hidden />
          Order
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-2" data-testid="portal-status-order-menu">
        <p className="px-1 pb-1.5 text-2xs font-medium text-muted-foreground">Drag the statuses into the order you read them in.</p>
        <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictToVerticalAxis, restrictToParentElement]} onDragEnd={onDragEnd}>
          <SortableContext items={draft.map((l) => l.id)} strategy={verticalListSortingStrategy}>
            <ul className="grid gap-1">
              {draft.map((label) => (
                <StatusOrderRow key={label.id} label={label} />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
        <div className="mt-2 flex items-center justify-end gap-1.5 border-t border-border/60 pt-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft(labels);
              setOpen(false);
            }}
            data-testid="portal-status-order-discard"
          >
            Discard
          </Button>
          <Button
            size="sm"
            disabled={!dirty}
            onClick={() => {
              onApply(draft.map((l) => l.name));
              setOpen(false);
            }}
            data-testid="portal-status-order-apply"
          >
            Apply
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function StatusOrderRow({ label }: { label: ColumnLabel }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: label.id });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={cn("flex items-center gap-2 rounded-lg border border-border/60 bg-card px-2 py-1.5 text-[13px]", isDragging && "z-10 shadow-md")} data-testid={`portal-status-order-${label.id}`}>
      <button type="button" aria-label={`Move ${label.name}`} className="flex size-5 shrink-0 cursor-grab items-center justify-center rounded text-muted-foreground/70 hover:text-foreground active:cursor-grabbing" {...attributes} {...listeners}>
        <GripVertical className="size-3.5" />
      </button>
      <ColorDot color={label.color} />
      <span className="min-w-0 flex-1 truncate">{label.name}</span>
    </li>
  );
}

/**
 * What a stakeholder came here to do, first on the row they are already
 * looking at.
 *
 * At the head of the toolbar rather than the far end of it: everything else on
 * this row — views, search, grouping — is for reading the requests they have
 * already made, and the one thing a visitor came here to do was sitting last
 * in the line, the same size as a filter. It leads, and it is the only button
 * on the page wearing the brand red.
 */
/**
 * What an empty portal says: why there is nothing (the search, the filters, the
 * period, or no requests at all) and the next step — every request, or a booking.
 */
function PortalEmpty({ search, filtered, onShowAll, bookHref }: { search: string; filtered: boolean; onShowAll?: () => void; bookHref: string | null | (() => void) }) {
  const term = search.trim();
  const { icon: Icon, title, text } = term
    ? { icon: SearchX, title: `Nothing matches “${term}”`, text: "Try other words, or clear the search." }
    : filtered
      ? { icon: SearchX, title: "Nothing matches the filters", text: "Clear a filter to see more." }
      : onShowAll
        ? { icon: CalendarSearch, title: "Nothing in this period", text: "No requests were booked or due in it. Try a longer period." }
        : { icon: Inbox, title: "No requests yet", text: "Requests booked for this department show here, with how each is going." };
  return (
    <div className="flex flex-1 items-center justify-center p-6" data-testid="portal-empty">
      <div className="flex max-w-sm flex-col items-center text-center">
        <span className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-surface text-muted-foreground">
          <Icon className="size-5" />
        </span>
        <p className="text-[15px] font-semibold tracking-tight">{title}</p>
        <p className="mt-1 text-[13px] text-muted-foreground">{text}</p>
        {!term && !filtered && (onShowAll || bookHref) && (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {onShowAll && (
              <Button variant="outline" onClick={onShowAll} data-testid="portal-empty-show-all">
                <CalendarSearch /> Show all time
              </Button>
            )}
            {bookHref && <BookButton href={bookHref} testId="portal-empty-book" />}
          </div>
        )}
      </div>
    </div>
  );
}

/** The toolbar's is `portal-book-button`; the empty state's, drawn beside it, has its own id. */
/** Book a task; with the form switched off, the same place says so and does nothing. */
/** Where Book a task goes: a page, nowhere (booking off), none at all, or the app's own pop-up. */
export type PortalBook = string | null | false | (() => void);

function BookButton({ href, testId = "portal-book-button" }: { href: string | null | (() => void); testId?: string }) {
  if (typeof href === "function") {
    return (
      <Button onClick={href} className="shrink-0 gap-2 px-4 text-[13px] font-semibold shadow-sm shadow-primary/25" data-testid={testId}>
        <ClipboardPen className="size-4" /> Book a task
      </Button>
    );
  }
  if (!href) {
    return (
      <Button disabled variant="outline" className="shrink-0 gap-2 px-4 text-[13px] font-semibold disabled:opacity-70" data-testid="portal-booking-off">
        <ClipboardX className="size-4" /> Booking turned off
      </Button>
    );
  }
  return (
    // A new tab: the form is a page of its own, and the board stays where it was.
    <Button asChild className="shrink-0 gap-2 px-4 text-[13px] font-semibold shadow-sm shadow-primary/25">
      <a href={href} target="_blank" rel="noreferrer noopener" data-testid={testId}>
        <ClipboardPen className="size-4" /> Book a task
      </a>
    </Button>
  );
}

/** The five views that need no special treatment on either width. */
function OtherView({ view }: { view: BoardViewKind }) {
  return (
    <>
      {view === "timeline" && <TimelineView />}
      {view === "calendar" && <CalendarView />}
      {view === "gantt" && <GanttView />}
      {view === "workload" && <WorkloadView />}
    </>
  );
}
