"use client";

import * as React from "react";
import type { User } from "@/domain";
import { userInitials } from "@/domain";
import { SimpleTooltip } from "@/components/ui/tooltip";
import { avatarColorFor, colorClasses } from "@/lib/colors";
import { useIsOnline } from "@/lib/realtime/presence";
import { cn } from "@/lib/utils";

type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl";

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: "size-5 text-[9px]",
  sm: "size-6 text-[10px]",
  md: "size-7 text-[11px]",
  lg: "size-9 text-xs",
  xl: "size-12 text-sm",
};

export interface UserAvatarProps {
  user: Pick<User, "id" | "firstName" | "lastName" | "displayName" | "avatarUrl"> | null | undefined;
  size?: AvatarSize;
  className?: string;
  /** Show the person's card (or their name) on hover. Defaults to true. */
  tooltip?: boolean;
}

/**
 * How a person's card is drawn on hover. The workspace supplies it (it knows
 * their teams, their status and where their profile is); anywhere else, such as
 * a shared board, a name in a tooltip is all there is.
 */
type PersonCardRenderer = (userId: string, trigger: React.ReactElement) => React.ReactElement;
const PersonCardContext = React.createContext<PersonCardRenderer | null>(null);
export const PersonCardProvider = PersonCardContext.Provider;

/** A person's compact card on hover where there is one, their name in a tooltip otherwise. */
export function PersonHover({ user, children }: { user: Pick<User, "id" | "displayName">; children: React.ReactElement }) {
  const render = React.useContext(PersonCardContext);
  return render ? render(user.id, children) : <SimpleTooltip label={user.displayName}>{children}</SimpleTooltip>;
}

/** A person's name as text, with their card on hover. Plain text when nobody is known. */
export function PersonName({ user, children, className }: { user: Pick<User, "id" | "displayName"> | null | undefined; children?: React.ReactNode; className?: string }) {
  const text = <span className={className}>{children ?? user?.displayName}</span>;
  return user ? <PersonHover user={user}>{text}</PersonHover> : text;
}

/**
 * Online shows as a green outline at the circle's edge, with a gap between it
 * and the picture, which shrinks a little to make room: the avatar never grows
 * or reaches into the next one, so a stack of people sitting side by side
 * stays tidy (a dot on the edge crowded its neighbour). Thinner on the smallest
 * avatars, a little heavier on the large ones a page sizes itself.
 */
const ONLINE_RING: Record<AvatarSize, string> = {
  xs: "ring-1",
  sm: "ring-[1.5px]",
  md: "ring-[1.5px]",
  lg: "ring-2",
  xl: "ring-[2.5px]",
};

/** How far in the picture sits while online: the outline, then the gap. */
const ONLINE_INSET: Record<AvatarSize, string> = {
  xs: "inset-[2px]",
  sm: "inset-[3px]",
  md: "inset-[3.5px]",
  lg: "inset-[4.5px]",
  xl: "inset-[5.5px]",
};

export function UserAvatar({ user, size = "md", className, tooltip = true }: UserAvatarProps) {
  // Only inside the workspace: elsewhere (shared pages, sign-in) nobody is joined, so nobody is online.
  // The name stays the accessible name (buttons and pickers are found by it); data-online marks the state.
  const online = useIsOnline(user?.id);
  const face = user ? (
    user.avatarUrl ? (
      // eslint-disable-next-line @next/next/no-img-element -- avatars are external/optional data URLs
      <img src={user.avatarUrl} alt="" className="size-full rounded-full object-cover" />
    ) : (
      userInitials(user)
    )
  ) : (
    "?"
  );
  const solid = user ? colorClasses(avatarColorFor(user.id)).solid : "border border-dashed border-input bg-transparent text-muted-foreground";
  const content = (
    <span
      role="img"
      aria-label={user?.displayName ?? "Unassigned"}
      data-online={online || undefined}
      className={cn(
        "relative inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold leading-none ring-2 ring-background",
        SIZE_CLASSES[size],
        // Online: the circle is the outline's, and the picture sits inside it, smaller.
        online ? "bg-background" : solid,
        className,
      )}
    >
      {online ? (
        <>
          <span className={cn("absolute flex items-center justify-center overflow-hidden rounded-full", solid, ONLINE_INSET[size])}>{face}</span>
          <span aria-hidden className={cn("pointer-events-none absolute inset-0 rounded-full ring-green-500 ring-inset", ONLINE_RING[size])} data-testid="avatar-online" />
        </>
      ) : (
        face
      )}
    </span>
  );
  if (!tooltip || !user) return content;
  return <PersonHover user={user}>{content}</PersonHover>;
}

export interface AvatarStackProps {
  users: Array<Pick<User, "id" | "firstName" | "lastName" | "displayName" | "avatarUrl">>;
  size?: AvatarSize;
  max?: number;
  className?: string;
  /** Side by side with a small gap instead of overlapping, where there is room and a pile would read as a mess. */
  apart?: boolean;
}

/** Each user once, first appearance kept: one person can sit in two people columns. */
export function uniqueUsers<U extends { id: string }>(users: U[]): U[] {
  const seen = new Set<string>();
  return users.filter((u) => !seen.has(u.id) && !!seen.add(u.id));
}

/** Overlapping avatars for multi-assignee cells. */
export function AvatarStack({ users: given, size = "md", max = 3, className, apart = false }: AvatarStackProps) {
  const users = uniqueUsers(given);
  const visible = users.slice(0, max);
  const overflow = users.length - visible.length;
  return (
    <span className={cn("inline-flex items-center", apart ? "gap-1" : "-space-x-1.5", className)}>
      {visible.map((u) => (
        <UserAvatar key={u.id} user={u} size={size} />
      ))}
      {overflow > 0 && (
        <SimpleTooltip label={users.slice(max).map((u) => u.displayName).join(", ")}>
          <span
            className={cn(
              "inline-flex items-center justify-center rounded-full bg-surface-strong font-medium text-muted-foreground ring-2 ring-background",
              SIZE_CLASSES[size],
            )}
          >
            +{overflow}
          </span>
        </SimpleTooltip>
      )}
    </span>
  );
}
