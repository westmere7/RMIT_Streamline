import type { BoardColumn } from "@/domain/board/column";
import type { DateState, DateTrio } from "@/domain/board/date-sync";
import type { ISODate } from "@/domain/common/types";
import type { ColumnValue } from "@/domain/item/item";

/**
 * A task is never due before its own assets.
 *
 * Three dates hang together on a task: its Due date (the deadline), its
 * Timeline (start to end, kept in step with the Start day and the Due date,
 * see date-sync) and the due dates of its asset lines. The rule here: the
 * task's deadline is never earlier than the latest of its assets' due dates.
 * Its deadline is its Due date, or its Timeline's end on a board without a Due
 * date column; where both are set, neither may be earlier than an asset.
 *
 * A task with no deadline has nothing to keep; clearing one is allowed. Assets
 * with no due date have nothing to keep either. Done lines count: a date is a
 * date. On a linked task the lines are the set's, shared by every copy.
 *
 * When a change would break the rule the app asks (asset after its task: move
 * the task; task before its assets: move the assets); where nobody can be
 * asked, the task's deadline is moved out to the asset, so no one's date is lost.
 */

/** The latest due date among these lines, or null when none has one. */
export function latestAssetDue(lines: ReadonlyArray<{ dueDate: ISODate | null }>): ISODate | null {
  let latest: ISODate | null = null;
  for (const line of lines) if (line.dueDate && (!latest || line.dueDate > latest)) latest = line.dueDate;
  return latest;
}

/** The task's deadline: its Due date, else its Timeline's end. */
export function taskDeadline(state: Pick<DateState, "due" | "timelineEnd">): ISODate | null {
  return state.due ?? state.timelineEnd;
}

/** The lines due after `deadline`: the ones a deadline that early would leave behind. */
export function assetsDueAfter<T extends { dueDate: ISODate | null }>(lines: readonly T[], deadline: ISODate): T[] {
  return lines.filter((line) => line.dueDate !== null && line.dueDate > deadline);
}

/**
 * Whether the task's dates as they stand (or would stand) keep the rule with
 * these lines: neither its Due date nor its Timeline's end before the latest
 * asset. A date that is empty has nothing to keep.
 */
export function keepsAssetDeadlines(state: Pick<DateState, "due" | "timelineEnd">, lines: ReadonlyArray<{ dueDate: ISODate | null }>): boolean {
  const latest = latestAssetDue(lines);
  if (!latest) return true;
  return (!state.due || state.due >= latest) && (!state.timelineEnd || state.timelineEnd >= latest);
}

export interface DeadlineWrite {
  column: BoardColumn;
  value: ColumnValue;
}

/**
 * The writes that move a task's deadline out to `date` (never in): its Due date
 * and its Timeline's end, where they are set and earlier. The Timeline keeps
 * its start. Empty dates stay empty: there was no deadline there to break.
 */
export function deadlineWritesTo(trio: DateTrio, state: DateState, date: ISODate): DeadlineWrite[] {
  const writes: DeadlineWrite[] = [];
  if (trio.due && state.due && state.due < date) writes.push({ column: trio.due, value: { type: "DATE", date } });
  if (trio.timeline && state.timelineEnd && state.timelineEnd < date) writes.push({ column: trio.timeline, value: { type: "TIMELINE", start: state.timelineStart, end: date } });
  return writes;
}

/**
 * For a write about to land on a task's dates: the deadline it would set when
 * that is earlier than before (its Due date, or its Timeline's end), else
 * null. Only such writes can put the deadline before an asset.
 */
export function earlierDeadlineOf(trio: DateTrio, columnId: string, value: ColumnValue, before: ColumnValue | undefined): ISODate | null {
  const next = trio.due?.id === columnId && value.type === "DATE" ? value.date : trio.timeline?.id === columnId && value.type === "TIMELINE" ? value.end : null;
  if (!next) return null;
  const was = before?.type === "DATE" ? before.date : before?.type === "TIMELINE" ? before.end : null;
  return !was || next < was ? next : null;
}
