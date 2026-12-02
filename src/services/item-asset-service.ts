import type { ActivityEventType, ActivityInput, ActivityMetadata, AssetLink, EntityId, ItemAsset, ItemAssetInput, ItemAssetPatch, SheetAssetLine, TrackerSheet } from "@/domain";
import { dateTrio, deadlineWritesTo, isMappingUsable, latestAssetDue, picFromAssets, progressColumnValue, readDateState, recapAssets, recapColumnValue, resolveColumnRoles, sheetAssetLines } from "@/domain";
import type { Repositories } from "@/data/repositories";
import { NotFoundError } from "@/data/repositories";
import { todayISO } from "@/lib/dates/dates";
import { newId } from "@/lib/ids";
import type { ItemService } from "@/services/item-service";

/**
 * A task's asset lines, and the "Assets recap" cells that summarise them.
 *
 * The lines are the truth; the recap value stored in an ASSETS_RECAP column is a
 * cache written here after every change so the board can sort, filter and
 * export it without reading every line. Cells still recompute from the live
 * lines when they have them, so the two never disagree on screen.
 *
 * Every change is also written to the activity feed, with the item and the
 * board on it, so the same movement is read on the task's Activity tab, in the
 * board's activity and in the workspace feed.
 */
/** What a board needs to know about its deliverables. See `ItemAssetService.loadBoard`. */
export interface BoardAssets {
  /** Every line stored on this board. Board totals are counted from these and nothing else. */
  lines: ItemAsset[];
  /** What each row shows: its own lines, then anything shared into it through a link. */
  byItem: Map<EntityId, ItemAsset[]>;
  /** Other boards holding lines shared into this one, so a subscription can watch them too. */
  linkedBoardIds: EntityId[];
}

/** Where a change to a tracker sheet's line made on the task is written: its row in the sheet. Set by TrackerService. */
export type SheetLineEditHandler = (line: ItemAsset, patch: ItemAssetPatch, actorId: EntityId, people: Array<{ id: EntityId; name: string; email: string | null }>) => Promise<void>;

/** What a sheet sync changed, for the save indicator and the tests. */
export interface SheetSyncResult {
  added: number;
  updated: number;
  removed: number;
}

/** Positions after the task's own lines, so a sheet's lines read as their own group. */
const SHEET_POSITION_BASE = 100_000;

export class ItemAssetService {
  private sheetLineEdit: SheetLineEditHandler | null = null;

  /** `items` writes the PIC a line's people feed (see `syncPic`); without it the PIC is left alone. */
  constructor(
    private readonly repos: Repositories,
    private readonly items?: ItemService,
  ) {}

  /** Lets a change to a sheet's line on the task change its row in the sheet instead (see `update`). */
  onSheetLineEdit(handler: SheetLineEditHandler): void {
    this.sheetLineEdit = handler;
  }

