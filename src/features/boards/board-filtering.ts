import type { BoardColumn, ColumnValue, Item } from "@/domain";
import { columnLabels, progressCounts, progressSettings, resolveColumnRoles, ticketMatch, T_SHIRT_SIZES } from "@/domain";
import { bucketDate } from "@/lib/dates/dates";
import { richTextToPlain } from "@/lib/rich-text";
import { sortFieldColumnId, type BoardFilters, type BoardSort } from "@/stores/board-ui-store";

export type ValueLookup = (itemId: string, columnId: string) => ColumnValue | undefined;

export interface FilterContext {
  columns: BoardColumn[];
  getValue: ValueLookup;
  now: Date;
  /** Display name for a user id, so PERSON columns sort by name rather than id. */
  userName?: (userId: string) => string | undefined;
}

function personColumnIds(columns: BoardColumn[]): string[] {
  return columns.filter((c) => c.type === "PERSON").map((c) => c.id);
}

/** Primary due date for an item: the first DATE column, else the end of the first TIMELINE. */
export function primaryDueDate(itemId: string, columns: BoardColumn[], getValue: ValueLookup): string | null {
  const roles = resolveColumnRoles(columns);
  const due = roles.dueDate;
  if (due) {
    const v = getValue(itemId, due.id);
    if (v?.type === "DATE" && v.date) return v.date;
    if (v?.type === "TIMELINE" && v.end) return v.end;
  }
  // A board whose deadline is a plain date can still fall back to the end of
  // its timeline when the date is blank.
  const timeline = roles.timeline;
  if (timeline && timeline.id !== due?.id) {
    const v = getValue(itemId, timeline.id);
    if (v?.type === "TIMELINE" && v.end) return v.end;
  }
  return null;
}

/**
 * The board's search box: the name, and the ticket.
 *
 * The ticket is what people have to hand — it is what an email or a corridor
 * conversation quotes — so typing "CP_014" has to find the task, and so does
 * "cp14", "cp-14" and "14". Nobody remembers a separator, and nobody types the
 * padding. See `ticketMatch`.
 *
 * A query with no digit in it is never a ticket, as in the palette. Every task
 * has one, so "c" matched them all, and "(*)" — nothing left once the
 * separators go — matched every ticket there is.
 */
export function matchesSearch(item: Item, search: string): boolean {
  const q = search.trim().toLowerCase();
  if (!q) return true;
  if (item.name.toLowerCase().includes(q)) return true;
  return ticketMatch(item.ticket, q) !== null;
}

export function matchesFilters(item: Item, filters: BoardFilters, ctx: FilterContext): boolean {
  if (filters.groupIds.length && !filters.groupIds.includes(item.groupId)) return false;

  if (filters.personIds.length) {
    const assigned = new Set<string>();
    for (const columnId of personColumnIds(ctx.columns)) {
      const v = ctx.getValue(item.id, columnId);
      if (v?.type === "PERSON") v.userIds.forEach((id) => assigned.add(id));
    }
    if (!filters.personIds.some((id) => assigned.has(id))) return false;
  }

  if (filters.tags.length) {
    const wanted = new Set(filters.tags.map((tag) => tag.toLowerCase()));
    let found = false;
    for (const column of ctx.columns) {
      if (column.type !== "TAGS") continue;
      const v = ctx.getValue(item.id, column.id);
      if (v?.type === "TAGS" && v.tags.some((tag) => wanted.has(tag.toLowerCase()))) {
        found = true;
        break;
      }
    }
    if (!found) return false;
  }

  if (filters.statusIds.length) {
    const statusColumn = resolveColumnRoles(ctx.columns).status;
    const v = statusColumn ? ctx.getValue(item.id, statusColumn.id) : undefined;
    const labelId = v?.type === "STATUS" ? v.labelId : null;
    if (!labelId || !filters.statusIds.includes(labelId)) return false;
  }

  if (filters.priorityIds.length) {
    const priorityColumn = resolveColumnRoles(ctx.columns).priority;
    const v = priorityColumn ? ctx.getValue(item.id, priorityColumn.id) : undefined;
    const labelId = v?.type === "PRIORITY" ? v.labelId : null;
    if (!labelId || !filters.priorityIds.includes(labelId)) return false;
  }

  if (filters.date) {
    const due = primaryDueDate(item.id, ctx.columns, ctx.getValue);
    const bucket = bucketDate(due, ctx.now);
    if (filters.date === "thisWeek") {
      if (bucket !== "today" && bucket !== "thisWeek") return false;
    } else if (bucket !== filters.date) return false;
  }

  return true;
}

/** Applies search + filters to top-level items. Subitems follow their parent. */
export function filterItems(items: Item[], search: string, filters: BoardFilters, ctx: FilterContext): Item[] {
  return items.filter((item) => matchesSearch(item, search) && matchesFilters(item, filters, ctx));
}

function labelRank(column: BoardColumn | null | undefined, value: ColumnValue | undefined): number {
  if (!column || !value || (value.type !== "STATUS" && value.type !== "DROPDOWN" && value.type !== "PRIORITY")) return Number.MAX_SAFE_INTEGER;
  const index = columnLabels(column).findIndex((l) => l.id === value.labelId);
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}

/**
 * What a cell sorts by: a string, a number, or null for "empty". Empty cells
 * always sort last, whichever direction is chosen.
 */
