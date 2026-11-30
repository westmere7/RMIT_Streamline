"use client";

import { create } from "zustand";
import type { BoardViewKind, ViewDateFilter, ViewFilters, ViewSort, ViewSortField } from "@/domain";
import { EMPTY_VIEW_FILTERS } from "@/domain";

/** Built-in fields, or any column by id ("column:<id>") from a click on its header. */
export type SortField = ViewSortField;

export function columnSortField(columnId: string): SortField {
  return `column:${columnId}`;
}

/** The column id a "column:<id>" sort field points at, else null. */
export function sortFieldColumnId(field: SortField): string | null {
  return field.startsWith("column:") ? field.slice("column:".length) : null;
}
export type SortDirection = "asc" | "desc";

/** Beside the board, or over the middle of it. */
export type ItemOpenMode = "panel" | "popup";

/** The same shapes a saved view keeps (src/domain/board/saved-view.ts). */
export type BoardSort = ViewSort;
export type DateFilter = ViewDateFilter;
export type BoardFilters = ViewFilters;

export const EMPTY_FILTERS: BoardFilters = EMPTY_VIEW_FILTERS;

export interface BoardUiState {
  search: string;
  filters: BoardFilters;
  sort: BoardSort | null;
  selectedItemIds: string[];
  /**
   * The row a range is measured from: the last one ticked by hand. A shift-click
   * selects everything between it and the row clicked, and it stays put after
   * one, so a second shift-click re-measures from the same end rather than
   * walking the range along.
   */
  selectionAnchorId: string | null;
  /** Item ids with subitems expanded. */
  expandedItemIds: string[];
  /**
   * Groups this person has folded or unfolded against what the board says.
   * Whether a group is collapsed is normally the board's own business, saved for
   * everyone; a reader who cannot edit the board still gets to fold a group out
   * of the way, and that stays here, for this visit only.
   */
  collapsedGroupOverrides: string[];
  /** Kanban lane column id override (defaults to first STATUS column). */
  kanbanColumnId: string | null;
}

interface BoardUiStore {
  boards: Record<string, BoardUiState>;
  /**
   * Item whose detail panel is open, mirrored from the URL. It lives here rather
   * than in the board context so a row can subscribe to "is it me?" instead of
   * to the id: on a board of a few hundred rows, re-rendering every row each
   * time the panel opened cost seconds.
   */
  openItemId: string | null;
  setOpenItemId: (itemId: string | null) => void;
  /**
   * How that task is being looked at: beside the board, or as a pop-up over it.
   *
   * Not in the URL. The panel is what a link to a task opens, because it is the
   * shape that survives being arrived at from anywhere; the pop-up is something
   * asked for from the menu about a task already on screen, and asking again is
   * one click.
   */
  openItemMode: ItemOpenMode;
  setOpenItemMode: (mode: ItemOpenMode) => void;
  /** A one-off request for the panel to open on a given tab (the updates badge asks for "updates"). */
  requestedItemTab: { itemId: string; tab: string } | null;
  setRequestedItemTab: (request: { itemId: string; tab: string } | null) => void;
  /** A one-off request for the panel to bring one of the task's fields into view (a column named in its activity). */
  requestedField: { itemId: string; columnId: string } | null;
  setRequestedField: (request: { itemId: string; columnId: string } | null) => void;
  /** A one-off request for the Assets tab to open one asset, or one block (by its block id), and bring it into view (a tag in an update). */
  requestedAsset: { itemId: string; assetId: string } | null;
  setRequestedAsset: (request: { itemId: string; assetId: string } | null) => void;
  /**
   * The open board is still loading or refetching. Kept here rather than in the
   * board context so that saying "still loading" re-renders the search box and
   * the empty state, not every row on the board.
   */
  boardLoading: boolean;
  setBoardLoading: (loading: boolean) => void;
  /** Item whose panel should open the link dialog as soon as it mounts. */
  linkDialogItemId: string | null;
  setLinkDialogItem: (itemId: string | null) => void;
  /** The task waiting on Move to another board (one dialog per board, opened from any of its menus). */
  moveRequestItemId: string | null;
  setMoveRequest: (itemId: string | null) => void;
  /** The task waiting on Re-allocate (back to Task Allocation, reset). */
  reallocateRequestItemId: string | null;
  setReallocateRequest: (itemId: string | null) => void;
  /**
   * Items waiting on the archive confirmation.
   *
   * Archiving is offered from a row menu, a card, the bulk bar and the phone;
   * what it has to ask - what happens to anything linked to these items - is
   * the same question every time. The ids are put here and the board renders
   * the one dialog, rather than five copies of it that could drift apart.
   */
  archiveRequestIds: string[] | null;
  setArchiveRequest: (itemIds: string[] | null) => void;
  setSearch: (boardId: string, search: string) => void;
  setFilters: (boardId: string, filters: Partial<BoardFilters>) => void;
  clearFilters: (boardId: string) => void;
  setSort: (boardId: string, sort: BoardSort | null) => void;
  setSelected: (boardId: string, ids: string[]) => void;
  toggleSelected: (boardId: string, id: string, selected?: boolean) => void;
  /**
   * Adds everything between the anchor and `toId` to the selection.
   *
   * `orderedIds` is the rows as they are on screen — filtered, sorted, group by
   * group — because "between" means what the eye can see between them, not what
   * the data happens to hold. With no anchor yet (or one that a filter has taken
   * away) this is an ordinary tick.
   */
  selectRange: (boardId: string, orderedIds: string[], toId: string) => void;
  clearSelection: (boardId: string) => void;
  toggleExpanded: (boardId: string, itemId: string) => void;
  /** Folds or unfolds a group without touching the board. */
  toggleGroupCollapsedLocally: (boardId: string, groupId: string) => void;
  setKanbanColumn: (boardId: string, columnId: string | null) => void;
}