  /**
   * Makes a task's asset lines match its tracker sheet: one line a data row,
   * added, changed and removed by row id, so a line keeps its id (and anything
   * hanging off it) while its row lives. Only what moved is written, and a save
   * that changed nothing the lines show writes nothing at all.
   *
   * An unlinked sheet, or one whose mapping cannot name a line, has no lines:
   * any it wrote before are taken off.
   */
  async syncFromSheet(sheet: Pick<TrackerSheet, "id" | "itemId" | "assetMapping" | "columns" | "rows">, actorId: EntityId): Promise<SheetSyncResult> {
    const existing = await this.repos.itemAssets.listBySheet(sheet.id);
    const itemId = sheet.itemId ?? existing[0]?.itemId ?? null;
    if (!itemId) return { added: 0, updated: 0, removed: 0 };
    const item = await this.repos.items.getById(itemId);
    if (!item) return { added: 0, updated: 0, removed: 0 };

    const linked = sheet.itemId === item.id && isMappingUsable(sheet.assetMapping);
    const desired = linked ? sheetAssetLines(sheet, sheet.assetMapping!, await this.people()) : [];
    const byRow = new Map(existing.map((line) => [line.trackerRowId ?? "", line]));
    const wanted = new Set(desired.map((line) => line.rowId));

    const creates: ItemAssetInput[] = [];
    const updates: Array<{ line: ItemAsset; patch: ItemAssetPatch }> = [];
    const now = new Date().toISOString();
    for (const line of desired) {
      const current = byRow.get(line.rowId);
      if (!current) {
        creates.push({ ...fieldsOf(line), itemId: item.id, boardId: item.boardId, completedAt: line.done ? now : null, trackerSheetId: sheet.id, trackerRowId: line.rowId, createdBy: actorId });
        continue;
      }
      const patch = diffLine(current, line, now);
      if (patch) updates.push({ line: current, patch });
    }
    const removals = existing.filter((line) => !wanted.has(line.trackerRowId ?? "") || line.itemId !== item.id);
    if (creates.length === 0 && updates.length === 0 && removals.length === 0) return { added: 0, updated: 0, removed: 0 };

    const people = await this.assigneesOf(item.id);
    if (removals.length) await this.repos.itemAssets.deleteMany(removals.map((line) => line.id));
    for (const { line, patch } of updates) await this.repos.itemAssets.update(line.id, patch);
    if (creates.length) await this.repos.itemAssets.createMany(creates);
    await this.recompute(item.id, item.boardId);

    // The feed hears about arrivals, departures and things finished, once each
    // and summed: typing in a sheet saves every second, and a renamed cell is
    // not news.
    const events: AssetEvent[] = [];
    if (creates.length) events.push({ eventType: "ASSET_ADDED", metadata: creates.length === 1 ? { assetName: creates[0]!.name } : { count: creates.length } });
    if (removals.length) events.push({ eventType: "ASSET_REMOVED", metadata: { assetName: removals.length === 1 ? removals[0]!.name : `${removals.length} lines` } });
    const finished = updates.filter(({ line, patch }) => patch.completedAt && !line.completedAt);
    if (finished.length) events.push({ eventType: "ASSET_COMPLETED", metadata: { assetName: finished.length === 1 ? (finished[0]!.patch.name ?? finished[0]!.line.name) : `${finished.length} lines` } });
    const reopened = updates.filter(({ line, patch }) => patch.completedAt === null && line.completedAt);
    if (reopened.length) events.push({ eventType: "ASSET_REOPENED", metadata: { assetName: reopened.length === 1 ? reopened[0]!.line.name : `${reopened.length} lines` } });
    await this.record(item.id, item.boardId, actorId, events);
    await this.syncPic(item.id, people, actorId);
    await this.keepDeadline(item.id, actorId);
    return { added: creates.length, updated: updates.length, removed: removals.length };
  }

  /** Everyone a PIC cell may name, under each name they go by. */
  private async people(): Promise<Array<{ id: EntityId; name: string; email: string | null }>> {
    const users = await this.repos.users.list();
    return users.flatMap((u) => {
      const full = `${u.firstName} ${u.lastName}`.trim();
      const names = [...new Set([u.displayName, full].filter(Boolean))];
      return names.map((name) => ({ id: u.id, name, email: u.email }));
    });
  }

  /** Refuses an edit to a sheet's line: those are changed in the sheet. */
  private guardSheetLine(line: ItemAsset | null | undefined): void {
    if (line?.trackerSheetId) throw new Error("This line comes from a spreadsheet. Change it in the sheet.");
  }

  /**
   * The item's deliverables, which on a linked task means the pair's.
   *
   * A line belongs to the item it was added to and is shown on every item
   * linked to it: one poster, seen from both boards. Copying instead would give
   * the two sides their own counts to disagree about.
   */
  async list(itemId: EntityId): Promise<ItemAsset[]> {
    // The task's own lines alongside the first look at its links: most tasks
    // have none, and the panel waits on this, so that is one round trip, not two.
    const [own, direct] = await Promise.all([this.repos.itemAssets.listByItem(itemId), this.repos.links.listByItems([itemId])]);
    if (direct.length === 0) return own;
    const ids = await this.sharedWith(itemId);
    if (ids.length === 1) return own;
    const lists = [own, ...(await Promise.all(ids.slice(1).map((id) => this.repos.itemAssets.listByItem(id))))];
    // The item's own lines first, then the far side's, each in its own order:
    // the list reads as "ours, and theirs" rather than interleaved by position
    // numbers that mean nothing across two boards.
    return lists.flat();
  }

