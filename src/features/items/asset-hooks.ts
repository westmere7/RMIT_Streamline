"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { AssetLink, Item, ItemAsset, ItemAssetInput, ItemAssetPatch } from "@/domain";
import type { SavedBlock } from "@/services/item-asset-service";
import type { AssetComposerRow } from "@/features/assets/asset-composer";
import { useCurrentUser } from "@/features/auth/auth-context";
import { useServices } from "@/features/data/data-context";
import { newId, nowIso } from "@/lib/ids";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { queryKeys } from "@/lib/query/keys";
import { lastSave, quickSave, savesPending } from "@/lib/query/quick-saves";
import { useBatchedWrites } from "@/lib/query/use-batched-writes";
import { publishDataChange } from "@/lib/realtime/local-realtime";
import { useRealtime, type RealtimeBinding } from "@/lib/realtime/use-realtime";

export function useItemAssets(itemId: string | null) {
  const services = useServices();
  return useQuery({
    queryKey: queryKeys.itemAssets(itemId ?? ""),
    queryFn: () => services.assets.list(itemId!),
    enabled: !!itemId,
    staleTime: 5_000,
  });
}

/**
 * A board's deliverables, both ways the board needs them: `lines` for its own
 * totals and `byItem` for what each row shows, links included. Shares its key
 * prefix with the per-item query so both refresh together.
 *
 * It also watches the boards on the far side of this board's links. A shared
 * line is stored on whichever board it was added to, so ticking one off updates
 * a row on a board whose own channel never hears about it — the event carries
 * that other board's id, and this board's subscription is filtered to its own.
 * One binding per linked board, which is a handful at most.
 */
export function useBoardAssets(boardId: string) {
  const services = useServices();
  const ws = useWorkspace();
  const query = useQuery({
    queryKey: queryKeys.boardAssets(boardId),
    queryFn: () => services.assets.loadBoard(boardId, ws.workspace.id),
    // Kept fresh by the board's channel and the bindings below, not by mounting:
    // every Assets/Progress cell and the task panel is an observer, so with a
    // short staleTime opening a task or scrolling the table re-ran this four-read
    // chain (every line, every link in the workspace, the linked tasks, their lines).
    staleTime: 5 * 60_000,
    refetchOnMount: false,
  });
  const linkedBoardIds = query.data?.linkedBoardIds ?? EMPTY_BOARD_IDS;
  const bindings: RealtimeBinding[] = linkedBoardIds.map((id) => ({
    table: "item_assets",
    filter: `board_id=eq.${id}`,
    // The panel reads the same shared lines, so it follows them too.
    keys: [queryKeys.boardAssets(boardId), ["item-assets"]],
  }));
  useRealtime(linkedBoardIds.length > 0 ? `board-linked-assets:${boardId}:${[...linkedBoardIds].sort().join(",")}` : null, bindings, { catchUp: { workspaceId: ws.workspace.id } });
  return query;
}

/** Stable empty list, so a board with no links does not rebuild its (absent) subscription every render. */
const EMPTY_BOARD_IDS: string[] = [];

/**
 * How much of an item's asset list is ticked off, counted in lines rather than
 * units: a line is one deliverable, and 2,400 booklets alongside three banners
 * would otherwise drown out everything else on the list.
 */
export interface AssetProgress {
  /** Lines on the item. */
  lines: number;
  /** How many of them are done. */
  done: number;
  /** 0-100, rounded. */
  percent: number;
}

/**
 * Cached on the map React Query hands back, so a board of two hundred rows
 * works its asset lines out once rather than once per row. Structural sharing
 * keeps that object identical until the lines actually change.
 */
const progressCache = new WeakMap<Map<string, ItemAsset[]>, Map<string, AssetProgress>>();

function progressByItem(byItem: Map<string, ItemAsset[]>): Map<string, AssetProgress> {
  const cached = progressCache.get(byItem);
  if (cached) return cached;
  const map = new Map<string, AssetProgress>();
  for (const [itemId, assets] of byItem) {
    const done = assets.filter((a) => a.completedAt).length;
    map.set(itemId, { lines: assets.length, done, percent: assets.length > 0 ? Math.round((done / assets.length) * 100) : 0 });
  }
  progressCache.set(byItem, map);
  return map;
}

/**
 * What an item's asset list adds up to, or null while the board's lines load or
 * it has none.
 *
 * Counted from what the row shows rather than from what this board stores, so a
 * linked task's bar says the same thing as the panel behind it.
 */
