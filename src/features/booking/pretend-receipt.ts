import type { BookingForm, BookingFormTemplate, BookingReceipt, BookingRequest } from "@/domain";
import { bookingDestination, formatTicket, serviceById } from "@/domain";
import { newId } from "@/lib/ids";

/**
 * The receipt a preview shows in place of a booking: where the request would
 * go and the shape of its ticket, with nothing written and no number taken out
 * of the real series. Used by the editor's preview and the preview page.
 */
export function pretendReceipt(form: Pick<BookingForm, "ticketPrefix" | "boards" | "teams">, template: BookingFormTemplate, request: BookingRequest): BookingReceipt {
  const service = serviceById(template, request.serviceTypeId);
  const where = service ? bookingDestination(service, request.subServices, form) : null;
  return {
    itemId: request.itemId ?? newId(),
    itemName: request.title,
    boardId: "preview",
    boardName: where?.kind === "board" ? where.boardName : "Task Allocation",
    boardSlug: "preview",
    teamName: where?.kind === "board" ? (where.teamName ?? where.boardName) : null,
    ticket: formatTicket(form.ticketPrefix, 14),
    submittedAt: new Date().toISOString(),
    assetCount: request.assets.length,
  };
}