  /**
   * A whole board's deliverables, as each of its rows actually shows them.
   *
   * The board needs two different answers about the same lines, and conflating
   * them is what made a linked row lie. `lines` is what is *stored here* — the
   * board's own totals, its chart, its workload, where counting the other
   * board's lines would be double counting. `byItem` is what each row *shows* —
   * its own lines plus everything shared into it through a link, which is the
   * set the item panel has always displayed.
   *
   * Before this, the status chip's progress bar and the Kanban card counted
   * `lines` per row: a task with three deliverables here and one on the board it
   * is linked to read "2 of 3 done" on the board and "2 of 4 done" in the panel
   * a few pixels away, and a task whose deliverables all live on the far side
   * showed no progress at all.
   *
   * Four reads whatever the size of the board, and only one of them is new for
   * a board with no links at all.
   */
  async loadBoard(boardId: EntityId, workspaceId: EntityId): Promise<BoardAssets> {
    const lines = await this.repos.itemAssets.listByBoard(boardId);
    const byItem = new Map<EntityId, ItemAsset[]>();
    for (const line of lines) byItem.set(line.itemId, [...(byItem.get(line.itemId) ?? []), line]);

    // Every link in the workspace: a handful of rows, and the only way to reach
    // the far side without reading this board's items back out of the database.
    const links = await this.repos.links.listByWorkspace(workspaceId);
    if (links.length === 0) return { lines, byItem, linkedBoardIds: [] };

    const neighbours = new Map<EntityId, EntityId[]>();
    for (const link of links) {
      for (const [from, to] of [
        [link.itemAId, link.itemBId],
        [link.itemBId, link.itemAId],
      ] as const) {
        neighbours.set(from, [...(neighbours.get(from) ?? []), to]);
      }
    }

    // Which of the linked items are on this board. Reading only the items that
    // appear in a link keeps this off the board's own item table.
    const linkedItems = await this.repos.items.listByIds([...neighbours.keys()]);
    const boardOf = new Map(linkedItems.map((item) => [item.id, item.boardId]));
    const near = linkedItems.filter((item) => item.boardId === boardId).map((item) => item.id);
    if (near.length === 0) return { lines, byItem, linkedBoardIds: [] };

    // The same walk `sharedWith` does, once for every linked row on the board,
    // so a chain of three linked tasks reaches the third the way the panel does.
    const shareSets = new Map<EntityId, EntityId[]>();
    const far = new Set<EntityId>();
    const linkedBoards = new Set<EntityId>();
    for (const itemId of near) {
      const seen = new Set<EntityId>([itemId]);
      let frontier = [itemId];
      while (frontier.length) {
        const next: EntityId[] = [];
        for (const id of frontier) {
          for (const end of neighbours.get(id) ?? []) {
            if (seen.has(end)) continue;
            seen.add(end);
            next.push(end);
          }
        }
        frontier = next;
      }
      const others = [...seen].filter((id) => id !== itemId);
      shareSets.set(itemId, others);
      for (const id of others) {
        far.add(id);
        const board = boardOf.get(id);
        if (board && board !== boardId) linkedBoards.add(board);
      }
    }

    const farLines = await this.repos.itemAssets.listByItems([...far]);
    const farByItem = new Map<EntityId, ItemAsset[]>();
    for (const line of farLines) farByItem.set(line.itemId, [...(farByItem.get(line.itemId) ?? []), line]);

    for (const [itemId, others] of shareSets) {
      const shared = others.flatMap((id) => farByItem.get(id) ?? []);
      if (shared.length === 0) continue;
      // The row's own lines first, then the far side's — the order the panel
      // reads them in.
      byItem.set(itemId, [...(byItem.get(itemId) ?? []), ...shared]);
    }

    return { lines, byItem, linkedBoardIds: [...linkedBoards] };
  }

  /**
   * Every item whose deliverables are the same as this one's: itself, and
   * everything reachable through links. Assets are never excluded from a link,
   * so no edge is skipped.
   */
  /**
   * A task is never due before its own assets (domain/board/deadline): after
   * lines are written, each copy of the task whose Due date or Timeline end is
   * earlier than the latest line is moved out to it. The app asks before this
   * happens where it can (the Assets tab); a sheet's sync, a booking or a copy
   * can't ask, so the task follows. Written through the item service so the
   * change is logged and linked copies hear of it like any other.
   */
  private async keepDeadline(itemId: EntityId, actorId: EntityId): Promise<void> {
    if (!this.items) return;
    const copies = await this.sharedWith(itemId);
    const lines = (await Promise.all(copies.map((id) => this.repos.itemAssets.listByItem(id)))).flat();
    const latest = latestAssetDue(lines);
    if (!latest) return;
    for (const copyId of copies) {
      const item = await this.repos.items.getById(copyId);
      if (!item || item.archivedAt) continue;
      const board = await this.repos.boards.getById(item.boardId);
      if (!board) continue;
      const trio = dateTrio(await this.repos.boards.listColumns(board.id));
      const values = await this.repos.items.listValuesByItem(copyId);
      const state = readDateState(trio, (id) => values.find((v) => v.columnId === id)?.value);
      for (const write of deadlineWritesTo(trio, state, latest)) {
        await this.items.setValue(copyId, write.column.id, write.value, { column: write.column, item, board, users: [], dateSync: false }, actorId);
      }
    }
  }

