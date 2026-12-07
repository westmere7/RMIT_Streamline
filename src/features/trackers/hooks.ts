"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import { toast } from "sonner";
import type { AssetRole, Tracker, TrackerAssetMapping, TrackerSheet } from "@/domain";
import { mergeSheets, trackerPeople } from "@/domain";
import { useCurrentUser } from "@/features/auth/auth-context";
import { useServices } from "@/features/data/data-context";
import { canSeeTeamId } from "@/lib/permissions/permissions";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { queryKeys } from "@/lib/query/keys";
import { publishDataChange } from "@/lib/realtime/local-realtime";
import { useRealtime, type RealtimeBinding } from "@/lib/realtime/use-realtime";
import { onServerRecovered } from "@/lib/server-status";
import { beginUnsavedWork, onLeaving } from "@/lib/unsaved-work";
import type { CreateTrackerInput } from "@/services";

export function useTrackers() {
  const services = useServices();
  const ws = useWorkspace();
  return useQuery({
    queryKey: queryKeys.trackers(ws.workspace.id),
    queryFn: () => services.trackers.list(ws.workspace.id),
    staleTime: 10_000,
    // Hidden with a team that keeps to itself (policies/0028 does the same on
    // Supabase; this covers the local store and "view as").
    select: (rows) => rows.filter((row) => canSeeTeamId(ws.permissions, row.teamId)),
  });
}

export function useTracker(trackerId: string | null) {
  const services = useServices();
  return useQuery({
    queryKey: queryKeys.tracker(trackerId ?? ""),
    queryFn: () => services.trackers.get(trackerId!),
    enabled: !!trackerId,
    staleTime: 10_000,
  });
}

export function useTrackerSheets(trackerId: string | null) {
  const services = useServices();
  return useQuery({
    queryKey: queryKeys.trackerSheets(trackerId ?? ""),
    queryFn: () => services.trackers.listSheets(trackerId!),
    enabled: !!trackerId,
    staleTime: 10_000,
  });
}

/**
 * Keeps an open tracker in step with whoever else has it open.
 *
 * The sheets of one tracker only: a sheet saves as the typing stops, so an
 * unfiltered subscription would put every tracker in the workspace on the wire
 * every time anyone touched any of them. The list in the sidebar rides on the
 * workspace channel instead, which hears about the trackers themselves.
 *
 * A remote sheet only replaces what is on screen while nothing local is
 * pending — `useSheetEditor` holds the draft until its own save lands — so this
 * cannot take an edit out from under someone mid-keystroke.
 */
export function useTrackerRealtime(trackerId: string | null): void {
  const bindings = React.useMemo<RealtimeBinding[]>(() => {
    if (!trackerId) return [];
    return [
      { table: "trackers", filter: `id=eq.${trackerId}`, keys: [queryKeys.tracker(trackerId), ["trackers"]] },
      { table: "tracker_sheets", filter: `tracker_id=eq.${trackerId}`, keys: [queryKeys.trackerSheets(trackerId)] },
    ];
  }, [trackerId]);
  // A sheet is saved as one row, and a long edit saves every few seconds;
  // wait out the run rather than re-reading the sheet between saves.
  useRealtime(trackerId ? `tracker:${trackerId}` : null, bindings, { coalesceMs: 1_000, minIntervalMs: 5_000 });
}

