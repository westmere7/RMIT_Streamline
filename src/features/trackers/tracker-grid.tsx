"use client";

import { ALargeSmall, ArrowDownAZ, ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUpAZ, Bold, Check, ChevronDown, ClipboardPaste, Columns3, Copy, Eraser, ExternalLink, Filter, Hash, Heading1, Heading2, Italic, Link2, ListPlus, MoveHorizontal, Package, PanelTop, Pencil, PencilLine, Plus, Redo2, Rows3, Scissors, Sigma, SlidersHorizontal, Snowflake, TableCellsMerge, TableCellsSplit, Trash2, Type, Underline, Undo2, WrapText } from "lucide-react";
import { toast } from "sonner";
import * as React from "react";
import { flushSync } from "react-dom";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useEditFocus } from "@/components/shared/inline-edit";
import {
  TRACKER_COLUMN_TYPES,
  TRACKER_COLUMN_TYPE_LABELS,
  TRACKER_NUMBER_FORMATS,
  TRACKER_NUMBER_FORMAT_LABELS,
  TRACKER_SUMMARY_LABELS,
  TRACKER_TEXT_SIZES,
  TRACKER_TEXT_SIZE_LABELS,
  TRACKER_TEXT_SIZE_PX,
  ASSET_ROLES,
  cellColumn,
  columnLetter,
  evaluateFormulas,
  FORMULA_FUNCTION_HINTS,
  formulaRefSpans,
  formulaSuggestions,
  formulaToA1,
  isFormula,
  growToSpans,
  hasMergeIn,
  headerLabelOf,
  holdsCells,
  mergeCells,
  rectAt,
  shareMergedCells,
  sheetAssetLines,
  sheetSpans,
  spanMap,
  spansCrossFrozen,
  unmergeCells,
  type CellRect,
  type TrackerNumberFormat,
  type TrackerSummaryKind,
  type TrackerCellFormat,
  type TrackerCellValue,
  type TrackerColumn,
  type TrackerColumnType,
  type TrackerRow,
  type TrackerRowKind,
  type TrackerSheet,
  type TrackerTextSize,
  type User,
} from "@/domain";
import { ASSET_ROLE_LABELS, PeopleCellView, PeopleEditor, assetFallbacks, assetRoles, type AssetRole } from "@/features/trackers/tracker-asset-ui";
import { useWorkspaceList } from "@/features/workspace/list-hooks";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { type CellAddress, type CellRange, clampAddress, formatCell, frozenOffsets, inRange, parseTsv, rangeBetween, rangeToTsv } from "@/features/trackers/grid-model";
import { EMPTY_VIEW, clearVisible, effectiveSummary, displayValue, fillDown, fillRange, formatNumber, isViewActive, isViewFiltering, jumpTarget, pasteVisible, projectSheet, selectionStats, summaryKindsFor, type SheetView } from "@/features/trackers/sheet-view";
import { FilterValuesDialog, HeaderViewMarks, SheetViewBar, SummaryCell } from "@/features/trackers/tracker-grid-extras";
import { Chip, ChipColorPicker } from "@/features/trackers/chip";
import { STATUS_COLORS, TEMPLATE_STYLE, chipColor, nextChipColor, resolveOptionColors } from "@/features/trackers/tracker-template";
import { cn } from "@/lib/utils";
import { normalizeLinkHref } from "@/lib/rich-text";
import { MobileRowEditor } from "@/features/trackers/mobile-row-editor";
import { ListEditor } from "@/features/trackers/list-editor";
import { useMenuFocusGuard } from "@/components/layout/row-menu";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { type BarCell, type CellTarget, CellValueBar } from "@/features/trackers/cell-value-bar";
import { useIsMobile } from "@/hooks/use-mobile";
import { TrackerService } from "@/services/tracker-service";
import { type TrackerViewSettings, useUiStore } from "@/stores/ui-store";
import { SimpleTooltip } from "@/components/ui/tooltip";
import { DropdownMenuCheckboxItem } from "@/components/ui/dropdown-menu";

const ROW_HEIGHTS: Record<TrackerViewSettings["density"], number> = { compact: 26, default: 32, comfortable: 40 };
const HEADER_HEIGHT = 34;
const GUTTER = 44;
const MIN_COLUMN_WIDTH = 60;

export interface TrackerGridProps {
  sheet: TrackerSheet;
  canEdit: boolean;
  commit: (updater: (sheet: TrackerSheet) => TrackerSheet) => void;
  onUndo: () => void;
  onRedo: () => void;
  /** Gives a column a part in the sheet's assets (or none), from its header menu. */
  onAssetRole?: (column: TrackerColumn, role: AssetRole | null) => void;
}

/**
 * What a held mouse button is doing: stretching the selection, pulling the
 * fill handle, picking whole columns or rows, or carrying a block of them.
 */
type Drag =
  | { kind: "cells"; moves: "anchor" | "active"; row: number; col: number }
  | { kind: "fill"; source: CellRange; target: CellRange }
  | { kind: "ref"; from: CellAddress; to: CellAddress }
  | { kind: "cols" }
  | { kind: "rows" }
  | { kind: "moveCols"; left: number; right: number; clicked: number; to: number | null; moved: boolean; x: number }
  | { kind: "moveRows"; top: number; bottom: number; clicked: number; to: number | null; moved: boolean; y: number };

const sameRange = (a: CellRange, b: CellRange) => a.top === b.top && a.bottom === b.bottom && a.left === b.left && a.right === b.right;

/** Where the fill handle reaches: along whichever axis the pointer has gone further, as in Excel. */
function fillTargetOf(source: CellRange, row: number, col: number): CellRange {
  const dr = row < source.top ? row - source.top : row > source.bottom ? row - source.bottom : 0;
  const dc = col < source.left ? col - source.left : col > source.right ? col - source.right : 0;
  if (dr === 0 && dc === 0) return source;
  if (Math.abs(dr) >= Math.abs(dc)) return { ...source, top: Math.min(source.top, row), bottom: Math.max(source.bottom, row) };
  return { ...source, left: Math.min(source.left, col), right: Math.max(source.right, col) };
}

/** Which sides of a range a cell sits on (1 top, 2 right, 4 bottom, 8 left); a merged cell runs from (top, left) to (bottom, right). */
function spanEdges(range: CellRange | null, top: number, left: number, bottom: number, right: number): number {
  if (!range || !inRange(range, top, left)) return 0;
  return (top === range.top ? 1 : 0) | (right === range.right ? 2 : 0) | (bottom === range.bottom ? 4 : 0) | (left === range.left ? 8 : 0);
}

/** How a cell is laid out: covered by a merge ("skip"), the top-left of one, or a plain cell (null). */
type CellLayout = "skip" | { rows: number; cols: number } | null;

function edgeShadows(edges: number, width: number, color: string): string[] {
  const out: string[] = [];
  if (edges & 1) out.push(`inset 0 ${width}px 0 0 ${color}`);
  if (edges & 2) out.push(`inset -${width}px 0 0 0 ${color}`);
  if (edges & 4) out.push(`inset 0 -${width}px 0 0 ${color}`);
  if (edges & 8) out.push(`inset ${width}px 0 0 0 ${color}`);
  return out;
}

/** A cell's link, when it is one that may be opened. */
const safeLink = (format: TrackerCellFormat | undefined) => (format?.link ? normalizeLinkHref(format.link) : null);
const openLink = (href: string) => void window.open(href, "_blank", "noopener,noreferrer");

interface EditingState {
  row: number;
  col: number;
  /** Text the editor opens with; `undefined` keeps the current value. */
  initial?: string;
}

/**
 * The spreadsheet. Everything Excel-like the team relies on day to day: click
 * and arrow-key selection, type-to-edit, Enter/Tab to move, copy and paste of
 * blocks (also from Excel), delete to clear, undo/redo, dropdown and date
 * editors, frozen columns, phase/channel bands, and right-click row and column
 * menus. No formulas — trackers are lists, not models.
 */