export const EMPTY_BOARD_UI: BoardUiState = {
  search: "",
  filters: EMPTY_FILTERS,
  sort: null,
  selectedItemIds: [],
  selectionAnchorId: null,
  expandedItemIds: [],
  collapsedGroupOverrides: [],
  kanbanColumnId: null,
};

function update(state: BoardUiStore, boardId: string, patch: Partial<BoardUiState>): Partial<BoardUiStore> {
  const current = state.boards[boardId] ?? EMPTY_BOARD_UI;
  return { boards: { ...state.boards, [boardId]: { ...current, ...patch } } };
}

/** Transient per-board table state (filters, sort, search, selection). Not persisted. */
export const useBoardUiStore = create<BoardUiStore>()((set) => ({
  boards: {},
  openItemId: null,
  setOpenItemId: (openItemId) => set({ openItemId }),
  openItemMode: "panel",
  setOpenItemMode: (openItemMode) => set({ openItemMode }),
  requestedItemTab: null,
  setRequestedItemTab: (requestedItemTab) => set({ requestedItemTab }),
  requestedField: null,
  setRequestedField: (requestedField) => set({ requestedField }),
  requestedAsset: null,
  setRequestedAsset: (requestedAsset) => set({ requestedAsset }),
  boardLoading: false,
  setBoardLoading: (boardLoading) => set({ boardLoading }),
  linkDialogItemId: null,
  setLinkDialogItem: (linkDialogItemId) => set({ linkDialogItemId }),
  moveRequestItemId: null,
  setMoveRequest: (moveRequestItemId) => set({ moveRequestItemId }),
  reallocateRequestItemId: null,
  setReallocateRequest: (reallocateRequestItemId) => set({ reallocateRequestItemId }),
  archiveRequestIds: null,
  setArchiveRequest: (archiveRequestIds) => set({ archiveRequestIds }),
  setSearch: (boardId, search) => set((s) => update(s, boardId, { search })),
  setFilters: (boardId, filters) =>
    set((s) => update(s, boardId, { filters: { ...(s.boards[boardId]?.filters ?? EMPTY_FILTERS), ...filters } })),
  clearFilters: (boardId) => set((s) => update(s, boardId, { filters: EMPTY_FILTERS })),
  setSort: (boardId, sort) => set((s) => update(s, boardId, { sort })),
  setSelected: (boardId, ids) => set((s) => update(s, boardId, { selectedItemIds: ids, selectionAnchorId: ids.at(-1) ?? null })),
  toggleSelected: (boardId, id, selected) =>
    set((s) => {
      const current = s.boards[boardId]?.selectedItemIds ?? [];
      const has = current.includes(id);
      const next = selected ?? !has;
      if (next === has) return {};
      // Ticked or unticked, this row is where the next range is measured from.
      return update(s, boardId, { selectedItemIds: next ? [...current, id] : current.filter((x) => x !== id), selectionAnchorId: id });
    }),
  selectRange: (boardId, orderedIds, toId) =>
    set((s) => {
      const ui = s.boards[boardId] ?? EMPTY_BOARD_UI;
      const to = orderedIds.indexOf(toId);
      if (to < 0) return {};
      const from = ui.selectionAnchorId ? orderedIds.indexOf(ui.selectionAnchorId) : -1;
      if (from < 0) return update(s, boardId, { selectedItemIds: [...new Set([...ui.selectedItemIds, toId])], selectionAnchorId: toId });
      const span = orderedIds.slice(Math.min(from, to), Math.max(from, to) + 1);
      // Added to the selection rather than replacing it: shift extends what is
      // already ticked, which is what every list that does this does.
      return update(s, boardId, { selectedItemIds: [...new Set([...ui.selectedItemIds, ...span])] });
    }),
  clearSelection: (boardId) => set((s) => update(s, boardId, { selectedItemIds: [], selectionAnchorId: null })),
  toggleExpanded: (boardId, itemId) =>
    set((s) => {
      const current = s.boards[boardId]?.expandedItemIds ?? [];
      return update(s, boardId, {
        expandedItemIds: current.includes(itemId) ? current.filter((x) => x !== itemId) : [...current, itemId],
      });
    }),
  toggleGroupCollapsedLocally: (boardId, groupId) =>
    set((s) => {
      const current = s.boards[boardId]?.collapsedGroupOverrides ?? [];
      return update(s, boardId, {
        collapsedGroupOverrides: current.includes(groupId) ? current.filter((x) => x !== groupId) : [...current, groupId],
      });
    }),
  setKanbanColumn: (boardId, columnId) => set((s) => update(s, boardId, { kanbanColumnId: columnId })),
}));

