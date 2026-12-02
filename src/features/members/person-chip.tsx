"use client";

import Link from "next/link";
import * as React from "react";
import { PersonHover, UserAvatar } from "@/components/shared/user-avatar";
import type { User } from "@/domain";
import { useWorkspace, useWorkspaceOptional } from "@/features/workspace/workspace-context";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";

/**
 * A person's name where it stands for them (a row, an author, a list of
 * people): the same card on hover as their face, and a click to their profile.
 * It keeps the text's own look (size, weight, colour, truncation come from the
 * parent or `className`); only an underline on hover says it is a link. Plain
 * text when they are not in the workspace, or outside one (a shared page).
 * Inside something that is itself a button or a link, pass `link={false}`: a
 * link in there would be nested, so the name only opens the card. The click
 * and keys stop here, so a row or card that opens on a click does not open too.
 */
export function PersonName({
  user,
  userId,
  children,
  className,
  link = true,
  testId,
}: {
  user?: Pick<User, "id" | "displayName"> | null;
  userId?: string | null;
  /** What to show instead of their display name (a first name, "Someone" when unknown). */
  children?: React.ReactNode;
  className?: string;
  link?: boolean;
  testId?: string;
}) {
  const ws = useWorkspaceOptional();
  const person = ws?.userById(user?.id ?? userId) ?? null;
  const text = children ?? person?.displayName ?? user?.displayName;
  if (!ws || !person) {
    return (
      <span className={className} data-testid={testId}>
        {text}
      </span>
    );
  }
  if (!link) {
    return (
      <PersonHover user={person}>
        <span className={className} data-testid={testId}>
          {text}
        </span>
      </PersonHover>
    );
  }
  return (
    <PersonHover user={person}>
      <Link
        href={routes.person(ws.slug, person.id)}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
        className={cn("rounded-sm underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring", className)}
        data-testid={testId}
      >
        {text}
      </Link>
    </PersonHover>
  );
}

/**
 * Someone named inside a line of text: their face and name, leading to their
 * page, with the usual card on hover. Nothing when they are not in the
 * workspace (any more). The click stops here, so a card that opens on a click
 * of its own does not open as well.
 */
export function PersonChip({ userId, className, testId = "person-chip", plain = false }: { userId: string | null | undefined; className?: string; testId?: string; /** Just the name, underlined, as a link in a line of text. */ plain?: boolean }) {
  const ws = useWorkspace();
  const user = ws.userById(userId);
  if (!user) return null;
  if (plain) {
    return (
      <PersonHover user={user}>
        <Link
          href={routes.person(ws.slug, user.id)}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          className={cn("font-medium text-foreground underline underline-offset-2 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-ring", className)}
          data-testid={testId}
        >
          {user.displayName}
        </Link>
      </PersonHover>
    );
  }
  return (
    <PersonHover user={user}>
      <Link
        href={routes.person(ws.slug, user.id)}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
        className={cn(
          "inline-flex max-w-full min-w-0 items-center gap-1 rounded-full py-px pr-1.5 pl-px align-middle font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring",
          className,
        )}
        data-testid={testId}
      >
        <UserAvatar user={user} size="xs" tooltip={false} />
        <span className="truncate">{user.displayName}</span>
      </Link>
    </PersonHover>
  );
}
