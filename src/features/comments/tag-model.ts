import { groupAssetBlocks, type Board, type EntityId, type ItemAsset, type Team, type Tracker } from "@/domain";
import type { TagAssetRow, TagBlockRow, TagSheetRow, TagTaskRow } from "@/data/repositories";
import { canSeeTeam, canSeeTeamId, canViewBoard, type PermissionContext } from "@/lib/permissions/permissions";
import type { TagKind, TagRef } from "@/lib/rich-text";
import { foldForSearch, searchScore } from "@/services/search-service";

/**
 * Tags in updates: what the picker offers, and what a tag in a posted update
 * shows to the person reading it.
 *
 * Pure, so the rules can be tested without a browser. Every rule here answers
 * one question — may this reader open the thing? — the same way the database
 * does (RLS) and the sidebar does (canViewBoard / canSeeTeam): a board must be
 * one the reader may view, a task must sit on such a board, a tracker or a
 * sheet must not be filed under a team kept from them.
 */

/** What the reader can see, already loaded. Boards and teams come from the workspace; trackers and sheets from lean reads. */
export interface TagWorld {
  boards: readonly Board[];
  teams: readonly Team[];
  trackers: readonly Tracker[];
  sheets: readonly TagSheetRow[];
  permissions: PermissionContext;
}

/** One row in the picker. */
export interface TagOption {
  kind: TagKind;
  id: EntityId;
  label: string;
  /** Where it lives: a task's board, a board's team, a sheet's tracker. */
  context: string | null;
}

/** The order the picker lists the kinds in. */
export const TAG_KIND_ORDER: readonly TagKind[] = ["asset", "block", "task", "board", "team", "tracker", "sheet"];

/** The kind as a word, for a heading, a chip nobody may open, and the tooltip. */
export const TAG_KIND_LABELS: Record<TagKind, { one: string; many: string }> = {
  asset: { one: "Asset", many: "Assets on this task" },
  block: { one: "Block", many: "Blocks on this task" },
  task: { one: "Task", many: "Tasks" },
  board: { one: "Board", many: "Boards" },
  team: { one: "Team", many: "Teams" },
  tracker: { one: "Tracker", many: "Trackers" },
  sheet: { one: "Sheet", many: "Sheets" },
};

/** The most the picker shows of one kind. */
export const TAG_PER_KIND = 5;

/** A board this reader may open, or undefined. Archived boards still open; they are only left out of the picker. */
export function readableBoard(world: Pick<TagWorld, "boards" | "permissions">, boardId: EntityId | null | undefined): Board | undefined {
  const board = boardId ? world.boards.find((b) => b.id === boardId) : undefined;
  return board && canViewBoard(world.permissions, board) ? board : undefined;
}

export function readableTeam(world: Pick<TagWorld, "teams" | "permissions">, teamId: EntityId | null | undefined): Team | undefined {
  const team = teamId ? world.teams.find((t) => t.id === teamId) : undefined;
  return team && canSeeTeam(world.permissions, team) ? team : undefined;
}

export function readableTracker(world: Pick<TagWorld, "trackers" | "permissions">, trackerId: EntityId | null | undefined): Tracker | undefined {
  const tracker = trackerId ? world.trackers.find((t) => t.id === trackerId) : undefined;
  return tracker && canSeeTeamId(world.permissions, tracker.teamId) ? tracker : undefined;
}

function needle(query: string) {
  const phrase = foldForSearch(query.trim()).replace(/\s+/g, " ");
  return { phrase, words: phrase.split(" ").filter(Boolean) };
}