  private async sharedWith(itemId: EntityId): Promise<EntityId[]> {
    const seen = new Set<EntityId>([itemId]);
    let frontier: EntityId[] = [itemId];
    while (frontier.length) {
      const next: EntityId[] = [];
      for (const link of await this.repos.links.listByItems(frontier)) {
        for (const end of [link.itemAId, link.itemBId]) {
          if (seen.has(end)) continue;
          seen.add(end);
          next.push(end);
        }
      }
      frontier = next;
    }
    return [itemId, ...[...seen].filter((id) => id !== itemId)];
  }

  listByBoard(boardId: EntityId): Promise<ItemAsset[]> {
    return this.repos.itemAssets.listByBoard(boardId);
  }

  /** Adds a line at the end of the item's list. */
  async add(input: Omit<ItemAssetInput, "position" | "createdBy">, actorId: EntityId): Promise<ItemAsset> {
    if (!input.name.trim()) throw new Error("Say what the asset is");
    const people = await this.assigneesOf(input.itemId);
    const existing = (await this.repos.itemAssets.listByItem(input.itemId)).filter((a) => !a.trackerSheetId);
    const position = existing.length ? Math.max(...existing.map((a) => a.position)) + 1 : 0;
    const created = await this.repos.itemAssets.create({ ...input, position, createdBy: actorId });
    await this.recompute(input.itemId, created.boardId);
    await this.record(created.itemId, created.boardId, actorId, [{ eventType: "ASSET_ADDED", metadata: { assetName: created.name } }]);
    await this.syncPic(created.itemId, people, actorId);
    await this.keepDeadline(created.itemId, actorId);
    return created;
  }

  /**
   * Several lines at once, in order, after whatever the item already lists — a
   * booking's deliverables, a copy of another item's list, or a new block.
   */
  async addMany(lines: Array<Omit<ItemAssetInput, "position" | "createdBy">>, actorId: EntityId): Promise<ItemAsset[]> {
    const kept = lines.filter((line) => line.name.trim());
    if (kept.length === 0) return [];
    const people = await this.assigneesOf(kept[0]!.itemId);
    const existing = (await this.repos.itemAssets.listByItem(kept[0]!.itemId)).filter((a) => !a.trackerSheetId);
    const start = existing.length ? Math.max(...existing.map((a) => a.position)) + 1 : 0;
    const created = await Promise.all(kept.map((line, index) => this.repos.itemAssets.create({ ...line, position: start + index, createdBy: actorId })));
    const first = created[0]!;
    await this.recompute(first.itemId, first.boardId);
    // One entry for the batch: a booking with a dozen deliverables should read as
    // one arrival, not a dozen. A block arrives under its own name.
    const block = created.every((line) => line.blockId && line.blockId === first.blockId) ? first.blockName : null;
    await this.record(first.itemId, first.boardId, actorId, [
      created.length === 1 || block ? { eventType: "ASSET_ADDED", metadata: { assetName: block ?? first.name } } : { eventType: "ASSET_ADDED", metadata: { count: created.length } },
    ]);
    await this.syncPic(first.itemId, people, actorId);
    await this.keepDeadline(first.itemId, actorId);
    return created;
  }

  /**
   * Renames a block, changes who is in charge of all of it, or takes its lines
   * out of it. Every line is written, since each carries the block, and the
   * feed gets one entry for the block rather than one per line.
   */
  async updateBlock(itemId: EntityId, blockId: EntityId, patch: { name?: string; assigneeIds?: EntityId[]; links?: AssetLink[]; ungroup?: boolean }, actorId: EntityId): Promise<ItemAsset[]> {
    if (patch.name !== undefined && !patch.name.trim()) throw new Error("Name the asset block");
    const all = await this.list(itemId);
    const people = peopleOn(all);
    const lines = all.filter((line) => line.blockId === blockId);
    if (lines.length === 0) throw new NotFoundError("Asset block", blockId);
    this.guardSheetLine(lines[0]);
    const first = lines[0]!;
    const linePatch: ItemAssetPatch = {};
    if (patch.ungroup) Object.assign(linePatch, { blockId: null, blockName: null, blockLinks: [] });
    else {
      if (patch.name !== undefined) linePatch.blockName = patch.name.trim();
      if (patch.links !== undefined) linePatch.blockLinks = patch.links;
    }
    if (patch.assigneeIds !== undefined) linePatch.assigneeIds = patch.assigneeIds;
    const updated = await Promise.all(lines.map((line) => this.repos.itemAssets.update(line.id, linePatch)));
    await this.recompute(first.itemId, first.boardId);

    const blockName = first.blockName ?? "Asset block";
    const events: AssetEvent[] = [];
    if (!patch.ungroup && patch.name !== undefined && patch.name.trim() !== blockName) {
      events.push({ eventType: "ASSET_UPDATED", metadata: { assetName: blockName, assetField: "the asset block name", from: blockName, to: patch.name.trim() } });
    }
    if (patch.assigneeIds !== undefined) {
      const before = new Set(lines.flatMap((line) => line.assigneeIds));
      const added = patch.assigneeIds.filter((id) => !before.has(id));
      const removed = [...before].filter((id) => !patch.assigneeIds!.includes(id));
      if (added.length || removed.length) events.push({ eventType: "ASSET_UPDATED", metadata: { assetName: patch.name?.trim() || blockName, assetField: "who is in charge", addedUserIds: added, removedUserIds: removed } });
    }
    await this.record(first.itemId, first.boardId, actorId, events);
    await this.syncPic(itemId, people, actorId);
    return updated;
  }

