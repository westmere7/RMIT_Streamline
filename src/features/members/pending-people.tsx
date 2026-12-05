"use client";

import { Loader2 } from "lucide-react";
import * as React from "react";
import { UserAvatar } from "@/components/shared/user-avatar";
import type { User } from "@/domain";
import { cn } from "@/lib/utils";

/**
 * People on their way into or out of a list (a team, a board's members) while
 * the save is in flight: added people show at once as a row that says so, and
 * removed people fade, so a slow save is never silent.
 *
 * `present` is who the list holds now. An add counts as done once the person is
 * in it, a removal once they are gone, so the row never blinks out before the
 * real one arrives; a failed save drops it.
 */
export function usePendingPeople(present: readonly string[]) {
  const [adding, setAdding] = React.useState<string[]>([]);
  const [removing, setRemoving] = React.useState<string[]>([]);
  const here = new Set(present);
  return {
    /** Added but not in the list yet: shown as pending rows. */
    adding: adding.filter((id) => !here.has(id)),
    /** Removed but still in the list: shown faded. */
    isRemoving: (id: string) => here.has(id) && removing.includes(id),
    startAdd: (id: string) => {
      setRemoving((list) => list.filter((x) => x !== id));
      setAdding((list) => (list.includes(id) ? list : [...list, id]));
    },
    startRemove: (id: string) => {
      setAdding((list) => list.filter((x) => x !== id));
      setRemoving((list) => (list.includes(id) ? list : [...list, id]));
    },
    /** The save failed: back as it was. */
    failed: (id: string) => {
      setAdding((list) => list.filter((x) => x !== id));
      setRemoving((list) => list.filter((x) => x !== id));
    },
  };
}

/** A person being added: their row, faded, with a spinner and "Adding…". */
export function PendingPersonRow({ user, className }: { user: User | undefined; className?: string }) {
  return (
    <li className={cn("flex h-11 items-center gap-2.5 px-3 text-[13px] text-muted-foreground", className)} aria-busy="true" data-testid="member-adding">
      <UserAvatar user={user} size="md" tooltip={false} className="opacity-60" />
      <span className="min-w-0 flex-1 truncate font-medium">{user?.displayName ?? "Adding…"}</span>
      <span className="flex shrink-0 items-center gap-1.5 text-2xs">
        <Loader2 className="size-3.5 animate-spin" aria-hidden />
        Adding…
      </span>
    </li>
  );
}

/** In place of a row's remove button while the removal saves. */
export function RemovingSpinner() {
  return (
    <span className="grid size-6 place-items-center text-muted-foreground" aria-label="Removing" data-testid="member-removing">
      <Loader2 className="size-3.5 animate-spin" />
    </span>
  );
}