export function useBoardUi(boardId: string): BoardUiState {
  return useBoardUiStore((s) => s.boards[boardId] ?? EMPTY_BOARD_UI);
}

export function hasActiveFilters(filters: BoardFilters): boolean {
  return (
    filters.personIds.length > 0 ||
    filters.statusIds.length > 0 ||
    filters.priorityIds.length > 0 ||
    filters.groupIds.length > 0 ||
    filters.tags.length > 0 ||
    filters.date !== null
  );
}

export function activeFilterCount(filters: BoardFilters): number {
  return (
    filters.personIds.length +
    filters.statusIds.length +
    filters.priorityIds.length +
    filters.groupIds.length +
    filters.tags.length +
    (filters.date ? 1 : 0)
  );
}

/** Remembered view per board (localStorage). */
const VIEW_KEY = "streamline.board-view";

/**
 * The browser's copy of "which view did I last use on this board", keyed by
 * person and board so two people sharing a machine each get their own. The
 * database keeps the same fact on the board visit (see recordBoardVisit); this
 * copy exists so the right view paints before that round trip returns.
 */
export function readRememberedView(boardId: string, userId?: string): BoardViewKind | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(VIEW_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, BoardViewKind>) : {};
    return (userId ? map[`${userId}:${boardId}`] : undefined) ?? map[boardId] ?? null;
  } catch {
    return null;
  }
}

export function rememberView(boardId: string, view: BoardViewKind, userId?: string): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(VIEW_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, BoardViewKind>) : {};
    map[userId ? `${userId}:${boardId}` : boardId] = view;
    window.localStorage.setItem(VIEW_KEY, JSON.stringify(map));
  } catch {
    // ignore storage failures
  }
}
