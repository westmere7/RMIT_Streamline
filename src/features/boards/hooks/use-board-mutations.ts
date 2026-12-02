"use client";

import { askAssetsDueBefore } from "@/features/boards/asset-due-confirm";
import type { DateWrite } from "@/domain";
import { askDateSync } from "@/features/boards/date-sync-confirm";
import { useQueryClient } from "@tanstack/react-query";
import { askLeaveIntake } from "@/features/booking/leave-intake-confirm";
import { useCallback, useMemo, useRef, useEffect } from "react";
import { toast } from "sonner";
import { celebrate } from "@/components/shared/confetti";
import type { ArchiveLinkPolicy, BoardColumn, BoardGroup, ColumnRole, ColumnSettings, ColumnType, ColumnValue, Item, ItemColumnValue, TagOption } from "@/domain";
import { defaultSettingsFor, DEFAULT_COLUMN_WIDTHS, isSystemColumnType, pinIntakeFirst, intakeGroupOf, dateTrio, planDateSync, readDateState, trioPart, resolveColumnRoles, statusLabelRole } from "@/domain";
import { useCurrentUser } from "@/features/auth/auth-context";
import { useServices } from "@/features/data/data-context";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { newId, nowIso } from "@/lib/ids";
import { useAutomationNudge } from "@/features/automations/hooks";
import { queryKeys } from "@/lib/query/keys";
import { publishDataChange } from "@/lib/realtime/local-realtime";
import { holdQuery } from "@/lib/query/write-holds";
import { beginUnsavedWork, pauseUnlessLeaving } from "@/lib/unsaved-work";
import type { BoardSnapshot, CreateItemInput, MoveItemInput } from "@/services";
import { clearUndo, offerUndo } from "@/stores/undo-store";

type Updater = (snapshot: BoardSnapshot) => BoardSnapshot;

/**
 * How long a cell's save waits for another change to the same cell. Ticking a
 * box on and off, or stepping through a status, sends the last value only.
 */
export const CELL_SAVE_DELAY_MS = 400;

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** A cell's save, waiting out CELL_SAVE_DELAY_MS for more changes to the same cell. */
interface CellWrite {
  value: ColumnValue;
  reverted?: boolean;
  /** Set once the save has gone; a change after that is a save of its own. */
  sent: boolean;
  promise: Promise<unknown>;
}

/**
 * Optimistic mutations for a single board. Every action patches the cached
 * snapshot immediately, runs the service call, then reconciles by refetching
 * once nothing is left to save. While anything is, the board is held
 * (write-holds): a realtime re-read waits rather than painting the server's
 * older copy over the edits still on their way. A failed save rolls back to
 * the snapshot before it when it was the only one; with others in flight, the
 * read at the end puts back what the server has, so their edits stay.
 */
