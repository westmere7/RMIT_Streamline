"use client";

import { Check, Lock, X } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { UserAvatar } from "@/components/shared/user-avatar";
import { SimpleTooltip } from "@/components/ui/tooltip";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import type { User } from "@/domain";
import { useWorkspaceOptional } from "@/features/workspace/workspace-context";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";

export interface PersonPickerProps {
  users: User[];
  /** Who the chosen ids may name, beyond those who can be picked: a pending requester, say. `users` when absent. */
  known?: User[];
  value: string[];
  onChange: (userIds: string[]) => void;
  allowMultiple?: boolean;
  /** Called after a single-select choice so popovers can close. */
  onDone?: () => void;
  /** People who may not be taken off (a PIC with asset lines on the task), and why, on hover. */
  locked?: ReadonlySet<string>;
  lockedTip?: string;
}

const NONE: ReadonlySet<string> = new Set();

/** Searchable member picker supporting single and multiple assignment. */
export function PersonPicker({ users, known = users, value, onChange, allowMultiple = true, onDone, locked = NONE, lockedTip = "Has assets on this task" }: PersonPickerProps) {
  // Optional: the picker is at home inside a workspace, and the chips only
  // lead to a profile where there is one to lead to.
  const slug = useWorkspaceOptional()?.slug ?? null;
  const selected = value.map((id) => known.find((u) => u.id === id)).filter((u): u is User => !!u);
  const available = users.filter((u) => u.deactivatedAt === null);

  // A choice that would take a locked person off is not on offer.
  const keepsLocked = (next: string[]) => value.every((id) => !locked.has(id) || next.includes(id));
  const nextFor = (userId: string) => (allowMultiple ? (value.includes(userId) ? value.filter((id) => id !== userId) : [...value, userId]) : value.includes(userId) ? [] : [userId]);
  const toggle = (userId: string) => {
    if (!keepsLocked(nextFor(userId))) return;
    if (allowMultiple) {
      onChange(value.includes(userId) ? value.filter((id) => id !== userId) : [...value, userId]);
    } else {
      onChange(value.includes(userId) ? [] : [userId]);
      onDone?.();
    }
  };

  return (
    <div className="w-64" data-testid="person-picker">
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1 border-b p-2">
          {selected.map((user) => (
            <span key={user.id} className="inline-flex h-6 items-center gap-1 rounded-full bg-surface-strong pr-1 pl-0.5 text-xs">
              {/* The face opens the person; the cross beside it still removes
                  them. Two targets on one chip, so the smaller one is the
                  destructive one and the larger one is not. */}
              {slug ? (
                <Link
                  href={routes.person(slug, user.id)}
                  aria-label={`Open ${user.displayName}'s profile`}
                  title={`Open ${user.displayName}'s profile`}
                  className="rounded-full transition-opacity hover:opacity-75 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                  data-testid="person-chip-profile"
                >
                  <UserAvatar user={user} size="xs" tooltip={false} />
                </Link>
              ) : (
                <UserAvatar user={user} size="xs" tooltip={false} />
              )}
              <span className="max-w-28 truncate">{user.firstName}</span>
              {locked.has(user.id) ? (
                <SimpleTooltip label={lockedTip} instant>
                  <span className="rounded-full p-0.5 text-muted-foreground" aria-label={`${user.displayName}: ${lockedTip}`} data-testid="person-chip-locked">
                    <Lock className="size-3" />
                  </span>
                </SimpleTooltip>
              ) : (
                <button
                  type="button"
                  aria-label={`Remove ${user.displayName}`}
                  onClick={() => onChange(value.filter((id) => id !== user.id))}
                  className="rounded-full p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      <Command>
        <CommandInput placeholder="Search people…" autoFocus />
        <CommandList className="max-h-64">
          <CommandEmpty>No people found.</CommandEmpty>
          <CommandGroup>
            {available.map((user) => {
              const isSelected = value.includes(user.id);
              const held = !keepsLocked(nextFor(user.id));
              return (
                <CommandItem key={user.id} value={`${user.displayName} ${user.email} ${user.jobTitle ?? ""}`} onSelect={() => toggle(user.id)} disabled={held}>
                  <UserAvatar user={user} size="sm" tooltip={false} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{user.displayName}</span>
                    <span className="block truncate text-2xs text-muted-foreground">{user.jobTitle}</span>
                  </span>
                  <Check className={cn("size-4", isSelected ? "opacity-100" : "opacity-0")} />
                </CommandItem>
              );
            })}
          </CommandGroup>
        </CommandList>
      </Command>
    </div>
  );
}
