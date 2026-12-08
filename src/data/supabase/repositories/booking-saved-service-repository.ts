import type { BookingServiceType, BookingSavedService, BookingSavedServiceInput } from "@/domain";
import type { BookingSavedServiceRepository } from "@/data/repositories";
import { assertOk, db, unwrap, unwrapList } from "../client";
import { pruneUndefined } from "../rows";

const SAVED_SERVICE = "id, workspace_id, name, service, created_by, created_at, updated_at";

interface BookingSavedServiceRow {
  id: string;
  workspace_id: string;
  name: string;
  service: BookingServiceType;
  created_by: string;
  created_at: string;
  updated_at: string;
}

function toSavedService(row: BookingSavedServiceRow): BookingSavedService {
  return { id: row.id, workspaceId: row.workspace_id, name: row.name, service: row.service, createdBy: row.created_by, createdAt: row.created_at, updatedAt: row.updated_at };
}

/** Stashed services. `booking_saved_services_*` policies let members read and admins write. */
export class SupabaseBookingSavedServiceRepository implements BookingSavedServiceRepository {
  async listByWorkspace(workspaceId: string): Promise<BookingSavedService[]> {
    const result = await db().from("booking_saved_services").select(SAVED_SERVICE).eq("workspace_id", workspaceId).order("name", { ascending: true });
    return unwrapList<BookingSavedServiceRow>(result, "booking_saved_services.listByWorkspace").map(toSavedService);
  }

  async create(input: BookingSavedServiceInput): Promise<BookingSavedService> {
    const payload = { workspace_id: input.workspaceId, name: input.name, service: input.service, created_by: input.createdBy };
    const result = await db().from("booking_saved_services").insert(payload).select(SAVED_SERVICE).single();
    return toSavedService(unwrap<BookingSavedServiceRow>(result, "booking_saved_services.create"));
  }

  async update(id: string, patch: Partial<Pick<BookingSavedService, "name" | "service">>): Promise<BookingSavedService> {
    const payload = pruneUndefined({ name: patch.name, service: patch.service });
    const result = await db().from("booking_saved_services").update(payload).eq("id", id).select(SAVED_SERVICE).single();
    return toSavedService(unwrap<BookingSavedServiceRow>(result, "booking_saved_services.update"));
  }

  async delete(id: string): Promise<void> {
    assertOk(await db().from("booking_saved_services").delete().eq("id", id), "booking_saved_services.delete");
  }
}