function cellSortKey(column: BoardColumn, value: ColumnValue | undefined, ctx: Pick<FilterContext, "userName">): string | number | null {
  if (!value) return null;
  switch (value.type) {
    case "TEXT":
    case "LONG_TEXT":
      return value.text.trim() || null;
    case "RICH_TEXT":
      // Sorted by what it reads as, not by the markup it is stored in.
      return richTextToPlain(value.text) || null;
    case "STATUS":
    case "DROPDOWN":
    case "PRIORITY": {
      // By the order the board put the labels in, not alphabetically: a list of
      // stages sorts as stages.
      const rank = labelRank(column, value);
      return rank === Number.MAX_SAFE_INTEGER ? null : rank;
    }
    case "PERSON":
    case "PEOPLE":
    case "REQUESTER": {
      const names = value.userIds.map((id) => ctx.userName?.(id) ?? "").filter(Boolean).sort((x, y) => x.localeCompare(y));
      return names.length ? names.join(", ") : null;
    }
    case "DATE":
    case "START_DATE":
      return value.date;
    case "TIMELINE":
      return value.start ?? value.end;
    case "NUMBER":
      return value.number;
    case "PLAIN_DATE":
      return value.date;
    case "TIME":
      return value.time;
    case "DATETIME":
    case "COUNTDOWN":
      return value.at ? new Date(value.at).getTime() : null;
    case "CHECKBOX":
      // Ticked first when ascending.
      return value.checked ? 0 : 1;
    case "LINK":
      return value.text?.trim() || value.url.trim() || value.target?.kind || null;
    case "TAGS":
      return value.tags.length ? [...value.tags].sort((x, y) => x.localeCompare(y)).join(", ") : null;
    case "STAKEHOLDER":
      return value.group;
    case "SIZE":
      return value.size ? T_SHIRT_SIZES.indexOf(value.size) : null;
    case "ASSETS_RECAP":
      // Sorted by how much is being produced.
      return value.lines ? value.quantity : null;
    case "PROGRESS": {
      const counts = progressCounts(value, progressSettings(column.settings).countBy);
      return counts.total ? counts.done / counts.total : null;
    }
    case "DEPENDENCY":
      return value.itemIds.length || null;
    case "LAST_UPDATED":
      return value.at ? new Date(value.at).getTime() : null;
    case "BUTTON":
      return null;
  }
}

function compareKeys(ka: string | number | null, kb: string | number | null, dir: number): number {
  if (ka === kb) return 0;
  if (ka === null) return 1;
  if (kb === null) return -1;
  if (typeof ka === "number" && typeof kb === "number") return (ka - kb) * dir;
  return String(ka).localeCompare(String(kb), undefined, { sensitivity: "base", numeric: true }) * dir;
}

export function compareItems(a: Item, b: Item, sort: BoardSort, ctx: Pick<FilterContext, "columns" | "getValue" | "userName">): number {
  const dir = sort.direction === "asc" ? 1 : -1;
  const columnId = sortFieldColumnId(sort.field);
  if (columnId !== null) {
    const column = ctx.columns.find((c) => c.id === columnId);
    if (!column) return 0;
    // The booking time is the task's own creation time; nothing is stored in the cell.
    if (column.type === "BOOKED_AT") return compareKeys(new Date(a.createdAt).getTime(), new Date(b.createdAt).getTime(), dir);
    return compareKeys(cellSortKey(column, ctx.getValue(a.id, column.id), ctx), cellSortKey(column, ctx.getValue(b.id, column.id), ctx), dir);
  }
  switch (sort.field) {
    case "name":
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) * dir;
    case "createdAt":
      return a.createdAt.localeCompare(b.createdAt) * dir;
    case "dueDate": {
      const da = primaryDueDate(a.id, ctx.columns, ctx.getValue);
      const db = primaryDueDate(b.id, ctx.columns, ctx.getValue);
      if (da === db) return 0;
      if (da === null) return 1; // empty dates always last
      if (db === null) return -1;
      return da.localeCompare(db) * dir;
    }
    case "priority": {
      const column = resolveColumnRoles(ctx.columns).priority;
      const ra = labelRank(column, column ? ctx.getValue(a.id, column.id) : undefined);
      const rb = labelRank(column, column ? ctx.getValue(b.id, column.id) : undefined);
      return (ra - rb) * dir;
    }
    case "status": {
      const column = resolveColumnRoles(ctx.columns).status;
      const ra = labelRank(column, column ? ctx.getValue(a.id, column.id) : undefined);
      const rb = labelRank(column, column ? ctx.getValue(b.id, column.id) : undefined);
      return (ra - rb) * dir;
    }
    default:
      return 0;
  }
}

/**
 * A task's place in its group, the same on every screen. Two people moving
 * tasks into a group at the same moment can leave them sharing a position;
 * without the tie-break each screen could show those in its own order, and a
 * drag made from one would reorder against an order nobody else sees.
 */
export function byPosition(a: Pick<Item, "position" | "createdAt" | "id">, b: Pick<Item, "position" | "createdAt" | "id">): number {
  return a.position - b.position || a.createdAt.localeCompare(b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function sortItems(items: Item[], sort: BoardSort | null, ctx: Pick<FilterContext, "columns" | "getValue" | "userName">): Item[] {
  if (!sort) return [...items].sort(byPosition);
  return [...items].sort((a, b) => compareItems(a, b, sort, ctx) || byPosition(a, b));
}