export function useTrackerMutations() {
  const services = useServices();
  const queryClient = useQueryClient();
  const user = useCurrentUser();
  const ws = useWorkspace();

  const settle = async () => {
    await queryClient.invalidateQueries({ queryKey: ["trackers"] });
    void queryClient.invalidateQueries({ queryKey: ["tracker"] });
    void queryClient.invalidateQueries({ queryKey: ["tracker-sheets"] });
    // A deleted or unlinked sheet takes its task's lines with it.
    void queryClient.invalidateQueries({ queryKey: ["item-assets"] });
    void queryClient.invalidateQueries({ queryKey: ["board-assets"] });
    void queryClient.invalidateQueries({ queryKey: ["item-tracker-sheet"] });
    publishDataChange({ kinds: ["trackers"] });
  };
  const fail = (title: string) => (error: unknown) => toast.error(title, { description: error instanceof Error ? error.message : undefined });

  const create = useMutation({
    mutationFn: (input: Omit<CreateTrackerInput, "workspaceId">) => services.trackers.create({ ...input, workspaceId: ws.workspace.id }, user.id),
    onError: fail("Could not create the spreadsheet"),
    onSettled: settle,
  });
  const update = useMutation({
    mutationFn: ({ trackerId, patch }: { trackerId: string; patch: Partial<Pick<Tracker, "name" | "description" | "teamId">> }) => services.trackers.update(trackerId, patch),
    onError: fail("Could not update the spreadsheet"),
    onSettled: settle,
  });
  const remove = useMutation({
    mutationFn: ({ trackerId, keepAssets }: { trackerId: string; keepAssets?: boolean }) => services.trackers.delete(trackerId, user.id, { keepAssets }),
    onSuccess: () => toast.success("Spreadsheet deleted"),
    onError: fail("Could not delete the spreadsheet"),
    onSettled: settle,
  });
  const duplicate = useMutation({
    mutationFn: (trackerId: string) => services.trackers.duplicate(trackerId, user.id),
    onSuccess: () => toast.success("Spreadsheet duplicated"),
    onError: fail("Could not duplicate the spreadsheet"),
    onSettled: settle,
  });
  const moveSheet = useMutation({
    mutationFn: ({ sheetId, delta }: { sheetId: string; delta: -1 | 1 }) => services.trackers.moveSheet(sheetId, delta),
    onError: fail("Could not move the sheet"),
    onSettled: settle,
  });
  const addSheet = useMutation({
    mutationFn: ({ trackerId, name, layout, copyOf }: { trackerId: string; name: string; layout: "campaign" | "blank" | "copy" | "duplicate"; copyOf?: string }) =>
      services.trackers.addSheet(trackerId, name, layout, copyOf),
    onError: fail("Could not add the sheet"),
    onSettled: settle,
  });
  const renameSheet = useMutation({
    mutationFn: ({ sheetId, name }: { sheetId: string; name: string }) => services.trackers.renameSheet(sheetId, name),
    onError: fail("Could not rename the sheet"),
    onSettled: settle,
  });
  const deleteSheet = useMutation({
    mutationFn: ({ sheetId, keepAssets }: { sheetId: string; keepAssets?: boolean }) => services.trackers.deleteSheet(sheetId, user.id, { keepAssets }),
    onError: fail("Could not delete the sheet"),
    onSettled: settle,
  });
  const reorderSheets = useMutation({
    mutationFn: ({ trackerId, orderedIds }: { trackerId: string; orderedIds: string[] }) => services.trackers.reorderSheets(trackerId, orderedIds),
    onError: fail("Could not reorder sheets"),
    onSettled: settle,
  });
  const importSheets = useMutation({
    mutationFn: async ({ trackerId, file }: { trackerId: string; file: File }) => {
      const { workbookToSheets } = await import("@/services/tracker-xlsx");
      const parsed = await workbookToSheets(await file.arrayBuffer());
      if (parsed.sheets.length === 0) throw new Error("No tables were found in that workbook.");
      const created: TrackerSheet[] = [];
      for (const draft of parsed.sheets) created.push(await services.repos.trackers.createSheet({ ...draft, trackerId }));
      return { created, skipped: parsed.skipped };
    },
    onSuccess: ({ created, skipped }) =>
      toast.success(`Imported ${created.length} sheet${created.length === 1 ? "" : "s"}`, { description: skipped.length ? `Skipped (no table found): ${skipped.join(", ")}` : undefined }),
    onError: fail("Could not import the workbook"),
    onSettled: settle,
  });

  return { create, update, remove, duplicate, addSheet, moveSheet, renameSheet, deleteSheet, reorderSheets, importSheets };
}

/**
 * Linking a sheet to a task, changing how its rows read, and letting go. Each
 * rewrites the task's asset lines, so the task's views refresh with the sheet.
 */
