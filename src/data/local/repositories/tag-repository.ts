import type { EntityId } from "@/domain";
import type { TagAssetRow, TagBlockRow, TagRepository, TagSheetRow, TagTaskRow } from "@/data/repositories";
import { foldForSearch } from "@/services/search-service";
import type { LocalConnection } from "../connection";

/**
 * The demo's tag reads. Everything is in the browser and nobody is kept out at
 * this layer, so the access rules are the app's own (TagService checks every
 * row against the boards and teams the reader may see), as everywhere else in
 * the demo.
 */
export class LocalTagRepository implements TagRepository {
  readonly available = true;

  constructor(private readonly conn: LocalConnection) {}

  async searchTasks(workspaceId: EntityId, query: string, limit: number): Promise<TagTaskRow[]> {
    const words = foldForSearch(query.trim()).split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    const db = await this.conn.getDb();
    const boards = new Set((await db.getAllFromIndex("boards", "byWorkspace", workspaceId)).map((b) => b.id));
    const items = await db.getAll("items");
    return items
      .filter((item) => boards.has(item.boardId) && item.archivedAt === null && item.parentItemId === null)
      .filter((item) => {
        const hay = foldForSearch(`${item.name} ${item.ticket ?? ""}`);
        return words.every((word) => hay.includes(word));
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, Math.max(1, Math.min(limit, 20)))
      .map((item) => ({ id: item.id, name: item.name, ticket: item.ticket ?? null, boardId: item.boardId, archived: false }));
  }

  async tasksByIds(ids: readonly EntityId[]): Promise<TagTaskRow[]> {
    const db = await this.conn.getDb();
    const rows = await Promise.all([...new Set(ids)].map((id) => db.get("items", id)));
    return rows.flatMap((item) => (item ? [{ id: item.id, name: item.name, ticket: item.ticket ?? null, boardId: item.boardId, archived: item.archivedAt !== null }] : []));
  }

  async sheetsInWorkspace(workspaceId: EntityId): Promise<TagSheetRow[]> {
    const db = await this.conn.getDb();
    const trackers = new Set((await db.getAllFromIndex("trackers", "byWorkspace", workspaceId)).map((t) => t.id));
    const sheets = await db.getAll("trackerSheets");
    return sheets
      .filter((sheet) => trackers.has(sheet.trackerId))
      .map((sheet) => ({ id: sheet.id, trackerId: sheet.trackerId, name: sheet.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async assetsByIds(ids: readonly EntityId[]): Promise<TagAssetRow[]> {
    const db = await this.conn.getDb();
    const rows = await Promise.all([...new Set(ids)].map((id) => db.get("itemAssets", id)));
    return rows.flatMap((asset) => (asset ? [{ id: asset.id, itemId: asset.itemId, boardId: asset.boardId, name: asset.name }] : []));
  }

  async blocksByIds(blockIds: readonly EntityId[]): Promise<TagBlockRow[]> {
    const wanted = new Set(blockIds);
    if (wanted.size === 0) return [];
    const db = await this.conn.getDb();
    const lines = (await db.getAll("itemAssets")).filter((asset) => asset.blockId && wanted.has(asset.blockId)).sort((a, b) => a.position - b.position);
    const seen = new Map<string, TagBlockRow>();
    for (const line of lines) if (!seen.has(line.blockId!)) seen.set(line.blockId!, { blockId: line.blockId!, itemId: line.itemId, boardId: line.boardId, name: line.blockName?.trim() || "Block" });
    return [...seen.values()];
  }
}