/** Best first, then the shorter name; an empty query keeps the order given. */
function rank<T>(rows: readonly T[], query: string, nameOf: (row: T) => string, limit: number): T[] {
  const n = needle(query);
  if (n.words.length === 0) return rows.slice(0, limit);
  return rows
    .flatMap((row) => {
      const score = searchScore(nameOf(row), n);
      return score === null ? [] : [{ row, score, name: nameOf(row) }];
    })
    .sort((a, b) => a.score - b.score || a.name.length - b.name.length || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((entry) => entry.row);
}

/**
 * What the picker offers from what is already loaded: this task's assets and
 * asset blocks, then boards, teams, trackers and sheets the reader may open. Tasks come from the
 * server (taskOptions). With nothing typed it offers the assets and a few
 * boards, so the list is never empty at the first "#".
 */
export function localTagOptions(world: TagWorld, assets: readonly Pick<ItemAsset, "id" | "name" | "blockId" | "blockName">[], query: string, limit = TAG_PER_KIND): TagOption[] {
  const typed = query.trim().length > 0;
  const boards = world.boards.filter((b) => b.archivedAt === null && canViewBoard(world.permissions, b));
  const teams = world.teams.filter((t) => t.archivedAt === null && canSeeTeam(world.permissions, t));
  const trackers = world.trackers.filter((t) => canSeeTeamId(world.permissions, t.teamId));
  const sheets = world.sheets.filter((s) => readableTracker(world, s.trackerId));
  const teamName = (id: EntityId | null) => (id ? (world.teams.find((t) => t.id === id)?.name ?? null) : null);
  const trackerName = (id: EntityId) => world.trackers.find((t) => t.id === id)?.name ?? null;
  const blocks = groupAssetBlocks(assets).flatMap((entry) => (entry.kind === "block" ? [entry] : []));
  return [
    ...rank(assets, query, (a) => a.name, limit).map((a): TagOption => ({ kind: "asset", id: a.id, label: a.name, context: a.blockName ?? null })),
    ...rank(blocks, query, (b) => b.name, limit).map((b): TagOption => ({ kind: "block", id: b.blockId, label: b.name, context: itemCount(b.lines.length) })),
    ...rank(boards, query, (b) => b.name, typed ? limit : 3).map((b): TagOption => ({ kind: "board", id: b.id, label: b.name, context: teamName(b.teamId) })),
    ...(typed ? rank(teams, query, (t) => t.name, limit).map((t): TagOption => ({ kind: "team", id: t.id, label: t.name, context: null })) : []),
    ...(typed ? rank(trackers, query, (t) => t.name, limit).map((t): TagOption => ({ kind: "tracker", id: t.id, label: t.name, context: teamName(t.teamId) })) : []),
    ...(typed ? rank(sheets, query, (s) => s.name, limit).map((s): TagOption => ({ kind: "sheet", id: s.id, label: s.name, context: trackerName(s.trackerId) })) : []),
  ];
}

function itemCount(n: number): string {
  return n === 1 ? "1 item" : `${n} items`;
}

/** Tasks the server found, kept to the ones on boards the reader may open, best match first. */
export function taskOptions(world: Pick<TagWorld, "boards" | "permissions">, rows: readonly TagTaskRow[], query: string, excludeId?: EntityId | null, limit = TAG_PER_KIND): TagOption[] {
  const readable = rows.filter((row) => row.id !== excludeId && !row.archived && readableBoard(world, row.boardId));
  return rank(readable, query, (row) => `${row.name} ${row.ticket ?? ""}`, limit).map((row) => ({
    kind: "task",
    id: row.id,
    label: row.name,
    context: [row.ticket, readableBoard(world, row.boardId)?.name].filter(Boolean).join(" · ") || null,
  }));
}

/** The picker's rows in the order it lists them: by kind, then as ranked. */
export function orderTagOptions(options: readonly TagOption[]): TagOption[] {
  return [...options].sort((a, b) => TAG_KIND_ORDER.indexOf(a.kind) - TAG_KIND_ORDER.indexOf(b.kind));
}

// ---------------------------------------------------------------------------
// A tag in a posted update

/** Where an open tag leads. Built in the app from the workspace's routes. */
export interface TagLinks {
  board: (board: Board, itemId?: EntityId | null) => string;
  archived: (board: Board, itemId: EntityId) => string;
  team: (teamId: EntityId) => string;
  tracker: (trackerId: EntityId, sheetId?: EntityId | null) => string;
  assets: (board: Board, itemId: EntityId) => string;
}

/**
 * What one tag shows the person reading.
 *
 * `open` names it and says where it goes: a page (`href`) or, for an asset on
 * the task being read, the asset or block itself (`asset`, its id either way). `locked` names only the
 * kind. The reader may not open it, and its name is not theirs to read, so
 * nothing of it is shown: not a stored label, not a ticket. `loading` while
 * the lean reads are on their way.
 */
export type ResolvedTag =
  | { state: "open"; kind: TagKind; label: string; context: string | null; href: string | null; asset: { itemId: EntityId; assetId: EntityId } | null }
  | { state: "locked"; kind: TagKind; reason: string }
  | { state: "loading"; kind: TagKind };

/** The reads behind the tags of one task's updates. */
export interface TagLookups {
  /** The task the updates are on: its assets open in place. */
  itemId: EntityId;
  /** Its assets, when read. Its blocks are the lines that share a block id. */
  ownAssets: readonly Pick<ItemAsset, "id" | "name" | "itemId" | "boardId" | "blockId" | "blockName">[] | undefined;
  /** Tasks named by id; undefined while the read is on its way. Missing ones are not readable. */
  tasks: ReadonlyMap<EntityId, TagTaskRow> | undefined;
  /** Assets of other tasks named by id (an update copied from a linked task). */
  assets: ReadonlyMap<EntityId, TagAssetRow> | undefined;
  /** Blocks of other tasks named by block id, likewise. */
  blocks: ReadonlyMap<EntityId, TagBlockRow> | undefined;
  /** False until the trackers and sheets have been read. */
  trackersLoaded: boolean;
}

/** Why a tag cannot be opened. Deleted and kept from you look the same from here, so it says both. */
export function lockedReason(kind: TagKind): string {
  switch (kind) {
    case "task":
      return "You don't have access to this task's board, or it was deleted.";
    case "asset":
      return "You don't have access to this asset's task, or it was deleted.";
    case "block":
      return "You don't have access to this block's task, or it was deleted.";
    case "sheet":
      return "You don't have access to this sheet, or it was deleted.";
    default:
      return `You don't have access to this ${kind}, or it was deleted.`;
  }
}

export function resolveTag(ref: TagRef, world: TagWorld, lookups: TagLookups, links: TagLinks): ResolvedTag {
  const locked = (): ResolvedTag => ({ state: "locked", kind: ref.kind, reason: lockedReason(ref.kind) });
  const open = (label: string, context: string | null, href: string | null, asset: { itemId: EntityId; assetId: EntityId } | null = null): ResolvedTag => ({ state: "open", kind: ref.kind, label, context, href, asset });
  switch (ref.kind) {
    case "board": {
      const board = readableBoard(world, ref.id);
      return board ? open(board.name, readableTeam(world, board.teamId)?.name ?? null, links.board(board)) : locked();
    }
    case "team": {
      const team = readableTeam(world, ref.id);
      return team ? open(team.name, null, links.team(team.id)) : locked();
    }
    case "tracker": {
      if (!lookups.trackersLoaded) return { state: "loading", kind: ref.kind };
      const tracker = readableTracker(world, ref.id);
      return tracker ? open(tracker.name, readableTeam(world, tracker.teamId)?.name ?? null, links.tracker(tracker.id)) : locked();
    }
    case "sheet": {
      if (!lookups.trackersLoaded) return { state: "loading", kind: ref.kind };
      const sheet = world.sheets.find((s) => s.id === ref.id);
      const tracker = sheet ? readableTracker(world, sheet.trackerId) : undefined;
      return sheet && tracker ? open(sheet.name, tracker.name, links.tracker(tracker.id, sheet.id)) : locked();
    }
    case "task": {
      if (!lookups.tasks) return { state: "loading", kind: ref.kind };
      const task = lookups.tasks.get(ref.id);
      const board = task ? readableBoard(world, task.boardId) : undefined;
      if (!task || !board) return locked();
      const context = [task.ticket, board.name].filter(Boolean).join(" · ") || null;
      return open(task.name, context, task.archived ? links.archived(board, task.id) : links.board(board, task.id));
    }
    case "asset": {
      const own = lookups.ownAssets?.find((a) => a.id === ref.id);
      if (own) return open(own.name, null, null, { itemId: lookups.itemId, assetId: own.id });
      if (!lookups.ownAssets || !lookups.assets) return { state: "loading", kind: ref.kind };
      // An asset of another task: an update copied over from a linked task names the other side's lines.
      const other = lookups.assets.get(ref.id);
      const board = other ? readableBoard(world, other.boardId) : undefined;
      return other && board ? open(other.name, board.name, links.assets(board, other.itemId)) : locked();
    }
    case "block": {
      const lines = lookups.ownAssets?.filter((a) => a.blockId === ref.id) ?? [];
      if (lines.length > 0) return open(lines[0]!.blockName?.trim() || "Block", itemCount(lines.length), null, { itemId: lookups.itemId, assetId: ref.id });
      if (!lookups.ownAssets || !lookups.blocks) return { state: "loading", kind: ref.kind };
      const other = lookups.blocks.get(ref.id);
      const board = other ? readableBoard(world, other.boardId) : undefined;
      return other && board ? open(other.name, board.name, links.assets(board, other.itemId)) : locked();
    }
  }
}