  /**
   * Everything the block dialog edits, in one go: the block's name, people and
   * links, each line's name, type, quantity and due date, lines added and lines
   * taken off. The recap is rewritten once, at the end.
   */
  async saveBlock(itemId: EntityId, blockId: EntityId, form: SavedBlock, actorId: EntityId): Promise<void> {
    await this.saveBlockLines(itemId, blockId, form, actorId);
    await this.keepDeadline(itemId, actorId);
  }

  private async saveBlockLines(itemId: EntityId, blockId: EntityId, form: SavedBlock, actorId: EntityId): Promise<void> {
    const blockName = form.name.trim();
    if (!blockName) throw new Error("Name the asset block");
    const all = await this.list(itemId);
    const people = peopleOn(all);
    const current = all.filter((line) => line.blockId === blockId);
    if (current.length === 0) throw new NotFoundError("Asset block", blockId);
    const first = current[0]!;
    this.guardSheetLine(first);
    const shared: ItemAssetPatch = { blockName, assigneeIds: form.assigneeIds, blockLinks: form.links };
    const events: AssetEvent[] = [];

    const oldName = first.blockName ?? "Asset block";
    if (blockName !== oldName) events.push({ eventType: "ASSET_UPDATED", metadata: { assetName: oldName, assetField: "the asset block name", from: oldName, to: blockName } });
    const before = new Set(current.flatMap((line) => line.assigneeIds));
    const added = form.assigneeIds.filter((id) => !before.has(id));
    const removed = [...before].filter((id) => !form.assigneeIds.includes(id));
    if (added.length || removed.length) events.push({ eventType: "ASSET_UPDATED", metadata: { assetName: blockName, assetField: "who is in charge", addedUserIds: added, removedUserIds: removed } });

    const kept = new Set(form.lines.flatMap((line) => (line.id ? [line.id] : [])));
    for (const line of form.lines) {
      if (!line.id || !line.name.trim()) continue;
      const was = current.find((c) => c.id === line.id);
      if (!was) continue;
      const after = await this.repos.itemAssets.update(line.id, { ...shared, name: line.name.trim(), assetType: line.assetType, quantity: line.quantity, dueDate: line.dueDate });
      // Who is in charge is the block's, and was said once above.
      events.push(...changeEvents(was, after).filter((event) => event.metadata.assetField !== "who is in charge"));
    }
    for (const line of current) {
      if (kept.has(line.id)) continue;
      await this.repos.itemAssets.delete(line.id);
      events.push({ eventType: "ASSET_REMOVED", metadata: { assetName: line.name } });
    }
    const fresh = form.lines.filter((line) => !line.id && line.name.trim());
    if (fresh.length) {
      const existing = (await this.repos.itemAssets.listByItem(first.itemId)).filter((a) => !a.trackerSheetId);
      const start = existing.length ? Math.max(...existing.map((a) => a.position)) + 1 : 0;
      for (const [index, line] of fresh.entries()) {
        const created = await this.repos.itemAssets.create({
          itemId: first.itemId,
          boardId: first.boardId,
          name: line.name.trim(),
          assetType: line.assetType,
          quantity: line.quantity,
          dueDate: line.dueDate,
          assigneeIds: form.assigneeIds,
          blockId,
          blockName,
          blockLinks: form.links,
          position: start + index,
          createdBy: actorId,
        });
        events.push({ eventType: "ASSET_ADDED", metadata: { assetName: created.name } });
      }
    }
    await this.recompute(first.itemId, first.boardId);
    await this.record(first.itemId, first.boardId, actorId, events);
    await this.syncPic(itemId, people, actorId);
  }

  /** Removes a block and every line in it. */
  async removeBlock(itemId: EntityId, blockId: EntityId, actorId: EntityId): Promise<void> {
    const all = await this.list(itemId);
    const lines = all.filter((line) => line.blockId === blockId);
    if (lines.length === 0) return;
    const first = lines[0]!;
    this.guardSheetLine(first);
    await Promise.all(lines.map((line) => this.repos.itemAssets.delete(line.id)));
    await this.recompute(first.itemId, first.boardId);
    await this.record(first.itemId, first.boardId, actorId, [{ eventType: "ASSET_REMOVED", metadata: { assetName: first.blockName ?? "an asset block" } }]);
    await this.syncPic(itemId, peopleOn(all), actorId);
  }

