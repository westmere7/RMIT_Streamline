"use client";

import * as React from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useServices } from "@/features/data/data-context";
import { useWorkspace } from "@/features/workspace/workspace-context";

/**
 * Asked when the form's "Link to the task" goes off: the tasks already booked
 * keep their links (each task's Share settings decide, since 0165) unless the
 * admin says to switch those off too. Done at once, for the tasks this person
 * may change; the form itself changes when it is published.
 */
export function ReceiptLinksOffPrompt({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const ws = useWorkspace();
  const services = useServices();

  const switchOff = async () => {
    try {
      const booked: string[] = [];
      for (const board of ws.boards) {
        // Archived tasks too: their receipt links open them all the same.
        for (const item of await services.repos.items.listByBoard(board.id, { includeArchived: true })) if (item.bookedVia && !item.parentItemId) booked.push(item.id);
      }
      const count = await services.itemShares.switchOffReceiptLinks(booked);
      toast.success(count === 1 ? "1 link switched off" : `${count} links switched off`);
    } catch (error) {
      toast.error("Could not switch the links off", { description: error instanceof Error ? error.message : undefined });
    }
  };

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Switch off links already given?"
      description="Tasks already booked keep their receipt links unless you switch them off too."
      confirmLabel="Switch them off"
      cancelLabel="Keep them"
      destructive
      onConfirm={switchOff}
    />
  );
}