export function useBoardMutations(boardId: string) {
  const services = useServices();
  const queryClient = useQueryClient();
  const user = useCurrentUser();
  const ws = useWorkspace();
  const key = useMemo(() => queryKeys.boardSnapshot(boardId), [boardId]);
  const pending = useRef(0);
  const cellWrites = useRef(new Map<string, CellWrite>());
  /** Each cell's last save sent: the next one for that cell goes after it, so they land in order. */
  const cellTails = useRef(new Map<string, Promise<unknown>>());
  const nudgeAutomations = useAutomationNudge();

  const invalidateRelated = useCallback(async () => {
    // Ask the server to look at the automation queue now — first, before the
    // snapshot below is awaited. The write has already raised whatever it was
    // going to raise, from a database trigger, so there is nothing to wait for;
    // and the snapshot refetch is the slowest read on the board, so a nudge
    // behind it left a rule firing seconds after the edit it answered.
    //
    // An optimisation and nothing more. The cron driver drains the queue within
    // a minute whether or not this call is made or succeeds. This is only so
    // that somebody watching a board sees their rule fire while they are still
    // looking at it.
    nudgeAutomations();
    await queryClient.invalidateQueries({ queryKey: key });
    // The change is in the activity log now, so Last updated can see it.
    void queryClient.invalidateQueries({ queryKey: ["last-updated", boardId] });
    // A change here may have been mirrored onto linked items on other boards.
    void queryClient.invalidateQueries({ queryKey: ["board-snapshot"], predicate: (q) => q.queryKey[1] !== boardId });
    void queryClient.invalidateQueries({ queryKey: ["item-links"] });
    // Archiving and deleting change what the archive holds, and its count.
    void queryClient.invalidateQueries({ queryKey: ["board-archive"] });
    void queryClient.invalidateQueries({ queryKey: ["board-archive-count"] });
    // Adding, archiving or deleting a task changes how many this board holds.
    // This board's count only: tasks never leave their board, and re-counting
    // every board in the sidebar after each cell edit was a dozen requests apiece.
    void queryClient.invalidateQueries({ queryKey: queryKeys.boardItemCount(boardId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.myWork(ws.workspace.id, user.id) });
    void queryClient.invalidateQueries({ queryKey: ["activity"] });
    void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    publishDataChange({ boardIds: [boardId], kinds: ["board", "items"] });
  }, [queryClient, key, boardId, ws.workspace.id, user.id, nudgeAutomations]);

  /**
   * Applies `updater` optimistically and runs `action`.
   *
   * `reconcile` runs the moment the action resolves, before the refetch. Creators
   * use it to swap their placeholder row for the stored one: against a remote
   * database the refetch is a round-trip away, and until it lands anything acting
   * on the new row (delete it, rename it) would send an id the server never saw.
   */
  const run = useCallback(
    async <T,>(
      updater: Updater | null,
      action: () => Promise<T>,
      errorMessage: string,
      reconcile?: (snapshot: BoardSnapshot, result: T) => BoardSnapshot,
    ): Promise<T | undefined> => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<BoardSnapshot>(key);
      if (updater && previous) queryClient.setQueryData<BoardSnapshot>(key, updater(previous));
      // Doing anything retires the last offer to undo, taken or not; the
      // actions with an inverse make a fresh one once they have succeeded.
      clearUndo();
      pending.current += 1;
      const release = holdQuery(key);
      // Leaving now would cancel the write and lose the change silently.
      const settled = beginUnsavedWork();
      try {
        const result = await action();
        if (reconcile) {
          const current = queryClient.getQueryData<BoardSnapshot>(key);
          if (current) queryClient.setQueryData<BoardSnapshot>(key, reconcile(current, result));
        }
        return result;
      } catch (error) {
        console.error(`[board] ${errorMessage}`, error);
        // Alone, the snapshot from before is exactly what the server has. With
        // other saves on their way it would undo theirs as well; the read when
        // they have landed puts this one back instead.
        if (previous && pending.current === 1) queryClient.setQueryData(key, previous);
        toast.error(errorMessage, { description: error instanceof Error ? error.message : undefined });
        return undefined;
      } finally {
        settled();
        release();
        pending.current -= 1;
        if (pending.current === 0) void invalidateRelated();
      }
    },
    [queryClient, key, invalidateRelated],
  );

  const patchItem = (snapshot: BoardSnapshot, itemId: string, patch: Partial<Item>): BoardSnapshot => ({
    ...snapshot,
    items: snapshot.items.map((i) => (i.id === itemId ? { ...i, ...patch, updatedAt: nowIso() } : i)),
  });

  const upsertValue = (snapshot: BoardSnapshot, itemId: string, columnId: string, value: ColumnValue): BoardSnapshot => {
    const existing = snapshot.values.find((v) => v.itemId === itemId && v.columnId === columnId);
    const record: ItemColumnValue = existing
      ? { ...existing, value, updatedAt: nowIso() }
      : { id: newId(), itemId, columnId, value, updatedAt: nowIso() };
    return {
      ...snapshot,
      values: existing ? snapshot.values.map((v) => (v.id === existing.id ? record : v)) : [...snapshot.values, record],
    };
  };

  // ---- Items ---------------------------------------------------------------

  /**
   * True when this write is what finishes the task: the column marks the new
   * label as done and the item was not already done. Every way of completing a
   * task — the cell picker, the item panel, dragging a kanban card — comes
   * through setValue, so this is the one place that has to notice.
   */
  const completesTask = useCallback(
    (item: Item, column: BoardColumn, value: ColumnValue) => {
      if (column.type !== "STATUS" || column.settings.kind !== "status" || value.type !== "STATUS") return false;
      const doneIds = column.settings.doneLabelIds;
      if (value.labelId === null || !doneIds.includes(value.labelId)) return false;
      const current = queryClient.getQueryData<BoardSnapshot>(key)?.values.find((v) => v.itemId === item.id && v.columnId === column.id)?.value;
      const wasDone = current?.type === "STATUS" && current.labelId !== null && doneIds.includes(current.labelId);
      return !wasDone;
    },
    [queryClient, key],
  );

  /**
   * Writes a cell. No offer to undo: a value is put back by setting it again,
   * in the same cell, and a toast after every edit was noise.
   */
  /**
   * A cell's value: on screen at once, saved after CELL_SAVE_DELAY_MS. More
   * changes to the same cell in that time ride on the same save, and a cell
   * put back the way it was (ticked and unticked) is not saved at all. A
   * cell's saves go one after another: a slow first one cannot land after
   * the second and leave the older value stored.
   */
  /** The latest setValue, for the date follow-ups below to call. */
  const setValueRef = useRef<((item: Item, column: BoardColumn, value: ColumnValue, options?: { reverted?: boolean; sync?: boolean; assetsChecked?: boolean }) => Promise<unknown>) | null>(null);

  /**
   * The new due date when this write moves the task's deadline earlier (its
   * Due date, or its Timeline's end on a board without one), else null: the
   * only writes that can put a task's deadline before its assets'.
   */
  const earlierDeadline = useCallback(
    (item: Item, column: BoardColumn, value: ColumnValue): string | null => {
      const snapshot = queryClient.getQueryData<BoardSnapshot>(key);
      if (!snapshot) return null;
      const trio = dateTrio(snapshot.columns);
      const next = column.id === trio.due?.id && value.type === "DATE" ? value.date : column.id === trio.timeline?.id && !trio.due && value.type === "TIMELINE" ? value.end : null;
      if (!next) return null;
      const now = snapshot.values.find((v) => v.itemId === item.id && v.columnId === column.id)?.value;
      const before = now?.type === "DATE" ? now.date : now?.type === "TIMELINE" ? now.end : null;
      return !before || next < before ? next : null;
    },
    [queryClient, key],
  );

  /**
   * Start day, Due date and Timeline kept in step after one of them changes:
   * the empty ones are filled at once; ones holding another date are offered
   * (date-sync-confirm), and kept as they are on "Keep".
   */
  const followDates = useCallback(
    (item: Item, column: BoardColumn, value: ColumnValue) => {
      const snapshot = queryClient.getQueryData<BoardSnapshot>(key);
      if (!snapshot) return;
      const trio = dateTrio(snapshot.columns);
      const valueOf = (id: string) => (id === column.id ? value : snapshot.values.find((v) => v.itemId === item.id && v.columnId === id)?.value);
      const write = (w: DateWrite) => void setValueRef.current?.(item, w.column, w.value, { sync: false });
      // Nothing changes another date without asking, an empty one included:
      // one question lists every change the edit would bring.
      const offer = (writes: DateWrite[]) => {
        if (writes.length) void askDateSync(item.name, writes).then((yes) => yes && writes.forEach(write));
      };

      // The first move into an under-way status: the server gives an empty
      // Start day today's date, and the board shows it at once. Nobody touched
      // a date, so nothing is asked; the Timeline picker offers the span later.
      if (value.type === "STATUS") {
        const status = resolveColumnRoles(snapshot.columns.filter((c) => !c.removed)).status;
        if (!trio.start || status?.id !== column.id || status.settings.kind !== "status" || statusLabelRole(status.settings, value.labelId) !== "progress") return;
        if (readDateState(trio, valueOf).start) return;
        const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
        const startColumn = trio.start;
        queryClient.setQueryData<BoardSnapshot>(key, (s) => (s ? upsertValue(s, item.id, startColumn.id, { type: "START_DATE", date: today }) : s));
        return;
      }

      // Only a Start day or Due date edit asks about the Timeline. A Timeline
      // edit asks nothing: the Start day and Due date pickers offer its ends.
      if (value.type !== "DATE" && value.type !== "START_DATE") return;
      const part = trioPart(trio, column.id);
      if (part !== "start" && part !== "due") return;
      const plan = planDateSync(trio, readDateState(trio, valueOf), part);
      offer([...plan.fills, ...plan.conflicts]);
    },
    [queryClient, key],
  );

  const setValue = useCallback(
    (item: Item, column: BoardColumn, value: ColumnValue, options?: { reverted?: boolean; sync?: boolean; assetsChecked?: boolean }): Promise<unknown> => {
      // A deadline moved before some of the task's assets: they come forward
      // with it, or nothing is saved (asset-due-confirm). Asked before the
      // cell changes on screen, so "Don't save" leaves it as it was.
      const deadline = options?.assetsChecked ? null : earlierDeadline(item, column, value);
      if (deadline) {
        return (async () => {
          const lines = await queryClient.fetchQuery({ queryKey: queryKeys.itemAssets(item.id), queryFn: () => services.assets.list(item.id), staleTime: 5_000 });
          const later = lines.filter((line) => line.dueDate && line.dueDate > deadline);
          if (later.length > 0) {
            if (!(await askAssetsDueBefore(item.name, deadline, later.length))) return undefined;
            await Promise.all(later.map((line) => services.assets.update(line.id, { dueDate: deadline }, user.id)));
            void queryClient.invalidateQueries({ queryKey: ["item-assets"] });
            void queryClient.invalidateQueries({ queryKey: ["board-snapshot"] });
            void queryClient.invalidateQueries({ queryKey: ["my-assets"] });
          }
          return setValueRef.current?.(item, column, value, { ...options, assetsChecked: true });
        })();
      }
      if (completesTask(item, column, value)) celebrate();
      if (options?.sync !== false) followDates(item, column, value);
      const id = `${item.id}:${column.id}`;
      const waiting = cellWrites.current.get(id);
      if (waiting && !waiting.sent) {
        waiting.value = value;
        waiting.reverted = options?.reverted;
        queryClient.setQueryData<BoardSnapshot>(key, (s) => (s ? upsertValue(s, item.id, column.id, value) : s));
        return waiting.promise;
      }
      const original = queryClient.getQueryData<BoardSnapshot>(key)?.values.find((v) => v.itemId === item.id && v.columnId === column.id)?.value;
      const write: CellWrite = { value, reverted: options?.reverted, sent: false, promise: Promise.resolve() };
      cellWrites.current.set(id, write);
      const before = cellTails.current.get(id) ?? Promise.resolve();
      write.promise = run(
        (s) => upsertValue(s, item.id, column.id, value),
        async () => {
          // The pause ends early if the page is closed, reloaded or hidden.
          await pauseUnlessLeaving(CELL_SAVE_DELAY_MS);
          write.sent = true;
          if (cellWrites.current.get(id) === write) cellWrites.current.delete(id);
          // The cell's previous save first, however it ended.
          await before.catch(() => undefined);
          if (sameValue(write.value, original)) return undefined;
          // The board keeps the dates in step itself (followDates), asking first; the server only fills when nobody can be asked.
          return services.items.setValue(item.id, column.id, write.value, { column, item, board: ws.boardById(boardId)!, users: ws.users, reverted: write.reverted, dateSync: false }, user.id);
        },
        "Could not save the change",
      );
      const tail = write.promise.catch(() => undefined);
      cellTails.current.set(id, tail);
      void tail.then(() => {
        if (cellTails.current.get(id) === tail) cellTails.current.delete(id);
      });
      return write.promise;
    },
    [run, services, ws, boardId, user.id, completesTask, queryClient, key, followDates, earlierDeadline],
  );
  useEffect(() => {
    setValueRef.current = setValue;
  }, [setValue]);


  const writeName = useCallback(
    (itemId: string, name: string) =>
      run(
        (s) => patchItem(s, itemId, { name }),
        () => services.items.renameItem(itemId, name, user.id),
        "Could not rename the item",
      ),
    [run, services, user.id],
  );

  const renameItem = useCallback(
    async (itemId: string, name: string) => {
      const before = queryClient.getQueryData<BoardSnapshot>(key)?.items.find((i) => i.id === itemId)?.name;
      const result = await writeName(itemId, name);
      if (result !== undefined && before !== undefined && before !== name) offerUndo(`Renamed to “${name}”`, () => writeName(itemId, before));
      return result;
    },
    [writeName, queryClient, key],
  );

  const updateDescription = useCallback(
    (itemId: string, description: string | null) =>
      run(
        (s) => patchItem(s, itemId, { description }),
        () => services.items.updateDescription(itemId, description, user.id),
        "Could not save the description",
      ),
    [run, services, user.id],
  );

  /**
   * Sets a task's ticket by hand, or clears it.
   *
   * Not patched optimistically the way a rename is: the workspace may already
   * have given this ticket to something else, and a code shown on the row for
   * half a second before being taken back is worse than one that takes a moment
   * to appear. The service's own words say what was wrong, which for a ticket
   * is always a specific task.
   */
  const setTicket = useCallback(
    (itemId: string, ticket: string | null) =>
      run(
        null,
        () => services.tickets.setTicket(ws.workspace.id, itemId, ticket, user.id),
        "Could not save the ticket",
        // Written into the snapshot the moment the workspace accepts it, rather
        // than waiting for the refetch: the field shows a spinner until this
        // resolves, and without the reconcile it would come back to the old
        // code for as long as the refetch takes.
        (snapshot, saved) => patchItem(snapshot, itemId, { ticket: saved.ticket }),
      ),
    [run, services, ws.workspace.id, user.id],
  );

  /** Gives a task the next ticket in the workspace's series. */
  const assignTicket = useCallback(
    (itemId: string) =>
      run(
        null,
        () => services.tickets.assign(ws.workspace.id, itemId, user.id),
        "Could not issue a ticket",
        (snapshot, saved) => patchItem(snapshot, itemId, { ticket: saved.ticket }),
      ),
    [run, services, ws.workspace.id, user.id],
  );

  const setCover = useCallback(
    (itemId: string, coverUrl: string | null) =>
      run(
        (s) => patchItem(s, itemId, { coverUrl }),
        () => services.items.updateCover(itemId, coverUrl),
        "Could not save the cover",
      ),
    [run, services],
  );

  /**
   * Deletion, with no offer to undo: it asked first and it meant it. Also what
   * undoing an add or a duplicate runs, since the copy has had nothing happen
   * to it yet.
   */
  const removeItems = useCallback(
    (itemIds: string[]) =>
      run(
        (s) => {
          const ids = new Set(itemIds);
          return { ...s, items: s.items.filter((i) => !ids.has(i.id) && !(i.parentItemId && ids.has(i.parentItemId))) };
        },
        () => services.items.deleteItems(boardId, itemIds, user.id),
        "Could not delete items",
      ),
    [run, services, boardId, user.id],
  );

  const createItem = useCallback(
    (input: Omit<CreateItemInput, "boardId">) => {
      const tempId = newId();
      return run(
        (s) => {
          const siblings = s.items.filter((i) => i.groupId === input.groupId && (i.parentItemId ?? null) === (input.parentItemId ?? null));
          const after = input.afterItemId ? siblings.find((i) => i.id === input.afterItemId) : undefined;
          const position = after ? after.position + 0.5 : siblings.length;
          const temp: Item = {
            id: tempId,
            boardId,
            groupId: input.groupId,
            parentItemId: input.parentItemId ?? null,
            name: input.name.trim(),
            description: null,
            position,
            createdBy: user.id,
            archivedAt: null,
            createdAt: nowIso(),
            updatedAt: nowIso(),
          };
          let next: BoardSnapshot = { ...s, items: [...s.items, temp] };
          for (const v of input.values ?? []) next = upsertValue(next, tempId, v.columnId, v.value);
          const status = s.columns.find((c) => c.type === "STATUS");
          if (status?.settings.kind === "status" && status.settings.defaultLabelId && !input.values?.some((v) => v.columnId === status.id)) {
            next = upsertValue(next, tempId, status.id, { type: "STATUS", labelId: status.settings.defaultLabelId });
          }
          return next;
        },
        // The id travels with the request, so the row the user is looking at keeps
        // the identity it was rendered with — no remount, no stale id in a menu.
        () => services.items.createItem({ ...input, boardId, id: tempId }, user.id),
        "Could not create the item",
        (s, item) => ({
          ...s,
          items: s.items.map((i) => (i.id === tempId ? item : i)),
          values: s.values.map((v) => (v.itemId === tempId ? { ...v, itemId: item.id } : v)),
        }),
      ).then((item) => {
        // Nothing has happened to the task yet, so taking it back is a clean
        // delete rather than an archive; the offer is gone the moment anything does.
        if (item) offerUndo(`Added “${item.name}”`, () => removeItems([item.id]));
        return item;
      });
    },
    [run, services, boardId, user.id, removeItems],
  );

  /**
   * Leaving Booked by Form cannot be undone (nothing moves back into it), so
   * it is asked first. True to go ahead: nothing here was in it, or they said yes.
   */
  const leavesIntake = useCallback(
    async (itemIds: readonly string[], toGroupId: string): Promise<boolean> => {
      const snapshot = queryClient.getQueryData<BoardSnapshot>(key);
      if (!snapshot || snapshot.board.system !== "TASK_ALLOCATION") return true;
      const intake = intakeGroupOf(snapshot.groups)?.id;
      if (!intake || toGroupId === intake) return true;
      const leaving = itemIds.filter((id) => snapshot.items.find((i) => i.id === id)?.groupId === intake).length;
      if (leaving === 0) return true;
      const to = snapshot.groups.find((g) => g.id === toGroupId)?.name ?? "another group";
      return askLeaveIntake({ kind: "move", count: leaving, to });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key is derived from boardId
    [queryClient, boardId],
  );

  const moveItem = useCallback(
    async (input: Omit<MoveItemInput, "boardId">) => {
      if (!(await leavesIntake([input.itemId], input.toGroupId))) return undefined;
      return run(
        (s) => {
          const targetOrder = new Map(input.orderedIdsInTargetGroup.map((id, i) => [id, i]));
          const sourceOrder = new Map((input.orderedIdsInSourceGroup ?? []).map((id, i) => [id, i]));
          const moved = s.items.find((i) => i.id === input.itemId);
          return {
            ...s,
            items: s.items.map((i) => {
              if (targetOrder.has(i.id)) return { ...i, groupId: input.toGroupId, position: targetOrder.get(i.id)! };
              if (sourceOrder.has(i.id)) return { ...i, position: sourceOrder.get(i.id)! };
              if (moved && i.parentItemId === moved.id) return { ...i, groupId: input.toGroupId };
              return i;
            }),
          };
        },
        () => services.items.moveItem({ ...input, boardId }, user.id),
        "Could not move the item",
      );
    },
    [run, services, boardId, user.id, leavesIntake],
  );

  const moveToGroup = useCallback(
    (itemIds: string[], toGroupId: string) =>
      run(
        (s) => {
          const ids = new Set(itemIds);
          let next = s.items.filter((i) => i.groupId === toGroupId && !i.parentItemId).reduce((m, i) => Math.max(m, i.position), -1) + 1;
          return {
            ...s,
            items: s.items.map((i) => {
              if (ids.has(i.id)) return { ...i, groupId: toGroupId, position: next++ };
              if (i.parentItemId && ids.has(i.parentItemId)) return { ...i, groupId: toGroupId };
              return i;
            }),
          };
        },
        () => services.items.moveItemsToGroup(boardId, itemIds, toGroupId, user.id),
        "Could not move items",
      ),
    [run, services, boardId, user.id],
  );

  const moveItemsToGroup = useCallback(
    async (itemIds: string[], toGroupId: string) => {
      if (!(await leavesIntake(itemIds, toGroupId))) return undefined;
      // Where each one came from, so a move of items from two groups goes back to two.
      const snapshot = queryClient.getQueryData<BoardSnapshot>(key);
      const from = new Map<string, string[]>();
      for (const id of itemIds) {
        const groupId = snapshot?.items.find((i) => i.id === id)?.groupId;
        if (groupId && groupId !== toGroupId) from.set(groupId, [...(from.get(groupId) ?? []), id]);
      }
      const result = await moveToGroup(itemIds, toGroupId);
      // Nothing goes back into Booked by Form (0159), so a move out of it has no Undo.
      const intake = snapshot ? intakeGroupOf(snapshot.groups)?.id : undefined;
      if (result !== undefined && from.size > 0 && !(intake && from.has(intake))) {
        const groupName = snapshot?.groups.find((g) => g.id === toGroupId)?.name ?? "another group";
        offerUndo(itemIds.length === 1 ? `Moved to ${groupName}` : `${itemIds.length} items moved to ${groupName}`, async () => {
          for (const [groupId, ids] of from) await moveToGroup(ids, groupId);
        });
      }
      return result;
    },
    [moveToGroup, queryClient, key, leavesIntake],
  );

  /** Puts archived items back, silently: the inverse of archiving, and only ever run as one. */
  const restoreItems = useCallback(
    (itemIds: string[]) => run(null, () => services.items.restoreItems(itemIds, user.id), "Could not restore items"),
    [run, services, user.id],
  );

  const archiveItems = useCallback(
    async (itemIds: string[], options?: { links?: ArchiveLinkPolicy }) => {
      const result = await run(
        (s) => {
          const ids = new Set(itemIds);
          return { ...s, items: s.items.filter((i) => !ids.has(i.id) && !(i.parentItemId && ids.has(i.parentItemId))) };
        },
        () => services.items.archiveItems(boardId, itemIds, user.id, options),
        "Could not archive items",
      );
      // Anything a cascade archived on other boards stays archived: the offer
      // is about what was chosen here, and Archived items has the rest.
      if (result !== undefined) offerUndo(itemIds.length === 1 ? "Item archived" : `${itemIds.length} items archived`, () => restoreItems(itemIds));
      return result;
    },
    [run, services, boardId, user.id, restoreItems],
  );

  const deleteItems = useCallback(
    async (itemIds: string[]) => {
      const result = await removeItems(itemIds);
      if (result !== undefined) toast.success(itemIds.length === 1 ? "Item deleted" : `${itemIds.length} items deleted`);
      return result;
    },
    [removeItems],
  );

  const duplicateItem = useCallback(
    async (itemId: string) => {
      const copy = await run(null, () => services.items.duplicateItem(itemId, user.id), "Could not duplicate the item");
      if (copy) offerUndo(`Duplicated as “${copy.name}”`, () => removeItems([copy.id]));
      return copy;
    },
    [run, services, user.id, removeItems],
  );

  const reorderSubitems = useCallback(
    (orderedIds: string[]) =>
      run(
        (s) => {
          const order = new Map(orderedIds.map((id, i) => [id, i]));
          return { ...s, items: s.items.map((i) => (order.has(i.id) ? { ...i, position: order.get(i.id)! } : i)) };
        },
        () => services.items.reorderSubitems(orderedIds),
        "Could not reorder subitems",
      ),
    [run, services],
  );

  // ---- Groups --------------------------------------------------------------

  const createGroup = useCallback(
    (name: string, position?: number) => {
      const tempId = newId();
      return run(
        (s) => {
          const temp: BoardGroup = {
            id: tempId,
            boardId,
            name: name.trim() || "New group",
            color: "blue",
            position: position ?? s.groups.length,
            collapsed: false,
            createdAt: nowIso(),
          };
          const groups = [...s.groups];
          if (position !== undefined) {
            groups.forEach((g) => {
              if (g.position >= position) g.position += 1;
            });
          }
          return { ...s, groups: [...groups, temp] };
        },
        () => services.boards.createGroup(boardId, name, user.id, position, tempId),
        "Could not create the group",
        (s, group) => ({ ...s, groups: s.groups.map((g) => (g.id === tempId ? group : g)) }),
      );
    },
    [run, services, boardId, user.id],
  );

  const updateGroup = useCallback(
    (groupId: string, patch: Partial<Pick<BoardGroup, "name" | "color" | "collapsed">>) =>
      run(
        (s) => ({ ...s, groups: s.groups.map((g) => (g.id === groupId ? { ...g, ...patch } : g)) }),
        () => services.boards.updateGroup(groupId, patch, user.id),
        "Could not update the group",
      ),
    [run, services, user.id],
  );

  const reorderGroups = useCallback(
    (orderedIds: string[]) =>
      run(
        (s) => {
          // Booked by Form stays first on Task Allocation, here as in the service.
          const order = new Map(pinIntakeFirst(orderedIds, s.groups, s.board.system).map((id, i) => [id, i]));
          return { ...s, groups: s.groups.map((g) => ({ ...g, position: order.get(g.id) ?? g.position })) };
        },
        () => services.boards.reorderGroups(boardId, orderedIds),
        "Could not reorder groups",
      ),
    [run, services, boardId],
  );

  const duplicateGroup = useCallback(
    (groupId: string) =>
      run(
        null,
        async () => {
          await services.boards.duplicateGroup(groupId, user.id);
          toast.success("Group duplicated");
        },
        "Could not duplicate the group",
      ),
    [run, services, user.id],
  );

  const deleteGroup = useCallback(
    (groupId: string) =>
      run(
        (s) => ({ ...s, groups: s.groups.filter((g) => g.id !== groupId), items: s.items.filter((i) => i.groupId !== groupId) }),
        async () => {
          await services.boards.deleteGroup(groupId, user.id);
          toast.success("Group deleted");
        },
        "Could not delete the group",
      ),
    [run, services, user.id],
  );

  // ---- Columns -------------------------------------------------------------

  /**
   * Adds a column at the end, or directly after `afterColumnId` when the request
   * came from a column's own menu.
   */
  const addColumn = useCallback(
    (name: string, type: ColumnType, options?: { afterColumnId?: string }) => {
      const afterId = options?.afterColumnId;
      const optimisticId = newId();
      return run(
        (s) => {
          // A special column taken off the board comes back, the one it had,
          // rather than a second one being started (see BoardService.addColumn).
          const off = isSystemColumnType(type) ? s.columns.find((c) => c.type === type && c.removed) : undefined;
          const draft: BoardColumn = off ? { ...off, removed: false, hidden: false } : {
            id: optimisticId,
            boardId,
            name,
            type,
            settings: defaultSettingsFor(type),
            position: s.columns.length,
            width: DEFAULT_COLUMN_WIDTHS[type],
            hidden: false,
            createdAt: nowIso(),
          };
          const ordered = [...s.columns].filter((c) => c.id !== off?.id).sort((a, b) => a.position - b.position);
          const at = afterId ? ordered.findIndex((c) => c.id === afterId) : -1;
          if (at === -1) ordered.push(draft);
          else ordered.splice(at + 1, 0, draft);
          return { ...s, columns: ordered.map((c, i) => ({ ...c, position: i })) };
        },
        async () => {
          const created = await services.boards.addColumn({ boardId, name, type, id: optimisticId });
          if (!afterId) return created;
          const previous = queryClient.getQueryData<BoardSnapshot>(key);
          const ordered = [...(previous?.columns ?? [])].sort((a, b) => a.position - b.position).map((c) => c.id);
          const withoutNew = ordered.filter((id) => id !== created.id && id !== optimisticId);
          const at = withoutNew.indexOf(afterId);
          if (at === -1) return created;
          withoutNew.splice(at + 1, 0, created.id);
          await services.boards.reorderColumns(boardId, withoutNew);
          return created;
        },
        "Could not add the column",
        (s, column) => ({ ...s, columns: s.columns.map((c) => (c.id === optimisticId || c.id === column.id ? { ...column, position: c.position } : c)) }),
      );
    },
    [run, services, boardId, queryClient, key],
  );

  const updateColumn = useCallback(
    (columnId: string, patch: Partial<Pick<BoardColumn, "name" | "width" | "hidden" | "hiddenInPanel">> & { settings?: ColumnSettings }) =>
      run(
        (s) => ({ ...s, columns: s.columns.map((c) => (c.id === columnId ? { ...c, ...patch } : c)) }),
        () => services.boards.updateColumn(columnId, patch),
        "Could not update the column",
      ),
    [run, services],
  );

  /**
   * Hands a job to a column, taking it off whichever column held it. The
   * optimistic update does the same, so the board never shows two columns
   * claiming one job for the length of a round trip.
   */
  const setColumnRole = useCallback(
    (columnId: string, role: ColumnRole | null) =>
      run(
        (s) => ({ ...s, columns: s.columns.map((c) => (c.id === columnId ? { ...c, role } : role && c.role === role ? { ...c, role: null } : c)) }),
        () => services.boards.setColumnRole(columnId, role),
        "Could not change what this column is used for",
      ),
    [run, services],
  );

  /**
   * Saves a TAGS column's palette. Values store tag names, so a rename or a
   * removal has to be applied to every item that used the old tag.
   */
  const updateColumnTags = useCallback(
    async (columnId: string, options: TagOption[], renames: Record<string, string>) => {
      const snapshot = queryClient.getQueryData<BoardSnapshot>(key);
      const column = snapshot?.columns.find((c) => c.id === columnId);
      const kept = new Set(options.map((o) => o.name));
      const remap = (tags: string[]) => {
        const next: string[] = [];
        for (const tag of tags) {
          const renamed = renames[tag] ?? tag;
          if (!kept.has(renamed) || next.includes(renamed)) continue;
          next.push(renamed);
        }
        return next;
      };
      const affected = (snapshot?.values ?? []).filter((entry) => {
        if (entry.columnId !== columnId || entry.value.type !== "TAGS") return false;
        const tags = entry.value.tags;
        const next = remap(tags);
        return next.length !== tags.length || next.some((t, i) => t !== tags[i]);
      });

      await run(
        (s) => ({
          ...s,
          columns: s.columns.map((c) => (c.id === columnId ? { ...c, settings: { kind: "tags", options } } : c)),
          values: s.values.map((entry) =>
            entry.columnId === columnId && entry.value.type === "TAGS" ? { ...entry, value: { type: "TAGS", tags: remap(entry.value.tags) } } : entry,
          ),
        }),
        async () => {
          await services.boards.updateColumn(columnId, { settings: { kind: "tags", options } });
          if (!column) return;
          const board = ws.boardById(boardId);
          for (const entry of affected) {
            if (entry.value.type !== "TAGS") continue;
            const item = snapshot?.items.find((i) => i.id === entry.itemId);
            if (!item || !board) continue;
            await services.items.setValue(
              entry.itemId,
              columnId,
              { type: "TAGS", tags: remap(entry.value.tags) },
              { column, item, board, users: ws.users },
              user.id,
            );
          }
        },
        "Could not save the tags",
      );
    },
    [run, services, queryClient, key, boardId, ws, user.id],
  );

  const reorderColumns = useCallback(
    (orderedIds: string[]) =>
      run(
        (s) => {
          const order = new Map(orderedIds.map((id, i) => [id, i]));
          return { ...s, columns: s.columns.map((c) => ({ ...c, position: order.get(c.id) ?? c.position })) };
        },
        () => services.boards.reorderColumns(boardId, orderedIds),
        "Could not reorder columns",
      ),
    [run, services, boardId],
  );

  const deleteColumn = useCallback(
    (columnId: string) =>
      run(
        (s) => {
          // A special column only leaves the board: its values stay for when it comes back.
          const special = s.columns.some((c) => c.id === columnId && isSystemColumnType(c.type));
          if (special) return { ...s, columns: s.columns.map((c) => (c.id === columnId ? { ...c, removed: true, hidden: false } : c)) };
          return { ...s, columns: s.columns.filter((c) => c.id !== columnId), values: s.values.filter((v) => v.columnId !== columnId) };
        },
        async () => {
          const special = queryClient.getQueryData<BoardSnapshot>(key)?.columns.some((c) => c.id === columnId && isSystemColumnType(c.type));
          await services.boards.deleteColumn(columnId);
          toast.success(special ? "Column removed from the board" : "Column deleted");
        },
        "Could not delete the column",
      ),
    [run, services, queryClient, key],
  );

  return useMemo(
    () => ({
      setValue,
      renameItem,
      updateDescription,
      setTicket,
      assignTicket,
      setCover,
      createItem,
      moveItem,
      moveItemsToGroup,
      archiveItems,
      deleteItems,
      duplicateItem,
      reorderSubitems,
      createGroup,
      updateGroup,
      reorderGroups,
      duplicateGroup,
      deleteGroup,
      addColumn,
      updateColumn,
      setColumnRole,
      updateColumnTags,
      reorderColumns,
      deleteColumn,
    }),
    [
      setValue,
      renameItem,
      updateDescription,
      setTicket,
      assignTicket,
      setCover,
      createItem,
      moveItem,
      moveItemsToGroup,
      archiveItems,
      deleteItems,
      duplicateItem,
      reorderSubitems,
      createGroup,
      updateGroup,
      reorderGroups,
      duplicateGroup,
      deleteGroup,
      addColumn,
      updateColumn,
      setColumnRole,
      updateColumnTags,
      reorderColumns,
      deleteColumn,
    ],
  );
}

export type BoardMutations = ReturnType<typeof useBoardMutations>;