  async update(id: EntityId, patch: ItemAssetPatch, actorId: EntityId): Promise<ItemAsset> {
    if (patch.name !== undefined && !patch.name.trim()) throw new Error("Say what the asset is");
    if (patch.quantity !== undefined && patch.quantity !== null && (!Number.isFinite(patch.quantity) || patch.quantity < 0)) throw new Error("Quantity must be zero or more");
    const before = await this.repos.itemAssets.getById(id);
    if (before?.trackerSheetId) {
      // A sheet's line is changed on the task like any other, by changing its
      // row in the sheet: the sheet's save then rewrites the line.
      if (!this.sheetLineEdit) this.guardSheetLine(before);
      await this.sheetLineEdit!(before, patch, actorId, await this.people());
      return (await this.repos.itemAssets.getById(id)) ?? before;
    }
    // Only a change of people can move the PIC, so nothing else pays for the read.
    const people = before && patch.assigneeIds !== undefined ? await this.assigneesOf(before.itemId) : null;
    const updated = await this.repos.itemAssets.update(id, patch);
    await this.recompute(updated.itemId, updated.boardId);
    if (before) await this.record(updated.itemId, updated.boardId, actorId, changeEvents(before, updated));
    if (people) await this.syncPic(updated.itemId, people, actorId);
    if (patch.dueDate !== undefined) await this.keepDeadline(updated.itemId, actorId);
    return updated;
  }

  async remove(id: EntityId, itemId: EntityId, boardId: EntityId, actorId: EntityId): Promise<void> {
    const before = await this.repos.itemAssets.getById(id);
    // Already gone (a second click on the same bin): nothing to remove or record.
    if (!before) return;
    this.guardSheetLine(before);
    const people = await this.assigneesOf(itemId);
    await this.repos.itemAssets.delete(id);
    await this.recompute(itemId, boardId);
    await this.record(itemId, boardId, actorId, [{ eventType: "ASSET_REMOVED", metadata: { assetName: before?.name } }]);
    await this.syncPic(itemId, people, actorId);
  }

  /**
   * Copies one item's lines onto another (an allocated request onto its
   * team-board mirror). Blocks come across as blocks of their own: a new id for
   * each, so the copy and the original can be regrouped apart.
   */
  async copyTo(fromItemId: EntityId, toItemId: EntityId, toBoardId: EntityId, actorId: EntityId): Promise<ItemAsset[]> {
    const lines = await this.repos.itemAssets.listByItem(fromItemId);
    const blocks = new Map<EntityId, EntityId>();
    const blockOf = (id: EntityId | null) => {
      if (!id) return null;
      if (!blocks.has(id)) blocks.set(id, newId());
      return blocks.get(id)!;
    };
    await this.keepDeadline(toItemId, actorId);
    return this.addMany(
      lines.map((line) => ({
        itemId: toItemId,
        boardId: toBoardId,
        name: line.name,
        assetType: line.assetType,
        quantity: line.quantity,
        assigneeIds: line.assigneeIds,
        dueDate: line.dueDate,
        notes: line.notes,
        blockId: blockOf(line.blockId),
        blockName: line.blockId ? line.blockName : null,
      })),
      actorId,
    );
  }

  /** Everyone in charge of at least one of the item's lines, its linked items' included. */
  private async assigneesOf(itemId: EntityId): Promise<Set<EntityId>> {
    return peopleOn(await this.list(itemId));
  }

