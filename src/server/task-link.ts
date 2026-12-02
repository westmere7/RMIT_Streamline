import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { HttpError } from "./http";
import { portalServices } from "./portal";
import { caller, requireEditor } from "./send-back";

/**
 * A booked task's receipt link, for its Share dialog: signed with the
 * server's secret (src/domain/booking/task-link.ts), for someone who can edit
 * the task, as the dialog itself is. Null when the task was not booked or its
 * share no longer opens from the receipt address (never made, or New link).
 */
export async function staffTaskLink(request: Request, itemId: string): Promise<{ link: string | null }> {
  const userId = await caller(request, "see this task's link");
  await requireEditor(userId, itemId, "Only people who can edit this task can see its link.");
  const admin = getSupabaseAdminClient();
  const item = await admin.from("items").select("id, booked_via, parent_item_id, board_id").eq("id", itemId).maybeSingle();
  if (item.error) throw new HttpError(500, `items.lookup: ${item.error.message}`);
  const row = item.data as { id: string; booked_via: string | null; parent_item_id: string | null; board_id: string } | null;
  if (!row || !row.booked_via || row.parent_item_id) return { link: null };
  const board = await admin.from("boards").select("workspace_id").eq("id", row.board_id).maybeSingle();
  if (board.error || !board.data) return { link: null };
  return { link: await portalServices().booking.taskLinkFor((board.data as { workspace_id: string }).workspace_id, row.id) };
}
