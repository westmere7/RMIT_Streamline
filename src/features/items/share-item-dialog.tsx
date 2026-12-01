"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardPen, Copy, ExternalLink, Globe, LoaderCircle } from "lucide-react";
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
  const settled = { onSettled: () => queryClient.invalidateQueries({ queryKey: key }) };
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
    onSuccess: () => {
      queryClient.setQueryData(key, null);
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

/** A booked task's receipt link, when the booking form gives one; null otherwise. */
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

/**
 * The link the task's requester was given on their booking receipt: already
 * on, for anyone who has it, and the same link for good. The booking form's
 * Task link setting switches it, for every booked task at once.
 */
function BookingLinkCard({ link }: { link: string }) {
  const url = shareUrl(link);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied");
    } catch {
      toast.error("Could not copy the link. Copy it from the box.");
    }
  };
  return (
    <section className="space-y-3 rounded-xl border border-border/70 bg-surface/40 p-3.5" data-testid="share-booking-link">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-[13px] font-medium">
          <ClipboardPen className="size-4 text-primary" aria-hidden /> Booking link
        </p>
        <SimpleTooltip label="Set by the booking form's Task link setting">
          <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
            Link is on
            <Switch checked disabled aria-label="Booking link on" data-testid="share-booking-link-on" />
          </span>
        </SimpleTooltip>
      </div>
      <div className="flex gap-2">
        <Input aria-label="Booking link" readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" data-testid="share-booking-link-url" />
        <Button variant="outline" size="icon" aria-label="Copy booking link" onClick={() => void copy()}>
          <Copy />
        </Button>
        <Button variant="outline" size="icon" aria-label="Open booking link" asChild>
          <a href={url} target="_blank" rel="noreferrer">
            <ExternalLink />
          </a>
        </Button>
      </div>
      <p className="flex items-center gap-1.5 text-2xs text-muted-foreground" data-testid="share-booking-link-access">
        <Globe className="size-3.5" /> Anyone with the link · given on the booking receipt
      </p>
    </section>
  );
}

function ItemSharePanel({ item }: { item: Item }) {
  const { share, save, regenerate, stop } = useItemShare(item.id);
  const booking = useBookingTaskLink(item);
  const current = share.data ?? null;
  const busy = save.isPending || regenerate.isPending || stop.isPending;

  if (share.isPending || (!!item.bookedVia && !item.parentItemId && booking.isPending)) {
    return (
      <div className="flex h-28 items-center justify-center text-muted-foreground">
        <LoaderCircle className="size-5 animate-spin" />
      </div>
    );
  }
  const controls = (
    <ShareControls
      share={current}
      what="task"
      url={current ? shareUrl(routes.itemShare(current.token)) : null}
      busy={busy}
      onSave={(settings) => save.mutate(firstSave(current, settings))}
      onRegenerate={() => regenerate.mutate()}
      onStop={() => stop.mutate()}
    />
  );
  // A booked task is shared already, by the link on its receipt; a link of the dialog's own is for a password or an end date.
  if (!booking.data) return controls;
  return (
    <div className="space-y-4">
      <BookingLinkCard link={booking.data} />
      <div className="space-y-3">
        <p className="text-[12px] font-medium text-muted-foreground">Another link, with a password or an end date</p>
        {controls}
      </div>
    </div>
  );
}
