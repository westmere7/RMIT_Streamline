import type { AssetLink, ItemAsset, ItemAssetInput, ItemAssetPatch } from "@/domain";
import { normalizeAssetLinks } from "@/domain";
import type { ItemAssetRepository } from "@/data/repositories";
import { assertOk, chunk, db, unwrap, unwrapAll, unwrapList, unwrapMaybe } from "../client";

const ASSET =
  "id, item_id, board_id, name, asset_type, quantity, assignee_ids, due_date, completed_at, notes, links, block_id, block_name, block_links, position, tracker_sheet_id, tracker_row_id, created_by, created_at, updated_at";

interface ItemAssetRow {
  id: string;
  item_id: string;
  board_id: string;
  name: string;
  asset_type: string | null;
  quantity: number | null;
  assignee_ids: string[] | null;
  due_date: string | null;
  completed_at: string | null;
  notes: string | null;
  links: unknown;
  block_id: string | null;
  block_name: string | null;
  block_links: unknown;
  position: number;
  tracker_sheet_id?: string | null;
  tracker_row_id?: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

function toItemAsset(row: ItemAssetRow): ItemAsset {
  return {
    id: row.id,
    itemId: row.item_id,
    boardId: row.board_id,
    name: row.name,
    assetType: row.asset_type,
    quantity: row.quantity,
    assigneeIds: row.assignee_ids ?? [],
    dueDate: row.due_date,
    completedAt: row.completed_at,
    notes: row.notes,
    links: normalizeAssetLinks(row.links),
    blockId: row.block_id,
    blockName: row.block_name,
    blockLinks: normalizeAssetLinks(row.block_links),
    position: row.position,
    trackerSheetId: row.tracker_sheet_id ?? null,
    trackerRowId: row.tracker_row_id ?? null,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Asset lines. `item_assets_select` limits rows to items the caller can see and
 * the write policies to items they can edit, so the queries filter by item or
 * board only. board_id is set by a trigger from the item, whatever is sent.
 */
export class SupabaseItemAssetRepository implements ItemAssetRepository {
  async getById(id: string): Promise<ItemAsset | null> {
    const result = await db().from("item_assets").select(ASSET).eq("id", id).maybeSingle();
    const row = unwrapMaybe<ItemAssetRow>(result, "item_assets.getById");
    return row ? toItemAsset(row) : null;
  }

  async listByItem(itemId: string): Promise<ItemAsset[]> {
    const result = await db().from("item_assets").select(ASSET).eq("item_id", itemId).order("position", { ascending: true }).order("created_at", { ascending: true });
    return unwrapList<ItemAssetRow>(result, "item_assets.listByItem").map(toItemAsset);
  }

  async listByItems(itemIds: string[]): Promise<ItemAsset[]> {
    if (itemIds.length === 0) return [];
    // Paged: tasks with sheets run to hundreds of lines each, past a request's thousand rows.
    const pages = await Promise.all(
      chunk(itemIds).map((part) =>
        unwrapAll<ItemAssetRow>(
          (from, to) => db().from("item_assets").select(ASSET).in("item_id", part).order("position", { ascending: true }).order("created_at", { ascending: true }).order("id", { ascending: true }).range(from, to),
          "item_assets.listByItems",
        ),
      ),
    );
    return pages.flat().map(toItemAsset);
  }

  async listByBoard(boardId: string): Promise<ItemAsset[]> {
    // Paged, like listByItems: a board's lines can pass a request's thousand rows.
    const rows = await unwrapAll<ItemAssetRow>(
      (from, to) => db().from("item_assets").select(ASSET).eq("board_id", boardId).order("position", { ascending: true }).order("created_at", { ascending: true }).order("id", { ascending: true }).range(from, to),
      "item_assets.listByBoard",
    );
    return rows.map(toItemAsset);
  }

  /** `assignee_ids @> {id}`, which the GIN index on assignee_ids answers. Paged, in the order listByBoard reads. */
  async listAssignedTo(boardIds: string[], userId: string): Promise<ItemAsset[]> {
    if (boardIds.length === 0) return [];
    const pages = await Promise.all(
      chunk(boardIds).map((part) =>
        unwrapAll<ItemAssetRow>(
          (from, to) =>
            db()
              .from("item_assets")
              .select(ASSET)
              .in("board_id", part)
              .contains("assignee_ids", [userId])
              .order("position", { ascending: true })
              .order("created_at", { ascending: true })
              .order("id", { ascending: true })
              .range(from, to),
          "item_assets.listAssignedTo",
        ),
      ),
    );
    return pages.flat().map(toItemAsset);
  }

  async create(input: ItemAssetInput): Promise<ItemAsset> {
    const result = await db().from("item_assets").insert(insertPayload(input)).select(ASSET).single();
    return toItemAsset(unwrap<ItemAssetRow>(result, "item_assets.create"));
  }

  async createMany(inputs: ItemAssetInput[]): Promise<ItemAsset[]> {
    if (inputs.length === 0) return [];
    const pages = await Promise.all(chunk(inputs, 200).map(async (part) => unwrapList<ItemAssetRow>(await db().from("item_assets").insert(part.map(insertPayload)).select(ASSET), "item_assets.createMany")));
    return pages.flat().map(toItemAsset);
  }

  async deleteMany(ids: string[]): Promise<void> {
    for (const part of chunk(ids)) assertOk(await db().from("item_assets").delete().in("id", part), "item_assets.deleteMany");
  }

  async detachFromSheet(sheetId: string): Promise<void> {
    assertOk(await db().from("item_assets").update({ tracker_sheet_id: null, tracker_row_id: null }).eq("tracker_sheet_id", sheetId), "item_assets.detachFromSheet");
  }

  async attachToSheet(sheetId: string, pairs: ReadonlyArray<{ id: string; rowId: string; updatedAt: string; itemId?: string; boardId?: string }>): Promise<string[]> {
    const attached: string[] = [];
    // One line a write, each only while it is in no sheet and as it was read; a few at a time.
    for (const part of chunk([...pairs], 8)) {
      const results = await Promise.all(
        part.map(async (pair) => {
          // A new item_id brings its board with it (the item_assets_set_board trigger); RLS needs edit rights on both tasks.
          const payload = { tracker_sheet_id: sheetId, tracker_row_id: pair.rowId, ...(pair.itemId ? { item_id: pair.itemId } : {}) };
          const result = await db().from("item_assets").update(payload).eq("id", pair.id).is("tracker_sheet_id", null).eq("updated_at", pair.updatedAt).select("id");
          // A row another save gave a line meanwhile breaks the unique pair: that line is simply not taken.
          return result.error ? [] : (result.data ?? []).map((r: { id: string }) => r.id);
        }),
      );
      attached.push(...results.flat());
    }
    return attached;
  }

  async listBySheet(sheetId: string): Promise<ItemAsset[]> {
    const result = await db().from("item_assets").select(ASSET).eq("tracker_sheet_id", sheetId).order("position", { ascending: true });
    return unwrapList<ItemAssetRow>(result, "item_assets.listBySheet").map(toItemAsset);
  }

  async update(id: string, patch: ItemAssetPatch): Promise<ItemAsset> {
    const payload: Record<string, unknown> = {};
    if (patch.name !== undefined) payload.name = patch.name.trim();
    if (patch.assetType !== undefined) payload.asset_type = patch.assetType?.trim() || null;
    if (patch.quantity !== undefined) payload.quantity = patch.quantity;
    if (patch.assigneeIds !== undefined) payload.assignee_ids = peopleIds(patch.assigneeIds);
    if (patch.dueDate !== undefined) payload.due_date = patch.dueDate;
    if (patch.completedAt !== undefined) payload.completed_at = patch.completedAt;
    if (patch.links !== undefined) payload.links = cleanLinks(patch.links);
    if (patch.blockId !== undefined) payload.block_id = patch.blockId;
    if (patch.blockName !== undefined) payload.block_name = patch.blockName?.trim() || null;
    if (patch.blockLinks !== undefined) payload.block_links = cleanLinks(patch.blockLinks);
    if (patch.notes !== undefined) payload.notes = patch.notes?.trim() || null;
    if (patch.position !== undefined) payload.position = patch.position;
    const result = await db().from("item_assets").update(payload).eq("id", id).select(ASSET).single();
    return toItemAsset(unwrap<ItemAssetRow>(result, "item_assets.update"));
  }

  async delete(id: string): Promise<void> {
    assertOk(await db().from("item_assets").delete().eq("id", id), "item_assets.delete");
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The column is uuid[]: a stray value from a sheet cell would fail the whole write, so it is left out. */
function peopleIds(ids: readonly string[]): string[] {
  return ids.filter((id) => UUID.test(id));
}

/** One line as inserted. */
function insertPayload(input: ItemAssetInput): Record<string, unknown> {
  return {
    ...(input.id ? { id: input.id } : {}),
    item_id: input.itemId,
    board_id: input.boardId,
    name: input.name.trim(),
    asset_type: input.assetType?.trim() || null,
    quantity: input.quantity ?? null,
    assignee_ids: peopleIds(input.assigneeIds ?? []),
    due_date: input.dueDate ?? null,
    completed_at: input.completedAt ?? null,
    notes: input.notes?.trim() || null,
    links: cleanLinks(input.links ?? []),
    block_id: input.blockId ?? null,
    block_name: input.blockId ? input.blockName?.trim() || null : null,
    block_links: input.blockId ? cleanLinks(input.blockLinks ?? []) : [],
    position: input.position ?? 0,
    tracker_sheet_id: input.trackerSheetId ?? null,
    tracker_row_id: input.trackerSheetId ? (input.trackerRowId ?? null) : null,
    created_by: input.createdBy,
  };
}

/** What is written: the same list, trimmed, with empty links left out. */
function cleanLinks(links: readonly AssetLink[]): AssetLink[] {
  return normalizeAssetLinks(links);
}