export function TrackerGrid({ sheet, canEdit, commit, onUndo, onRedo, onAssetRole }: TrackerGridProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [active, setActive] = React.useState<CellAddress | null>(null);
  const [rowEditorOpen, setRowEditorOpen] = React.useState(false);
  const [anchor, setAnchor] = React.useState<CellAddress | null>(null);
  const [editing, setEditing] = React.useState<EditingState | null>(null);
  const [widthOverrides, setWidthOverrides] = React.useState<Record<string, number>>({});
  const [hoverCol, setHoverCol] = React.useState<number | null>(null);
  const drag = React.useRef<Drag | null>(null);
  const pointer = React.useRef<{ x: number; y: number } | null>(null);
  const scrollFrame = React.useRef<number | null>(null);
  const stopDrag = React.useRef<(() => void) | null>(null);
  const [fillPreview, setFillPreview] = React.useState<CellRange | null>(null);
  const [dropLine, setDropLine] = React.useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [linkDraft, setLinkDraft] = React.useState<string | null>(null);
  // While a formula is typed in a cell, clicking or dragging over cells puts their reference in it (FormulaInput).
  const formulaInput = React.useRef<FormulaInput | null>(null);
  // The formula being typed in a cell, so the cells it reads are outlined in its references' colours.
  const [formulaDraft, setFormulaDraft] = React.useState<string | null>(null);
  const view = useUiStore((s) => s.trackerView);
  const setView = useUiStore((s) => s.setTrackerView);
  const rowHeight = ROW_HEIGHTS[view.density];

  // The view (search, filters, sort) is per open sheet and never saved: it
  // narrows what is shown, and every edit below goes through `rows` so it lands
  // on the right real row.
  const [sheetView, setSheetView] = React.useState<SheetView>(EMPTY_VIEW);
  const [filterColumnId, setFilterColumnId] = React.useState<string | null>(null);
  const searchRef = React.useRef<HTMLInputElement>(null);
  // Rows as they read: a merge running down data rows gives each its value, so
  // sorting, filtering and the footer count it in every row it covers.
  // Formulas read as their values for the same reasons.
  const readRows = (s: TrackerSheet) => evaluateFormulas(shareMergedCells(s.rows, s.columns), s.columns);
  const shared = React.useMemo(() => ({ ...sheet, rows: readRows(sheet) }), [sheet]);
  const projection = React.useMemo(() => projectSheet(shared, sheetView), [shared, sheetView]);
  const rows = projection.rows;
  const filtering = isViewFiltering(sheetView);
  /** The rows in the order shown, holding what is stored (formulas, not their values), for edits made on what is shown. */
  const visibleRowsOf = (s: TrackerSheet) => {
    const stored = new Map(shareMergedCells(s.rows, s.columns).map((r) => [r.id, r]));
    return projectSheet({ ...s, rows: readRows(s) }, sheetView).rows.map((r) => stored.get(r.id) ?? r);
  };
  // Each formula as typed (A1), by row then column: what its cell shows when edited.
  const formulasByRow = React.useMemo(() => {
    const map = new Map<string, Record<string, string>>();
    for (const row of sheet.rows)
      for (const [columnId, value] of Object.entries(row.cells))
        if (isFormula(value)) map.set(row.id, { ...(map.get(row.id) ?? {}), [columnId]: formulaToA1(value, sheet.rows, sheet.columns) });
    return map;
  }, [sheet.rows, sheet.columns]);
  /** "B3" or "B3:D7", as a formula refers to the cells (by their place in the sheet, whatever the view). */
  const blockName = (block: CellRange) => {
    const at = (row: number, col: number) => `${columnLetter(col)}${(projection.sourceIndex[row] ?? row) + 1}`;
    const a = at(block.top, block.left);
    const b = at(block.bottom, block.right);
    return a === b ? a : `${a}:${b}`;
  };
  const formulaOf = (address: CellAddress) => {
    const row = rows[address.row];
    const column = sheet.columns[address.col];
    return row && column ? formulasByRow.get(row.id)?.[column.id] : undefined;
  };
  // Merges as shown: one whose rows a sort or filter has parted shows as separate cells, each with the value it reads.
  const allRects = React.useMemo(() => sheetSpans(sheet.rows, sheet.columns), [sheet.rows, sheet.columns]);
  const viewRects = React.useMemo(() => {
    if (allRects.length === 0) return [] as CellRect[];
    const at = new Map(rows.map((r, i) => [r.id, i]));
    const out: CellRect[] = [];
    for (const rect of allRects) {
      const pos = sheet.rows.slice(rect.top, rect.bottom + 1).map((r) => at.get(r.id));
      if (pos.some((p, i) => p === undefined || (i > 0 && p !== pos[i - 1]! + 1))) continue;
      out.push({ ...rect, top: pos[0]!, bottom: pos[pos.length - 1]! });
    }
    return out;
  }, [allRects, rows, sheet.rows]);
  const viewSpans = React.useMemo(() => spanMap(viewRects), [viewRects]);
  const columnCount = sheet.columns.length;
  const rowLayouts = React.useMemo(
    () =>
      rows.map((_, r): CellLayout[] | null => {
        let any = false;
        const layout = Array.from({ length: columnCount }, (_, c): CellLayout => {
          const rect = rectAt(viewSpans, r, c);
          if (!rect) return null;
          any = true;
          return rect.top === r && rect.left === c ? { rows: rect.bottom - rect.top + 1, cols: rect.right - rect.left + 1 } : "skip";
        });
        return any ? layout : null;
      }),
    [rows, columnCount, viewSpans],
  );
  const dataRowCount = (list: TrackerRow[]) => list.filter((r) => r.kind === "data").length;

  const ws = useWorkspace();
  const users = ws.users;
  const assetTypes = useWorkspaceList(ws.workspace.id, "ASSET_TYPES");
  const roles = React.useMemo(() => assetRoles(sheet.assetMapping), [sheet.assetMapping]);
  // Which column holds each one-column part, by letter, for the header menu.
  const roleHolders = React.useMemo(() => {
    const map = new Map<AssetRole, string>();
    sheet.columns.forEach((c, i) => {
      const role = roles.get(c.id);
      if (role && role !== "spec" && role !== "link") map.set(role, columnLetter(i));
    });
    return map;
  }, [sheet.columns, roles]);
  const fallbacks = React.useMemo(() => assetFallbacks(sheet.assetMapping), [sheet.assetMapping]);
  // The column a linked sheet reads asset types from offers the workspace's
  // asset types, so a row's type is one the dashboard counts.
  const columns = sheet.columns.map((c) => {
    const sized = { ...c, width: widthOverrides[c.id] ?? c.width };
    if (roles.get(c.id) !== "type" || c.type !== "list") return sized;
    const options = [...(c.options ?? [])];
    for (const t of assetTypes) if (!options.some((o) => o.toLowerCase() === t.name.toLowerCase())) options.push(t.name);
    return { ...sized, options };
  });
  const frozen = Math.min(sheet.frozenColumns, columns.length);
  const offsets = frozenOffsets(columns, frozen, GUTTER);
  const totalWidth = GUTTER + columns.reduce((sum, c) => sum + c.width, 0) + 40;
  // A selection takes in every merge it touches, as in Excel; whole columns or rows stay as picked (they move and size as they are).
  const picked: CellRange | null = active ? rangeBetween(active, anchor ?? active) : null;
  const wholeLines = !!picked && ((picked.top === 0 && picked.bottom === rows.length - 1) || (picked.left === 0 && picked.right === sheet.columns.length - 1));
  const range: CellRange | null = picked && !wholeLines ? growToSpans(viewRects, picked) : picked;

  const focusGrid = () => containerRef.current?.focus({ preventScroll: true });
  /**
   * A cell a merge covers is its top-left cell; stepping right or down out of
   * a merge's top-left lands past the merge, as in Excel.
   */
  const snapToSpan = (to: CellAddress, from: CellAddress | null): CellAddress => {
    let next = to;
    for (let i = 0; i < 8; i++) {
      const rect = rectAt(viewSpans, next.row, next.col);
      if (!rect || (rect.top === next.row && rect.left === next.col)) return next;
      const leaving = !!from && rect.top <= from.row && from.row <= rect.bottom && rect.left <= from.col && from.col <= rect.right;
      if (leaving && next.col > from!.col && rect.right + 1 < columns.length) next = { row: next.row, col: rect.right + 1 };
      else if (leaving && next.row > from!.row && rect.bottom + 1 < rows.length) next = { row: rect.bottom + 1, col: next.col };
      else return { row: rect.top, col: rect.left };
    }
    return next;
  };
  const select = (address: CellAddress, extend = false) => {
    const next = snapToSpan(clampAddress({ rows, columns }, address), active);
    setActive(next);
    if (!extend) setAnchor(next);
  };
  const cellOf = (address: CellAddress): { row: TrackerRow; column: TrackerColumn } | null => {
    const row = rows[address.row];
    const column = columns[address.col];
    return row && column ? { row, column } : null;
  };
  const selectColumns = (from: number, to: number) => {
    setActive({ row: 0, col: from });
    setAnchor({ row: Math.max(0, rows.length - 1), col: to });
  };
  const selectRows = (from: number, to: number) => {
    setActive({ row: from, col: 0 });
    setAnchor({ row: to, col: Math.max(0, columns.length - 1) });
  };

  // ---- dragging --------------------------------------------------------------

  /** The row and column under a point, held inside the body so a drag past the edge keeps to the edge. */
  const hitAt = (x: number, y: number) => {
    const container = containerRef.current;
    if (!container) return { row: null, col: null, x, y };
    const box = container.getBoundingClientRect();
    const px = Math.min(Math.max(x, box.left + GUTTER + 2), box.right - 14);
    const py = Math.min(Math.max(y, box.top + HEADER_HEIGHT + 2), box.bottom - 34);
    const rowEl = document.elementFromPoint(px, py)?.closest<HTMLElement>("[data-r]");
    let row = rowEl ? Number(rowEl.dataset.r) : null;
    // Below the last row of a short sheet: the last row.
    if (row === null && rows.length > 0) {
      const last = container.querySelector<HTMLElement>(`tbody tr[data-r="${rows.length - 1}"]`);
      if (last && py > last.getBoundingClientRect().bottom) row = rows.length - 1;
    }
    // The column from the headers, which every column has (a band row spans them all).
    // Frozen headers come first, so one sitting over a scrolled column wins.
    let col: number | null = null;
    for (const th of container.querySelectorAll<HTMLElement>("[data-hc]")) {
      const rect = th.getBoundingClientRect();
      if (px >= rect.left && px < rect.right) {
        col = Number(th.dataset.hc);
        break;
      }
    }
    return { row, col, x: px, y: py };
  };

  const track = () => {
    const d = drag.current;
    const p = pointer.current;
    const container = containerRef.current;
    if (!d || !p || !container) return;
    const hit = hitAt(p.x, p.y);
    switch (d.kind) {
      case "cells": {
        const row = hit.row ?? d.row;
        const col = hit.col ?? d.col;
        if (row === d.row && col === d.col) return;
        d.row = row;
        d.col = col;
        if (d.moves === "anchor") setAnchor({ row, col });
        else setActive({ row, col });
        return;
      }
      case "ref": {
        const to = { row: hit.row ?? d.to.row, col: hit.col ?? d.to.col };
        if (to.row === d.to.row && to.col === d.to.col) return;
        d.to = to;
        const block = rangeBetween(d.from, to);
        formulaInput.current?.insert(blockName(block), true);
        return;
      }
      case "fill": {
        if (hit.row === null && hit.col === null) return;
        const next = fillTargetOf(d.source, hit.row ?? d.source.bottom, hit.col ?? d.source.right);
        if (sameRange(next, d.target)) return;
        d.target = next;
        setFillPreview(sameRange(next, d.source) ? null : next);
        return;
      }
      case "cols":
        if (hit.col !== null) setAnchor({ row: Math.max(0, rows.length - 1), col: hit.col });
        return;
      case "rows":
        if (hit.row !== null) setAnchor({ row: hit.row, col: Math.max(0, columns.length - 1) });
        return;
      case "moveCols": {
        if (!d.moved && Math.abs(p.x - d.x) < 4) return;
        d.moved = true;
        if (hit.col === null) return;
        const th = container.querySelector<HTMLElement>(`[data-hc="${hit.col}"]`);
        if (!th) return;
        const rect = th.getBoundingClientRect();
        const to = hit.x < rect.left + rect.width / 2 ? hit.col : hit.col + 1;
        d.to = to >= d.left && to <= d.right + 1 ? null : to;
        if (d.to === null) return setDropLine(null);
        const edge = d.to < columns.length ? container.querySelector<HTMLElement>(`[data-hc="${d.to}"]`)?.getBoundingClientRect().left : rect.right;
        if (edge === undefined) return;
        const box = container.getBoundingClientRect();
        setDropLine({ left: edge - box.left + container.scrollLeft - 1.5, top: container.scrollTop, width: 3, height: container.clientHeight });
        return;
      }
      case "moveRows": {
        if (!d.moved && Math.abs(p.y - d.y) < 4) return;
        d.moved = true;
        // Rows keep their place while a sort or filter is on.
        if (hit.row === null || isViewActive(sheetView)) return;
        const tr = container.querySelector<HTMLElement>(`tbody tr[data-r="${hit.row}"]`);
        if (!tr) return;
        const rect = tr.getBoundingClientRect();
        const to = hit.y < rect.top + rect.height / 2 ? hit.row : hit.row + 1;
        d.to = to >= d.top && to <= d.bottom + 1 ? null : to;
        if (d.to === null) return setDropLine(null);
        const edge = d.to < rows.length ? container.querySelector<HTMLElement>(`tbody tr[data-r="${d.to}"]`)?.getBoundingClientRect().top : rect.bottom;
        if (edge === undefined) return;
        const box = container.getBoundingClientRect();
        setDropLine({ left: container.scrollLeft, top: edge - box.top + container.scrollTop - 1.5, width: container.clientWidth, height: 3 });
        return;
      }
    }
  };

  /** Scrolls while a drag holds the pointer near (or past) an edge of the body. */
  const autoScroll = () => {
    scrollFrame.current = null;
    const container = containerRef.current;
    const d = drag.current;
    const p = pointer.current;
    if (!container || !d || !p) return;
    const box = container.getBoundingClientRect();
    const edge = 24;
    const speed = (over: number) => Math.min(28, Math.ceil(over / 3));
    const frozenWidth = GUTTER + columns.slice(0, frozen).reduce((sum, c) => sum + c.width, 0);
    let dx = 0;
    let dy = 0;
    if (d.kind !== "cols" && d.kind !== "moveCols") {
      if (p.y > box.bottom - 30 - edge) dy = speed(p.y - (box.bottom - 30 - edge));
      else if (p.y < box.top + HEADER_HEIGHT + edge) dy = -speed(box.top + HEADER_HEIGHT + edge - p.y);
    }
    if (d.kind !== "rows" && d.kind !== "moveRows") {
      if (p.x > box.right - edge) dx = speed(p.x - (box.right - edge));
      else if (p.x < box.left + frozenWidth + edge) dx = -speed(box.left + frozenWidth + edge - p.x);
    }
    if (!dx && !dy) return;
    const left = container.scrollLeft;
    const top = container.scrollTop;
    container.scrollLeft += dx;
    container.scrollTop += dy;
    if (container.scrollLeft === left && container.scrollTop === top) return;
    track();
    scrollFrame.current = requestAnimationFrame(() => live.current.autoScroll());
  };

  const finishDrag = () => {
    const d = drag.current;
    drag.current = null;
    pointer.current = null;
    if (scrollFrame.current !== null) cancelAnimationFrame(scrollFrame.current);
    scrollFrame.current = null;
    setDropLine(null);
    setFillPreview(null);
    if (!d) return;
    if (d.kind === "fill") {
      if (sameRange(d.source, d.target)) return;
      const { source, target } = d;
      commit((s) => fillRange(s, visibleRowsOf(s), source, target));
      setActive({ row: target.top, col: target.left });
      setAnchor({ row: target.bottom, col: target.right });
    } else if (d.kind === "moveCols") {
      if (!d.moved) return selectColumns(d.clicked, d.clicked);
      if (d.to === null) return;
      const ids = columns.slice(d.left, d.right + 1).map((c) => c.id);
      const at = d.to > d.right ? d.to - ids.length : d.to;
      commit((s) => TrackerService.moveColumns(s, ids, at));
      selectColumns(at, at + ids.length - 1);
    } else if (d.kind === "moveRows") {
      if (!d.moved) return selectRows(d.clicked, d.clicked);
      if (isViewActive(sheetView)) {
        toast.info("Clear the sort, search and filters to move rows.");
        return;
      }
      if (d.to === null) return;
      const ids = rows.slice(d.top, d.bottom + 1).map((r) => r.id);
      const at = d.to > d.bottom ? d.to - ids.length : d.to;
      commit((s) => TrackerService.moveRows(s, ids, at));
      selectRows(at, at + ids.length - 1);
    }
  };

  // Window listeners outlive a render, so they call the latest of these.
  const live = React.useRef({ track, autoScroll, finishDrag });
  React.useLayoutEffect(() => {
    live.current = { track, autoScroll, finishDrag };
  });

  const beginDrag = (d: Drag, e: React.MouseEvent) => {
    stopDrag.current?.();
    drag.current = d;
    pointer.current = { x: e.clientX, y: e.clientY };
    const move = (ev: MouseEvent) => {
      pointer.current = { x: ev.clientX, y: ev.clientY };
      live.current.track();
      if (scrollFrame.current === null) scrollFrame.current = requestAnimationFrame(() => live.current.autoScroll());
    };
    const stop = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      stopDrag.current = null;
    };
    const up = () => {
      stop();
      live.current.finishDrag();
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    stopDrag.current = stop;
  };
  // A drag still running when the grid goes stops with it.
  React.useEffect(() => () => stopDrag.current?.(), []);

  const onCellMouseDown = (r: number, c: number, e: React.MouseEvent) => {
    if (editing && editing.row === r && editing.col === c) return;
    // Composing a formula: the cell clicked (or the block dragged over) goes into it, and the editor keeps the keys.
    if (editing && e.button === 0 && formulaInput.current?.picking()) {
      e.preventDefault();
      const block = { top: r, bottom: r, left: c, right: c };
      formulaInput.current.insert(blockName(block), false);
      beginDrag({ kind: "ref", from: { row: r, col: c }, to: { row: r, col: c } }, e);
      return;
    }
    if (e.button !== 0) {
      if (!range || !inRange(range, r, c)) select({ row: r, col: c });
      return;
    }
    // No text selection while dragging across cells.
    e.preventDefault();
    focusGrid();
    if (canEdit && range && (e.target as HTMLElement).closest("[data-fill-handle]")) return beginDrag({ kind: "fill", source: range, target: range }, e);
    const link = e.ctrlKey || e.metaKey ? safeLink(rows[r]?.formats?.[columns[c]?.id ?? ""]) : null;
    if (link) return openLink(link);
    select({ row: r, col: c }, e.shiftKey);
    beginDrag({ kind: "cells", moves: e.shiftKey ? "active" : "anchor", row: r, col: c }, e);
  };

  const columnBlock = (index: number) => (range && range.top === 0 && range.bottom === rows.length - 1 && range.left <= index && index <= range.right ? range : null);
  const rowBlock = (index: number) => (range && range.left === 0 && range.right === columns.length - 1 && range.top <= index && index <= range.bottom ? range : null);

  /** A header: a click picks the column (Shift stretches), a drag picks more, and a drag from a picked block moves it. */
  const onColumnMouseDown = (index: number, e: React.MouseEvent) => {
    e.preventDefault();
    focusGrid();
    const block = columnBlock(index);
    if (block && canEdit && !e.shiftKey) return beginDrag({ kind: "moveCols", left: block.left, right: block.right, clicked: index, to: null, moved: false, x: e.clientX }, e);
    selectColumns(e.shiftKey && active ? active.col : index, index);
    beginDrag({ kind: "cols" }, e);
  };
  const onRowMouseDown = (index: number, e: React.MouseEvent) => {
    e.preventDefault();
    focusGrid();
    const block = rowBlock(index);
    if (block && canEdit && !e.shiftKey) return beginDrag({ kind: "moveRows", top: block.top, bottom: block.bottom, clicked: index, to: null, moved: false, y: e.clientY }, e);
    selectRows(e.shiftKey && active ? active.row : index, index);
    beginDrag({ kind: "rows" }, e);
  };

  // ---- formatting ------------------------------------------------------------

  const activeFormat: TrackerCellFormat = (active && rows[active.row]?.formats?.[columns[active.col]?.id ?? ""]) || {};
  const formatTargets = () =>
    range
      ? rows
          .slice(range.top, range.bottom + 1)
          .filter(holdsCells)
          .flatMap((r) => columns.slice(range.left, range.right + 1).map((c) => ({ rowId: r.id, columnId: c.id })))
      : [];
  const applyFormat = (patch: Partial<TrackerCellFormat>) => {
    if (!canEdit) return;
    const cells = formatTargets();
    if (cells.length) commit((s) => TrackerService.setFormats(s, cells, patch));
  };
  // The grid keeps the keys after a toolbar button, so Delete or typing still lands on the cells.
  const formatting = {
    toggle: (key: "bold" | "italic" | "underline") => {
      applyFormat({ [key]: !activeFormat[key] });
      focusGrid();
    },
    size: (size: TrackerTextSize) => applyFormat({ size: size === "md" ? undefined : size }),
    /** Back to the grid once a toolbar menu has closed (an open menu holds the focus itself). */
    // Only when the focus went nowhere: a menu closes after its animation, by when a cell may be being typed in.
    refocus: () => {
      const container = containerRef.current;
      if (container && !container.contains(document.activeElement)) focusGrid();
    },
    link: () => {
      if (range) setLinkDraft(activeFormat.link ?? "");
    },
  };

  // ---- editing ---------------------------------------------------------------

  const startEdit = (address: CellAddress, initial?: string) => {
    if (!canEdit) return;
    const target = cellOf(address);
    if (!target || !holdsCells(target.row)) return;
    const column = cellColumn(target.row, target.column);
    if (column.type === "checkbox") {
      toggleCheckbox(address);
      return;
    }
    // Rendered at once, so the editor is mounted and focused before the next
    // key: typing "5", Tab, "6" quickly otherwise lands the 6 on the grid while
    // it still thinks nothing is being edited, and it is lost.
    flushSync(() => setEditing({ row: address.row, col: address.col, initial: column.type === "person" ? undefined : initial }));
  };

  const toggleCheckbox = (address: CellAddress) => {
    const target = cellOf(address);
    if (!target) return;
    const current = target.row.cells[target.column.id] === true;
    commit((s) => TrackerService.applyEdits(s, [{ rowId: target.row.id, columnId: target.column.id, value: !current }]));
  };

  const commitEdit = (address: CellAddress, raw: string, move: EditMove) => {
    const target = cellOf(address);
    // Closed, saved and moved in one synchronous render, and the grid takes the
    // keys back straight away: a key typed right after Tab or Enter starts the
    // next cell instead of falling on the page while the editor goes.
    flushSync(() => {
      setEditing(null);
      if (target && holdsCells(target.row)) {
        const value = TrackerService.coerce(cellColumn(target.row, target.column), raw);
        // An unchanged formula is no edit, nor is a formula's own value typed back over it... unless it was a formula: then the value replaces it.
        const formula = formulaOf(address);
        const unchanged = formula !== undefined ? raw.trim() === formula : value === (target.row.cells[target.column.id] ?? null);
        if (!unchanged) commit((s) => TrackerService.applyEdits(s, [{ rowId: target.row.id, columnId: target.column.id, value }]));
      }
      if (move === "down") select({ row: address.row + 1, col: address.col });
      if (move === "up") select({ row: address.row - 1, col: address.col });
      if (move === "right") select({ row: address.row, col: address.col + 1 });
      if (move === "left") select({ row: address.row, col: address.col - 1 });
    });
    focusGrid();
  };

  const cancelEdit = () => {
    flushSync(() => setEditing(null));
    focusGrid();
  };

  // ---- the value bar -----------------------------------------------------------

  /**
   * Writes one value to cells from the value bar, by ids, in one edit (one
   * undo): the same coerce as the cell editor, and no move.
   */
  const writeCells = (targets: CellTarget[], raw: string) => {
    const edits = targets.flatMap(({ rowId, columnId }) => {
      const row = sheet.rows.find((r) => r.id === rowId);
      const column = columns.find((c) => c.id === columnId);
      if (!row || !column || !holdsCells(row)) return [];
      const value = TrackerService.coerce(cellColumn(row, column), raw);
      return value === (row.cells[column.id] ?? null) ? [] : [{ rowId, columnId, value }];
    });
    if (edits.length > 0) commit((s) => TrackerService.applyEdits(s, edits));
  };
  /** Adds one option to several dropdown columns, in one edit. */
  const addOptionTo = (columnIds: string[], option: string) => {
    const targets = columns.filter((c) => columnIds.includes(c.id) && !(c.options ?? []).includes(option));
    if (targets.length === 0) return;
    commit((s) => targets.reduce((next, column) => TrackerService.updateColumn(next, column.id, { options: [...(column.options ?? []), option], optionColors: { ...resolveOptionColors(column), [option]: nextChipColor(column) } }), s));
  };
  const addOptionAt = (c: number, option: string) => {
    const column = columns[c];
    if (!column) return;
    commit((s) => TrackerService.updateColumn(s, column.id, { options: [...(column.options ?? []), option], optionColors: { ...resolveOptionColors(column), [option]: nextChipColor(column) } }));
  };

  // ---- clipboard -------------------------------------------------------------

  // The rows of the last copy on this sheet, as they were then, for Insert copied rows.
  const [copiedRows, setCopiedRows] = React.useState<{ sheetId: string; rows: TrackerRow[] } | null>(null);

  const copySelection = (event?: React.ClipboardEvent) => {
    if (!range) return;
    const text = rangeToTsv({ ...sheet, rows }, range);
    setCopiedRows({ sheetId: sheet.id, rows: TrackerService.copyRows(sheet, rows.slice(range.top, range.bottom + 1).map((r) => r.id)) });
    if (event) {
      event.preventDefault();
      event.clipboardData.setData("text/plain", text);
    } else void navigator.clipboard?.writeText(text);
  };

  const pasteText = (text: string) => {
    if (!canEdit || !active || !text) return;
    const block = parseTsv(text);
    commit((s) => pasteVisible(s, visibleRowsOf(s), active, block, range));
  };

  // ---- keyboard --------------------------------------------------------------

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (editing) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) onRedo();
      else onUndo();
      return;
    }
    if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      onRedo();
      return;
    }
    if (mod && e.key.toLowerCase() === "a") {
      e.preventDefault();
      setActive({ row: 0, col: 0 });
      setAnchor({ row: rows.length - 1, col: columns.length - 1 });
      return;
    }
    if (mod && e.key.toLowerCase() === "f") {
      // Search this sheet, not the workspace.
      e.preventDefault();
      e.stopPropagation();
      searchRef.current?.focus();
      searchRef.current?.select();
      return;
    }
    if (mod && e.key.toLowerCase() === "d") {
      e.preventDefault();
      fillSelection();
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && ["b", "i", "u", "k"].includes(e.key.toLowerCase())) {
      // The sheet's own: Ctrl+K is not the app's search here.
      e.preventDefault();
      e.stopPropagation();
      if (!canEdit || !range) return;
      const key = e.key.toLowerCase();
      if (key === "k") formatting.link();
      else formatting.toggle(key === "b" ? "bold" : key === "i" ? "italic" : "underline");
      return;
    }
    if (mod && e.key.toLowerCase() === "c") {
      copySelection();
      return;
    }
    if (mod && e.key.toLowerCase() === "x") {
      e.preventDefault();
      if (canEdit) cellMenu.cut();
      else copySelection();
      return;
    }
    if (mod && e.key.toLowerCase() === "v") {
      // The paste event carries the data; when it does not fire (no focus in some browsers) fall back to the async API.
      void navigator.clipboard
        ?.readText?.()
        .then((text) => text && pasteText(text))
        .catch(() => undefined);
      return;
    }
    if (!active) {
      if (e.key.startsWith("Arrow") || e.key === "Tab") {
        e.preventDefault();
        select({ row: 0, col: 0 });
      }
      return;
    }
    const step = (dr: -1 | 0 | 1, dc: -1 | 0 | 1) => {
      e.preventDefault();
      // Ctrl+Arrow jumps to the edge of the filled block, as in Excel.
      const target = mod ? jumpTarget({ columns }, rows, active, dr, dc) : { row: active.row + dr, col: active.col + dc };
      select(target, e.shiftKey);
    };
    const page = Math.max(1, Math.floor(((containerRef.current?.clientHeight ?? 600) - HEADER_HEIGHT) / rowHeight) - 1);
    switch (e.key) {
      case "ArrowUp":
        return step(-1, 0);
      case "ArrowDown":
        return step(1, 0);
      case "ArrowLeft":
        return step(0, -1);
      case "ArrowRight":
        return step(0, 1);
      case "PageUp":
        e.preventDefault();
        return select({ row: active.row - page, col: active.col }, e.shiftKey);
      case "PageDown":
        e.preventDefault();
        return select({ row: active.row + page, col: active.col }, e.shiftKey);
      case "Home":
        e.preventDefault();
        return select({ row: mod ? 0 : active.row, col: 0 }, e.shiftKey);
      case "End":
        e.preventDefault();
        return select({ row: mod ? rows.length - 1 : active.row, col: columns.length - 1 }, e.shiftKey);
      case "Tab":
        e.preventDefault();
        return select({ row: active.row, col: active.col + (e.shiftKey ? -1 : 1) });
      case "Enter":
      case "F2":
        e.preventDefault();
        return startEdit(active);
      case "Escape":
        setAnchor(active);
        return;
      case "Delete":
      case "Backspace":
        e.preventDefault();
        if (canEdit && range) commit((s) => clearVisible(s, visibleRowsOf(s), range));
        return;
      case " ":
        if (e.shiftKey) {
          // Shift+Space selects the row, Ctrl+Space the column — Excel's habits.
          e.preventDefault();
          setActive({ row: active.row, col: 0 });
          setAnchor({ row: active.row, col: columns.length - 1 });
          return;
        }
        if (mod) {
          e.preventDefault();
          setActive({ row: 0, col: active.col });
          setAnchor({ row: rows.length - 1, col: active.col });
          return;
        }
        if (cellOf(active)?.column.type === "checkbox") {
          e.preventDefault();
          toggleCheckbox(active);
        }
        return;
    }
    // Printable character: start typing into the cell, replacing its content.
    if (e.key.length === 1 && !mod && !e.altKey) {
      e.preventDefault();
      startEdit(active, e.key);
    }
  };

  // ---- structure edits -------------------------------------------------------

  // Rows are inserted relative to the real position of the visible row, so a
  // filtered view still puts the new row where the person pointed.
  const sourceOf = (visibleIndex: number) => projection.sourceIndex[visibleIndex];
  const hiddenRowHint = () => {
    if (filtering) toast.info("Row added, but the current filter hides it. Clear the filter to see it.");
  };
  const insertAbove = (visibleIndex: number, kind: TrackerRowKind = "data") => {
    const at = sourceOf(visibleIndex) ?? sheet.rows.length;
    commit((s) => TrackerService.insertRows(s, at, 1, kind));
    if (kind === "data") hiddenRowHint();
  };
  const insertBelow = (visibleIndex: number, kind: TrackerRowKind = "data") => {
    const source = sourceOf(visibleIndex);
    const at = source === undefined ? sheet.rows.length : source + 1;
    commit((s) => TrackerService.insertRows(s, at, 1, kind));
    if (kind === "data") hiddenRowHint();
  };
  const selectedRowIds = () => (range ? rows.slice(range.top, range.bottom + 1).map((r) => r.id) : []);
  const fillSelection = () => {
    if (!canEdit || !range) return;
    commit((s) => fillDown(s, visibleRowsOf(s), range));
  };
  // Toolbar actions work on the selection, or on the end of the sheet when nothing is selected.
  const toolbar = {
    insertRow: () => (range ? insertBelow(range.bottom) : insertAbove(rows.length)),
    insertColumn: () => commit((s) => TrackerService.insertColumn(s, active ? active.col + 1 : s.columns.length)),
    deleteRows: () => range && commit((s) => TrackerService.deleteRows(s, selectedRowIds())),
    clear: () => range && commit((s) => clearVisible(s, visibleRowsOf(s), range)),
    fillDown: fillSelection,
    setKind: (kind: TrackerRowKind) => range && requestKind(selectedRowIds(), kind),
    freeze: () => active && freezeAt(frozen === active.col + 1 ? 0 : active.col + 1),
    merge: () => mergeSelection(),
    unmerge: () => unmergeSelection(),
  };

  // ---- merging and row types --------------------------------------------------

  const freezeAt = (count: number) => {
    if (spansCrossFrozen(sheet, count)) return void toast.error("A merged cell crosses there. Unmerge it first.");
    commit((s) => ({ ...s, frozenColumns: count }));
  };

  type BlockIds = { top: string; bottom: string; left: string; right: string };
  const [pendingMerge, setPendingMerge] = React.useState<{ ids: BlockIds; cleared: number; assets: string | null } | null>(null);
  const [pendingKind, setPendingKind] = React.useState<{ ids: string[]; labels: Record<string, string>; filled: string[]; kind: "section" | "subsection" } | null>(null);
  const blockIdsOf = (r: CellRange): BlockIds | null => {
    const top = rows[r.top];
    const bottom = rows[r.bottom];
    const left = columns[r.left];
    const right = columns[r.right];
    return top && bottom && left && right ? { top: top.id, bottom: bottom.id, left: left.id, right: right.id } : null;
  };
  // Positions in the sheet itself, found again by id when the edit is applied (another save may have moved things).
  const blockIn = (s: TrackerSheet, ids: BlockIds) => {
    const p = { top: s.rows.findIndex((r) => r.id === ids.top), bottom: s.rows.findIndex((r) => r.id === ids.bottom), left: s.columns.findIndex((c) => c.id === ids.left), right: s.columns.findIndex((c) => c.id === ids.right) };
    return p.top < 0 || p.bottom < 0 || p.left < 0 || p.right < 0 ? null : p;
  };
  const applyMerge = (ids: BlockIds) =>
    commit((s) => {
      const p = blockIn(s, ids);
      const result = p ? mergeCells(s, p.top, p.bottom, p.left, p.right) : null;
      return result && !("refused" in result) ? result.sheet : s;
    });
  const mergeSelection = () => {
    if (!canEdit || !range) return;
    // Rows next to each other in a sorted or filtered view may not be in the sheet.
    if (isViewActive(sheetView)) return void toast.info("Clear the sort, search and filters to merge cells.");
    const ids = blockIdsOf(range);
    const p = ids ? blockIn(sheet, ids) : null;
    if (!ids || !p) return;
    const result = mergeCells(sheet, p.top, p.bottom, p.left, p.right);
    if ("refused" in result) return void toast.error(result.refused);
    const assets = assetImpact(sheet, result.sheet);
    if (result.cleared > 0 || assets) setPendingMerge({ ids, cleared: result.cleared, assets });
    else applyMerge(ids);
  };
  const unmergeSelection = () => {
    if (!canEdit || !range) return;
    const ids = blockIdsOf(range);
    if (!ids) return;
    commit((s) => {
      const p = blockIn(s, ids);
      return p ? unmergeCells(s, p.top, p.bottom, p.left, p.right) : s;
    });
  };
  const selectionMerged = !!range && hasMergeIn(viewRects, range.top, range.bottom, range.left, range.right);

  // The references of the formula being typed, as blocks of the rows shown (a reference is to the sheet's own rows, whatever the view).
  const refOutlines = React.useMemo(() => {
    if (!formulaDraft) return [];
    const shownAt = new Map(projection.sourceIndex.map((source, shown) => [source, shown]));
    const out: Array<{ top: number; bottom: number; left: number; right: number; color: string }> = [];
    for (const span of formulaRefSpans(formulaDraft, sheet.rows.length)) {
      const shown: number[] = [];
      for (let r = span.block.top; r <= Math.min(span.block.bottom, sheet.rows.length - 1); r++) {
        const at = shownAt.get(r);
        if (at !== undefined) shown.push(at);
      }
      if (!shown.length || span.block.left >= sheet.columns.length) continue;
      // A merged cell is outlined whole.
      const block = growToSpans(viewRects, { top: Math.min(...shown), bottom: Math.max(...shown), left: span.block.left, right: Math.min(span.block.right, sheet.columns.length - 1) });
      out.push({ ...block, color: span.color });
    }
    return out;
  }, [formulaDraft, projection.sourceIndex, sheet.rows.length, sheet.columns.length, viewRects]);
  const canMerge = !!range && (range.top !== range.bottom || range.left !== range.right);

  /**
   * A sheet/asset header is a band: a row with values asks first, since they
   * merge into its label and its cells are wiped. A data row with values
   * becoming a sheet header asks whether to re-format it (one label across the
   * row) or leave its cells as they are. Other changes go straight in.
   */
  const requestKind = (ids: string[], kind: TrackerRowKind) => {
    if (!canEdit || ids.length === 0) return;
    if (kind === "data") return commit((s) => TrackerService.setRowKind(s, ids, kind));
    const labels: Record<string, string> = {};
    const filled: string[] = [];
    for (const id of ids) {
      const row = shared.rows.find((r) => r.id === id);
      // A band becoming a sheet header has only its label: nothing to ask.
      if (!row || row.kind === kind || row.kind === "section") continue;
      const label = headerLabelOf(row, sheet.columns, (c, v) => formatCell(cellColumn(row, c), v));
      labels[id] = label;
      if (label) filled.push(id);
    }
    if (filled.length === 0) return commit((s) => TrackerService.setRowKind(s, ids, kind, labels));
    setPendingKind({ ids, labels, filled, kind });
  };

  // Keep the active cell in view when the keyboard moves it under the sticky
  // header, the frozen columns or the summary footer.
  React.useEffect(() => {
    const container = containerRef.current;
    if (!container || !active) return;
    const cell = container.querySelector<HTMLElement>('[data-active="true"]');
    if (!cell) return;
    const box = container.getBoundingClientRect();
    const rect = cell.getBoundingClientRect();
    const frozenWidth = GUTTER + columns.slice(0, frozen).reduce((sum, c) => sum + c.width, 0);
    const footer = 30;
    if (rect.top < box.top + HEADER_HEIGHT) container.scrollTop -= box.top + HEADER_HEIGHT - rect.top;
    else if (rect.bottom > box.bottom - footer) container.scrollTop += rect.bottom - (box.bottom - footer);
    if (active.col >= frozen) {
      if (rect.left < box.left + frozenWidth) container.scrollLeft -= box.left + frozenWidth - rect.left;
      else if (rect.right > box.right) container.scrollLeft += rect.right - box.right;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the active cell moves; widths are read live
  }, [active]);

  /** Double-clicking a column's edge: as wide as its longest value, as in Excel. */
  const autoFit = (column: TrackerColumn) => {
    const width = fitWidth(column, sheet.rows);
    if (width !== column.width) commit((s) => TrackerService.updateColumn(s, column.id, { width }));
  };

  const resizeColumn = (column: TrackerColumn, event: React.PointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startWidth = column.width;
    const onMove = (e: PointerEvent) => setWidthOverrides((prev) => ({ ...prev, [column.id]: Math.round(Math.max(MIN_COLUMN_WIDTH, startWidth + (e.clientX - startX))) }));
    const onUp = (e: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const width = Math.max(MIN_COLUMN_WIDTH, Math.round(startWidth + (e.clientX - startX)));
      setWidthOverrides((prev) => {
        const next = { ...prev };
        delete next[column.id];
        return next;
      });
      if (width !== column.width) commit((s) => TrackerService.updateColumn(s, column.id, { width }));
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // The touch alternative to editing in the grid: the selected data row as a
  // stack of labelled fields. Only offered below md, and only for a data row —
  // a section or total row has nothing to fill in.
  /** The selection as the value bar reads it: its data cells, or the one band row picked. */
  const barCells: BarCell[] = [];
  if (range)
    for (let r = range.top; r <= range.bottom; r++) {
      const row = rows[r];
      if (!row || !holdsCells(row)) continue;
      for (let c = range.left; c <= range.right; c++) {
        const column = columns[c];
        // A merged cell is its top-left cell; the cells it covers are not edited.
        const rect = rectAt(viewSpans, r, c);
        if (rect && (rect.top !== r || rect.left !== c)) continue;
        if (column) barCells.push({ row, column: cellColumn(row, column), formula: formulasByRow.get(row.id)?.[column.id] });
      }
    }
  const barBand = active && barCells.length === 0 && rows[active.row]?.kind === "section" ? (rows[active.row] ?? null) : null;
  const cellName = (address: CellAddress) => `${columnLetter(address.col)}${(sourceOf(address.row) ?? address.row) + 1}`;

  // One merged cell is named by its top-left cell, as in Excel.
  const oneMerge = !!range && viewRects.some((m) => m.top === range.top && m.bottom === range.bottom && m.left === range.left && m.right === range.right);
  const barAddress = !range ? null : (range.top === range.bottom && range.left === range.right) || oneMerge ? cellName({ row: range.top, col: range.left }) : `${cellName({ row: range.top, col: range.left })}:${cellName({ row: range.bottom, col: range.right })}`;
  // The types of the picked rows, each once, for the Row type button.
  const pickedKinds: TrackerRowKind[] = range ? [...new Set(rows.slice(range.top, range.bottom + 1).map((r) => r.kind))] : [];
  // What a right-click on a cell can do, beside the row's own entries.
  const activeCell = active ? cellOf(active) : null;
  const activeValue = activeCell && holdsCells(activeCell.row) ? activeCell.row.cells[activeCell.column.id] : undefined;
  const cellMenu = {
    canEdit,
    cellName: active ? cellName(active) : null,
    many: !!range && (range.top !== range.bottom || range.left !== range.right),
    cut: () => {
      if (!range) return;
      copySelection();
      commit((s) => clearVisible(s, visibleRowsOf(s), range));
    },
    paste: () => {
      if (!navigator.clipboard?.readText) {
        toast.info("Use Ctrl+V to paste here");
        return;
      }
      navigator.clipboard
        .readText()
        .then((text) => pasteText(text))
        .catch(() => toast.info("Use Ctrl+V to paste here"));
    },
    edit: canEdit && activeCell && holdsCells(activeCell.row) && cellColumn(activeCell.row, activeCell.column).type !== "checkbox" ? () => active && startEdit(active) : null,
    merge: canEdit && canMerge ? mergeSelection : null,
    unmerge: canEdit && selectionMerged ? unmergeSelection : null,
    format: (key: "bold" | "italic" | "underline") => formatting.toggle(key),
    link: formatting.link,
    openHref: safeLink(activeCell?.row.formats?.[activeCell.column.id]) ?? (activeCell?.column.type === "url" && typeof activeValue === "string" && activeValue.trim() ? normalizeLinkHref(activeValue) : null),
    sort: (direction: "asc" | "desc") => activeCell && setSheetView((v) => ({ ...v, sort: { columnId: activeCell.column.id, direction } })),
    filterByValue: activeCell && activeCell.row.kind === "data" ? () => setSheetView((v) => ({ ...v, filters: { ...v.filters, [activeCell.column.id]: [displayValue(activeCell.column, activeValue)] } })) : null,
    insertColumn: (side: "left" | "right") => active && commit((s) => TrackerService.insertColumn(s, side === "left" ? active.col : active.col + 1)),
  };
  const activeDataRow = active ? (rows[active.row]?.kind === "data" ? rows[active.row]! : null) : null;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <GridToolbar
        canEdit={canEdit}
        rowKinds={pickedKinds}
        hasSelection={!!range}
        activeCol={active?.col ?? null}
        frozen={frozen}
        view={view}
        onView={setView}
        onUndo={onUndo}
        onRedo={onRedo}
        actions={toolbar}
        merging={{ can: canMerge, merged: selectionMerged }}
        format={activeFormat}
        formatting={formatting}
        onEditRow={canEdit && activeDataRow ? () => setRowEditorOpen(true) : null}
      />
      <CellValueBar
        address={barAddress}
        cells={barCells}
        band={barBand}
        canEdit={canEdit}
        users={users}
        onWrite={writeCells}
        onLabel={(rowId, label) => {
          const row = sheet.rows.find((r) => r.id === rowId);
          if (row && row.kind !== "data" && label !== (row.label ?? "")) commit((s) => TrackerService.setRowLabel(s, rowId, label));
        }}
        onAddOption={addOptionTo}
        onDone={focusGrid}
        trailing={<SheetViewBar inline sheet={sheet} view={sheetView} hidden={projection.hiddenDataRows} visibleDataRows={dataRowCount(rows)} onChange={setSheetView} searchRef={searchRef} />}
      />
      <MobileRowEditor sheet={sheet} row={activeDataRow} open={rowEditorOpen} onOpenChange={setRowEditorOpen} commit={commit} users={users} />
      <div
        ref={containerRef}
        tabIndex={0}
        role="grid"
        aria-label={`${sheet.name} sheet`}
        aria-rowcount={rows.length + 2}
        aria-colcount={columns.length + 1}
        data-testid="tracker-grid"
        className="scrollbar-thin relative flex-1 overflow-auto outline-none"
        onKeyDown={onKeyDown}
        onMouseLeave={() => setHoverCol(null)}
        onCopy={(e) => copySelection(e)}
        onPaste={(e) => {
          if (editing) return;
          const text = e.clipboardData.getData("text/plain");
          if (text) {
            e.preventDefault();
            pasteText(text);
          }
        }}
      >
        <table className="border-separate border-spacing-0 text-[13px]" style={{ width: totalWidth, tableLayout: "fixed" }}>
          <colgroup>
            <col style={{ width: GUTTER }} />
            {columns.map((c) => (
              <col key={c.id} style={{ width: c.width }} />
            ))}
            <col style={{ width: 40 }} />
          </colgroup>
          <thead>
            <tr style={{ height: HEADER_HEIGHT }}>
              <th className="sticky top-0 left-0 z-30 border-r border-b border-white/15" style={{ backgroundColor: `#${TEMPLATE_STYLE.headerFill}` }} aria-label="Row numbers" />
              {columns.map((column, index) => (
                <ColumnHeader
                  key={column.id}
                  column={column}
                  index={index}
                  count={columns.length}
                  frozen={index < frozen}
                  isFrozenEdge={index === frozen - 1}
                  left={offsets[index]}
                  canEdit={canEdit}
                  selected={(!!range && range.left <= index && index <= range.right) || hoverCol === index}
                  movable={canEdit && !!columnBlock(index)}
                  sort={sheetView.sort?.columnId === column.id ? sheetView.sort.direction : null}
                  filtered={column.id in sheetView.filters}
                  onSort={(direction) => setSheetView((v) => ({ ...v, sort: direction ? { columnId: column.id, direction } : null }))}
                  onFilter={() => setFilterColumnId(column.id)}
                  onHeaderMouseDown={(e) => onColumnMouseDown(index, e)}
                  onResize={(e) => resizeColumn(column, e)}
                  onAutoFit={() => autoFit(column)}
                  role={roles.get(column.id) ?? null}
                  onAssetRole={onAssetRole ? (role) => onAssetRole(column, role) : undefined}
                  roleHolders={roleHolders}
                  onChange={(patch) => commit((s) => TrackerService.updateColumn(s, column.id, patch))}
                  onInsert={(side) => commit((s) => TrackerService.insertColumn(s, side === "left" ? index : index + 1))}
                  onMove={(delta) => commit((s) => TrackerService.moveColumn(s, column.id, index + delta))}
                  onDelete={() => commit((s) => TrackerService.deleteColumn(s, column.id))}
                  onFreeze={() => freezeAt(frozen === index + 1 ? 0 : index + 1)}
                />
              ))}
              <th className="sticky top-0 z-20 border-b border-white/15" style={{ backgroundColor: `#${TEMPLATE_STYLE.headerFill}` }}>
                {canEdit && (
                  <button
                    type="button"
                    aria-label="Add column"
                    onClick={() => commit((s) => TrackerService.insertColumn(s, s.columns.length))}
                    className="flex size-7 items-center justify-center rounded text-white/70 hover:bg-white/10 hover:text-white"
                    data-testid="add-column"
                  >
                    <Plus className="size-4" />
                  </button>
                )}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <GridRow
                key={row.id}
                row={row}
                index={r}
                columns={columns}
                layout={rowLayouts[r] ?? null}
                frozen={frozen}
                offsets={offsets}
                range={range}
                fillPreview={fillPreview}
                formulas={formulasByRow.get(row.id)}
                formulaInput={formulaInput}
                onFormulaDraft={setFormulaDraft}
                active={active}
                editing={editing?.row === r ? editing : null}
                canEdit={canEdit}
                onMouseDownCell={(c, e) => onCellMouseDown(r, c, e)}
                onMouseEnterCell={setHoverCol}
                view={view}
                rowHeight={rowHeight}
                users={users}
                fallbacks={fallbacks}
                striped={view.stripes && r % 2 === 1}
                onDoubleClickCell={(c) => startEdit({ row: r, col: c })}
                onGutterMouseDown={(e) => onRowMouseDown(r, e)}
                movable={canEdit && !!rowBlock(r)}
                sourceIndex={sourceOf(r) ?? r}
                onCommitEdit={(c, raw, move) => commitEdit({ row: r, col: c }, raw, move)}
                onCancelEdit={cancelEdit}
                onLabelChange={(label) => commit((s) => TrackerService.setRowLabel(s, row.id, label))}
                onToggleCheckbox={(c) => toggleCheckbox({ row: r, col: c })}
                onAddOption={addOptionAt}
                rowMenu={
                  {
                        ...cellMenu,
                        insertAbove: () => insertAbove(r),
                        insertBelow: () => insertBelow(r),
                        insertSection: (kind) => insertAbove(r, kind),
                        duplicate: () => commit((s) => TrackerService.duplicateRows(s, selectedRowIds().length ? selectedRowIds() : [row.id])),
                        insertCopied:
                          copiedRows && copiedRows.sheetId === sheet.id && copiedRows.rows.length
                            ? () => {
                                const at = sourceOf(r) ?? sheet.rows.length;
                                commit((s) => TrackerService.insertCopiedRows(s, at, copiedRows.rows));
                                hiddenRowHint();
                              }
                            : null,
                        copiedCount: copiedRows?.rows.length ?? 0,
                        setKind: (kind) => requestKind(selectedRowIds().length ? selectedRowIds() : [row.id], kind),
                        remove: () => commit((s) => TrackerService.deleteRows(s, selectedRowIds().length ? selectedRowIds() : [row.id])),
                        clear: () => range && commit((s) => clearVisible(s, visibleRowsOf(s), range)),
                        fillDown: fillSelection,
                        copy: () => copySelection(),
                        selectedCount: selectedRowIds().length || 1,
                      }
                }
              />
            ))}
          </tbody>
          <tfoot>
            <tr style={{ height: 30 }} data-testid="summary-row">
              <td className="sticky bottom-0 left-0 z-30 border-t border-r bg-surface text-center text-2xs text-muted-foreground" aria-label="Summary">
                <Sigma className="mx-auto size-3" aria-hidden />
              </td>
              {columns.map((column, c) => (
                <SummaryCell
                  key={column.id}
                  column={column}
                  rows={rows}
                  canEdit={canEdit}
                  frozen={c < frozen}
                  isFrozenEdge={c === frozen - 1}
                  left={offsets[c]}
                  onChangeSummary={(kind) => commit((s) => TrackerService.updateColumn(s, column.id, { summary: kind }))}
                />
              ))}
              <td className="sticky bottom-0 border-t bg-surface" />
            </tr>
          </tfoot>
        </table>
        {dropLine && <div aria-hidden className="pointer-events-none absolute z-40 rounded-full bg-ring" style={dropLine} data-testid="grid-drop-line" />}
        {editing && formulaDraft && <RefOutlines container={containerRef} blocks={refOutlines} />}
        {canEdit && (
          <div className="sticky left-0 px-3 py-2">
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => commit((s) => TrackerService.insertRows(s, s.rows.length, 5))} data-testid="add-rows">
              <Plus /> Add 5 rows
            </Button>
          </div>
        )}
      </div>
      <div className="flex h-7 items-center gap-3 border-t px-3 text-2xs text-muted-foreground">
        <span data-testid="row-count">
          {filtering ? `${dataRowCount(rows)} of ${dataRowCount(sheet.rows)} rows` : `${dataRowCount(sheet.rows)} rows`} · {columns.length} columns
        </span>
        {active && (
          <span className="tabular">
            {columnLetter(active.col)}
            {(sourceOf(active.row) ?? active.row) + 1}
            {range && (range.top !== range.bottom || range.left !== range.right) ? ` · ${range.bottom - range.top + 1}×${range.right - range.left + 1} selected` : ""}
          </span>
        )}
        {range && (range.top !== range.bottom || range.left !== range.right) && <SelectionStats sheet={sheet} rows={rows.slice(range.top, range.bottom + 1)} left={range.left} right={range.right} />}
        {canEdit && <span className="ml-auto hidden lg:inline">Type to edit · Drag the corner to fill · Drag picked headers to move · Right-click for more</span>}
      </div>
      <ConfirmDialog
        open={!!pendingMerge}
        onOpenChange={(open) => !open && setPendingMerge(null)}
        title="Merge cells?"
        description={
          pendingMerge
            ? [pendingMerge.cleared > 0 ? `Only the top-left value is kept. ${pendingMerge.cleared} other value${pendingMerge.cleared === 1 ? " is" : "s are"} cleared.` : "", pendingMerge.assets ?? ""].filter(Boolean).join(" ")
            : undefined
        }
        confirmLabel="Merge"
        destructive
        onConfirm={() => {
          if (pendingMerge) applyMerge(pendingMerge.ids);
          setPendingMerge(null);
          focusGrid();
        }}
      />
      <ConfirmDialog
        open={!!pendingKind}
        onOpenChange={(open) => !open && setPendingKind(null)}
        title={
          pendingKind?.kind === "subsection"
            ? pendingKind.ids.length > 1
              ? `Turn ${pendingKind.ids.length} rows into sheet headers?`
              : "Turn this row into a sheet header?"
            : pendingKind && pendingKind.ids.length > 1
              ? `Turn ${pendingKind.ids.length} rows into sheet/asset headers?`
              : "Turn this row into a sheet/asset header?"
        }
        description={
          !pendingKind
            ? undefined
            : pendingKind.kind === "subsection"
              ? pendingKind.ids.length === 1
                ? `Re-format joins its values into one label, “${pendingKind.labels[pendingKind.filled[0]!]}”, across the row. Leave as is keeps its cells.`
                : "Re-format joins each row's values into one label across the row. Leave as is keeps their cells."
              : pendingKind.ids.length === 1
                ? `Its values merge into one label, “${pendingKind.labels[pendingKind.filled[0]!]}”, and its cells are wiped.`
                : `${pendingKind.filled.length} of them have values. Each row's values merge into one label and its cells are wiped.`
        }
        confirmLabel={pendingKind?.kind === "subsection" ? "Re-format" : "Merge and wipe"}
        destructive={pendingKind?.kind !== "subsection"}
        secondaryLabel={pendingKind?.kind === "subsection" ? "Leave as is" : undefined}
        onSecondary={() => {
          if (pendingKind) commit((s) => TrackerService.setRowKind(s, pendingKind.ids, "subsection", pendingKind.labels));
          setPendingKind(null);
          focusGrid();
        }}
        onConfirm={() => {
          if (pendingKind) {
            const { ids, labels, kind } = pendingKind;
            commit((s) => TrackerService.setRowKind(s, ids, kind, labels, { reformat: kind === "subsection" }));
          }
          setPendingKind(null);
          focusGrid();
        }}
      />
      <LinkDialog
        value={linkDraft}
        onClose={() => {
          setLinkDraft(null);
          focusGrid();
        }}
        onApply={(link) => applyFormat({ link: link ?? undefined })}
      />
      {filterColumnId && sheet.columns.some((c) => c.id === filterColumnId) && (
        <FilterValuesDialog
          sheet={sheet}
          column={sheet.columns.find((c) => c.id === filterColumnId)!}
          selected={sheetView.filters[filterColumnId] ?? []}
          open
          onOpenChange={(open) => !open && setFilterColumnId(null)}
          onApply={(values) =>
            setSheetView((v) => {
              const filters = { ...v.filters };
              if (values) filters[filterColumnId] = values;
              else delete filters[filterColumnId];
              return { ...v, filters };
            })
          }
        />
      )}
    </div>
  );
}

