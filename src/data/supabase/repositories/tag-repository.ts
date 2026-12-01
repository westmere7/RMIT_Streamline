import type { EntityId } from "@/domain";
import type { TagAssetRow, TagBlockRow, TagRepository, TagSheetRow, TagTaskRow } from "@/data/repositories";
import { db, unwrapList } from "../client";

/** Characters that would end a PostgREST filter early or widen an `ilike` match. */
const UNSAFE_IN_FILTER = /[%_*,()"\\.:]/g;

/** At most this many ids in one `in` filter: one task's updates name a handful, and the address stays short. */
const MAX_IDS = 60;

interface TaskRow {
  id: string;
  name: string;
  ticket: string | null;
  board_id: string;
  archived_at: string | null;
}

const TASK = "id, name, ticket, board_id, archived_at";

function toTask(row: TaskRow): TagTaskRow {
  return { id: row.id, name: row.name, ticket: row.ticket ?? null, boardId: row.board_id, archived: row.archived_at !== null };
}

/**
 * The lean reads behind tags. Each asks for the few columns a tag shows and
 * leaves the rest of the row (a sheet's cells, a task's description) on the
 * server. RLS decides what comes back: a board the reader may not view has no
 * tasks here, a team-only team's trackers and sheets are not listed.
 */
export class SupabaseTagRepository implements TagRepository {
  readonly available = true;

  async searchTasks(workspaceId: EntityId, query: string, limit: number): Promise<TagTaskRow[]> {
    const typed = query.trim();
    const term = typed.replace(UNSAFE_IN_FILTER, " ").replace(/\s+/g, " ").trim();
    // Only punctuation typed: nothing it could match.
    if (typed && !term) return [];
    let request = db()
      .from("items")
      .select(`${TASK}, boards!inner(workspace_id)`)
      .eq("boards.workspace_id", workspaceId)
      .is("archived_at", null)
      .is("parent_item_id", null);
    if (term) {
      const pattern = `*${term.replace(/ /g, "*")}*`;
      request = request.or(`name.ilike.${pattern},ticket.ilike.${pattern}`);
    }
    const result = await request.order("updated_at", { ascending: false }).limit(Math.max(1, Math.min(limit, 20)));
    return unwrapList<TaskRow>(result, "tags.searchTasks").map(toTask);
  }

  async tasksByIds(ids: readonly EntityId[]): Promise<TagTaskRow[]> {
    const wanted = [...new Set(ids)].slice(0, MAX_IDS);
    if (wanted.length === 0) return [];
    const result = await db().from("items").select(TASK).in("id", wanted);
    return unwrapList<TaskRow>(result, "tags.tasksByIds").map(toTask);
  }

  async sheetsInWorkspace(workspaceId: EntityId): Promise<TagSheetRow[]> {
    const result = await db().from("tracker_sheets").select("id, tracker_id, name, trackers!inner(workspace_id)").eq("trackers.workspace_id", workspaceId).order("name", { ascending: true });
    return unwrapList<{ id: string; tracker_id: string; name: string }>(result, "tags.sheetsInWorkspace").map((row) => ({ id: row.id, trackerId: row.tracker_id, name: row.name }));
  }

  async assetsByIds(ids: readonly EntityId[]): Promise<TagAssetRow[]> {
    const wanted = [...new Set(ids)].slice(0, MAX_IDS);
    if (wanted.length === 0) return [];
    const result = await db().from("item_assets").select("id, item_id, board_id, name").in("id", wanted);
    return unwrapList<{ id: string; item_id: string; board_id: string; name: string }>(result, "tags.assetsByIds").map((row) => ({ id: row.id, itemId: row.item_id, boardId: row.board_id, name: row.name }));
  }

  async blocksByIds(blockIds: readonly EntityId[]): Promise<TagBlockRow[]> {
    const wanted = [...new Set(blockIds)].slice(0, MAX_IDS);
    if (wanted.length === 0) return [];
    // A block is its lines: the first one the reader may see names it.
    const result = await db().from("item_assets").select("block_id, block_name, item_id, board_id").in("block_id", wanted).order("position", { ascending: true }).limit(500);
    const rows = unwrapList<{ block_id: string; block_name: string | null; item_id: string; board_id: string }>(result, "tags.blocksByIds");
    return firstPerBlock(rows.map((row) => ({ blockId: row.block_id, itemId: row.item_id, boardId: row.board_id, name: row.block_name?.trim() || "Asset block" })));
  }
}

function firstPerBlock(rows: readonly TagBlockRow[]): TagBlockRow[] {
  const seen = new Map<string, TagBlockRow>();
  for (const row of rows) if (!seen.has(row.blockId)) seen.set(row.blockId, row);
  return [...seen.values()];
}
