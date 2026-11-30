import type { TShirtSize } from "@/domain/board/column";
import type { EntityId, ISODate, Timestamps } from "@/domain/common/types";
import type { ColumnType } from "@/domain/board/column";

/** Something in the app a Links cell points at. The same kinds and the same form as a tag in an update ({#kind:id}). */
export interface LinkTarget {
  kind: "task" | "board" | "team" | "tracker" | "sheet" | "asset" | "block";
  id: EntityId;
}

export interface Item extends Timestamps {
  id: EntityId;
  boardId: EntityId;
  groupId: EntityId;
  parentItemId: EntityId | null;
  name: string;
  description: string | null;
  position: number;
  createdBy: EntityId;
  archivedAt: string | null;
  /** Public URL (or data URL in local mode) of the cover image shown on the panel and kanban card. */
  coverUrl?: string | null;
  /**
   * The ticket: "CP_014", the code people quote in an email or a corridor.
   *
   * Booking hands one out, and a task that arrived some other way starts
   * without one until somebody asks for the next in the series. No two tasks in
   * a workspace share a ticket, with the one deliberate exception of tasks
   * linked to each other with the ticket among the fields they sync — they are
   * two boards' views of one piece of work and answer to one code.
   *
   * See `@/domain/item/ticket` for the shape and `TicketService` for who may
   * hand one out.
   */
  ticket?: string | null;
  /**
   * How the task came in, when it came through the booking form (or a
   * department's portal): set by the booking that made it, kept wherever it is
   * allocated or moved, never set by hand (migration 0134). Only such a task
   * can be re-allocated. Null for anything a team made itself.
   */
  bookedVia?: BookedVia | null;
  /**
   * When the booked task reached a team: the moment the booking went straight
   * to a team's board, or the moment it was allocated off Task Allocation.
   * Kept when it moves between team boards, cleared when it is re-allocated
   * (and set again when it is next allocated). Null for a task still on Task
   * Allocation and for anything a team made itself. Written by the server
   * alone (migration 0135). Not shown yet.
   */
  allocatedAt?: string | null;
}

export type BookedVia = "booking" | "portal";

export type ItemInput = Pick<Item, "boardId" | "groupId" | "name" | "createdBy"> &
  Partial<Pick<Item, "parentItemId" | "description" | "ticket" | "bookedVia">>;

export type ColumnValue =
  | { type: "TEXT"; text: string }
  | { type: "LONG_TEXT"; text: string }
  /**
   * A formatted document: headings, bold, underline, lists and links.
   *
   * Stored as the same small markup an update is written in (src/lib/rich-text.ts),
   * so what is in the database stays legible and nothing a person types can
   * become markup. The cell shows the brief of it; the popup shows all of it.
   */
  | { type: "RICH_TEXT"; text: string }
  | { type: "STATUS"; labelId: string | null }
  /** One of the choices the column defines. Shaped like a status, meaning nothing to the board. */
  | { type: "DROPDOWN"; labelId: string | null }
  | { type: "PERSON"; userIds: EntityId[] }
  /** People with no bearing on the work: a requester, a contact, whoever else should be named. */
  | { type: "PEOPLE"; userIds: EntityId[] }
  /** Who asked for the work: a member, or the pending member a public booking made of them. */
  | { type: "REQUESTER"; userIds: EntityId[] }
  | { type: "DATE"; date: ISODate | null }
  /** When the team begins the work: theirs to set, apart from the day it was booked. */
  | { type: "START_DATE"; date: ISODate | null }
  | { type: "TIMELINE"; start: ISODate | null; end: ISODate | null }
  | { type: "NUMBER"; number: number | null }
  /** A calendar day, meaning nothing to deadlines. */
  | { type: "PLAIN_DATE"; date: ISODate | null }
  /** A time of day, "HH:MM" on a 24-hour clock. */
  | { type: "TIME"; time: string | null }
  /** A moment: an ISO timestamp, shown in the viewer's own time zone. */
  | { type: "DATETIME"; at: string | null }
  /**
   * The moment a countdown ends, as an ISO timestamp. The time left is worked
   * out when shown. `from` is when it was set, for the ring that shows how much
   * of the time is left; values set before it was kept, and by automations, go
   * without it.
   */
  | { type: "COUNTDOWN"; at: string | null; from?: string | null }
  | { type: "PRIORITY"; labelId: string | null }
  | { type: "CHECKBOX"; checked: boolean }
  /**
   * A web address, or (`target`) something in the app: a task, board, team,
   * tracker, sheet, asset or asset block, by id alone. Its name is looked up
   * when shown, through what the reader may see, as with tags in updates.
   */
  | { type: "LINK"; url: string; text: string | null; target?: LinkTarget | null }
  | { type: "TAGS"; tags: string[] }
  /** Who the work is for. The name of one of the workspace's stakeholder groups (Settings → Departments). */
  | { type: "STAKEHOLDER"; group: string | null }
  /**
   * `auto`: the size follows the task's assets (Settings → Sizes), kept in
   * step by whoever has the board open with the right to edit it.
   */
  | { type: "SIZE"; size: TShirtSize | null; auto?: boolean }
  /** A cached summary of the item's asset lines (src/domain/item/item-asset.ts), rewritten whenever they change. */
  | { type: "ASSETS_RECAP"; lines: number; quantity: number; types: number; people: number; nextDue: ISODate | null; overdue: number }
  /**
   * How many of the item's asset lines are ticked off, cached the same way as
   * the recap; the units are the same by quantity. Empty while it has none.
   * Values written before units were kept have none.
   */
  | { type: "PROGRESS"; done: number; total: number; doneUnits?: number; totalUnits?: number }
  | { type: "DEPENDENCY"; itemIds: EntityId[] }
  /** Worked out from the board's activity when the board loads; never stored. */
  | { type: "LAST_UPDATED"; userId: EntityId | null; at: string | null }
  /** A button holds nothing: what it does is the column's. */
  | { type: "BUTTON" };