  /**
   * Keeps the task's PIC in step with who its lines are on, as the board says:
   * somebody newly in charge of a line is added (Board settings, Assets: on by
   * default), and somebody left with none is taken off (off by default).
   *
   * Only the change is acted on, never the whole list, and removal only ever
   * takes off someone this added: the item remembers who they are
   * (`pic_from_assets`). Somebody already on the PIC, or put there by hand, is
   * never removed by it; a person taken off the PIC by hand is not put back
   * until they are given another line. Written through `ItemService.setValue`,
   * so it is logged, follows task links and fires automations like any other
   * edit.
   *
   * The lines are saved by now, so a PIC that cannot be written is reported
   * and the edit still stands.
   */
  private async syncPic(itemId: EntityId, before: ReadonlySet<EntityId>, actorId: EntityId): Promise<void> {
    if (!this.items) return;
    try {
      const after = await this.assigneesOf(itemId);
      const gained = [...after].filter((id) => !before.has(id));
      const lost = [...before].filter((id) => !after.has(id));
      if (gained.length === 0 && lost.length === 0) return;
      const item = await this.repos.items.getById(itemId);
      const board = item ? await this.repos.boards.getById(item.boardId) : null;
      if (!item || !board) return;
      const { fill, clear } = picFromAssets(board);
      if (!(fill && gained.length) && !(clear && lost.length)) return;
      const pic = resolveColumnRoles(await this.repos.boards.listColumns(board.id)).pic;
      if (!pic || pic.type !== "PERSON") return;
      const stored = (await this.repos.items.listValuesByItem(itemId)).find((v) => v.columnId === pic.id)?.value;
      const current = stored?.type === "PERSON" ? stored.userIds : [];
      const added = new Set(await this.repos.items.getPicFromAssets(itemId));
      // Only people not on the PIC already count as added by this.
      const add = fill ? gained.filter((id) => !current.includes(id)) : [];
      const drop = clear ? lost.filter((id) => added.has(id)) : [];
      const marks = new Set([...added, ...add].filter((id) => !drop.includes(id) && (current.includes(id) || add.includes(id))));
      const next = [...current.filter((id) => !drop.includes(id)), ...add];
      if (next.length !== current.length || next.some((id, i) => id !== current[i])) {
        const users = await this.repos.users.list();
        await this.items.setValue(itemId, pic.id, { type: "PERSON", userIds: next }, { column: pic, item, board, users }, actorId);
      }
      if (marks.size !== added.size || [...marks].some((id) => !added.has(id))) await this.repos.items.setPicFromAssets(itemId, [...marks]);
    } catch (error) {
      console.error("Could not update the PIC from the asset lines", error);
    }
  }

  /**
   * Writes what happened to the feed. The item's and the board's names travel
   * with it so the entry still reads once either is gone.
   */
  private async record(itemId: EntityId, boardId: EntityId, actorId: EntityId, events: AssetEvent[]): Promise<void> {
    if (events.length === 0) return;
    const [item, board] = await Promise.all([this.repos.items.getById(itemId), this.repos.boards.getById(boardId)]);
    const common = { itemName: item?.name, boardName: board?.name };
    const rows: ActivityInput[] = events.map((event) => ({
      workspaceId: board?.workspaceId ?? "",
      boardId,
      itemId,
      actorId,
      eventType: event.eventType,
      metadata: { ...common, ...event.metadata },
    }));
    await this.repos.activities.createMany(rows);
  }

  /**
   * Rewrites the ASSETS_RECAP and PROGRESS values from the lines. A no-op on
   * boards without either column.
   *
   * Every item sharing these lines is rewritten, not just the one that changed:
   * they are all looking at the same deliverables, so a tick on one board has
   * to move the count on the other.
   */
  async recompute(itemId: EntityId, boardId: EntityId): Promise<void> {
    const ids = await this.sharedWith(itemId);
    const lines = (await Promise.all(ids.map((id) => this.repos.itemAssets.listByItem(id)))).flat();
    const recap = recapAssets(lines, todayISO());
    const values = { ASSETS_RECAP: recapColumnValue(recap), PROGRESS: progressColumnValue(recap) };
    const items = ids.length === 1 ? [{ id: itemId, boardId }] : await this.repos.items.listByIds(ids);
    const writes: Array<{ itemId: EntityId; columnId: EntityId; value: (typeof values)[keyof typeof values] }> = [];
    const byBoard = new Map<EntityId, EntityId[]>();
    for (const item of items) byBoard.set(item.boardId, [...(byBoard.get(item.boardId) ?? []), item.id]);
    for (const [board, itemIds] of byBoard) {
      const columns = (await this.repos.boards.listColumns(board)).filter(isAssetColumn);
      for (const column of columns) for (const id of itemIds) writes.push({ itemId: id, columnId: column.id, value: values[column.type] });
    }
    if (writes.length) await this.repos.items.setValues(writes);
  }
}

/** The columns worked out from a task's asset lines rather than typed in. */
export function isAssetColumn<T extends { type: string }>(column: T): column is T & { type: "ASSETS_RECAP" | "PROGRESS" } {
  return column.type === "ASSETS_RECAP" || column.type === "PROGRESS";
}

/** The stored fields a sheet line sets. */
function fieldsOf(line: SheetAssetLine) {
  return {
    name: line.name,
    assetType: line.assetType,
    quantity: line.quantity,
    assigneeIds: line.assigneeIds,
    dueDate: line.dueDate,
    notes: line.notes,
    links: line.links,
    blockId: line.blockId,
    blockName: line.blockName,
    blockLinks: [],
    position: SHEET_POSITION_BASE + line.position,
  };
}