export function useItemAssetProgress(boardId: string, itemId: string): AssetProgress | null {
  const assets = useBoardAssets(boardId);
  return assets.data ? progressByItem(assets.data.byItem).get(itemId) ?? null : null;
}

/** The deliverables one row of a board shows: its own, plus anything shared into it. */
export function useItemLinesOnBoard(boardId: string, itemId: string): readonly ItemAsset[] | null {
  const assets = useBoardAssets(boardId);
  return assets.data ? assets.data.byItem.get(itemId) ?? EMPTY_LINES : null;
}

const EMPTY_LINES: readonly ItemAsset[] = [];

export type NewAssetLine = Omit<ItemAssetInput, "itemId" | "boardId" | "position" | "createdBy">;

/**
 * A duplicate is another thing to make, so it takes the specification and not
 * the links: a preview belongs to the copy it was made from, and a final
 * artwork to the one that was signed off. It stays in its block.
 */
export function copyOfAssetLine(row: AssetComposerRow): NewAssetLine {
  return {
    name: row.name,
    assetType: row.assetType,
    quantity: row.quantity,
    assigneeIds: row.assigneeIds,
    dueDate: row.dueDate,
    notes: row.notes,
    blockId: row.blockId,
    blockName: row.blockName,
    blockLinks: row.blockLinks,
  };
}

/** How long a line's changes wait for more before they are saved. */
export const ASSET_SAVE_DELAY_MS = 600;

/** A line's changes waiting to be saved, with what each field was before the first of them. */
type LineWrite = { patch: ItemAssetPatch; was: Record<string, unknown> | null };

/** Ticked is ticked whatever the moment; anything else compares as it is. */
const sameField = (field: string, a: unknown, b: unknown) => (field === "completedAt" ? !!a === !!b : JSON.stringify(a ?? null) === JSON.stringify(b ?? null));

/**
 * What is left of a line's changes once those that ended where they started
 * are dropped (ticked and unticked again). With no record of where they
 * started (`was` null), everything is saved.
 */
export function netLinePatch({ patch, was }: LineWrite): ItemAssetPatch | null {
  if (!was) return patch;
  const changed = Object.entries(patch).filter(([field, value]) => !sameField(field, value, was[field]));
  return changed.length ? (Object.fromEntries(changed) as ItemAssetPatch) : null;
}

/**
 * Add, change and remove lines with the list updated on screen at once. Every
 * write also refreshes the board snapshot, because the recap column's value
 * changes with the lines.
 *
 * Changes to lines (ticking them off, a quantity, a date) are the quick ones:
 * they are saved in batches (useBatchedWrites), folded per line, and the
 * reading back — the list, every board, My Work, sheets — happens once the
 * burst has landed, not once per tick.
 */