type EditMove = "down" | "up" | "right" | "left" | "none";

/**
 * What each kind of row is called, and what it does to a task's assets when
 * the sheet holds them: a data row is an asset, a sheet/asset header names the
 * group of the rows under it, a sheet header is a row of headings in the sheet only.
 */
/**
 * What an edit does to the task a linked sheet holds the assets of, in a
 * sentence ("The task gets 1 more asset."), or null when its assets read the
 * same. A merge running down rows shares its value with them, so merging can
 * add assets (a name now in a row that had none) or change several at once.
 */
function assetImpact(before: TrackerSheet, after: TrackerSheet): string | null {
  if (!before.itemId || !before.assetMapping) return null;
  const was = sheetAssetLines(before, before.assetMapping);
  const now = sheetAssetLines(after, before.assetMapping);
  const key = (l: (typeof was)[number]) => JSON.stringify({ ...l, position: 0 });
  const old = new Map(was.map((l) => [l.rowId, key(l)]));
  const gone = was.filter((l) => !now.some((n) => n.rowId === l.rowId)).length;
  const added = now.filter((l) => !old.has(l.rowId)).length;
  const changed = now.filter((l) => old.has(l.rowId) && old.get(l.rowId) !== key(l)).length;
  const parts: string[] = [];
  if (added) parts.push(`gets ${added} more asset${added === 1 ? "" : "s"}`);
  if (gone) parts.push(`loses ${gone} asset${gone === 1 ? "" : "s"}`);
  if (changed) parts.push(`has ${changed} asset${changed === 1 ? "" : "s"} changed`);
  return parts.length ? `The task ${parts.join(", ")}.` : null;
}

