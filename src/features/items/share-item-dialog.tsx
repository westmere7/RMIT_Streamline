"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardPen, LoaderCircle } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { SimpleTooltip } from "@/components/ui/tooltip";
import { useWorkspace } from "@/features/workspace/workspace-context";
import type { Item } from "@/domain";
import { useCurrentUser } from "@/features/auth/auth-context";
import { firstSave, ShareControls, shareUrl } from "@/features/boards/components/dialogs/share-board-dialog";
import { useServices } from "@/features/data/data-context";
import { queryKeys } from "@/lib/query/keys";
import { routes } from "@/lib/routes";
import type { ShareSettings } from "@/services";

/** Whether this task has a link, for the badge on its panel. */
export function useItemShareStatus(itemId: string) {
  const services = useServices();
  return useQuery({ queryKey: queryKeys.itemShare(itemId), queryFn: () => services.itemShares.get(itemId), staleTime: 60_000 });
}

/** The task's link and the mutations that shape it. */
export function useItemShare(itemId: string) {
  const user = useCurrentUser();
  const services = useServices();
  const queryClient = useQueryClient();
  const key = queryKeys.itemShare(itemId);

  const share = useItemShareStatus(itemId);
  // The receipt's address goes with New link, so its query is asked again too.
  const settled = {
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: key });
      void queryClient.invalidateQueries({ queryKey: ["booking-task-link", itemId] });
    },
  };
  const failed = (fallback: string) => (error: unknown) => toast.error(error instanceof Error ? error.message : fallback);

  const save = useMutation({
    mutationFn: (settings: ShareSettings) => services.itemShares.save(itemId, user.id, settings),
    onSuccess: (next) => queryClient.setQueryData(key, next),
    onError: failed("Could not change the link"),
    ...settled,
  });
  const regenerate = useMutation({
    mutationFn: () => services.itemShares.regenerate(itemId, user.id),
    onSuccess: (next) => {
      queryClient.setQueryData(key, next);
      toast.success("New link ready. The old one no longer opens this task.");
    },
    onError: failed("Could not create a new link"),
    ...settled,
  });
  const stop = useMutation({
    mutationFn: () => services.itemShares.remove(itemId),
    // A link the booking receipt opens is switched off, not forgotten.
    onSuccess: (next) => {
      queryClient.setQueryData(key, next);
      toast.success("Sharing stopped");
    },
    onError: failed("Could not stop sharing"),
    ...settled,
  });

  return { share, save, regenerate, stop };
}

/**
 * Sharing one task by link.
 *
 * The smaller thing to hand over: a printer, an agency or a colleague on another
 * team gets this brief, its deliverables and its updates, and nothing else from
 * the board. The same controls as a board's link, because it is the same door —
 * on or off, who may open it, an expiry, a password.
 */
export function ShareItemDialog({ item, open, onOpenChange }: { item: Item; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <DialogContent size="md" data-testid="share-item-dialog">
          <DialogHeader>
            <DialogTitle>Share {item.name}</DialogTitle>
            <DialogDescription>A read-only link to this task alone.</DialogDescription>
          </DialogHeader>
          <ItemSharePanel item={item} />
        </DialogContent>
      )}
    </Dialog>
  );
}

/** A booked task's receipt address, while it still opens the task's share; null otherwise. */
export function useBookingTaskLink(item: Item, enabled = true) {
  const services = useServices();
  const ws = useWorkspace();
  return useQuery({
    queryKey: ["booking-task-link", item.id],
    queryFn: () => services.booking.staffTaskLink(ws.workspace.id, item),
    enabled: enabled && !!item.bookedVia && !item.parentItemId,
    staleTime: 60_000,
  });
}

function ItemSharePanel({ item }: { item: Item }) {
  const { share, save, regenerate, stop } = useItemShare(item.id);
  const current = share.data ?? null;
  // The booking receipt's address, while it still opens this share: the link shown and copied, so staff and requester pass round one.
  const receipt = useBookingTaskLink(item, current?.receiptLink === true);
  const busy = save.isPending || regenerate.isPending || stop.isPending;

  if (share.isPending || (current?.receiptLink === true && receipt.isPending)) {
    return (
      <div className="flex h-28 items-center justify-center text-muted-foreground">
        <LoaderCircle className="size-5 animate-spin" />
      </div>
    );
  }
  const path = current ? (current.receiptLink && receipt.data ? receipt.data : routes.itemShare(current.token)) : null;
  return (
    <div className="space-y-3">
      <ShareControls
        share={current}
        what="task"
        url={path ? shareUrl(path) : null}
        busy={busy}
        onSave={(settings) => save.mutate(firstSave(current, settings))}
        onRegenerate={() => regenerate.mutate()}
        onStop={() => stop.mutate()}
      />
      {current?.receiptLink && (
        <p className="flex items-center gap-1.5 text-2xs text-muted-foreground" data-testid="share-receipt-note">
          <ClipboardPen className="size-3.5 shrink-0" aria-hidden />
          {current.access === "PRIVATE" ? "The requester can't open it while it's Workspace only." : "The same link as on the booking receipt."}
        </p>
      )}
    </div>
  );
}