export function useAssetMutations(item: Item) {
  const services = useServices();
  const queryClient = useQueryClient();
  const user = useCurrentUser();
  const key = queryKeys.itemAssets(item.id);

  const readBack = async () => {
    await queryClient.invalidateQueries({ queryKey: ["item-assets"] });
    // Every asset change is written to the feed, so the tab and the board's activity follow it.
    void queryClient.invalidateQueries({ queryKey: ["activity"] });
    void queryClient.invalidateQueries({ queryKey: ["last-updated"] });
    // Every board's snapshot, not just this one: a linked task shares these
    // lines, and the recap the other board draws was just rewritten too. Only
    // the board on screen is actually being watched, so the rest are marked
    // stale and re-read when they are next opened.
    void queryClient.invalidateQueries({ queryKey: ["board-snapshot"] });
    // My Work lists the lines on you, and the PIC they may have just moved.
    void queryClient.invalidateQueries({ queryKey: ["my-assets"] });
    void queryClient.invalidateQueries({ queryKey: ["my-work"] });
    // A tracker sheet's line is ticked by ticking its row in the sheet.
    void queryClient.invalidateQueries({ queryKey: ["tracker-sheets"] });
    // The workload gauges on a profile or a team page count each line: read again if on screen.
    // Not the dashboard's own read (megabytes): it keeps its minute.
    void queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] === "dashboard" && (query.queryKey[2] === "person" || query.queryKey[2] === "team") });
    const linked = await services.links.connectedItemIds(item.id).catch(() => []);
    publishDataChange({ itemIds: [item.id, ...linked], boardIds: [item.boardId], kinds: ["assets", "board", "trackers"] });
  };
  const lineWrites = useBatchedWrites<LineWrite>({
    queryKey: key,
    delayMs: ASSET_SAVE_DELAY_MS,
    merge: (earlier, later) => ({ patch: { ...earlier.patch, ...later.patch }, was: earlier.was && later.was ? { ...later.was, ...earlier.was } : null }),
    send: (id, write) => {
      const patch = netLinePatch(write);
      return patch ? services.assets.update(id, patch, user.id) : Promise.resolve();
    },
    onDrained: (failed) => {
      // The read back puts the server's copy on screen, so a change that did not save shows as not made.
      if (failed) toast.error(failed === 1 ? "Could not save a change to an asset" : `Could not save ${failed} changes to assets`);
      // A line still being added or removed reads back when it lands.
      if (savesPending(queryClient, key)) return;
      void readBack();
    },
  });
  // Adding and removing read back once the last of them has landed, and not
  // while line changes are still on their way (the batch reads back then).
  const settle = async () => {
    if (lineWrites.busy() || !lastSave(queryClient, key)) return;
    await readBack();
  };
  // A failure puts the list back only when nothing else is saving; otherwise the last read back does.
  const rollback = (previous: ItemAsset[] | undefined, error: unknown, fallback: string) => {
    if (previous && lastSave(queryClient, key) && !lineWrites.busy()) queryClient.setQueryData(key, previous);
    toast.error(error instanceof Error ? error.message : fallback);
  };

  /**
   * A line as it is shown until the server has answered, under the id it is
   * saved with: the saved line then takes its place without remounting it, so
   * a picker opened on it straight away stays open.
   */
  const tempLine = (line: NewAssetLine, position: number): ItemAsset => {
    const now = nowIso();
    return {
      id: line.id ?? newId(),
      itemId: item.id,
      boardId: item.boardId,
      name: line.name.trim(),
      assetType: line.assetType ?? null,
      quantity: line.quantity ?? null,
      assigneeIds: line.assigneeIds ?? [],
      dueDate: line.dueDate ?? null,
      completedAt: null,
      notes: line.notes ?? null,
      links: line.links ?? [],
      blockId: line.blockId ?? null,
      blockName: line.blockId ? line.blockName ?? null : null,
      blockLinks: line.blockId ? line.blockLinks ?? [] : [],
      position,
      createdBy: user.id,
      createdAt: now,
      updatedAt: now,
    };
  };
  const nextPosition = (previous: ItemAsset[] | undefined) => (previous?.length ? Math.max(...previous.map((a) => a.position)) : -1) + 1;

  const addLine = useMutation({
    ...quickSave(key),
    mutationFn: (line: NewAssetLine) => services.assets.add({ ...line, itemId: item.id, boardId: item.boardId }, user.id),
    onMutate: async (line) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<ItemAsset[]>(key);
      queryClient.setQueryData<ItemAsset[]>(key, (old = []) => [...old, tempLine(line, nextPosition(previous))]);
      return { previous };
    },
    onError: (error, _line, ctx) => rollback(ctx?.previous, error, "Could not add the asset"),
    onSettled: settle,
  });

  /** A new block: its lines, all under one name and the same people. Ids are given up front, as for one line. */
  const addBlockLines = useMutation({
    ...quickSave(key),
    mutationFn: ({ name, assigneeIds, links, lines, blockId }: { name: string; assigneeIds: string[]; links: AssetLink[]; lines: NewAssetLine[]; blockId: string }) =>
      services.assets.addMany(
        lines.map((line) => ({ ...line, itemId: item.id, boardId: item.boardId, assigneeIds, blockId, blockName: name.trim(), blockLinks: links })),
        user.id,
      ),
    onMutate: async ({ name, assigneeIds, links, lines, blockId }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<ItemAsset[]>(key);
      const start = nextPosition(previous);
      queryClient.setQueryData<ItemAsset[]>(key, (old = []) => [...old, ...lines.map((line, i) => tempLine({ ...line, assigneeIds, blockId, blockName: name.trim(), blockLinks: links }, start + i))]);
      return { previous };
    },
    onError: (error, _v, ctx) => rollback(ctx?.previous, error, "Could not add the asset block"),
    onSettled: settle,
  });

  /** Rename a block, change who is on all of it, or take its lines out of it. */
  const updateBlock = useMutation({
    ...quickSave(key),
    mutationFn: ({ blockId, patch }: { blockId: string; patch: { name?: string; assigneeIds?: string[]; links?: AssetLink[]; ungroup?: boolean } }) => services.assets.updateBlock(item.id, blockId, patch, user.id),
    onMutate: async ({ blockId, patch }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<ItemAsset[]>(key);
      queryClient.setQueryData<ItemAsset[]>(key, (old = []) =>
        old.map((a) => {
          if (a.blockId !== blockId) return a;
          const next = { ...a, updatedAt: nowIso() };
          if (patch.ungroup) Object.assign(next, { blockId: null, blockName: null, blockLinks: [] });
          else {
            if (patch.name !== undefined) next.blockName = patch.name.trim();
            if (patch.links !== undefined) next.blockLinks = patch.links;
          }
          if (patch.assigneeIds !== undefined) next.assigneeIds = patch.assigneeIds;
          return next;
        }),
      );
      return { previous };
    },
    onError: (error, _v, ctx) => rollback(ctx?.previous, error, "Could not change the asset block"),
    onSettled: settle,
  });

  /** Everything the block dialog changed, at once. */
  const saveBlock = useMutation({
    ...quickSave(key),
    mutationFn: ({ blockId, form }: { blockId: string; form: SavedBlock }) => services.assets.saveBlock(item.id, blockId, form, user.id),
    onMutate: async ({ blockId, form }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<ItemAsset[]>(key);
      const shared = { blockName: form.name.trim(), assigneeIds: form.assigneeIds, blockLinks: form.links };
      const byId = new Map(form.lines.flatMap((line) => (line.id ? [[line.id, line] as const] : [])));
      const start = nextPosition(previous);
      queryClient.setQueryData<ItemAsset[]>(key, (old = []) => [
        ...old.flatMap((a) => {
          if (a.blockId !== blockId) return [a];
          const line = byId.get(a.id);
          return line ? [{ ...a, ...shared, name: line.name.trim() || a.name, assetType: line.assetType, quantity: line.quantity, dueDate: line.dueDate }] : [];
        }),
        ...form.lines
          .filter((line) => !line.id && line.name.trim())
          .map((line, i) => tempLine({ name: line.name, assetType: line.assetType, quantity: line.quantity, dueDate: line.dueDate, ...shared, blockId }, start + i)),
      ]);
      return { previous };
    },
    onError: (error, _v, ctx) => rollback(ctx?.previous, error, "Could not save the asset block"),
    onSettled: settle,
  });

  const removeBlock = useMutation({
    ...quickSave(key),
    mutationFn: (blockId: string) => services.assets.removeBlock(item.id, blockId, user.id),
    onMutate: async (blockId) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<ItemAsset[]>(key);
      queryClient.setQueryData<ItemAsset[]>(key, (old = []) => old.filter((a) => a.blockId !== blockId));
      return { previous };
    },
    onError: (error, _id, ctx) => rollback(ctx?.previous, error, "Could not remove the asset block"),
    onSettled: settle,
  });

  /** A change to a line: on screen now, saved with the rest of the burst. */
  const update = {
    mutate: ({ id, patch }: { id: string; patch: ItemAssetPatch }) => {
      void queryClient.cancelQueries({ queryKey: key });
      const line = queryClient.getQueryData<ItemAsset[]>(key)?.find((a) => a.id === id) as Record<string, unknown> | undefined;
      const was = line ? Object.fromEntries(Object.keys(patch).map((field) => [field, line[field]])) : null;
      queryClient.setQueryData<ItemAsset[]>(key, (old = []) => old.map((a) => (a.id === id ? { ...a, ...patch, updatedAt: nowIso() } : a)));
      lineWrites.enqueue(id, { patch, was });
    },
  };

  const remove = useMutation({
    ...quickSave(key),
    mutationFn: (id: string) => services.assets.remove(id, item.id, item.boardId, user.id),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<ItemAsset[]>(key);
      queryClient.setQueryData<ItemAsset[]>(key, (old = []) => old.filter((a) => a.id !== id));
      return { previous };
    },
    onError: (error, _id, ctx) => rollback(ctx?.previous, error, "Could not remove the asset"),
    onSettled: settle,
  });

  // Each new line gets its id here, before the optimistic copy is drawn.
  const add = { ...addLine, mutate: (line: NewAssetLine) => addLine.mutate({ ...line, id: line.id ?? newId() }) };
  const addBlock = {
    ...addBlockLines,
    mutate: (block: { name: string; assigneeIds: string[]; links: AssetLink[]; lines: NewAssetLine[] }) =>
      addBlockLines.mutate({ ...block, blockId: newId(), lines: block.lines.map((line) => ({ ...line, id: line.id ?? newId() })) }),
  };

  return { add, addBlock, update, updateBlock, saveBlock, remove, removeBlock };
}
