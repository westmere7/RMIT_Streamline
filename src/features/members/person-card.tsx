"use client";

import { Building2, ChevronRight, Clock, Mail, MessageSquare, Users, X } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { createPortal } from "react-dom";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Badge } from "@/components/ui/badge";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Skeleton } from "@/components/ui/skeleton";
import type { User } from "@/domain";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { usePersonWorkload } from "@/features/workload/hooks";
import { fillWords, levelLabel, levelTextClass, MiniGauge, WorkloadDetailDialog, type WorkloadFocus } from "@/features/workload/workload-gauge-view";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";

/** "4:12 pm", in their timezone; null when it cannot be read. */
function localTime(timezone: string, now: Date): string | null {
  try {
    return new Intl.DateTimeFormat("en-AU", { hour: "numeric", minute: "2-digit", timeZone: timezone }).format(now);
  } catch {
    return null;
  }
}

/** Popups a card must not sit on: pickers, menus, selects and lists. Tooltips and other cards are not among them. */
const POPUP_AROUND = "[data-radix-popper-content-wrapper], [role=menu], [role=listbox], [cmdk-root]";
const POPUP_OPEN = "[data-radix-popper-content-wrapper] > [data-state=open]:not([data-hover-card]), [role=menu][data-state=open], [role=listbox][data-state=open]";

/** A picker or menu is open, or the face is inside one: a card now would overlap it. */
function popupInTheWay(trigger: Element | null): boolean {
  if (typeof document === "undefined") return false;
  return !!trigger?.closest(POPUP_AROUND) || !!document.querySelector(POPUP_OPEN);
}

/**
 * Someone's compact card, shown while hovering their face or name. Opens after a
 * short pause so passing over a column of avatars does not flash cards, closes
 * on a press so it never sits over the picker that press opens, and stays shut
 * while a picker or menu is open or when the face is inside one.
 */
export function PersonCard({ userId, children }: { userId: string; children: React.ReactElement }) {
  const ws = useWorkspace();
  const [open, setOpen] = React.useState(false);
  // Their workload list, opened from the card's capacity line: it stays when the card closes.
  const [workload, setWorkload] = React.useState(false);
  // The trigger is whatever element it wraps; typed as an anchor only because Radix types it so.
  const triggerRef = React.useRef<HTMLAnchorElement>(null);
  const user = ws.userById(userId);
  if (!user) return children;
  return (
    <HoverCard open={open} onOpenChange={(next) => setOpen(next && !popupInTheWay(triggerRef.current))} openDelay={350} closeDelay={100}>
      <HoverCardTrigger asChild ref={triggerRef} onPointerDown={() => setOpen(false)}>
        {children}
      </HoverCardTrigger>
      {/* The card is portalled, but React still bubbles its clicks to the trigger's
          parents: a cell would open its picker from a click on "View profile". */}
      <HoverCardContent className="w-72 p-0" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
        {open && (
          <PersonCardBody
            user={user}
            onClose={() => setOpen(false)}
            onOpenWorkload={() => {
              setOpen(false);
              setWorkload(true);
            }}
          />
        )}
      </HoverCardContent>
      {workload && (
        <ContainEvents>
          <PersonWorkloadDialog user={user} onClose={() => setWorkload(false)} />
        </ContainEvents>
      )}
    </HoverCard>
  );
}

const stop = (event: React.SyntheticEvent) => event.stopPropagation();

/**
 * Keeps a dialog's clicks and keys to itself. React passes a portalled dialog's
 * events up to whatever holds the face (a person cell opens its picker on a
 * click), so they end at a node of their own in the body, outside any cell.
 */
function ContainEvents({ children }: { children: React.ReactNode }) {
  if (typeof document === "undefined") return null;
  return createPortal(
    <div onClick={stop} onPointerDown={stop} onMouseDown={stop} onKeyDown={stop} onDoubleClick={stop} onContextMenu={stop}>
      {children}
    </div>,
    document.body,
  );
}

/** Their tasks behind the gauge, as the Dashboard lists them; a task opens its pop-up from there. */
function PersonWorkloadDialog({ user, onClose }: { user: User; onClose: () => void }) {
  const { gauge } = usePersonWorkload(user.id);
  const [focus, setFocus] = React.useState<WorkloadFocus | null>({ kind: "tasks", bucket: "all" });
  if (!gauge) return null;
  return (
    <WorkloadDetailDialog
      gauge={gauge}
      focus={focus}
      onFocus={(next) => {
        setFocus(next);
        if (next === null) onClose();
      }}
      title={`${user.displayName}'s workload`}
    />
  );
}

/** A hint of how full they are: a small gauge, the level and the fill. Read only once the card is open; a click lists the tasks behind it. */
function PersonCardWorkload({ userId, onOpen }: { userId: string; onOpen: () => void }) {
  const { gauge, failed } = usePersonWorkload(userId);
  if (failed) return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={!gauge}
      className="group/workload flex h-[3.25rem] w-full items-center gap-2.5 border-t border-border/60 px-3 text-left transition-colors hover:bg-accent/60 disabled:cursor-default"
      aria-label="Open their workload"
      data-testid="person-card-workload"
    >
      {gauge ? (
        <>
          <MiniGauge gauge={gauge} size={48} />
          <div className="min-w-0 flex-1 text-xs">
            <p className={cn("font-semibold", levelTextClass(gauge.level))} data-testid="person-card-workload-level">
              {levelLabel(gauge.level)}
            </p>
            <p className="text-muted-foreground tabular-nums">
              {fillWords(gauge)} · {gauge.taskCount} {gauge.taskCount === 1 ? "task" : "tasks"}
            </p>
          </div>
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/50 transition-colors group-hover/workload:text-foreground" aria-hidden />
        </>
      ) : (
        <Skeleton className="h-8 w-40" />
      )}
    </button>
  );
}

