import type { ArchivePage, ArchiveQuery, ArchiveSortField, ColumnValue, Item, ItemColumnValue, ItemInput } from "@/domain";
import { MOVED_MEANWHILE, RefusedError } from "@/domain";
import type { ItemRepository } from "@/data/repositories";
import { NotFoundError } from "@/data/repositories";
import { assertOk, chunk, db, unwrap, unwrapAll, unwrapList, unwrapMaybe } from "../client";
import { fromItemPatch, toItem, toItemColumnValue, type ItemColumnValueRow, type ItemRow } from "../rows";

const ITEM =
  "id, board_id, group_id, parent_item_id, name, description, position, created_by, archived_at, cover_url, ticket, booked_via, allocated_at, created_at, updated_at";
const VALUE = "id, item_id, column_id, value_json, updated_at";

/**
 * Aliases for the joins a filtered archive read makes onto `item_column_values`.
 * One per filter kind: the alias is what the filters on that join are addressed
 * by, so two kinds cannot be mistaken for one another.
 */
const STATUS_JOIN = "st";
const PRIORITY_JOIN = "pr";
const PEOPLE_JOIN = "pe";
const TAGS_JOIN = "tg";

const ARCHIVE_SORT_COLUMNS: Record<ArchiveSortField, string> = { archivedAt: "archived_at", name: "name" };