export function useSheetAssetMutations() {
  const services = useServices();
  const queryClient = useQueryClient();
  const user = useCurrentUser();
  const settle = (trackerId: string) => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.trackerSheets(trackerId) });
    void queryClient.invalidateQueries({ queryKey: ["item-assets"] });
    void queryClient.invalidateQueries({ queryKey: ["board-assets"] });
    void queryClient.invalidateQueries({ queryKey: ["tracker-sheet-item"] });
    void queryClient.invalidateQueries({ queryKey: ["item-tracker-sheet"] });
    publishDataChange({ kinds: ["trackers", "items", "assets"] });
  };
  const fail = (title: string) => (error: unknown) => toast.error(title, { description: error instanceof Error ? error.message : undefined });
  const link = useMutation({
    mutationFn: ({ sheetId, itemId, mapping, moveAssets, setUpColumns, assetTypes, clearRows }: { sheetId: string; trackerId: string; itemId: string; mapping: TrackerAssetMapping; moveAssets?: boolean; setUpColumns?: boolean; assetTypes?: string[]; clearRows?: boolean }) =>
      services.trackers.linkSheet(sheetId, itemId, mapping, user.id, { moveAssets, setUpColumns, assetTypes, clearRows }),
    onSuccess: ({ sync, moved }) =>
      toast.success("The sheet now holds the task's assets", {
        description: moved > 0 ? `${moved} of the task's asset${moved === 1 ? "" : "s"} moved into the sheet.` : sync ? `${sync.added} asset${sync.added === 1 ? "" : "s"} added to the task.` : undefined,
      }),
    onError: fail("Could not use the sheet for that task"),
    onSettled: (_data, _error, { trackerId }) => settle(trackerId),
  });
  const setMapping = useMutation({
    mutationFn: ({ sheetId, mapping }: { sheetId: string; trackerId: string; mapping: TrackerAssetMapping }) => services.trackers.setAssetMapping(sheetId, mapping, user.id),
    onError: fail("Could not save the asset settings"),
    onSettled: (_data, _error, { trackerId }) => settle(trackerId),
  });
  /** Section or channel labels typed as rows, made into bands. */
  const bandRows = useMutation({
    mutationFn: ({ sheetId, rowIds }: { sheetId: string; trackerId: string; rowIds: string[] }) => services.trackers.bandRows(sheetId, rowIds, user.id),
    onError: fail("Could not make those rows headings"),
    onSettled: (_data, _error, { trackerId }) => settle(trackerId),
  });
  /** A column made to fit a part: the cells it cannot read cleared, its type changed when that cannot hold the part. */
  const fitColumn = useMutation({
    mutationFn: ({ sheetId, columnId, role }: { sheetId: string; trackerId: string; columnId: string; role: Exclude<AssetRole, "spec"> }) => services.trackers.fitAssetColumn(sheetId, columnId, role, user.id, trackerPeople()),
    onSuccess: ({ sheet }, { trackerId }) => queryClient.setQueryData<TrackerSheet[]>(queryKeys.trackerSheets(trackerId), (old) => old?.map((s) => (s.id === sheet.id ? sheet : s))),
    onError: fail("Could not change the column"),
    onSettled: (_data, _error, { trackerId }) => settle(trackerId),
  });
  /** A column for a part the sheet has none for; the settings then point the part at it. */
  const addColumn = useMutation({
    mutationFn: ({ sheetId, role, options }: { sheetId: string; trackerId: string; role: Exclude<AssetRole, "spec">; options?: string[] }) => services.trackers.addAssetColumn(sheetId, role, user.id, options),
    onSuccess: ({ sheet }, { trackerId }) => queryClient.setQueryData<TrackerSheet[]>(queryKeys.trackerSheets(trackerId), (old) => old?.map((s) => (s.id === sheet.id ? sheet : s))),
    onError: fail("Could not add the column"),
    onSettled: (_data, _error, { trackerId }) => settle(trackerId),
  });
  const unlink = useMutation({
    mutationFn: ({ sheetId, keepAssets }: { sheetId: string; trackerId: string; keepAssets?: boolean }) => services.trackers.unlinkSheet(sheetId, user.id, { keepAssets }),
    onSuccess: (_sheet, { keepAssets }) => toast.success(keepAssets ? "Unlinked. The assets stay on the task as its own." : "Unlinked. The task no longer counts this sheet's rows."),
    onError: fail("Could not unlink the sheet"),
    onSettled: (_data, _error, { trackerId }) => settle(trackerId),
  });
  /** The task's own lines moved into the sheet that holds its assets. */
  const moveIn = useMutation({
    mutationFn: ({ sheetId, lineIds }: { sheetId: string; trackerId: string; lineIds?: string[] }) => services.trackers.moveTaskAssetsIntoSheet(sheetId, user.id, { lineIds }),
    onSuccess: ({ moved, kept }) =>
      toast.success(`${moved} ${moved === 1 ? "asset" : "assets"} moved into the sheet`, { description: kept ? `${kept} stayed where ${kept === 1 ? "it was" : "they were"}: changed meanwhile, or on a task you can't edit.` : undefined }),
    onError: fail("Could not move the assets"),
    onSettled: (_data, _error, { trackerId }) => settle(trackerId),
  });
  return { link, setMapping, unlink, addColumn, bandRows, fitColumn, moveIn };
}