function PersonCardBody({ user, onClose, onOpenWorkload }: { user: User; onClose: () => void; onOpenWorkload: () => void }) {
  const ws = useWorkspace();
  const isSelf = ws.currentUser.id === user.id;
  const member = ws.members.find((m) => m.userId === user.id);
  const status = user.deactivatedAt || member?.status === "DEACTIVATED" ? "Deactivated" : member?.status === "INVITED" ? "Pending onboarding" : null;
  const teams = ws.teamMembers
    .filter((tm) => tm.userId === user.id)
    .map((tm) => ws.teamById(tm.teamId))
    .filter((team): team is NonNullable<typeof team> => !!team && team.archivedAt === null);
  // Someone who has not onboarded has not told us their timezone: it is only the default.
  const time = member?.status === "INVITED" ? null : localTime(user.timezone, new Date());

  return (
    <div data-testid="person-card">
      <div className="relative flex items-center gap-3 p-3 pr-9">
        <UserAvatar user={user} size="xl" tooltip={false} />
        <div className="min-w-0 flex-1">
          <Link href={routes.person(ws.slug, user.id)} onClick={onClose} className="block truncate text-sm font-semibold hover:underline" data-testid="person-card-name">
            {user.displayName}
          </Link>
          {user.jobTitle && <p className="truncate text-xs text-muted-foreground">{user.jobTitle}</p>}
          {status && (
            <Badge variant={status === "Deactivated" ? "outline" : "warning"} className="mt-1" data-testid="person-card-status">
              {status}
            </Badge>
          )}
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="absolute top-2 right-2 flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground" data-testid="person-card-close">
          <X className="size-3.5" />
        </button>
      </div>
      {/* Each line goes somewhere: mail, the department's people, the team, their profile. */}
      <div className="space-y-0.5 border-t border-border/60 px-1.5 py-1.5 text-xs text-muted-foreground">
        <Row icon={Mail} label="Email" href={`mailto:${user.email}`} external testId="person-card-email">
          {user.email}
        </Row>
        {user.stakeholderGroup && (
          <Row icon={Building2} label="Department" href={`${routes.members(ws.slug)}?q=${encodeURIComponent(user.stakeholderGroup)}`} onNavigate={onClose} testId="person-card-department">
            {user.stakeholderGroup}
          </Row>
        )}
        {teams.length === 1 && (
          <Row icon={Users} label="Team" href={routes.team(ws.slug, teams[0]!.id)} onNavigate={onClose} testId="person-card-team">
            {teams[0]!.name}
          </Row>
        )}
        {teams.length > 1 && (
          <Row icon={Users} label="Teams">
            {teams.map((t, i) => (
              <React.Fragment key={t.id}>
                {i > 0 && ", "}
                <Link href={routes.team(ws.slug, t.id)} onClick={onClose} className="hover:text-foreground hover:underline" data-testid="person-card-team">
                  {t.name}
                </Link>
              </React.Fragment>
            ))}
          </Row>
        )}
        {time && (
          <Row icon={Clock} label="Local time" href={routes.person(ws.slug, user.id)} onNavigate={onClose} testId="person-card-time">
            {time} local time
          </Row>
        )}
      </div>
      {member?.status === "ACTIVE" && member.role !== "GUEST" && !user.deactivatedAt && <PersonCardWorkload userId={user.id} onOpen={onOpenWorkload} />}
      <div className="flex items-center gap-1 border-t border-border/60 p-1.5">
        <Link href={routes.person(ws.slug, user.id)} onClick={onClose} className="flex-1 rounded-md px-1.5 py-1 text-xs font-medium transition-colors hover:bg-accent/70" data-testid="person-card-profile">
          View profile
        </Link>
        {!isSelf && (
          <Link href={routes.messages(ws.slug, user.id)} onClick={onClose} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-accent/70" data-testid="person-card-message">
            <MessageSquare className="size-3.5" aria-hidden /> Message
          </Link>
        )}
      </div>
    </div>
  );
}

/** One line of the card: a whole-width link when it goes somewhere, its icon standing for its label. */
function Row({ icon: Icon, label, href, external, onNavigate, testId, children }: { icon: React.ComponentType<{ className?: string }>; label: string; href?: string; external?: boolean; onNavigate?: () => void; testId?: string; children: React.ReactNode }) {
  const body = (
    <>
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span className="sr-only">{label}: </span>
      <span className="min-w-0 truncate">{children}</span>
    </>
  );
  const line = "flex min-w-0 items-center gap-2 rounded-md px-1.5 py-1";
  if (!href) return <div className={line}>{body}</div>;
  const linked = cn(line, "transition-colors hover:bg-accent/60 hover:text-foreground");
  return external ? (
    <a href={href} className={linked} data-testid={testId}>
      {body}
    </a>
  ) : (
    <Link href={href} onClick={onNavigate} className={linked} data-testid={testId}>
      {body}
    </Link>
  );
}

/** Supplies every avatar and name in the workspace with the card above. */
export const renderPersonCard = (userId: string, trigger: React.ReactElement) => <PersonCard userId={userId}>{trigger}</PersonCard>;