export const ROW_KIND_LABELS: Record<TrackerRowKind, string> = { data: "Data row", section: "Sheet/asset header", subsection: "Sheet header" };
export const ROW_KIND_HINTS: Record<TrackerRowKind, string> = { data: "An asset in the Assets tab", section: "Names a group in the Assets tab", subsection: "Shows in the sheet only" };

/** A row type in a menu: its name, and under it what it does in the Assets tab. */
function RowKindText({ kind, label }: { kind: TrackerRowKind; label?: string }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span>{label ?? ROW_KIND_LABELS[kind]}</span>
      <span className="text-2xs text-muted-foreground" data-testid="row-kind-hint">
        {ROW_KIND_HINTS[kind]}
      </span>
    </span>
  );
}
const ROW_KINDS: TrackerRowKind[] = ["data", "section", "subsection"];
/** The Row type button's word for the picked rows. */
const rowKindsLabel = (kinds: readonly TrackerRowKind[]) => (kinds.length === 1 ? ROW_KIND_LABELS[kinds[0]!] : kinds.length > 1 ? "Mixed rows" : "Row type");

/** Excel's status-bar habit: count, sum and average of what is selected. */
function SelectionStats({ sheet, rows, left, right }: { sheet: TrackerSheet; rows: TrackerRow[]; left: number; right: number }) {
  const stats = selectionStats(sheet, rows, left, right);
  if (stats.count === 0) return null;
  return (
    <span className="tabular" data-testid="selection-stats">
      Count {stats.count}
      {stats.sum !== null && ` · Sum ${formatNumber(stats.sum, "plain")} · Avg ${formatNumber(stats.average ?? 0, "plain")}`}
    </span>
  );
}