export type ColumnValueOf<T extends ColumnType> = Extract<ColumnValue, { type: T }>;

export interface ItemColumnValue {
  id: EntityId;
  itemId: EntityId;
  columnId: EntityId;
  value: ColumnValue;
  updatedAt: string;
}

export function emptyValueFor(type: ColumnType): ColumnValue {
  switch (type) {
    case "TEXT":
      return { type, text: "" };
    case "LONG_TEXT":
    case "RICH_TEXT":
      return { type, text: "" };
    // A brief is rich text with a job: the same value, under its own column type.
    case "BRIEF":
      return { type: "RICH_TEXT", text: "" };
    case "STATUS":
    case "DROPDOWN":
      return { type, labelId: null };
    case "PERSON":
    case "PEOPLE":
    case "REQUESTER":
      return { type, userIds: [] };
    case "DATE":
    case "START_DATE":
      return { type, date: null };
    case "TIMELINE":
      return { type, start: null, end: null };
    case "NUMBER":
      return { type, number: null };
    case "PLAIN_DATE":
      return { type, date: null };
    case "TIME":
      return { type, time: null };
    case "DATETIME":
      return { type, at: null };
    case "COUNTDOWN":
      return { type, at: null };
    // Nothing is stored: the booking time is the task's own creation time.
    case "BOOKED_AT":
      return { type: "DATETIME", at: null };
    case "PRIORITY":
      return { type, labelId: null };
    case "CHECKBOX":
      return { type, checked: false };
    case "LINK":
      return { type, url: "", text: null };
    case "TAGS":
      return { type, tags: [] };
    case "STAKEHOLDER":
      return { type, group: null };
    case "SIZE":
      return { type, size: null };
    case "ASSETS_RECAP":
      return { type, lines: 0, quantity: 0, types: 0, people: 0, nextDue: null, overdue: 0 };
    case "PROGRESS":
      return { type, done: 0, total: 0 };
    case "DEPENDENCY":
      return { type, itemIds: [] };
    case "LAST_UPDATED":
      return { type, userId: null, at: null };
    case "BUTTON":
      return { type };
  }
}

export function isEmptyValue(value: ColumnValue | undefined): boolean {
  if (!value) return true;
  switch (value.type) {
    case "TEXT":
    case "LONG_TEXT":
    case "RICH_TEXT":
      return value.text.trim() === "";
    case "STATUS":
    case "DROPDOWN":
    case "PRIORITY":
      return value.labelId === null;
    case "PERSON":
    case "PEOPLE":
    case "REQUESTER":
      return value.userIds.length === 0;
    case "DATE":
    case "START_DATE":
      return value.date === null;
    case "TIMELINE":
      return value.start === null && value.end === null;
    case "NUMBER":
      return value.number === null;
    case "PLAIN_DATE":
      return value.date === null;
    case "TIME":
      return value.time === null;
    case "DATETIME":
    case "COUNTDOWN":
      return value.at === null;
    case "CHECKBOX":
      return !value.checked;
    case "LINK":
      return value.url.trim() === "" && !value.target;
    case "TAGS":
      return value.tags.length === 0;
    case "STAKEHOLDER":
      return value.group === null;
    case "SIZE":
      return value.size === null;
    case "ASSETS_RECAP":
      return value.lines === 0;
    case "PROGRESS":
      return value.total === 0;
    case "DEPENDENCY":
      return value.itemIds.length === 0;
    case "LAST_UPDATED":
      return value.at === null;
    case "BUTTON":
      return true;
  }
}

/** Values keyed by column id for a single item. */
export type ItemValues = Record<EntityId, ColumnValue>;

/**
 * When a person last looked at an item's updates. Together with read
 * notifications it decides whether an item shows "new updates" for them.
 */
export interface ItemRead {
  userId: EntityId;
  itemId: EntityId;
  seenAt: string;
}
