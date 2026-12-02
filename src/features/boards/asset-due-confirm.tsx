"use client";

import * as React from "react";
import { create } from "zustand";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { formatShortDate } from "@/lib/dates/dates";

/**
 * Asked when a task's due date moves before the due dates of some of its
 * assets: a task is never due before its own deliverables, so they come
 * forward with it, or the date isn't saved. The mirror of the question the
 * Assets tab asks when an asset is set after its task.
 */
interface AssetDueState {
  open: { task: string; date: string; count: number; resolve: (yes: boolean) => void } | null;
  ask: (task: string, date: string, count: number) => Promise<boolean>;
  answer: (yes: boolean) => void;
}

const useAssetDueStore = create<AssetDueState>((set, get) => ({
  open: null,
  ask: (task, date, count) =>
    new Promise<boolean>((resolve) => {
      get().open?.resolve(false);
      set({ open: { task, date, count, resolve } });
    }),
  answer: (yes) => {
    const open = get().open;
    set({ open: null });
    open?.resolve(yes);
  },
}));

/** Asks whether to bring `count` later assets forward to `date`. Resolves false when not saved. */
export function askAssetsDueBefore(task: string, date: string, count: number): Promise<boolean> {
  return useAssetDueStore.getState().ask(task, date, count);
}

export function AssetDueConfirm() {
  const open = useAssetDueStore((s) => s.open);
  const answer = useAssetDueStore((s) => s.answer);
  // The last question, kept while the dialog fades out so its words don't change as it goes.
  const [shown, setShown] = React.useState(open);
  if (open && open !== shown) setShown(open);
  const date = shown ? formatShortDate(shown.date) : "";
  const many = (shown?.count ?? 0) !== 1;
  return (
    <ConfirmDialog
      open={!!open}
      onOpenChange={(o) => !o && answer(false)}
      title="Assets due later"
      description={shown ? `${shown.count} ${many ? "assets on this task are" : "asset on this task is"} due after ${date}. Saving moves ${many ? "them" : "it"} to ${date} too.` : ""}
      confirmLabel={shown ? `Move ${many ? "them" : "it"} to ${date}` : "Move"}
      cancelLabel="Don't save"
      onConfirm={() => answer(true)}
    />
  );
}