// ---- header -------------------------------------------------------------------

interface ColumnHeaderProps {
  column: TrackerColumn;
  index: number;
  count: number;
  frozen: boolean;
  isFrozenEdge: boolean;
  left: number | undefined;
  canEdit: boolean;
  selected: boolean;
  /** Part of a picked block of whole columns, so a drag from here moves them. */
  movable: boolean;
  sort: "asc" | "desc" | null;
  filtered: boolean;
  onSort: (direction: "asc" | "desc" | null) => void;
  onFilter: () => void;
  onHeaderMouseDown: (e: React.MouseEvent) => void;
  onResize: (e: React.PointerEvent) => void;
  onAutoFit: () => void;
  /** The part the column plays in the sheet's assets, when it plays one. */
  role: AssetRole | null;
  onAssetRole?: (role: AssetRole | null) => void;
  /** The letter of the column holding each one-column part. */
  roleHolders?: ReadonlyMap<AssetRole, string>;
  onChange: (patch: Partial<Omit<TrackerColumn, "id">>) => void;
  onInsert: (side: "left" | "right") => void;
  onMove: (delta: number) => void;
  onDelete: () => void;
  onFreeze: () => void;
}

function ColumnHeader({ column, index, count, frozen, isFrozenEdge, left, canEdit, selected, movable, sort, filtered, onSort, onFilter, onHeaderMouseDown, onResize, onAutoFit, role, onAssetRole, roleHolders, onChange, onInsert, onMove, onDelete, onFreeze }: ColumnHeaderProps) {
  const [renaming, setRenaming] = React.useState(false);
  const [optionsOpen, setOptionsOpen] = React.useState(false);
  const [draft, setDraft] = React.useState(column.name);
  const renameRef = React.useRef<HTMLInputElement>(null);
  const settling = useEditFocus(renaming, renameRef);
  const startRename = () => {
    if (!canEdit) return;
    setDraft(column.name);
    setRenaming(true);
  };
  const finishRename = () => {
    if (draft.trim() && draft.trim() !== column.name) onChange({ name: draft.trim() });
    setRenaming(false);
  };

  // Sorting and filtering change only what is shown, so viewers get them too.
  const viewMenu = (
    <>
      <DropdownMenuLabel>
        {columnLetter(index)} · {TRACKER_COLUMN_TYPE_LABELS[column.type]}
      </DropdownMenuLabel>
      <DropdownMenuItem onSelect={() => onSort(sort === "asc" ? null : "asc")}>
        <ArrowDownAZ /> {sort === "asc" ? "Remove sort" : "Sort A → Z"}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => onSort(sort === "desc" ? null : "desc")}>
        <ArrowUpAZ /> {sort === "desc" ? "Remove sort" : "Sort Z → A"}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={onFilter}>
        <Filter /> {filtered ? "Change filter…" : "Filter by value…"}
      </DropdownMenuItem>
    </>
  );

  const menu = (
    <>
      <DropdownMenuLabel>
        {columnLetter(index)} · {TRACKER_COLUMN_TYPE_LABELS[column.type]}
      </DropdownMenuLabel>
      <DropdownMenuItem onSelect={startRename}>
        <Pencil /> Rename
      </DropdownMenuItem>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          <Type /> Column type
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          <DropdownMenuRadioGroup value={column.type} onValueChange={(type) => onChange({ type: type as TrackerColumnType, ...(type === "list" && !column.options ? { options: [] } : {}) })}>
            {TRACKER_COLUMN_TYPES.map((type) => (
              <DropdownMenuRadioItem key={type} value={type}>
                {TRACKER_COLUMN_TYPE_LABELS[type]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      {column.type === "list" && (
        <DropdownMenuItem onSelect={() => setOptionsOpen(true)}>
          <ListPlus /> Edit dropdown options
        </DropdownMenuItem>
      )}
      {column.type === "number" && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Hash /> Number format
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={column.numberFormat ?? "plain"} onValueChange={(format) => onChange({ numberFormat: format as TrackerNumberFormat })}>
              {TRACKER_NUMBER_FORMATS.map((format) => (
                <DropdownMenuRadioItem key={format} value={format}>
                  {TRACKER_NUMBER_FORMAT_LABELS[format]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          <Sigma /> Summary
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          <DropdownMenuRadioGroup value={effectiveSummary(column)} onValueChange={(kind) => onChange({ summary: kind as TrackerSummaryKind })}>
            {summaryKindsFor(column).map((kind) => (
              <DropdownMenuRadioItem key={kind} value={kind}>
                {TRACKER_SUMMARY_LABELS[kind]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      {onAssetRole && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Package /> Asset role
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={role ?? "none"} onValueChange={(next) => onAssetRole(next === "none" ? null : (next as AssetRole))}>
              <DropdownMenuRadioItem value="none">None</DropdownMenuRadioItem>
              {ASSET_ROLES.map((r) => (
                <DropdownMenuRadioItem key={r} value={r} data-testid={`asset-role-${r}`}>
                  {ASSET_ROLE_LABELS[r]}
                  {/* Held by another column: picking it here moves it. */}
                  {r !== role && roleHolders?.get(r) && <span className="ml-auto pl-3 font-mono text-2xs text-muted-foreground">{roleHolders.get(r)}</span>}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => onSort(sort === "asc" ? null : "asc")}>
        <ArrowDownAZ /> {sort === "asc" ? "Remove sort" : "Sort A → Z"}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => onSort(sort === "desc" ? null : "desc")}>
        <ArrowUpAZ /> {sort === "desc" ? "Remove sort" : "Sort Z → A"}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={onFilter}>
        <Filter /> {filtered ? "Change filter…" : "Filter by value…"}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => onInsert("left")}>
        <ArrowLeft /> Insert column left
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => onInsert("right")}>
        <ArrowRight /> Insert column right
      </DropdownMenuItem>
      <DropdownMenuItem disabled={index === 0} onSelect={() => onMove(-1)}>
        Move left
      </DropdownMenuItem>
      <DropdownMenuItem disabled={index === count - 1} onSelect={() => onMove(1)}>
        Move right
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={onFreeze}>
        <Snowflake /> {isFrozenEdge ? "Unfreeze columns" : `Freeze up to ${columnLetter(index)}`}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={onAutoFit}>
        <MoveHorizontal /> Fit width to contents
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" disabled={count <= 1} onSelect={onDelete}>
        <Trash2 /> Delete column
      </DropdownMenuItem>
    </>
  );

  return (
    <th
      scope="col"
      className={cn(
        "group/col sticky top-0 border-r border-b border-white/15 p-0 text-left text-xs font-semibold text-white",
        frozen ? "z-30" : "z-20",
        isFrozenEdge && "shadow-[2px_0_0_0_rgba(255,255,255,0.25)]",
      )}
      style={{ backgroundColor: selected ? "#1a1d78" : `#${TEMPLATE_STYLE.headerFill}`, left: frozen ? left : undefined }}
      aria-colindex={index + 2}
      data-hc={index}
    >
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div
            className={cn("flex h-full items-center gap-1 pr-6 pl-2 select-none", movable && "cursor-grab active:cursor-grabbing")}
            style={{ height: HEADER_HEIGHT }}
            onMouseDown={(e) => e.button === 0 && !renaming && onHeaderMouseDown(e)}
            onDoubleClick={(e) => {
              if (renaming) return;
              e.preventDefault();
              startRename();
            }}
          >
            {renaming ? (
              <Input
                ref={renameRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={() => {
                  // A closing menu takes focus back for a moment; that is not leaving the field.
                  if (settling()) return;
                  finishRename();
                }}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") finishRename();
                  if (e.key === "Escape") setRenaming(false);
                }}
                onMouseDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                className="h-6 border-white/40 bg-white/15 px-1 text-xs font-semibold text-white caret-white selection:bg-white/35 selection:text-white focus-visible:border-white/70 dark:bg-white/15"
                aria-label="Column name"
              />
            ) : (
              <>
                {role && (
                  <SimpleTooltip label={`${ASSET_ROLE_LABELS[role]} of each asset`}>
                    <Package className="size-3 shrink-0 text-white/70" aria-label={`Asset ${ASSET_ROLE_LABELS[role].toLowerCase()}`} data-testid="asset-role-mark" />
                  </SimpleTooltip>
                )}
                <span className="truncate" title={column.name}>
                  {column.name}
                </span>
                <HeaderViewMarks sorted={sort} filtered={filtered} />
              </>
            )}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-56" onCloseAutoFocus={(e) => e.preventDefault()}>
          {contextFromDropdown(canEdit ? menu : viewMenu)}
        </ContextMenuContent>
      </ContextMenu>
      {(
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`${column.name} column options`}
              className="absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 items-center justify-center rounded text-white/60 opacity-0 hover:bg-white/15 hover:text-white group-hover/col:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <ChevronDown className="size-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56" onCloseAutoFocus={(e) => renaming && e.preventDefault()}>
            {canEdit ? menu : viewMenu}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {canEdit && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={`Resize ${column.name}`}
          onPointerDown={onResize}
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onAutoFit();
          }}
          title="Drag to resize, double-click to fit"
          className="absolute top-0 right-0 z-10 h-full w-1.5 cursor-col-resize hover:bg-white/40"
        />
      )}
      <OptionsDialog column={column} open={optionsOpen} onOpenChange={setOptionsOpen} onSave={(options, optionColors) => onChange({ options, optionColors })} />
    </th>
  );
}

/** Same menu entries as the header dropdown, rendered as right-click items. */
function contextFromDropdown(menu: React.ReactNode): React.ReactNode {
  // Radix menus share item semantics; the simplest faithful mapping is to re-render the dropdown tree with context primitives.
  const map = (node: React.ReactNode): React.ReactNode =>
    React.Children.map(node, (child) => {
      if (!React.isValidElement(child)) return child;
      const el = child as React.ReactElement<Record<string, unknown> & { children?: React.ReactNode }>;
      const swap: Record<string, React.ElementType> = {
        [String(DropdownMenuLabel)]: ContextMenuLabel,
        [String(DropdownMenuItem)]: ContextMenuItem,
        [String(DropdownMenuSeparator)]: ContextMenuSeparator,
        [String(DropdownMenuSub)]: ContextMenuSub,
        [String(DropdownMenuSubTrigger)]: ContextMenuSubTrigger,
        [String(DropdownMenuSubContent)]: ContextMenuSubContent,
      };
      const Replacement = swap[String(el.type)];
      if (el.type === DropdownMenuRadioGroup) {
        const group = el.props as { value?: string; onValueChange?: (v: string) => void; children?: React.ReactNode };
        return React.Children.map(group.children, (item) => {
          if (!React.isValidElement(item)) return item;
          const radio = item as React.ReactElement<{ value: string; children?: React.ReactNode }>;
          return (
            <ContextMenuItem key={radio.props.value} onSelect={() => group.onValueChange?.(radio.props.value)}>
              <Check className={cn("size-3.5", radio.props.value === group.value ? "opacity-100" : "opacity-0")} /> {radio.props.children}
            </ContextMenuItem>
          );
        });
      }
      if (!Replacement) return el.type === React.Fragment ? map(el.props.children) : el;
      const { children, ...rest } = el.props;
      return <Replacement {...rest}>{map(children)}</Replacement>;
    });
  return map(menu);
}

function OptionsDialog({
  column,
  open,
  onOpenChange,
  onSave,
}: {
  column: TrackerColumn;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (options: string[], optionColors?: Record<string, string>) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <OptionsForm column={column} onSave={onSave} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog is open, so it always starts from the current options. */
function OptionsForm({ column, onSave, onClose }: { column: TrackerColumn; onSave: (options: string[], optionColors?: Record<string, string>) => void; onClose: () => void }) {
  const [rows, setRows] = React.useState<Array<{ name: string; color: string }>>(() => {
    const colors = resolveOptionColors(column);
    return (column.options ?? []).map((name) => ({ name, color: colors[name]! }));
  });
  const [draft, setDraft] = React.useState("");
  const add = () => {
    const name = draft.trim();
    if (!name || rows.some((r) => r.name.toLowerCase() === name.toLowerCase())) return;
    const color = STATUS_COLORS[name.toUpperCase()] ?? nextChipColor({ options: rows.map((r) => r.name), optionColors: Object.fromEntries(rows.map((r) => [r.name, r.color])) });
    setRows([...rows, { name, color }]);
    setDraft("");
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>Dropdown options — {column.name}</DialogTitle>
        <DialogDescription>Each option is a chip. Pick its colour, rename it, or drop it; values typed into cells that are not listed here stay as neutral chips.</DialogDescription>
      </DialogHeader>
      <ul className="max-h-72 space-y-1 overflow-y-auto pr-1" data-testid="chip-options">
        {rows.map((row, i) => (
          <li key={i} className="flex items-center gap-2">
            <ChipColorPicker value={row.color} label={row.name || "option"} onChange={(color) => setRows(rows.map((r, j) => (j === i ? { ...r, color } : r)))} />
            <Input
              value={row.name}
              onChange={(e) => setRows(rows.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))}
              aria-label={`Option ${i + 1}`}
              className="h-8"
              onMouseDown={(e) => e.stopPropagation()}
            />
            <Chip label={row.name || "…"} color={row.color} className="hidden shrink-0 sm:inline-flex" />
            <Button variant="ghost" size="icon-xs" aria-label={`Remove ${row.name}`} onClick={() => setRows(rows.filter((_, j) => j !== i))} className="text-muted-foreground hover:text-destructive">
              <Trash2 />
            </Button>
          </li>
        ))}
        {rows.length === 0 && <li className="py-2 text-center text-2xs text-muted-foreground">No options yet.</li>}
      </ul>
      <div className="flex items-center gap-2">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          placeholder="New option…"
          aria-label="New option"
          className="h-8"
          onMouseDown={(e) => e.stopPropagation()}
        />
        <Button variant="outline" size="sm" onClick={add} disabled={!draft.trim()}>
          <Plus /> Add
        </Button>
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          onClick={() => {
            const seen = new Set<string>();
            const cleaned = rows.map((r) => ({ ...r, name: r.name.trim() })).filter((r) => r.name && !seen.has(r.name.toLowerCase()) && seen.add(r.name.toLowerCase()));
            onSave(
              cleaned.map((r) => r.name),
              Object.fromEntries(cleaned.map((r) => [r.name, r.color])),
            );
            onClose();
          }}
        >
          Save options
        </Button>
      </DialogFooter>
    </>
  );
}

// ---- rows ---------------------------------------------------------------------

interface RowMenuHandlers {
  /** False for someone who can only read the sheet: copy, sort, filter and links only. */
  canEdit: boolean;
  /** The picked cell, as the sheet names it ("C12"), and whether more than one is picked. */
  cellName: string | null;
  many: boolean;
  cut: () => void;
  paste: () => void;
  /** Opens the picked cell's editor; null where it has none (a heading, a tick box). */
  edit: (() => void) | null;
  format: (key: "bold" | "italic" | "underline") => void;
  link: () => void;
  /** The picked cell's link, to open in a new tab. */
  openHref: string | null;
  sort: (direction: "asc" | "desc") => void;
  /** Shows only the rows with the picked cell's value in its column. */
  filterByValue: (() => void) | null;
  insertColumn: (side: "left" | "right") => void;
  insertAbove: () => void;
  insertBelow: () => void;
  insertSection: (kind: TrackerRowKind) => void;
  /** Merges the picked cells; null when one cell is picked. */
  merge: (() => void) | null;
  /** Takes apart the merges among the picked cells; null when there are none. */
  unmerge: (() => void) | null;
  duplicate: () => void;
  /** Puts the rows of the last copy back in above this row (Excel's Insert copied cells); null with nothing copied. */
  insertCopied: (() => void) | null;
  copiedCount: number;
  setKind: (kind: TrackerRowKind) => void;
  remove: () => void;
  clear: () => void;
  fillDown: () => void;
  copy: () => void;
  selectedCount: number;
}

interface GridRowProps {
  row: TrackerRow;
  index: number;
  columns: TrackerColumn[];
  /** Merged cells on this row, by column (see CellLayout); null when it has none. */
  layout: CellLayout[] | null;
  /** The row's formulas as typed, by column. */
  formulas: Record<string, string> | undefined;
  formulaInput: React.RefObject<FormulaInput | null>;
  onFormulaDraft: (text: string | null) => void;
  frozen: number;
  offsets: number[];
  range: CellRange | null;
  /** Where the fill handle is being pulled to. */
  fillPreview: CellRange | null;
  active: CellAddress | null;
  editing: EditingState | null;
  canEdit: boolean;
  onMouseDownCell: (col: number, e: React.MouseEvent) => void;
  onMouseEnterCell: (col: number) => void;
  onDoubleClickCell: (col: number) => void;
  onGutterMouseDown: (e: React.MouseEvent) => void;
  /** Part of a picked block of whole rows, so a drag from the number moves them. */
  movable: boolean;
  /** Position in the real sheet, shown in the gutter (visible index differs under a filter or sort). */
  sourceIndex: number;
  onCommitEdit: (col: number, raw: string, move: EditMove) => void;
  onCancelEdit: () => void;
  onLabelChange: (label: string) => void;
  onToggleCheckbox: (col: number) => void;
  /** Adds a typed value to the column's dropdown before storing it. */
  onAddOption: (col: number, option: string) => void;
  rowMenu: RowMenuHandlers | null;
  view: TrackerViewSettings;
  rowHeight: number;
  striped: boolean;
  users: User[];
  /** What empty cells of a mapped column stand for (see assetFallbacks). */
  fallbacks: Map<string, string>;
}

const GridRow = React.memo(function GridRow({
  row,
  index,
  columns,
  layout,
  formulas,
  formulaInput,
  onFormulaDraft,
  frozen,
  offsets,
  range,
  fillPreview,
  active,
  editing,
  canEdit,
  onMouseDownCell,
  onMouseEnterCell,
  onDoubleClickCell,
  onGutterMouseDown,
  movable,
  sourceIndex,
  onCommitEdit,
  onCancelEdit,
  onLabelChange,
  onToggleCheckbox,
  onAddOption,
  rowMenu,
  view,
  rowHeight,
  striped,
  users,
  fallbacks,
}: GridRowProps) {
  // Edit cell and Link… open something that takes the focus: held until the menu has let go of it.
  const menuFocus = useMenuFocusGuard();
  const rowSelected = !!range && range.top <= index && index <= range.bottom;
  const inActiveRow = view.crosshair && active?.row === index;
  const gutter = (
    <td
      className={cn(
        "sticky left-0 z-20 border-r border-b bg-surface text-center text-2xs text-muted-foreground tabular select-none transition-colors group-hover/row:bg-accent group-hover/row:text-foreground",
        (rowSelected || inActiveRow) && "bg-accent text-foreground",
        movable && "cursor-grab active:cursor-grabbing",
      )}
      style={{ width: GUTTER }}
      onMouseDown={(e) => e.button === 0 && onGutterMouseDown(e)}
      role="rowheader"
    >
      {sourceIndex + 1}
    </td>
  );

  const header = row.kind === "subsection";
  const content =
    row.kind === "section" ? (
      <tr style={{ height: rowHeight }} aria-rowindex={index + 2} className="group/row" data-testid="grid-section-row" data-r={index} data-kind={row.kind}>
        {gutter}
        <SectionCell row={row} span={columns.length + 1} canEdit={canEdit} selected={rowSelected} onChange={onLabelChange} onMouseDown={(e) => onMouseDownCell(0, e)} />
      </tr>
    ) : (
      <tr style={{ height: view.wrap ? undefined : rowHeight, minHeight: rowHeight }} aria-rowindex={index + 2} className="group/row" data-r={index} data-kind={row.kind}>
        {gutter}
        {columns.map((column, c) => {
          const cell = layout?.[c] ?? null;
          if (cell === "skip") return null;
          const lastRow = index + (cell ? cell.rows - 1 : 0);
          const lastCol = c + (cell ? cell.cols - 1 : 0);
          return (
            <GridCell
              key={column.id}
              column={header ? cellColumn(row, column) : column}
              col={c}
              rowSpan={cell?.rows ?? 1}
              colSpan={cell?.cols ?? 1}
              header={header}
              formula={formulas?.[column.id]}
              formulaInput={formulaInput}
              onFormulaDraft={onFormulaDraft}
              value={row.cells[column.id]}
              format={row.formats?.[column.id]}
              frozen={c < frozen}
              isFrozenEdge={lastCol === frozen - 1}
              left={offsets[c]}
              selected={!!range && inRange(range, index, c)}
              edges={spanEdges(range, index, c, lastRow, lastCol)}
              fillEdges={spanEdges(fillPreview, index, c, lastRow, lastCol)}
              handle={canEdit && !!range && range.bottom === lastRow && range.right === lastCol && !editing}
              active={!!active && active.row === index && active.col === c}
              crosshair={view.crosshair && !!active && (active.row === index || active.col === c)}
              gridLines={view.gridLines}
              wrap={view.wrap}
              striped={striped}
              rowHeight={rowHeight * (cell?.rows ?? 1)}
              users={users}
              fallback={header ? undefined : fallbacks.get(column.id)}
              editing={editing?.col === c ? editing : null}
              canEdit={canEdit}
              onMouseDown={(e) => onMouseDownCell(c, e)}
              onMouseEnter={() => onMouseEnterCell(c)}
              onDoubleClick={() => onDoubleClickCell(c)}
              onCommit={(raw, move) => onCommitEdit(c, raw, move)}
              onCancel={onCancelEdit}
              onToggle={() => onToggleCheckbox(c)}
              onAddOption={(option) => onAddOption(c, option)}
            />
          );
        })}
        <td className={cn(view.gridLines && "border-b")} />
      </tr>
    );

  if (!rowMenu) return content;
  const n = rowMenu.selectedCount;
  const editable = rowMenu.canEdit;
  const dataRow = row.kind === "data";
  const cellsRow = holdsCells(row);
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{content}</ContextMenuTrigger>
      <ContextMenuContent className="w-60" data-testid="cell-context-menu" onCloseAutoFocus={menuFocus.onCloseAutoFocus}>
        <ContextMenuLabel>
          {cellsRow && rowMenu.cellName ? rowMenu.cellName : `Row ${index + 1}`}
          {rowMenu.many ? " · several cells" : ""}
        </ContextMenuLabel>
        {editable && (
          <ContextMenuItem onSelect={rowMenu.cut}>
            <Scissors /> Cut
            <span className="ml-auto text-2xs text-muted-foreground">Ctrl+X</span>
          </ContextMenuItem>
        )}
        <ContextMenuItem onSelect={rowMenu.copy}>
          <Copy /> Copy
          <span className="ml-auto text-2xs text-muted-foreground">Ctrl+C</span>
        </ContextMenuItem>
        {editable && (
          <ContextMenuItem onSelect={rowMenu.paste}>
            <ClipboardPaste /> Paste
            <span className="ml-auto text-2xs text-muted-foreground">Ctrl+V</span>
          </ContextMenuItem>
        )}
        {editable && (
          <>
            <ContextMenuItem onSelect={rowMenu.clear}>
              <Eraser /> Clear contents
              <span className="ml-auto text-2xs text-muted-foreground">Delete</span>
            </ContextMenuItem>
            <ContextMenuItem onSelect={rowMenu.fillDown}>
              <ArrowDownToLine /> Fill down
              <span className="ml-auto text-2xs text-muted-foreground">Ctrl+D</span>
            </ContextMenuItem>
          </>
        )}
        {(rowMenu.edit || rowMenu.openHref || (editable && cellsRow)) && <ContextMenuSeparator />}
        {rowMenu.edit && (
          <ContextMenuItem onSelect={() => menuFocus.run(rowMenu.edit!)}>
            <Pencil /> Edit cell
            <span className="ml-auto text-2xs text-muted-foreground">Enter</span>
          </ContextMenuItem>
        )}
        {rowMenu.openHref && (
          <ContextMenuItem onSelect={() => openLink(rowMenu.openHref!)}>
            <ExternalLink /> Open link
          </ContextMenuItem>
        )}
        {editable && cellsRow && (
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <Type /> Format
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="w-44">
              <ContextMenuItem onSelect={() => rowMenu.format("bold")}>
                <Bold /> Bold
                <span className="ml-auto text-2xs text-muted-foreground">Ctrl+B</span>
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => rowMenu.format("italic")}>
                <Italic /> Italic
                <span className="ml-auto text-2xs text-muted-foreground">Ctrl+I</span>
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => rowMenu.format("underline")}>
                <Underline /> Underline
                <span className="ml-auto text-2xs text-muted-foreground">Ctrl+U</span>
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => menuFocus.run(rowMenu.link)}>
                <Link2 /> Link…
                <span className="ml-auto text-2xs text-muted-foreground">Ctrl+K</span>
              </ContextMenuItem>
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
        {editable && cellsRow && rowMenu.merge && (
          <ContextMenuItem onSelect={rowMenu.merge}>
            <TableCellsMerge /> Merge cells
          </ContextMenuItem>
        )}
        {editable && cellsRow && rowMenu.unmerge && (
          <ContextMenuItem onSelect={rowMenu.unmerge}>
            <TableCellsSplit /> Unmerge cells
          </ContextMenuItem>
        )}
        {dataRow && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={() => rowMenu.sort("asc")}>
              <ArrowDownAZ /> Sort A → Z
            </ContextMenuItem>
            <ContextMenuItem onSelect={() => rowMenu.sort("desc")}>
              <ArrowUpAZ /> Sort Z → A
            </ContextMenuItem>
            {rowMenu.filterByValue && (
              <ContextMenuItem onSelect={rowMenu.filterByValue}>
                <Filter /> Only rows with this value
              </ContextMenuItem>
            )}
          </>
        )}
        {editable && (
          <>
            <ContextMenuSeparator />
            <ContextMenuSub>
              <ContextMenuSubTrigger>
                <Plus /> Insert
              </ContextMenuSubTrigger>
              <ContextMenuSubContent className="w-52">
                <ContextMenuItem onSelect={rowMenu.insertAbove}>
                  <Plus /> Row above
                </ContextMenuItem>
                <ContextMenuItem onSelect={rowMenu.insertBelow}>
                  <Plus /> Row below
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => rowMenu.insertSection("section")}>
                  <Heading1 /> Sheet/asset header above
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => rowMenu.insertSection("subsection")}>
                  <Heading2 /> Sheet header above
                </ContextMenuItem>
                {cellsRow && (
                  <>
                    <ContextMenuSeparator />
                    <ContextMenuItem onSelect={() => rowMenu.insertColumn("left")}>
                      <Columns3 /> Column left
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => rowMenu.insertColumn("right")}>
                      <Columns3 /> Column right
                    </ContextMenuItem>
                  </>
                )}
              </ContextMenuSubContent>
            </ContextMenuSub>
            <ContextMenuItem onSelect={rowMenu.duplicate}>
              <Rows3 /> Duplicate row{n > 1 ? "s" : ""}
            </ContextMenuItem>
            {rowMenu.insertCopied && (
              <ContextMenuItem onSelect={rowMenu.insertCopied} data-testid="row-insert-copied">
                <ClipboardPaste /> Insert copied row{rowMenu.copiedCount > 1 ? "s" : ""}
              </ContextMenuItem>
            )}
            <ContextMenuSub>
              <ContextMenuSubTrigger>
                <PanelTop /> Row type
              </ContextMenuSubTrigger>
              <ContextMenuSubContent className="w-60">
                {ROW_KINDS.map((kind) => (
                  <ContextMenuItem key={kind} onSelect={() => rowMenu.setKind(kind)} className="items-start">
                    <Check className={cn("mt-0.5 size-3.5", row.kind === kind ? "opacity-100" : "opacity-0")} />
                    <RowKindText kind={kind} />
                  </ContextMenuItem>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>
            <ContextMenuSeparator />
            <ContextMenuItem variant="destructive" onSelect={rowMenu.remove}>
              <Trash2 /> Delete row{n > 1 ? "s" : ""}
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
});

function SectionCell({
  row,
  span,
  canEdit,
  selected,
  onChange,
  onMouseDown,
}: {
  row: TrackerRow;
  span: number;
  canEdit: boolean;
  selected: boolean;
  onChange: (label: string) => void;
  onMouseDown: (e: React.MouseEvent) => void;
}) {
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(row.label ?? "");
  return (
    <td
      colSpan={span}
      className={cn("sticky left-[44px] z-10 border-b px-3 font-semibold", selected && "ring-2 ring-inset ring-ring")}
      style={{ backgroundColor: `#${TEMPLATE_STYLE.sectionFill}`, color: `#${TEMPLATE_STYLE.sectionText}` }}
      onMouseDown={onMouseDown}
      onDoubleClick={() => {
        if (!canEdit) return;
        setDraft(row.label ?? "");
        setEditing(true);
      }}
    >
      {editing ? (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (draft !== (row.label ?? "")) onChange(draft);
            setEditing(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") setEditing(false);
            e.stopPropagation();
          }}
          onMouseDown={(e) => e.stopPropagation()}
          aria-label={ROW_KIND_LABELS[row.kind]}
          className="h-6 w-80 max-w-full rounded bg-white/90 px-1.5 text-[13px] text-foreground outline-none"
        />
      ) : (
        <span className="block max-w-[60vw] truncate">{row.label || (canEdit ? `Double-click to name this ${ROW_KIND_LABELS[row.kind].toLowerCase()}` : "")}</span>
      )}
    </td>
  );
}

// ---- cells --------------------------------------------------------------------

interface GridCellProps {
  column: TrackerColumn;
  /** The column's place, read back by a drag. */
  col: number;
  /** A merged cell's size, in rows and columns. */
  rowSpan: number;
  colSpan: number;
  /** A sheet header's cell: styled as a header. */
  header: boolean;
  /** The cell's formula as typed, when it holds one (`value` is what it works out to). */
  formula: string | undefined;
  formulaInput: React.RefObject<FormulaInput | null>;
  /** Tells the grid the formula being typed (null once it is not a formula, or the editor closes). */
  onFormulaDraft: (text: string | null) => void;
  value: TrackerCellValue | undefined;
  format: TrackerCellFormat | undefined;
  frozen: boolean;
  isFrozenEdge: boolean;
  left: number | undefined;
  selected: boolean;
  /** The selection's sides this cell sits on (see edgesOf). */
  edges: number;
  /** The same for the fill handle's reach. */
  fillEdges: number;
  /** The fill handle: the selection's bottom-right corner. */
  handle: boolean;
  active: boolean;
  editing: EditingState | null;
  canEdit: boolean;
  onMouseDown: (e: React.MouseEvent) => void;
  onMouseEnter: () => void;
  onDoubleClick: () => void;
  onCommit: (raw: string, move: EditMove) => void;
  onCancel: () => void;
  onToggle: () => void;
  onAddOption: (option: string) => void;
  crosshair: boolean;
  gridLines: boolean;
  wrap: boolean;
  striped: boolean;
  rowHeight: number;
  users: User[];
  /** Shown faintly while the cell is empty: the value every empty cell of this column counts as. */
  fallback?: string;
}

const GridCell = React.memo(function GridCell({
  column,
  col,
  rowSpan,
  colSpan,
  header,
  formula,
  formulaInput,
  onFormulaDraft,
  value,
  format,
  frozen,
  isFrozenEdge,
  left,
  selected,
  edges,
  fillEdges,
  handle,
  active,
  editing,
  canEdit,
  onMouseDown,
  onMouseEnter,
  onDoubleClick,
  onCommit,
  onCancel,
  onToggle,
  onAddOption,
  crosshair,
  gridLines,
  wrap,
  striped,
  rowHeight,
  users,
  fallback,
}: GridCellProps) {
  const text = column.type === "number" && typeof value === "number" && column.numberFormat && column.numberFormat !== "plain" ? formatNumber(value, column.numberFormat) : formatCell(column, value);
  const isChip = column.type === "list" && typeof value === "string" && value !== "";
  const tint: string | undefined = undefined;
  const link = safeLink(format);
  // The selection's outline and the fill handle's reach are drawn inside the
  // cells on the range's edges; the active cell stays clear, as in Excel.
  const shadows = [...edgeShadows(edges, 2, "var(--ring)"), ...edgeShadows(fillEdges, 2, "color-mix(in srgb, var(--ring) 55%, transparent)")];
  if (isFrozenEdge) shadows.push("2px 0 0 0 var(--border)");
  const shaded = selected && !active;
  return (
    <td
      role="gridcell"
      aria-label={text ? `${column.name}: ${text}` : `${column.name}: empty`}
      aria-selected={selected || undefined}
      data-active={active || undefined}
      data-c={col}
      data-testid="grid-cell"
      rowSpan={rowSpan > 1 ? rowSpan : undefined}
      colSpan={colSpan > 1 ? colSpan : undefined}
      data-merged={rowSpan > 1 || colSpan > 1 || undefined}
      className={cn(
        "p-0 align-middle transition-colors",
        gridLines ? "border-r border-b" : "border-b border-transparent",
        frozen ? "sticky z-10 bg-background" : "relative bg-background",
        // An open editor (dropdown list, long-text box) spills over neighbouring
        // cells, which paint later and would otherwise draw their borders across it.
        editing && "z-50",
        // Frozen cells stay opaque, so the cells scrolled under them never show through.
        !tint && striped && (frozen ? "bg-[color-mix(in_srgb,var(--foreground)_3%,var(--background))]" : "bg-foreground/[0.03]"),
        !tint && crosshair && (frozen ? "bg-[color-mix(in_srgb,var(--ring)_6%,var(--background))]" : "bg-ring/[0.06]"),
        !tint && !shaded && "hover:bg-accent",
      )}
      style={{
        left: frozen ? left : undefined,
        boxShadow: shadows.length ? shadows.join(", ") : undefined,
        ...(header && !shaded ? { backgroundColor: `#${TEMPLATE_STYLE.subsectionFill}`, color: `#${TEMPLATE_STYLE.subsectionText}` } : {}),
        ...(shaded ? { backgroundColor: "color-mix(in srgb, var(--ring) 13%, var(--background))" } : {}),
        ...(tint ? { backgroundColor: `#${tint}`, color: "#1c1d2b" } : {}),
      }}
      onMouseDown={onMouseDown}
      onMouseEnter={onMouseEnter}
      onDoubleClick={onDoubleClick}
    >
      {editing ? (
        <CellEditor column={column} value={value} formula={formula} formulaInput={formulaInput} onFormulaDraft={onFormulaDraft} initial={editing.initial} onCommit={onCommit} onCancel={onCancel} onAddOption={onAddOption} users={users} />
      ) : (
        <div
          className={cn(
            "flex items-center gap-1 overflow-hidden px-2",
            wrap && column.type === "longText" ? "py-1.5 leading-snug whitespace-normal" : "whitespace-nowrap",
            column.type === "number" && "justify-end tabular",
            selected && tint && "brightness-95",
            header && "font-semibold",
            format?.bold && "font-bold",
            format?.italic && "italic",
            format?.underline && "underline underline-offset-2",
          )}
          style={{ minHeight: rowHeight - 2, height: wrap && column.type === "longText" ? undefined : rowHeight - 2, fontSize: format?.size ? TRACKER_TEXT_SIZE_PX[format.size] : undefined }}
        >
          {column.type === "list" ? (
            <span className="group/chip flex min-w-0 flex-1 items-center justify-between gap-1">
              {isChip ? (
                <Chip label={value} color={chipColor(column, value)} size={rowHeight < 30 ? "sm" : "md"} title={chipColor(column, value) ? undefined : "Custom value (not in the dropdown)"} />
              ) : (
                <span />
              )}
              {canEdit && (
                <button
                  type="button"
                  aria-label="Open dropdown"
                  onClick={onDoubleClick}
                  onMouseDown={(e) => e.stopPropagation()}
                  className="flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-0 transition-opacity group-hover/chip:opacity-100 hover:bg-foreground/10 hover:text-foreground pointer-coarse:opacity-100"
                >
                  <ChevronDown className="size-3.5" />
                </button>
              )}
            </span>
          ) : column.type === "checkbox" ? (
            <button
              type="button"
              aria-label={value === true ? "Checked" : "Unchecked"}
              disabled={!canEdit}
              onClick={onToggle}
              onMouseDown={(e) => e.stopPropagation()}
              className={cn("flex size-4 items-center justify-center rounded-[4px] border", value === true ? "border-green-600 bg-green-600 text-white" : "border-input")}
            >
              {value === true && <Check className="size-3" strokeWidth={3} />}
            </button>
          ) : column.type === "person" ? (
            <PeopleCellView value={value || fallback} users={users} faded={!value && !!fallback} />
          ) : !text && fallback ? (
            <span className="truncate text-muted-foreground/60 italic" title="Every empty cell in this column counts as this">
              {formatCell(column, fallback)}
            </span>
          ) : column.type === "url" && typeof value === "string" && /^https?:\/\//i.test(value) ? (
            <>
              <ExternalLink className="size-3 shrink-0 text-blue-600 dark:text-blue-300" />
              <a
                href={value}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                className="truncate text-blue-700 hover:underline dark:text-blue-300"
              >
                {text.replace(/^https?:\/\//i, "")}
              </a>
            </>
          ) : (
            <span className={cn(wrap && column.type === "longText" ? "line-clamp-3" : "truncate", link && "text-blue-700 dark:text-blue-300")} title={link ?? undefined}>
              {text}
            </span>
          )}
          {/* A cell's link opens from here, whatever the cell holds. */}
          {link && active && (
            <button
              type="button"
              aria-label="Open link"
              title={link}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => openLink(link)}
              className="ml-auto flex size-5 shrink-0 items-center justify-center rounded text-blue-700 hover:bg-foreground/10 dark:text-blue-300"
              data-testid="cell-open-link"
            >
              <ExternalLink className="size-3.5" />
            </button>
          )}
        </div>
      )}
      {handle && <span data-fill-handle aria-hidden className="absolute -right-[4px] -bottom-[4px] z-[15] size-[8px] cursor-crosshair rounded-[1px] border border-background bg-ring after:absolute after:-inset-1.5 after:content-['']" data-testid="fill-handle" />}
    </td>
  );
});

// ---- toolbar ------------------------------------------------------------------

interface GridToolbarProps {
  canEdit: boolean;
  hasSelection: boolean;
  activeCol: number | null;
  frozen: number;
  view: TrackerViewSettings;
  onView: (patch: Partial<TrackerViewSettings>) => void;
  onUndo: () => void;
  onRedo: () => void;
  /** The types of the picked rows, each once: shown on the Row type button and ticked in its menu. */
  rowKinds: TrackerRowKind[];
  actions: {
    insertRow: () => void;
    insertColumn: () => void;
    deleteRows: () => void;
    clear: () => void;
    fillDown: () => void;
    setKind: (kind: TrackerRowKind) => void;
    freeze: () => void;
    merge: () => void;
    unmerge: () => void;
  };
  /** Whether the picked cells can be merged, and whether they hold a merge (the button then unmerges). */
  merging: { can: boolean; merged: boolean };
  /** The active cell's formatting, shown as pressed buttons. */
  format: TrackerCellFormat;
  formatting: {
    toggle: (key: "bold" | "italic" | "underline") => void;
    size: (size: TrackerTextSize) => void;
    link: () => void;
    refocus: () => void;
  };
  /** Opens the row editor; null when there is no data row selected or no phone. */
  onEditRow?: (() => void) | null;
}

/** Editing actions and view settings, Excel-ribbon style but small. */
function GridToolbar({ canEdit, hasSelection, activeCol, frozen, view, onView, onUndo, onRedo, rowKinds, actions, merging, format, formatting, onEditRow }: GridToolbarProps) {
  const frozenHere = activeCol !== null && frozen === activeCol + 1;
  const isMobile = useIsMobile();
  return (
    <div role="toolbar" aria-label="Sheet tools" className="flex flex-wrap items-center gap-1 border-b px-3 py-1.5" data-testid="grid-toolbar">
      {isMobile && (
        <Button size="sm" variant="outline" disabled={!onEditRow} onClick={() => onEditRow?.()} className="mr-1" data-testid="mobile-edit-row">
          <PencilLine /> Edit row
        </Button>
      )}
      {canEdit && (
        <>
          <ToolButton label="Undo (Ctrl+Z)" onClick={onUndo}>
            <Undo2 />
          </ToolButton>
          <ToolButton label="Redo (Ctrl+Y)" onClick={onRedo}>
            <Redo2 />
          </ToolButton>
          <Divider />
          <ToolButton label="Bold (Ctrl+B)" onClick={() => formatting.toggle("bold")} disabled={!hasSelection} pressed={!!format.bold}>
            <Bold />
          </ToolButton>
          <ToolButton label="Italic (Ctrl+I)" onClick={() => formatting.toggle("italic")} disabled={!hasSelection} pressed={!!format.italic}>
            <Italic />
          </ToolButton>
          <ToolButton label="Underline (Ctrl+U)" onClick={() => formatting.toggle("underline")} disabled={!hasSelection} pressed={!!format.underline}>
            <Underline />
          </ToolButton>
          <ToolButton label="Link (Ctrl+K)" onClick={formatting.link} disabled={!hasSelection} pressed={!!format.link}>
            <Link2 />
          </ToolButton>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" disabled={!hasSelection} title="Text size" data-testid="toolbar-text-size">
                <ALargeSmall /> {TRACKER_TEXT_SIZE_LABELS[format.size ?? "md"]} <ChevronDown className="size-3 opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="w-36"
              onCloseAutoFocus={(e) => {
                e.preventDefault();
                formatting.refocus();
              }}
            >
              <DropdownMenuRadioGroup value={format.size ?? "md"} onValueChange={(size) => formatting.size(size as TrackerTextSize)}>
                {TRACKER_TEXT_SIZES.map((size) => (
                  <DropdownMenuRadioItem key={size} value={size}>
                    <span style={{ fontSize: TRACKER_TEXT_SIZE_PX[size] }}>{TRACKER_TEXT_SIZE_LABELS[size]}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <Divider />
          <Button variant="ghost" size="sm" onClick={actions.insertRow} data-testid="toolbar-insert-row">
            <Rows3 /> Insert row
          </Button>
          <Button variant="ghost" size="sm" onClick={actions.insertColumn} data-testid="toolbar-insert-column">
            <Columns3 /> Insert column
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              {/* Says what the picked rows are: one type, or Mixed rows. */}
              <Button variant="ghost" size="sm" disabled={!hasSelection} aria-label={`Row type: ${rowKindsLabel(rowKinds)}`} data-testid="row-type-button">
                <PanelTop /> {rowKinds.length ? rowKindsLabel(rowKinds) : "Row type"} <ChevronDown className="size-3 opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="w-60"
              data-testid="row-type-menu"
              onCloseAutoFocus={(e) => {
                // Back to the grid, so the next key typed lands on the cells (not lost on the closing menu's button).
                e.preventDefault();
                formatting.refocus();
              }}
            >
              {ROW_KINDS.map((kind) => (
                <DropdownMenuItem key={kind} onSelect={() => actions.setKind(kind)} className="items-start" data-testid={`row-type-${kind}`} data-current={rowKinds.includes(kind) || undefined}>
                  <Check className={cn("mt-0.5 size-3.5", rowKinds.includes(kind) ? "opacity-100" : "opacity-0")} />
                  <RowKindText kind={kind} />
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <ToolButton label={frozenHere ? "Unfreeze columns" : "Freeze columns up to the active one"} onClick={actions.freeze} disabled={activeCol === null} pressed={frozenHere}>
            <Snowflake />
          </ToolButton>
          <ToolButton label={merging.merged ? "Unmerge cells" : "Merge cells"} onClick={merging.merged ? actions.unmerge : actions.merge} disabled={!merging.merged && !merging.can} pressed={merging.merged}>
            {merging.merged ? <TableCellsSplit /> : <TableCellsMerge />}
          </ToolButton>
          <Divider />
          <ToolButton label="Fill down (Ctrl+D)" onClick={actions.fillDown} disabled={!hasSelection}>
            <ArrowDownToLine />
          </ToolButton>
          <ToolButton label="Clear contents (Delete)" onClick={actions.clear} disabled={!hasSelection}>
            <Eraser />
          </ToolButton>
          <ToolButton label="Delete selected rows" onClick={actions.deleteRows} disabled={!hasSelection} destructive>
            <Trash2 />
          </ToolButton>
        </>
      )}
      <div className="ml-auto flex items-center gap-1">
        <ToolButton label={view.wrap ? "Unwrap long text" : "Wrap long text"} onClick={() => onView({ wrap: !view.wrap })} pressed={view.wrap}>
          <WrapText />
        </ToolButton>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" data-testid="toolbar-view">
              <SlidersHorizontal /> View <ChevronDown className="size-3 opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>Show</DropdownMenuLabel>
            <DropdownMenuCheckboxItem checked={view.gridLines} onCheckedChange={(v) => onView({ gridLines: v === true })}>
              Gridlines
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem checked={view.stripes} onCheckedChange={(v) => onView({ stripes: v === true })}>
              Zebra stripes
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem checked={view.crosshair} onCheckedChange={(v) => onView({ crosshair: v === true })}>
              Highlight active row &amp; column
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem checked={view.wrap} onCheckedChange={(v) => onView({ wrap: v === true })}>
              Wrap long text
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Row height</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={view.density} onValueChange={(density) => onView({ density: density as TrackerViewSettings["density"] })}>
              <DropdownMenuRadioItem value="compact">Compact</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="default">Default</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="comfortable">Comfortable</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

function ToolButton({
  label,
  onClick,
  disabled,
  pressed,
  destructive,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  destructive?: boolean;
  children: React.ReactNode;
}) {
  return (
    <SimpleTooltip label={label}>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
        className={cn(pressed && "bg-accent text-foreground", destructive && "hover:text-destructive")}
      >
        {children}
      </Button>
    </SimpleTooltip>
  );
}

function Divider() {
  return <span aria-hidden className="mx-1 h-5 w-px bg-border" />;
}

/** A link on the selected cells: the text stays, the link opens from the cell. */
function LinkDialog({ value, onClose, onApply }: { value: string | null; onClose: () => void; onApply: (link: string | null) => void }) {
  return (
    <Dialog open={value !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="sm">{value !== null && <LinkForm initial={value} onClose={onClose} onApply={onApply} />}</DialogContent>
    </Dialog>
  );
}

function LinkForm({ initial, onClose, onApply }: { initial: string; onClose: () => void; onApply: (link: string | null) => void }) {
  const [draft, setDraft] = React.useState(initial);
  const [invalid, setInvalid] = React.useState(false);
  const apply = () => {
    const href = normalizeLinkHref(draft);
    if (!href) return setInvalid(true);
    onApply(href);
    onClose();
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>Link</DialogTitle>
        <DialogDescription>Opens from the cell.</DialogDescription>
      </DialogHeader>
      <Input
        autoFocus
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setInvalid(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            apply();
          }
        }}
        placeholder="https://…"
        aria-label="Link address"
        aria-invalid={invalid || undefined}
        data-testid="cell-link-input"
      />
      {invalid && <p className="text-xs text-destructive">Not a web address.</p>}
      <DialogFooter>
        {initial && (
          <Button
            variant="ghost"
            className="mr-auto"
            onClick={() => {
              onApply(null);
              onClose();
            }}
          >
            Remove link
          </Button>
        )}
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={apply} disabled={!draft.trim()}>
          Apply
        </Button>
      </DialogFooter>
    </>
  );
}

/**
 * The cell editor's side of composing a formula: whether a click on a cell
 * now means "put its reference here" (the text so far ends where one can go),
 * and putting it there (`replace`: in place of the one just put, as dragging
 * over more cells, or clicking another, does).
 */
export interface FormulaInput {
  picking: () => boolean;
  insert: (ref: string, replace: boolean) => void;
}

function CellEditor({
  column,
  value,
  formula,
  formulaInput,
  onFormulaDraft,
  initial,
  onCommit,
  onCancel,
  onAddOption,
  users,
}: {
  column: TrackerColumn;
  value: TrackerCellValue | undefined;
  formula?: string;
  formulaInput?: React.RefObject<FormulaInput | null>;
  onFormulaDraft?: (text: string | null) => void;
  initial?: string;
  onCommit: (raw: string, move: EditMove) => void;
  onCancel: () => void;
  onAddOption: (option: string) => void;
  users: User[];
}) {
  const current = initial ?? formula ?? (column.type === "date" && typeof value === "string" ? value : formatCell(column, value));
  const [draft, setDraft] = React.useState(current);
  // A formula is typed as text in any column: decided once, so deleting the "=" does not swap the field out from under the caret.
  const [asFormula] = React.useState(() => current.trimStart().startsWith("="));
  const committed = React.useRef(false);
  const finish = (move: EditMove, raw = draft) => {
    if (committed.current) return;
    committed.current = true;
    onCommit(raw, move);
  };
  const keys = (e: React.KeyboardEvent, multiline = false) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      committed.current = true;
      onCancel();
    } else if (e.key === "Tab") {
      e.preventDefault();
      finish(e.shiftKey ? "left" : "right");
    } else if (e.key === "Enter" && !(multiline && e.shiftKey)) {
      e.preventDefault();
      finish(e.shiftKey ? "up" : "down");
    }
  };
  const base = "absolute inset-0 z-30 w-full border-2 border-ring bg-background px-2 text-[13px] text-foreground outline-none";

  if (asFormula || column.type === "text" || column.type === "number" || column.type === "url") {
    return <FormulaAwareInput column={column} draft={draft} setDraft={setDraft} initial={initial} formulaInput={formulaInput} onFormulaDraft={onFormulaDraft} onKeys={keys} onBlur={() => finish("none")} className={cn(base, column.type === "number" && !asFormula && "text-right tabular")} />;
  }

  if (column.type === "list") {
    return (
      <ListEditor
        column={column}
        value={typeof value === "string" ? value : ""}
        initial={initial}
        onCommit={(v) => finish("down", v)}
        onAddOption={(option) => {
          onAddOption(option);
          finish("down", option);
        }}
        onCancel={onCancel}
      />
    );
  }
  if (column.type === "person") {
    return <PeopleEditor value={typeof value === "string" ? value : ""} users={users} onCommit={(ids) => finish("none", ids ?? "")} onCancel={onCancel} />;
  }
  if (column.type === "longText") {
    return (
      <textarea
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => finish("none")}
        onKeyDown={(e) => keys(e, true)}
        onMouseDown={(e) => e.stopPropagation()}
        className={cn(base, "h-28 min-w-[320px] resize-none py-1.5 leading-snug shadow-lg")}
        style={{ bottom: "auto" }}
        aria-label={column.name}
        onFocus={(e) => !initial && e.target.select()}
      />
    );
  }
  if (column.type === "date") {
    return (
      <input
        autoFocus
        type="date"
        value={/^\d{4}-\d{2}-\d{2}$/.test(draft) ? draft : ""}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => finish("none")}
        onKeyDown={keys}
        onMouseDown={(e) => e.stopPropagation()}
        className={base}
        aria-label={column.name}
      />
    );
  }
  return <FormulaAwareInput column={column} draft={draft} setDraft={setDraft} initial={initial} formulaInput={formulaInput} onFormulaDraft={onFormulaDraft} onKeys={keys} onBlur={() => finish("none")} className={base} />;
}

/**
 * Outlines round the cells a formula being typed reads, each in its
 * reference's colour, measured from the rows and column headers (so merged
 * cells and frozen columns are allowed for) and again on every scroll.
 */
function RefOutlines({ container, blocks }: { container: React.RefObject<HTMLDivElement | null>; blocks: Array<{ top: number; bottom: number; left: number; right: number; color: string }> }) {
  const [boxes, setBoxes] = React.useState<Array<{ left: number; top: number; width: number; height: number; color: string }>>([]);
  React.useLayoutEffect(() => {
    const el = container.current;
    if (!el) return;
    const measure = () => {
      const box = el.getBoundingClientRect();
      const out: typeof boxes = [];
      for (const b of blocks) {
        const topRow = el.querySelector<HTMLElement>(`tbody tr[data-r="${b.top}"]`);
        const bottomRow = el.querySelector<HTMLElement>(`tbody tr[data-r="${b.bottom}"]`);
        const leftHead = el.querySelector<HTMLElement>(`thead th[data-hc="${b.left}"]`);
        const rightHead = el.querySelector<HTMLElement>(`thead th[data-hc="${b.right}"]`);
        if (!topRow || !bottomRow || !leftHead || !rightHead) continue;
        const left = leftHead.getBoundingClientRect().left - box.left + el.scrollLeft;
        const right = rightHead.getBoundingClientRect().right - box.left + el.scrollLeft;
        const top = topRow.getBoundingClientRect().top - box.top + el.scrollTop;
        const bottom = bottomRow.getBoundingClientRect().bottom - box.top + el.scrollTop;
        out.push({ left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top), color: b.color });
      }
      setBoxes(out);
    };
    measure();
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", onScroll);
    };
  }, [container, blocks]);
  return (
    <>
      {boxes.map((b, i) => (
        <div key={i} aria-hidden className="pointer-events-none absolute z-[25] rounded-[2px]" style={{ left: b.left, top: b.top, width: b.width, height: b.height, boxShadow: `inset 0 0 0 2px ${b.color}`, backgroundColor: `color-mix(in srgb, ${b.color} 8%, transparent)` }} data-testid="formula-ref-outline" data-color={b.color} />
      ))}
    </>
  );
}

/**
 * The cell editor's text field. While its text is a formula, a cell clicked in
 * the grid goes into it as a reference (see FormulaInput), and a line under it
 * names the functions there are.
 */
function FormulaAwareInput({
  column,
  draft,
  setDraft,
  initial,
  formulaInput: formulaInputRef,
  onFormulaDraft,
  onKeys,
  onBlur,
  className,
}: {
  column: TrackerColumn;
  draft: string;
  setDraft: (text: string) => void;
  initial?: string;
  formulaInput?: React.RefObject<FormulaInput | null>;
  onFormulaDraft?: (text: string | null) => void;
  onKeys: (e: React.KeyboardEvent) => void;
  onBlur: () => void;
  className: string;
}) {
  const input = React.useRef<HTMLInputElement>(null);
  // The text as typed so far, for the grid's clicks (which come between renders).
  const text = React.useRef(draft);
  // Where the reference just put sits, so the next click or drag replaces it rather than adding another.
  const last = React.useRef<{ start: number; end: number } | null>(null);
  const composing = draft.trimStart().startsWith("=");
  // The functions offered while a name is typed (as Excel does), the one lit, and whether the arrows moved to it.
  const [caret, setCaret] = React.useState(draft.length);
  const [lit, setLit] = React.useState(0);
  const [steered, setSteered] = React.useState(false);
  const [dismissed, setDismissed] = React.useState<string | null>(null);
  const offer = composing ? formulaSuggestions(draft, caret) : null;
  // Each reference in its colour, drawn under the field's own (clear) text, as Excel colours them.
  const mirror = React.useRef<HTMLSpanElement>(null);
  const follow = () => {
    if (mirror.current && input.current) mirror.current.style.transform = `translateX(${-input.current.scrollLeft}px)`;
  };
  const painted = React.useMemo(() => {
    if (!composing) return null;
    const out: React.ReactNode[] = [];
    let at = 0;
    for (const span of formulaRefSpans(draft, Number.MAX_SAFE_INTEGER)) {
      if (span.start > at) out.push(draft.slice(at, span.start));
      out.push(
        <span key={span.start} style={{ color: span.color }} data-testid="formula-ref" data-color={span.color}>
          {draft.slice(span.start, span.end)}
        </span>,
      );
      at = span.end;
    }
    out.push(draft.slice(at));
    return out;
  }, [composing, draft]);
  React.useEffect(() => {
    onFormulaDraft?.(composing ? draft : null);
  }, [onFormulaDraft, composing, draft]);
  React.useEffect(() => () => onFormulaDraft?.(null), [onFormulaDraft]);
  const open = !!offer && dismissed !== `${offer.start}:${draft}`;
  const shown = open ? offer!.matches : [];
  const at = Math.min(lit, Math.max(0, shown.length - 1));
  const accept = (name: string) => {
    const el = input.current;
    if (!offer || !el) return;
    const end = caret;
    const next = `${draft.slice(0, offer.start)}${name}(${draft.slice(end)}`;
    const place = offer.start + name.length + 1;
    text.current = next;
    last.current = null;
    setDraft(next);
    setCaret(place);
    setLit(0);
    setSteered(false);
    requestAnimationFrame(() => el.setSelectionRange(place, place));
  };
  const keyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (open && shown.length) {
      const key = e.key;
      if (key === "ArrowDown" || key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        setLit((at + (key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length);
        setSteered(true);
        return;
      }
      // Tab takes the lit one, as in Excel; Enter only once the arrows chose it (else it keeps the cell).
      if (key === "Tab" || (key === "Enter" && steered)) {
        e.preventDefault();
        e.stopPropagation();
        accept(shown[at]!);
        return;
      }
      if (key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setDismissed(`${offer!.start}:${draft}`);
        return;
      }
    }
    onKeys(e);
  };

  React.useEffect(() => {
    if (!formulaInputRef) return;
    const api: FormulaInput = {
      picking: () => {
        const el = input.current;
        const value = text.current;
        if (!el || !value.trimStart().startsWith("=")) return false;
        const caret = el.selectionStart ?? value.length;
        if (last.current && last.current.end === caret) return true;
        // After "=", "(", ",", an operator or a ":", a reference can go in; after a value it cannot.
        const before = value.slice(0, caret).trimEnd();
        return /[=(,;+\-*/^&<>:%]$/.test(before);
      },
      insert: (ref, replace) => {
        const el = input.current;
        if (!el) return;
        const value = text.current;
        const caret = el.selectionStart ?? value.length;
        const end = el.selectionEnd ?? caret;
        const start = last.current && (replace || last.current.end === caret) ? last.current.start : caret;
        const stop = last.current && (replace || last.current.end === caret) ? last.current.end : end;
        const next = value.slice(0, start) + ref + value.slice(stop);
        text.current = next;
        setDraft(next);
        last.current = { start, end: start + ref.length };
        const place = start + ref.length;
        setCaret(place);
        requestAnimationFrame(() => {
          el.focus();
          el.setSelectionRange(place, place);
        });
      },
    };
    formulaInputRef.current = api;
    return () => {
      if (formulaInputRef.current === api) formulaInputRef.current = null;
    };
  }, [formulaInputRef, setDraft]);

  return (
    <>
      {painted && (
        <div aria-hidden className={cn(className, "pointer-events-none flex items-center overflow-hidden text-left whitespace-pre")} data-testid="formula-colours">
          <span ref={mirror} className="inline-block">
            {painted}
          </span>
        </div>
      )}
      <input
        ref={input}
        autoFocus
        type="text"
        onScroll={follow}
        onKeyUp={follow}
        inputMode={column.type === "number" && !composing ? "decimal" : undefined}
        value={draft}
        onChange={(e) => {
          last.current = null;
          text.current = e.target.value;
          setDraft(e.target.value);
          setCaret(e.target.selectionStart ?? e.target.value.length);
          setLit(0);
          setSteered(false);
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? draft.length)}
        onBlur={onBlur}
        onKeyDown={keyDown}
        onMouseDown={(e) => e.stopPropagation()}
        onFocus={(e) => !initial && !composing && e.target.select()}
        // While a formula is typed, the text shows from the coloured copy beneath; the caret and selection stay this field's.
        className={cn(className, composing && "bg-transparent text-left text-transparent caret-foreground selection:bg-ring/30")}
        aria-label={column.name}
        data-testid="cell-editor"
        spellCheck={composing ? false : undefined}
      />
      {composing && shown.length > 0 && (
        <div role="listbox" aria-label="Functions" className="absolute top-full left-0 z-40 mt-0.5 w-72 overflow-hidden rounded-md border bg-popover py-1 text-xs shadow-md" data-testid="formula-suggestions">
          {shown.map((name, i) => (
            <button
              key={name}
              type="button"
              role="option"
              aria-selected={i === at}
              // Keeps the focus (and the caret) in the cell.
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={() => accept(name)}
              onMouseEnter={() => setLit(i)}
              className={cn("flex w-full flex-col items-start px-2 py-1 text-left", i === at && "bg-accent")}
              data-testid="formula-suggestion"
            >
              <span className="font-semibold">{FORMULA_FUNCTION_HINTS[name].syntax}</span>
              <span className="text-2xs text-muted-foreground">{FORMULA_FUNCTION_HINTS[name].does}</span>
            </button>
          ))}
        </div>
      )}
      {composing && shown.length === 0 && (
        <div className="absolute top-full left-0 z-40 mt-0.5 w-max rounded-md border bg-popover px-2 py-1 text-2xs text-muted-foreground shadow-md" data-testid="formula-hint">
          Click cells to add them
        </div>
      )}
    </>
  );
}

let measureCanvas: HTMLCanvasElement | null = null;

/** How wide a text is in the grid's font, in pixels. */
function textWidth(text: string, font: string): number {
  if (typeof document === "undefined") return text.length * 7;
  measureCanvas ??= document.createElement("canvas");
  const ctx = measureCanvas.getContext("2d");
  if (!ctx) return text.length * 7;
  ctx.font = font;
  return ctx.measureText(text).width;
}

/**
 * The width a column needs for its name and its longest value, the way Excel
 * fits a column on a double-click of its edge. Chips, faces and the header's
 * menu button are allowed for; very long text stops at a sensible width.
 */
export function fitWidth(column: TrackerColumn, rows: TrackerRow[]): number {
  const family = typeof document === "undefined" ? "sans-serif" : getComputedStyle(document.body).fontFamily || "sans-serif";
  let widest = textWidth(column.name, `600 12px ${family}`) + 44;
  const extra = column.type === "list" ? 34 : column.type === "person" ? 52 : column.type === "url" ? 34 : 20;
  for (const row of rows) {
    if (row.kind !== "data") continue;
    const value = row.cells[column.id];
    if (value === undefined || value === null || value === "") continue;
    const shown = column.type === "number" && typeof value === "number" && column.numberFormat && column.numberFormat !== "plain" ? formatNumber(value, column.numberFormat) : formatCell(column, value);
    const longest = column.type === "longText" ? shown.split("\n").reduce((a, b) => (b.length > a.length ? b : a), "") : shown;
    widest = Math.max(widest, textWidth(longest, `13px ${family}`) + extra);
  }
  if (column.type === "checkbox") widest = Math.max(widest, 70);
  return Math.round(Math.min(480, Math.max(MIN_COLUMN_WIDTH, widest)));
}
