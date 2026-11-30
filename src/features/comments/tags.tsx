"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import * as React from "react";
import type { PickerScope, RichTextTagging } from "@/components/shared/rich-text-editor";
import type { RichTextTags, TagChipView } from "@/components/shared/tag-chip";
import { browseTagOptions, localTagOptions, orderTagOptions, resolveTag, TAG_BROWSE_LIMIT, tagCategories, taskOptions, type TagLinks, type TagLookups, type TagWorld } from "@/features/comments/tag-model";
import { useServices } from "@/features/data/data-context";
import { useItemAssets } from "@/features/items/asset-hooks";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { queryKeys } from "@/lib/query/keys";
import { tagRefs, type TagRef } from "@/lib/rich-text";
import { routes } from "@/lib/routes";
import { useBoardUiStore } from "@/stores/board-ui-store";

/** The most things to tag the picker shows at once beside the people, and of one kind: a short list, with categories for more. */
const PICKER_LIMIT = 12;
const PER_KIND = 3;
/** Typing longer than this after "#" is a sentence, not a name: no search. */
const LONGEST_QUERY = 60;

/**
 * What the reader can see, for tags: the workspace's boards and teams (already
 * filtered by access), its trackers, and its sheets by name. Trackers and
 * sheets are read once a minute at most, and only where tags are in use.
 */
function useTagWorld(enabled: boolean): { world: TagWorld; trackersLoaded: boolean; available: boolean } {
  const ws = useWorkspace();
  const services = useServices();
  const available = services.repos.tags.available;
  // The same read (and cache) as the Trackers page; who may see each one is checked in tag-model.
  const trackers = useQuery({
    queryKey: queryKeys.trackers(ws.workspace.id),
    queryFn: () => services.trackers.list(ws.workspace.id),
    enabled: enabled && available,
    staleTime: 60_000,
  });
  const sheets = useQuery({
    queryKey: ["tag-sheets", ws.workspace.id],
    queryFn: () => services.repos.tags.sheetsInWorkspace(ws.workspace.id),
    enabled: enabled && available,
    staleTime: 60_000,
  });
  const world = React.useMemo<TagWorld>(
    () => ({ boards: ws.boards, teams: ws.teams, trackers: trackers.data ?? [], sheets: sheets.data ?? [], permissions: ws.permissions }),
    [ws.boards, ws.teams, ws.permissions, trackers.data, sheets.data],
  );
  // A failed read counts as read: what it would have named stays locked rather than loading for ever.
  const trackersLoaded = (trackers.isFetched || trackers.isError) && (sheets.isFetched || sheets.isError);
  return { world, trackersLoaded, available };
}

/** Where open tags lead in this workspace. */
function useTagLinks(): TagLinks {
  const ws = useWorkspace();
  return React.useMemo(
    () => ({
      board: (board, itemId) => ws.boardPath(board, itemId ? { itemId } : undefined),
      archived: (board, itemId) => routes.boardArchive(ws.slug, board.slug, { itemId }),
      team: (teamId) => routes.team(ws.slug, teamId),
      tracker: (trackerId, sheetId) => routes.tracker(ws.slug, trackerId, sheetId),
      assets: (board, itemId) => ws.boardPath(board, { itemId, tab: "assets" }),
    }),
    [ws],
  );
}

/**
 * What the tags in one task's updates show this reader.
 *
 * One lean read per kind for the whole task — the tasks it names, and any
 * asset or block that is not this task's own — through the reader's access: a row that
 * does not come back is shown locked.
 */
