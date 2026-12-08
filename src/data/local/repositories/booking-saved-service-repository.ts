import type { BookingSavedService, BookingSavedServiceInput } from "@/domain";
import type { BookingSavedServiceRepository } from "@/data/repositories";
import { NotFoundError } from "@/data/repositories";
import { newId, nowIso } from "@/lib/ids";
import type { LocalConnection } from "../connection";

export class LocalBookingSavedServiceRepository implements BookingSavedServiceRepository {
  constructor(private readonly conn: LocalConnection) {}

  async listByWorkspace(workspaceId: string): Promise<BookingSavedService[]> {
    const db = await this.conn.getDb();
    const blocks = await db.getAllFromIndex("bookingSavedServices", "byWorkspace", workspaceId);
    return blocks.sort((a, b) => a.name.localeCompare(b.name));
  }

  async create(input: BookingSavedServiceInput): Promise<BookingSavedService> {
    const db = await this.conn.getDb();
    const now = nowIso();
    const saved: BookingSavedService = { ...input, id: newId(), createdAt: now, updatedAt: now };
    await db.put("bookingSavedServices", saved);
    return saved;
  }

  async update(id: string, patch: Partial<Pick<BookingSavedService, "name" | "service">>): Promise<BookingSavedService> {
    const db = await this.conn.getDb();
    const existing = await db.get("bookingSavedServices", id);
    if (!existing) throw new NotFoundError("BookingSavedService", id);
    const updated: BookingSavedService = { ...existing, ...patch, id, updatedAt: nowIso() };
    await db.put("bookingSavedServices", updated);
    return updated;
  }

  async delete(id: string): Promise<void> {
    const db = await this.conn.getDb();
    await db.delete("bookingSavedServices", id);
  }
}