/** What has to change on a stored line to match its row, or null when nothing does. Done keeps the moment it was first ticked. */
function diffLine(current: ItemAsset, line: SheetAssetLine, now: string): ItemAssetPatch | null {
  const want = fieldsOf(line);
  const patch: ItemAssetPatch = {};
  if (current.name !== want.name) patch.name = want.name;
  if ((current.assetType ?? null) !== want.assetType) patch.assetType = want.assetType;
  if ((current.quantity ?? null) !== want.quantity) patch.quantity = want.quantity;
  if (current.assigneeIds.join(",") !== want.assigneeIds.join(",")) patch.assigneeIds = want.assigneeIds;
  if ((current.dueDate ?? null) !== want.dueDate) patch.dueDate = want.dueDate;
  if ((current.notes ?? null) !== want.notes) patch.notes = want.notes;
  if (JSON.stringify(current.links.map((l) => [l.label, l.url])) !== JSON.stringify(want.links.map((l) => [l.label, l.url]))) patch.links = want.links;
  if ((current.blockId ?? null) !== want.blockId) patch.blockId = want.blockId;
  if ((current.blockName ?? null) !== want.blockName) patch.blockName = want.blockName;
  if (current.position !== want.position) patch.position = want.position;
  if (line.done && !current.completedAt) patch.completedAt = now;
  if (!line.done && current.completedAt) patch.completedAt = null;
  return Object.keys(patch).length ? patch : null;
}

function peopleOn(lines: readonly ItemAsset[]): Set<EntityId> {
  return new Set(lines.flatMap((line) => line.assigneeIds));
}

/** What the block dialog hands back. A line without an id is a new one; a line of the block missing from `lines` was taken off. */
export interface SavedBlock {
  name: string;
  assigneeIds: EntityId[];
  links: AssetLink[];
  lines: Array<{ id: EntityId | null; name: string; assetType: string | null; quantity: number | null; dueDate: string | null }>;
}

interface AssetEvent {
  eventType: ActivityEventType;
  metadata: ActivityMetadata;
}

/** How each detail is named in the feed. */
const FIELD_LABELS = { name: "the name", assetType: "the type", quantity: "the quantity", dueDate: "the due date", notes: "the spec" } as const;

/**
 * One entry per detail that actually moved, the way a column change is logged:
 * saving four fields at once should read as four changes, not one vague edit.
 */
function changeEvents(before: ItemAsset, after: ItemAsset): AssetEvent[] {
  const events: AssetEvent[] = [];
  const assetName = after.name;

  if (before.completedAt === null && after.completedAt !== null) events.push({ eventType: "ASSET_COMPLETED", metadata: { assetName } });
  if (before.completedAt !== null && after.completedAt === null) events.push({ eventType: "ASSET_REOPENED", metadata: { assetName } });

  for (const key of ["name", "assetType", "quantity", "dueDate", "notes"] as const) {
    const from = before[key];
    const to = after[key];
    if (from === to) continue;
    events.push({
      eventType: "ASSET_UPDATED",
      // A rename is about the line that was there a moment ago, so it names the old one.
      metadata: { assetName: key === "name" ? before.name : assetName, assetField: FIELD_LABELS[key], from: from === null ? null : String(from), to: to === null ? null : String(to) },
    });
  }

  const added = after.assigneeIds.filter((id) => !before.assigneeIds.includes(id));
  const removed = before.assigneeIds.filter((id) => !after.assigneeIds.includes(id));
  if (added.length || removed.length) {
    events.push({ eventType: "ASSET_UPDATED", metadata: { assetName, assetField: "who is in charge", addedUserIds: added, removedUserIds: removed } });
  }
  return events;
}

/**
 * Fills a freshly added ASSETS_RECAP or PROGRESS column for every item on the
 * board that already has lines. Shared by adding a column by hand and by the
 * Task Allocation board's column top-up.
 */
export async function backfillAssetsRecap(repos: Repositories, boardId: EntityId, columnId: EntityId): Promise<void> {
  const column = await repos.boards.getColumn(columnId);
  if (!column || !isAssetColumn(column)) throw new NotFoundError("Column", columnId);
  const lines = await repos.itemAssets.listByBoard(boardId);
  if (lines.length === 0) return;
  const byItem = new Map<EntityId, ItemAsset[]>();
  for (const line of lines) byItem.set(line.itemId, [...(byItem.get(line.itemId) ?? []), line]);
  const today = todayISO();
  const valueOf = column.type === "PROGRESS" ? progressColumnValue : recapColumnValue;
  await repos.items.setValues([...byItem.entries()].map(([itemId, itemLines]) => ({ itemId, columnId, value: valueOf(recapAssets(itemLines, today)) })));
}