export function useTagResolver(itemId: string, bodies: readonly string[]): RichTextTags {
  const services = useServices();
  const refs = React.useMemo(() => bodies.flatMap(tagRefs), [bodies]);
  const used = refs.length > 0;
  const { world, trackersLoaded, available } = useTagWorld(used && refs.some((r) => r.kind === "sheet" || r.kind === "tracker"));
  const links = useTagLinks();
  const ownAssets = useItemAssets(used ? itemId : null);
  const taskIds = React.useMemo(() => [...new Set(refs.filter((r) => r.kind === "task").map((r) => r.id))].sort(), [refs]);
  const tasks = useQuery({
    queryKey: ["tag-tasks-by-id", taskIds],
    queryFn: () => services.repos.tags.tasksByIds(taskIds),
    enabled: available && taskIds.length > 0,
    staleTime: 60_000,
  });
  const otherAssetIds = React.useMemo(() => {
    if (!ownAssets.data) return [];
    const own = new Set(ownAssets.data.map((a) => a.id));
    return [...new Set(refs.filter((r) => r.kind === "asset" && !own.has(r.id)).map((r) => r.id))].sort();
  }, [refs, ownAssets.data]);
  const otherAssets = useQuery({
    queryKey: ["tag-assets-by-id", otherAssetIds],
    queryFn: () => services.repos.tags.assetsByIds(otherAssetIds),
    enabled: available && otherAssetIds.length > 0,
    staleTime: 60_000,
  });
  const otherBlockIds = React.useMemo(() => {
    if (!ownAssets.data) return [];
    const own = new Set(ownAssets.data.flatMap((a) => (a.blockId ? [a.blockId] : [])));
    return [...new Set(refs.filter((r) => r.kind === "block" && !own.has(r.id)).map((r) => r.id))].sort();
  }, [refs, ownAssets.data]);
  const otherBlocks = useQuery({
    queryKey: ["tag-blocks-by-id", otherBlockIds],
    queryFn: () => services.repos.tags.blocksByIds(otherBlockIds),
    enabled: available && otherBlockIds.length > 0,
    staleTime: 60_000,
  });
  const setRequestedItemTab = useBoardUiStore((s) => s.setRequestedItemTab);
  const setRequestedAsset = useBoardUiStore((s) => s.setRequestedAsset);

  return React.useMemo<RichTextTags>(() => {
    const settled = <T,>(ids: readonly string[], data: T[] | undefined, failed: boolean, key: (row: T) => string): ReadonlyMap<string, T> | undefined =>
      ids.length === 0 || failed ? new Map() : data ? new Map(data.map((row) => [key(row), row])) : undefined;
    const lookups: TagLookups = {
      itemId,
      ownAssets: ownAssets.data ?? (ownAssets.isError ? [] : undefined),
      tasks: settled(taskIds, tasks.data, tasks.isError, (row) => row.id),
      assets: ownAssets.data ? settled(otherAssetIds, otherAssets.data, otherAssets.isError, (row) => row.id) : undefined,
      blocks: ownAssets.data ? settled(otherBlockIds, otherBlocks.data, otherBlocks.isError, (row) => row.blockId) : undefined,
      trackersLoaded,
    };
    return {
      resolve: (ref: TagRef): TagChipView => (available ? resolveTag(ref, world, lookups, links) : { state: "plain", kind: ref.kind }),
      openAsset: (target, assetId) => {
        setRequestedItemTab({ itemId: target, tab: "assets" });
        setRequestedAsset({ itemId: target, assetId });
      },
    };
  }, [available, world, links, itemId, ownAssets.data, ownAssets.isError, taskIds, tasks.data, tasks.isError, otherAssetIds, otherAssets.data, otherAssets.isError, otherBlockIds, otherBlocks.data, otherBlocks.isError, trackersLoaded, setRequestedItemTab, setRequestedAsset]);
}

/**
 * The tags in the "@" picker of one composer on a task.
 *
 * What is already loaded answers at once (this task's assets, boards, teams,
 * trackers, sheets); tasks are searched on the server a moment after typing
 * stops, and the picker says so while they are on their way. Before anything
 * is typed it offers categories; a category picked lists all of that kind the
 * reader may open (tasks: the latest changed), and typing narrows it. Off
 * (null) on a page with nobody signed in.
 */
export function useTagPicker(itemId: string, labels?: RichTextTags | null): RichTextTagging | null {
  const ws = useWorkspace();
  const services = useServices();
  const [query, setQueryState] = React.useState<string | null>(null);
  const [scope, setScope] = React.useState<PickerScope | null>(null);
  // A closed picker forgets its category: the next "#" starts from the categories again.
  const setQuery = React.useCallback((next: string | null) => {
    setQueryState(next);
    if (next === null) setScope(null);
  }, []);
  const open = query !== null;
  const { world, trackersLoaded, available } = useTagWorld(open);
  const assets = useItemAssets(open ? itemId : null);
  const debounced = useDebouncedValue(query ?? "", 250).trim();
  const typed = (query ?? "").trim();
  // Browsing tasks searches with nothing typed too: the latest changed.
  const searching = open && (scope === "task" || debounced.length > 0) && debounced.length <= LONGEST_QUERY;
  const tasks = useQuery({
    queryKey: ["tag-task-search", ws.workspace.id, debounced.toLowerCase(), scope === "task"],
    queryFn: () => services.repos.tags.searchTasks(ws.workspace.id, debounced, scope === "task" ? 20 : 12),
    enabled: available && searching,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
  const options = React.useMemo(() => {
    if (query === null) return [];
    if (scope === "task") return searching ? taskOptions(world, tasks.data ?? [], query, itemId, TAG_BROWSE_LIMIT) : [];
    if (scope === "people") return [];
    if (scope) return browseTagOptions(world, assets.data ?? [], scope, query);
    // Nothing typed: the categories do the offering.
    if (typed.length === 0) return [];
    const found = searching ? taskOptions(world, tasks.data ?? [], query, itemId, PER_KIND) : [];
    return orderTagOptions([...localTagOptions(world, assets.data ?? [], query, PER_KIND), ...found]).slice(0, PICKER_LIMIT);
  }, [query, scope, searching, typed, world, tasks.data, assets.data, itemId]);
  const categories = React.useMemo(() => (open ? tagCategories(world, assets.data ?? []) : []), [open, world, assets.data]);
  const waitingFor = (kind: PickerScope | null) =>
    kind === "task" ? typed !== debounced || tasks.isFetching : kind === "tracker" || kind === "sheet" ? !trackersLoaded : kind === "asset" || kind === "block" ? assets.isLoading : false;
  const loading =
    open && typed.length <= LONGEST_QUERY && (scope ? waitingFor(scope) : typed.length > 0 && (waitingFor("task") || !trackersLoaded || assets.isLoading));

  return React.useMemo<RichTextTagging | null>(() => {
    if (!available) return null;
    return {
      setQuery,
      options,
      loading,
      categories,
      scope,
      setScope,
      labelOf: (ref) => {
        const view = labels?.resolve(ref);
        return view?.state === "open" ? view.label : null;
      },
    };
  }, [available, setQuery, options, loading, categories, scope, labels]);
}