/** Characters that would end a PostgREST filter early or widen an `ilike` match. */
const UNSAFE_IN_FILTER = /[%_*,()"\\]/g;

/**
 * A search term safe to drop into an `ilike` pattern inside an `or`.
 *
 * `*`, `%` and `_` would widen the match, and a comma, a bracket or a quote
 * would end the filter early and be read as syntax. None of them belong in a
 * task name being searched for, so they come out rather than being escaped.
 */
function likeTerm(search: string): string {
  return search.trim().replace(UNSAFE_IN_FILTER, "").trim();
}

/**
 * "Any of these values is in that array", as a PostgREST `or` over jsonb
 * containment: `{"userIds":["…"]}` is contained by the stored value when the
 * array holds that id, and one term per choice makes the kind an "any of".
 */
function jsonArrayAny(field: string, values: readonly string[]): string {
  return values.map((value) => `value_json.cs.${JSON.stringify({ [field]: [value] })}`).join(",");
}

export class SupabaseItemRepository implements ItemRepository {
  async listByBoard(boardId: string, options?: { includeArchived?: boolean }): Promise<Item[]> {
    const rows = await unwrapAll<ItemRow>((from, to) => {
      let query = db().from("items").select(ITEM).eq("board_id", boardId);
      if (!options?.includeArchived) query = query.is("archived_at", null);
      // Ordered inside the pager: `range` slices the ordered set, so the order
      // has to be the same on every page or the pages overlap.
      return query.order("position", { ascending: true }).order("id", { ascending: true }).range(from, to);
    }, "items.listByBoard");
    return rows.map(toItem);
  }

  /**
   * One page of the board's archive.
   *
   * Everything that narrows the list is expressed as part of the query, so the
   * database does the work and the answer is the page: the filters, the order,
   * the count of what matched, and the slice. Filters that read a column value
   * become inner joins onto `item_column_values` — one alias per kind, so two
   * filters mean an item has to satisfy both, while several choices within one
   * kind mean any of them, which is how the board's own filters read.
   */
  async listArchivedPage(query: ArchiveQuery): Promise<ArchivePage<Item>> {
    const embeds: string[] = [];
    if (query.status) embeds.push(`${STATUS_JOIN}:item_column_values!inner(item_id)`);
    if (query.priority) embeds.push(`${PRIORITY_JOIN}:item_column_values!inner(item_id)`);
    if (query.people) embeds.push(`${PEOPLE_JOIN}:item_column_values!inner(item_id)`);
    if (query.tags) embeds.push(`${TAGS_JOIN}:item_column_values!inner(item_id)`);

    let request = db()
      .from("items")
      .select([ITEM, ...embeds].join(", "), { count: "exact" })
      .eq("board_id", query.boardId)
      .not("archived_at", "is", null)
      // A subitem is archived with its parent and restored with it; the archive
      // lists the tasks that were put away, not their parts.
      .is("parent_item_id", null);

    const search = likeTerm(query.search);
    if (search) request = request.or(`name.ilike.*${search}*,ticket.ilike.*${search}*`);
    if (query.groupIds.length > 0) request = request.in("group_id", query.groupIds);

    if (query.status) {
      request = request.eq(`${STATUS_JOIN}.column_id`, query.status.columnId).in(`${STATUS_JOIN}.value_json->>labelId`, query.status.labelIds);
    }
    if (query.priority) {
      request = request.eq(`${PRIORITY_JOIN}.column_id`, query.priority.columnId).in(`${PRIORITY_JOIN}.value_json->>labelId`, query.priority.labelIds);
    }
    if (query.people) {
      request = request.in(`${PEOPLE_JOIN}.column_id`, query.people.columnIds).or(jsonArrayAny("userIds", query.people.userIds), { referencedTable: PEOPLE_JOIN });
    }
    if (query.tags) {
      request = request.in(`${TAGS_JOIN}.column_id`, query.tags.columnIds).or(jsonArrayAny("tags", query.tags.values), { referencedTable: TAGS_JOIN });
    }

    const ascending = query.sort.direction === "asc";
    const result = await request
      .order(ARCHIVE_SORT_COLUMNS[query.sort.field], { ascending, nullsFirst: false })
      // A second key so two rows archived in the same moment keep their order
      // between one page and the next.
      .order("id", { ascending })
      .range(query.offset, query.offset + query.limit - 1);

    // The select is assembled from the filters that are on, so it is a string
    // the client cannot type-check against the schema. The columns it asks for
    // are ITEM either way; the joins only narrow which rows come back.
    const rows = unwrapList<ItemRow>(result as unknown as { data: ItemRow[] | null; error: null }, "items.listArchivedPage");
    return { rows: rows.map(toItem), total: result.count ?? rows.length };
  }

  async countArchived(boardId: string): Promise<number> {
    const result = await db()
      .from("items")
      .select("id", { count: "exact", head: true })
      .eq("board_id", boardId)
      .not("archived_at", "is", null)
      .is("parent_item_id", null);
    assertOk(result, "items.countArchived");
    return result.count ?? 0;
  }

  /** Live top-level tasks on each board, in one read (board_item_counts, 0161; the caller's own RLS). */
  async countLiveMany(boardIds: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>(boardIds.map((id) => [id, 0]));
    const pages = await Promise.all(chunk(boardIds).map((part) => db().rpc("board_item_counts", { p_board_ids: part })));
    for (const page of pages) for (const row of unwrapList<{ board_id: string; live: number | string }>(page, "items.countLiveMany")) out.set(row.board_id, Number(row.live));
    return out;
  }

  /** A head request: the count comes back in a header and no rows travel. */
  async countLive(boardId: string): Promise<number> {
    const result = await db()
      .from("items")
      .select("id", { count: "exact", head: true })
      .eq("board_id", boardId)
      .is("archived_at", null)
      .is("parent_item_id", null);
    assertOk(result, "items.countLive");
    return result.count ?? 0;
  }

  async listByTicket(boardIds: string[], ticket: string): Promise<Item[]> {
    if (boardIds.length === 0) return [];
    const rows = await unwrapAll<ItemRow>(
      (from, to) => db().from("items").select(ITEM).in("board_id", boardIds).eq("ticket", ticket).order("id", { ascending: true }).range(from, to),
      "items.listByTicket",
    );
    return rows.map(toItem);
  }

  /** public.ticket_taken (0147). A database without it yet answers "free", as before it existed. */
  async ticketTaken(workspaceId: string, ticket: string, itemId: string): Promise<boolean> {
    const result = await db().rpc("ticket_taken", { p_workspace: workspaceId, p_ticket: ticket, p_item: itemId });
    if (result.error?.code === "PGRST202") return false;
    if (result.error) throw new Error(`items.ticketTaken: ${result.error.message}`);
    return result.data === true;
  }

  /** public.can_edit_task (0147). A database without it yet leaves the write to decide, as before. */
  async canEdit(itemId: string): Promise<boolean> {
    const result = await db().rpc("can_edit_task", { p_item: itemId });
    if (result.error?.code === "PGRST202") return true;
    if (result.error) throw new Error(`items.canEdit: ${result.error.message}`);
    return result.data === true;
  }

  async listTicketed(boardIds: string[]): Promise<Item[]> {
    if (boardIds.length === 0) return [];
    const rows = await unwrapAll<ItemRow>(
      (from, to) => db().from("items").select(ITEM).in("board_id", boardIds).not("ticket", "is", null).order("id", { ascending: true }).range(from, to),
      "items.listTicketed",
    );
    return rows.map(toItem);
  }

  async countTicketed(boardIds: string[]): Promise<number> {
    if (boardIds.length === 0) return 0;
    const result = await db().from("items").select("id", { count: "exact", head: true }).in("board_id", boardIds).not("ticket", "is", null);
    assertOk(result, "items.countTicketed");
    return result.count ?? 0;
  }

  /**
   * One statement in the database, rather than one update per ticket from here.
   * Every ticket takes a different new value, so `updateMany` has nothing to
   * group and degenerates into a round trip each.
   */
  async rewriteTicketPrefix(boardIds: string[], prefix: string): Promise<number> {
    if (boardIds.length === 0) return 0;
    const result = await db().rpc("rewrite_ticket_prefix", { p_boards: boardIds, p_prefix: prefix });
    if (result.error) throw new Error(`items.rewriteTicketPrefix: ${result.error.message}`);
    return Number(result.data) || 0;
  }

  async listByIds(ids: string[]): Promise<Item[]> {
    if (ids.length === 0) return [];
    const pages = await Promise.all(
      chunk(ids).map(async (part) => unwrapList<ItemRow>(await db().from("items").select(ITEM).in("id", part), "items.listByIds")),
    );
    return pages.flat().map(toItem);
  }

  async getById(id: string): Promise<Item | null> {
    const result = await db().from("items").select(ITEM).eq("id", id).maybeSingle();
    const row = unwrapMaybe<ItemRow>(result, "items.getById");
    return row ? toItem(row) : null;
  }

  async create(input: ItemInput & { position: number; id?: string }): Promise<Item> {
    const payload = {
      ...(input.id ? { id: input.id } : {}),
      board_id: input.boardId,
      group_id: input.groupId,
      parent_item_id: input.parentItemId ?? null,
      name: input.name,
      description: input.description ?? null,
      ticket: input.ticket ?? null,
      position: input.position,
      created_by: input.createdBy,
      // Only bookings set it, and they write with the service role (0134 refuses it from a member).
      ...(input.bookedVia ? { booked_via: input.bookedVia } : {}),
    };
    const result = await db().from("items").insert(payload).select(ITEM).single();
    return toItem(unwrap<ItemRow>(result, "items.create"));
  }

  async setBookingBrief(itemId: string, brief: string | null): Promise<void> {
    assertOk(await db().from("items").update({ booking_brief: brief }).eq("id", itemId), "items.setBookingBrief");
  }

  async listBookingBriefs(itemIds: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (const ids of chunk(itemIds, 200)) {
      if (ids.length === 0) continue;
      const result = await db().from("items").select("id, booking_brief").in("id", ids).not("booking_brief", "is", null);
      for (const row of unwrapList<{ id: string; booking_brief: string | null }>(result, "items.listBookingBriefs")) {
        if (row.booking_brief?.trim()) out.set(row.id, row.booking_brief);
      }
    }
    return out;
  }

  async getPicFromAssets(itemId: string): Promise<string[]> {
    const result = await db().from("items").select("pic_from_assets").eq("id", itemId).maybeSingle();
    return unwrapMaybe<{ pic_from_assets: string[] | null }>(result, "items.getPicFromAssets")?.pic_from_assets ?? [];
  }

  async setPicFromAssets(itemId: string, userIds: string[]): Promise<void> {
    assertOk(await db().from("items").update({ pic_from_assets: userIds }).eq("id", itemId), "items.setPicFromAssets");
  }

  async update(id: string, patch: Partial<Omit<Item, "id" | "boardId" | "createdAt">>): Promise<Item> {
    const result = await db().from("items").update(fromItemPatch(patch)).eq("id", id).select(ITEM).single();
    return toItem(unwrap<ItemRow>(result, "items.update"));
  }

  /**
   * One statement per distinct patch. Items in a batch usually share the same
   * change (archive, move to group), so identical patches are grouped and sent
   * as a single `in (...)` update.
   */
  async updateMany(patches: Array<{ id: string; patch: Partial<Omit<Item, "id" | "boardId" | "createdAt">> }>): Promise<Item[]> {
    if (patches.length === 0) return [];
    const byPatch = new Map<string, { payload: Record<string, unknown>; ids: string[] }>();
    for (const { id, patch } of patches) {
      const payload = fromItemPatch(patch);
      const key = JSON.stringify(payload);
      const entry = byPatch.get(key);
      if (entry) entry.ids.push(id);
      else byPatch.set(key, { payload, ids: [id] });
    }
    const updated: Item[] = [];
    for (const { payload, ids } of byPatch.values()) {
      for (const part of chunk(ids)) {
        const result = await db().from("items").update(payload).in("id", part).select(ITEM);
        updated.push(...unwrapList<ItemRow>(result, "items.updateMany").map(toItem));
      }
    }
    return updated;
  }

  async moveToBoard(itemId: string, input: { boardId: string; groupId: string; position: number; onlyFromBoardId?: string }): Promise<Item> {
    // Subitems come along: they are part of the task, and a subitem left on the
    // old board would be an orphan row its parent no longer lists. Only those on
    // the task's own board: a row planted under it from elsewhere stays put.
    const from = unwrap<{ board_id: string }>(await db().from("items").select("board_id").eq("id", itemId).single(), "items.moveToBoard.from");
    const subitems = await db().from("items").select("id").eq("parent_item_id", itemId).eq("board_id", from.board_id);
    const moving = [itemId, ...unwrapList<{ id: string }>(subitems, "items.moveToBoard.subitems").map((row) => row.id)];

    // The task row first. Its update policy checks the right to edit the board
    // it leaves and the board it lands on, so a move that is not allowed stops
    // here, before any value has been deleted.
    let update = db().from("items").update({ board_id: input.boardId, group_id: input.groupId, position: input.position }).eq("id", itemId);
    // Conditional on where it is, in the same statement: a race has one winner.
    if (input.onlyFromBoardId) update = update.eq("board_id", input.onlyFromBoardId);
    const rows = unwrapList<ItemRow>(await update.select(ITEM), "items.moveToBoard");
    if (rows.length === 0) {
      if (input.onlyFromBoardId) throw new RefusedError(MOVED_MEANWHILE);
      throw new NotFoundError("Item", itemId);
    }
    const movedItem = toItem(rows[0]!);
    const subitemIds = moving.slice(1);
    for (const part of chunk(subitemIds)) {
      if (part.length) assertOk(await db().from("items").update({ board_id: input.boardId, group_id: input.groupId }).in("id", part), "items.moveToBoard.subitems");
    }

    // Values keyed by a column of the board being left. Read the destination's
    // columns and delete every value whose column is not among them, rather
    // than deleting all of them: a board may legitimately share a column id
    // with itself when the move is a no-op.
    const destColumns = await db().from("board_columns").select("id").eq("board_id", input.boardId);
    const keep = new Set(unwrapList<{ id: string }>(destColumns, "items.moveToBoard.columns").map((c) => c.id));
    for (const part of chunk(moving)) {
      const existing = await db().from("item_column_values").select("id, column_id").in("item_id", part);
      const stale = unwrapList<{ id: string; column_id: string }>(existing, "items.moveToBoard.values")
        .filter((row) => !keep.has(row.column_id))
        .map((row) => row.id);
      for (const ids of chunk(stale)) {
        if (ids.length) assertOk(await db().from("item_column_values").delete().in("id", ids), "items.moveToBoard.deleteValues");
      }
    }

    // The deliverables' denormalised board, so the new board's asset reads find
    // them and the old board's stop counting them.
    for (const part of chunk(moving)) {
      assertOk(await db().from("item_assets").update({ board_id: input.boardId }).in("item_id", part), "items.moveToBoard.assets");
    }

    // Values keep a denormalised board too, for the realtime filter. The trigger
    // that maintains it fires when a value is written, not when its item moves,
    // and a value on a column both boards share is not rewritten here — so any
    // that survived the delete above are corrected explicitly. A stale one would
    // leave this row shouting at the board it used to be on.
    for (const part of chunk(moving)) {
      assertOk(await db().from("item_column_values").update({ board_id: input.boardId }).in("item_id", part), "items.moveToBoard.values.board");
    }

    return movedItem;
  }

  /** Subitems, values, comments and links cascade from the item rows. */
  async deleteMany(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    for (const part of chunk(ids)) {
      assertOk(await db().from("items").delete().in("id", part), "items.deleteMany");
    }
  }

  // ---- Values --------------------------------------------------------------

  /**
   * Every value on the board, by the value's own board_id (indexed, and kept
   * equal to its column's board by enforce_value_same_board). Reading the
   * board's column ids first and then filtering by them was a round trip more
   * on every board opened. Paged as listValuesByColumns is.
   */
  async listValuesByBoard(boardId: string): Promise<ItemColumnValue[]> {
    const rows = await unwrapAll<ItemColumnValueRow>(
      (from, to) => db().from("item_column_values").select(VALUE).eq("board_id", boardId).order("id", { ascending: true }).range(from, to),
      "item_column_values.listValuesByBoard",
    );
    return rows.map(toItemColumnValue);
  }

  async listValuesByItem(itemId: string): Promise<ItemColumnValue[]> {
    const result = await db().from("item_column_values").select(VALUE).eq("item_id", itemId);
    return unwrapList<ItemColumnValueRow>(result, "item_column_values.listValuesByItem").map(toItemColumnValue);
  }

  /**
   * Every value on these columns.
   *
   * Paged, not merely chunked: the chunks bound the *filter* so the URL stays
   * short, and the range bounds the *answer* so PostgREST does not stop at its
   * default 1000 rows and leave the caller thinking that was all of them. One
   * workspace-wide read of a single column type already passes that mark.
   */
  /** As `listValuesByColumns`, filtered the other way. Same chunking, same paging. */
  async listValuesByItems(itemIds: string[]): Promise<ItemColumnValue[]> {
    if (itemIds.length === 0) return [];
    const pages = await Promise.all(
      chunk(itemIds).map((part) =>
        unwrapAll<ItemColumnValueRow>(
          (from, to) => db().from("item_column_values").select(VALUE).in("item_id", part).order("id", { ascending: true }).range(from, to),
          "item_column_values.listValuesByItems",
        ),
      ),
    );
    return pages.flat().map(toItemColumnValue);
  }

  /**
   * jsonb containment (`value_json @> {"userIds":[id]}`) on the boards asked
   * about, so only the cells that name the person leave the database. Paged:
   * someone on hundreds of tasks passes a thousand rows.
   */
  async listValuesNamingUser(boardIds: string[], userId: string, options?: { direct?: boolean }): Promise<ItemColumnValue[]> {
    if (boardIds.length === 0) return [];
    const pages = await Promise.all(
      chunk(boardIds).map((part) =>
        unwrapAll<ItemColumnValueRow>(
          options?.direct
            ? // The service role: no RLS to pay for, and can_view_item has no one to check.
              (from, to) => db().from("item_column_values").select(VALUE).in("board_id", part).contains("value_json", { userIds: [userId] }).order("id", { ascending: true }).range(from, to)
            : // values_naming_user (0160): the jsonb test first, then can_view_item on
          // what is left. Through RLS the check ran on every value of those
          // boards first, 1.4 s a read on live.
              (from, to) => db().rpc("values_naming_user", { p_board_ids: part, p_user_id: userId }).range(from, to),
          "item_column_values.listValuesNamingUser",
        ),
      ),
    );
    return pages.flat().map(toItemColumnValue);
  }

  async listValuesByColumns(columnIds: string[]): Promise<ItemColumnValue[]> {
    if (columnIds.length === 0) return [];
    const pages = await Promise.all(
      chunk(columnIds).map((part) =>
        unwrapAll<ItemColumnValueRow>(
          (from, to) => db().from("item_column_values").select(VALUE).in("column_id", part).order("id", { ascending: true }).range(from, to),
          "item_column_values.listValuesByColumns",
        ),
      ),
    );
    return pages.flat().map(toItemColumnValue);
  }

  async setValue(itemId: string, columnId: string, value: ColumnValue): Promise<ItemColumnValue> {
    const [result] = await this.setValues([{ itemId, columnId, value }]);
    if (!result) throw new Error("setValue produced no result");
    return result;
  }

  async setValues(values: Array<{ itemId: string; columnId: string; value: ColumnValue }>): Promise<ItemColumnValue[]> {
    if (values.length === 0) return [];
    // `unique (item_id, column_id)` makes this an upsert of one row per pair.
    const payload = values.map((v) => ({ item_id: v.itemId, column_id: v.columnId, value_json: v.value, updated_at: new Date().toISOString() }));
    const result = await db().from("item_column_values").upsert(payload, { onConflict: "item_id,column_id" }).select(VALUE);
    return unwrapList<ItemColumnValueRow>(result, "item_column_values.setValues").map(toItemColumnValue);
  }

  async setValuesIfAbsent(values: Array<{ itemId: string; columnId: string; value: ColumnValue }>): Promise<ItemColumnValue[]> {
    if (values.length === 0) return [];
    // `on conflict do nothing`: a pair that already has a row keeps it, so a value
    // set by the user while the item was still being created is never replaced.
    const payload = values.map((v) => ({ item_id: v.itemId, column_id: v.columnId, value_json: v.value, updated_at: new Date().toISOString() }));
    const result = await db().from("item_column_values").upsert(payload, { onConflict: "item_id,column_id", ignoreDuplicates: true }).select(VALUE);
    return unwrapList<ItemColumnValueRow>(result, "item_column_values.setValuesIfAbsent").map(toItemColumnValue);
  }
}
