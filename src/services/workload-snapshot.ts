import type { BoardColumn, ColumnValue, DashboardSnapshot, EntityId, ISODate, ItemAsset } from "@/domain";
import { resolveColumnRoles, statusLabelRole } from "@/domain";

/**
 * The cell types the workload gauge and its history read: status (done or under
 * way), the due date, the timeline, the Start day, the Size and the PIC. A
 * profile's or a team page's read carries only these; the rest (priority, tags,
 * text, checkboxes and the like) is for the dashboard's other charts.
 */
const WORKLOAD_VALUE_TYPES: ReadonlySet<ColumnValue["type"]> = new Set(["STATUS", "DATE", "TIMELINE", "START_DATE", "SIZE", "PERSON"]);

/** How far back a done task can still reach the history line: its twelve months, and one more for time zones and month ends. */
const HISTORY_REACH_MONTHS = 13;

/** The first day of the month `months` before `today`'s. */
function monthsBefore(today: ISODate, months: number): ISODate {
  const [y, m] = today.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 - months, 1)).toISOString().slice(0, 10);
}

/**
 * A snapshot cut down to what the workload reads, for the reads made only for
 * it (a person's and a team's). Same figures, a fraction of the bytes:
 *
 * - Subtasks go: the workload counts a task's work on the task.
 * - Done tasks whose dates are all past the history's reach go, a linked set
 *   only when every copy can go (the set is folded into one task, and which
 *   copy stands for it must not change).
 * - Only the cells the workload reads travel, and asset lines and tasks lose
 *   their notes, links, descriptions and covers.
 */
export function workloadOnly(snapshot: DashboardSnapshot, today: ISODate): DashboardSnapshot {
  const reach = monthsBefore(today, HISTORY_REACH_MONTHS);
  const columnsByBoard = new Map<EntityId, BoardColumn[]>();
  for (const column of snapshot.columns) columnsByBoard.set(column.boardId, [...(columnsByBoard.get(column.boardId) ?? []), column]);
  const statusOf = new Map([...columnsByBoard].map(([boardId, columns]) => [boardId, resolveColumnRoles([...columns].sort((a, b) => a.position - b.position)).status] as const));
  const valuesByItem = new Map<EntityId, Array<{ columnId: EntityId; value: ColumnValue }>>();
  for (const v of snapshot.values) valuesByItem.set(v.itemId, [...(valuesByItem.get(v.itemId) ?? []), v]);
  const linesByItem = new Map<EntityId, ItemAsset[]>();
  for (const a of snapshot.assets) linesByItem.set(a.itemId, [...(linesByItem.get(a.itemId) ?? []), a]);

  const done = (itemId: EntityId, boardId: EntityId): boolean => {
    const column = statusOf.get(boardId);
    if (!column || column.settings.kind !== "status") return false;
    const v = valuesByItem.get(itemId)?.find((x) => x.columnId === column.id)?.value;
    const labelId = v?.type === "STATUS" && v.labelId ? v.labelId : column.settings.defaultLabelId;
    return !!labelId && statusLabelRole(column.settings, labelId) === "done";
  };
  /** Any date of the task's or its lines' still within the history's reach. */
  const recent = (itemId: EntityId): boolean => {
    for (const { value: v } of valuesByItem.get(itemId) ?? []) {
      if ((v.type === "DATE" || v.type === "START_DATE") && v.date && v.date >= reach) return true;
      if (v.type === "TIMELINE" && ((v.end && v.end >= reach) || (v.start && v.start >= reach))) return true;
    }
    return (linesByItem.get(itemId) ?? []).some((l) => !!l.dueDate && l.dueDate >= reach);
  };

  const tasks = snapshot.items.filter((i) => i.parentItemId === null);
  const stale = new Set(tasks.filter((i) => done(i.id, i.boardId) && !recent(i.id)).map((i) => i.id));
  // A linked set goes only as a whole: a copy that has to stay keeps every copy.
  const ids = new Set(tasks.map((i) => i.id));
  const neighbours = new Map<EntityId, EntityId[]>();
  for (const l of snapshot.links) {
    if (!ids.has(l.itemAId) || !ids.has(l.itemBId)) continue;
    neighbours.set(l.itemAId, [...(neighbours.get(l.itemAId) ?? []), l.itemBId]);
    neighbours.set(l.itemBId, [...(neighbours.get(l.itemBId) ?? []), l.itemAId]);
  }
  const keep = new Set<EntityId>();
  for (const task of tasks) {
    if (stale.has(task.id) || keep.has(task.id)) continue;
    const queue = [task.id];
    keep.add(task.id);
    while (queue.length) {
      for (const next of neighbours.get(queue.pop()!) ?? []) {
        if (keep.has(next)) continue;
        keep.add(next);
        queue.push(next);
      }
    }
  }

  return {
    ...snapshot,
    items: tasks.filter((i) => keep.has(i.id)).map((i) => ({ ...i, description: null, coverUrl: null })),
    values: snapshot.values.filter((v) => keep.has(v.itemId) && WORKLOAD_VALUE_TYPES.has(v.value.type)),
    assets: snapshot.assets.filter((a) => keep.has(a.itemId)).map((a) => ({ ...a, notes: null, links: [], blockName: null, blockLinks: [], trackerSheetId: null, trackerRowId: null })),
    links: snapshot.links.filter((l) => keep.has(l.itemAId) && keep.has(l.itemBId)),
  };
}