/** The sheet holding a task's assets, for the task's Assets tab. */
export function useItemTrackerSheet(itemId: string | null) {
  const services = useServices();
  return useQuery({
    queryKey: ["item-tracker-sheet", itemId ?? ""],
    queryFn: () => services.trackers.sheetForItem(itemId!),
    enabled: !!itemId,
    staleTime: 10_000,
  });
}

/** Downloads the tracker as .xlsx. */
export async function exportTrackerToFile(tracker: Tracker, sheets: TrackerSheet[]): Promise<void> {
  const { sheetsToWorkbook } = await import("@/services/tracker-xlsx");
  const bytes = await sheetsToWorkbook(tracker.name, sheets);
  downloadBlob(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${safeFilename(tracker.name)}.xlsx`);
}

/** Downloads one sheet as .csv, for anything that is not Excel. */
export async function exportSheetToCsv(tracker: Tracker, sheet: TrackerSheet): Promise<void> {
  const { sheetToCsv } = await import("@/features/trackers/grid-model");
  downloadBlob(new Blob([sheetToCsv(sheet)], { type: "text/csv;charset=utf-8" }), `${safeFilename(tracker.name)} - ${safeFilename(sheet.name)}.csv`);
}

function safeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, "-").trim() || "spreadsheet";
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Local editing state for one sheet: edits apply instantly, history supports
 * undo/redo, and the document is saved once editing pauses (SAVE_IDLE_MS), or
 * every SAVE_MAX_WAIT_MS during a long run of edits.
 *
 * Saving is careful because several people can have one sheet open. Each save
 * is written only if the sheet is still the version this editor started from
 * (`base`); when somebody else saved in between, their version is merged with
 * this one, cell by cell (mergeSheets), and saved again. A version arriving
 * over realtime while anything here is unsaved is held, not shown: the next
 * save meets it and merges it, so the screen never changes under the person
 * editing. Nothing unsaved, it is shown as it is. Nobody's typing is lost.
 *
 * Mount the caller with `key={sheet.id}` (see SheetEditorProvider): the hook
 * assumes it lives for exactly one sheet.
 */
/** How long editing must pause before the sheet saves. */
const SAVE_IDLE_MS = 2_000;
/** The longest a run of edits waits for a save. */
const SAVE_MAX_WAIT_MS = 10_000;
/** Tries a save makes before it waits a while: each one lost to somebody else's save merges theirs in first. */
const SAVE_ATTEMPTS = 8;
/** Rounds of those it goes on trying, on its own, before it says it could not save. */
const CONTENDED_ROUNDS = 5;

/** How long to wait before trying again after the `attempt`-th lost race: growing, and random, so savers spread out. */
function conflictBackoff(attempt: number): number {
  const ceiling = Math.min(3_000, 120 * 2 ** Math.min(attempt, 5));
  return Math.round(ceiling / 2 + Math.random() * (ceiling / 2));
}

export function useSheetEditor(sheet: TrackerSheet | undefined, canEdit: boolean) {
  const services = useServices();
  const queryClient = useQueryClient();
  const user = useCurrentUser();
  const [draft, setDraft] = React.useState<TrackerSheet | undefined>(sheet);
  // Bookkeeping, not render inputs: one stable mutable object (never replaced)
  // keeps the history, the versions and the save loop out of React's cycle.
  const storeRef = React.useRef({
    past: [] as TrackerSheet[],
    future: [] as TrackerSheet[],
    dirty: false,
    /** What is on screen; every edit starts from this, never from a stale closure. */
    current: sheet,
    /** The server version `current` was built on. */
    base: sheet,
    timer: null as number | null,
    running: false,
    again: false,
    settled: null as (() => void) | null,
    failed: false,
    /** When the oldest unsaved edit was made. */
    pendingSince: null as number | null,
    /** A version from elsewhere that arrived while this had unsaved edits. */
    held: null as TrackerSheet | null,
    /** Rounds of saving lost to other people's saves in a row (see run). */
    contended: 0,
    retry: null as number | null,
  });
  const [saving, setSaving] = React.useState<"idle" | "pending" | "saving" | "error">("idle");

  const show = React.useCallback(
    (next: TrackerSheet) => {
      const store = storeRef.current;
      store.current = next;
      setDraft(next);
    },
    [],
  );

  /** Shows a newer version from elsewhere, once nothing here is unsaved or on its way. */
  const takeRemote = React.useCallback(
    (remote: TrackerSheet) => {
      const store = storeRef.current;
      if (!store.base || remote.updatedAt <= store.base.updatedAt) return;
      if (store.dirty || store.running || store.timer) {
        // Held for the save, which merges it: nothing moves while someone is editing.
        if (!store.held || remote.updatedAt > store.held.updatedAt) store.held = remote;
        return;
      }
      store.held = null;
      store.base = remote;
      show(remote);
    },
    [show],
  );

  React.useEffect(() => {
    if (sheet) takeRemote(sheet);
  }, [sheet, takeRemote]);

  // The save tries again by itself after losing a round of races; its own name is not yet there for it inside.
  const retryRef = React.useRef<() => Promise<void>>(async () => undefined);
  const run = React.useCallback(async () => {
      const store = storeRef.current;
    store.timer = null;
    if (store.running) {
      store.again = true;
      return;
    }
    store.running = true;
    store.pendingSince = null;
    setSaving("saving");
    let contended = false;
    try {
      for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt++) {
        const mine = store.current;
        const base = store.base;
        if (!mine || !base) return;
        const result = await services.trackers.saveSheetDraft(mine.id, { columns: mine.columns, rows: mine.rows, frozenColumns: mine.frozenColumns }, base.updatedAt, user.id);
        if ("conflict" in result) {
          // Somebody saved first: take their changes in and try again on top of them,
          // after a short wait of a random length, longer each time, so a team saving
          // in the same moment spreads out rather than colliding again.
          const merged = mergeSheets(base, store.current ?? mine, result.conflict);
          store.base = result.conflict;
          show({ ...merged, updatedAt: result.conflict.updatedAt, name: result.conflict.name, itemId: result.conflict.itemId, assetMapping: result.conflict.assetMapping });
          if (attempt < SAVE_ATTEMPTS - 1) await new Promise((resolve) => window.setTimeout(resolve, conflictBackoff(attempt)));
          continue;
        }
        store.contended = 0;
        store.base = result.sheet;
        // Typing that arrived while this was on the wire is still unsaved.
        const caughtUp = store.current === mine;
        if (caughtUp) store.dirty = false;
        store.failed = false;
        queryClient.setQueryData<TrackerSheet[]>(queryKeys.trackerSheets(mine.trackerId), (old) => old?.map((s) => (s.id === result.sheet.id ? result.sheet : s)));
        if (result.sync && result.sync.added + result.sync.updated + result.sync.removed > 0) {
          void queryClient.invalidateQueries({ queryKey: ["item-assets"] });
          void queryClient.invalidateQueries({ queryKey: ["board-assets"] });
          // "assets" too: a task open in another tab lists these lines, and only that kind refreshes them there.
          publishDataChange({ kinds: ["items", "assets"] });
        }
        if (result.syncError) toast.error("The sheet saved, but its task's assets could not be updated", { description: result.syncError });
        publishDataChange({ kinds: ["trackers"] });
        if (!caughtUp) store.again = true;
        setSaving(store.again || store.timer ? "pending" : "idle");
        return;
      }
      // Lost every race this round: still unsaved, and tried again shortly on its own (a few rounds), not left for the next edit.
      store.contended += 1;
      if (store.contended <= CONTENDED_ROUNDS) {
        contended = true;
        setSaving("saving");
        if (store.retry) window.clearTimeout(store.retry);
        store.retry = window.setTimeout(() => {
          store.retry = null;
          void retryRef.current();
        }, conflictBackoff(SAVE_ATTEMPTS + store.contended));
        return;
      }
      store.contended = 0;
      throw new Error("The sheet kept changing while saving. Your changes are still here; they will save on the next edit.");
    } catch (error) {
      store.failed = true;
      setSaving("error");
      toast.error("Could not save the sheet", { description: error instanceof Error ? error.message : undefined });
    } finally {
      store.running = false;
      if (store.again && !contended) {
        store.again = false;
        if (!store.failed) void run();
      }
      if (!contended && !store.running && !store.timer && !store.dirty) {
        store.settled?.();
        store.settled = null;
        // What arrived from elsewhere meanwhile, if the save did not already take it in.
        const held = store.held;
        store.held = null;
        if (held) takeRemote(held);
      }
    }
  }, [services, queryClient, show, takeRemote, user.id]);
  React.useEffect(() => {
    retryRef.current = run;
  }, [run]);

  const schedule = React.useCallback(() => {
      const store = storeRef.current;
    if (store.timer) window.clearTimeout(store.timer);
    setSaving("pending");
    // The sheet waits for editing to pause before it saves (and no longer than
    // SAVE_MAX_WAIT_MS in a long run), so an edit lives in memory for a few
    // seconds: hold the unload guard for that whole time.
    store.settled ??= beginUnsavedWork();
    const now = Date.now();
    store.pendingSince ??= now;
    const wait = Math.max(0, Math.min(SAVE_IDLE_MS, store.pendingSince + SAVE_MAX_WAIT_MS - now));
    store.timer = window.setTimeout(() => void run(), wait);
  }, [run]);

  React.useEffect(
    () =>
      onServerRecovered(() => {
        const store = storeRef.current;
        if (store.failed && store.dirty) schedule();
      }),
    [schedule],
  );

  // Closing, reloading or hiding the page sends the waiting save at once.
  React.useEffect(
    () =>
      onLeaving(() => {
        const store = storeRef.current;
        if (!store.timer) return;
        window.clearTimeout(store.timer);
        void run();
      }),
    [run],
  );

  const apply = React.useCallback(
    (next: TrackerSheet) => {
      const store = storeRef.current;
      store.dirty = true;
      show(next);
      schedule();
    },
    [schedule, show],
  );

  const commit = React.useCallback(
    (updater: (current: TrackerSheet) => TrackerSheet) => {
      const store = storeRef.current;
      if (!canEdit) return;
      const current = store.current;
      if (!current) return;
      const next = updater(current);
      if (next === current) return;
      store.past = [...store.past.slice(-49), current];
      store.future = [];
      apply(next);
    },
    [canEdit, apply],
  );

  const undo = React.useCallback(() => {
      const store = storeRef.current;
    const current = store.current;
    const previous = store.past.pop();
    if (!canEdit || !current || !previous) return;
    store.future.push(current);
    apply({ ...previous, updatedAt: current.updatedAt });
  }, [apply, canEdit]);

  const redo = React.useCallback(() => {
      const store = storeRef.current;
    const current = store.current;
    const next = store.future.pop();
    if (!canEdit || !current || !next) return;
    store.past.push(current);
    apply({ ...next, updatedAt: current.updatedAt });
  }, [apply, canEdit]);

  /**
   * Finish a pending save when the editor goes away (a sheet switch, closing
   * the page): an edit still waiting for its save is written, not dropped.
   * (Audit F-004.) Fire and forget: the component is going, the write is not.
   */
  const latestRun = React.useRef(run);
  React.useEffect(() => {
    latestRun.current = run;
  }, [run]);
  React.useEffect(() => {
    const store = storeRef.current;
    return () => {
      if (store.timer) {
        window.clearTimeout(store.timer);
        void latestRun.current();
      }
    };
  }, []);

  return { sheet: draft, commit, undo, redo, saving };
}
