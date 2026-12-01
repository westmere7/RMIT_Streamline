"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, ClipboardPen, Copy, ExternalLink, Globe } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useServices } from "@/features/data/data-context";
import { copyToClipboard } from "@/features/members/hooks";
import { portalKeys, workspaceLinkUrls } from "@/features/portal/hooks";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { canUseInternalPortal } from "@/lib/permissions/permissions";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";

/**
 * The portal's token and whether its two doors are serving, for Home. Under the
 * portal's own key, so a change made on Portal and Booking refreshes it too.
 */
export function usePortalLinks() {
  const ws = useWorkspace();
  const services = useServices();
  const workspaceId = ws.workspace.id;
  return useQuery({
    queryKey: [...portalKeys(workspaceId), "links"],
    queryFn: () => services.portals.links(workspaceId),
    enabled: ws.permissions.workspaceRole !== "GUEST" && ws.workspace.showPortalMenu !== false,
    staleTime: 60_000,
  });
}

/**
 * The portal and the booking form, to open (or copy) without going to Portal
 * and Booking. The copy link and the form follow the portal's settings:
 * nothing for a guest, where the workspace has the portal menu off, or before
 * there is a portal. Admins and allocators always have the portal, opened on
 * All work, whatever those settings say.
 */
export function PortalLinks({ heading, className, variant = "rows" }: { heading?: React.ReactNode; className?: string; variant?: "rows" | "cards" }) {
  const ws = useWorkspace();
  const links = usePortalLinks();
  const guestSide = ws.permissions.workspaceRole !== "GUEST" && ws.workspace.showPortalMenu !== false;
  // A page in the app, not a link to hand out: opened here, nothing to copy.
  const allWork = ws.permissions.workspaceRole !== "GUEST" && canUseInternalPortal(ws.permissions, ws.boards.find((board) => board.system === "TASK_ALLOCATION"));
  if (!guestSide && !allWork) return null;
  const cards = variant === "cards";
  if (guestSide && links.isLoading) {
    return (
      <section>
        {heading}
        <div className={cn(cards ? "grid grid-cols-[repeat(auto-fill,minmax(min(18rem,100%),1fr))] gap-3" : "space-y-1", className)} aria-busy aria-label="Loading the portal links">
          <Skeleton className={cards ? "h-[84px] rounded-xl" : "h-10 rounded-lg"} />
          <Skeleton className={cards ? "h-[84px] rounded-xl" : "h-10 rounded-lg"} />
        </div>
      </section>
    );
  }
  const guest = guestSide ? links.data : null;
  if (!guest && !allWork) return null;
  const urls = workspaceLinkUrls(ws.slug);
  // One portal: opened here (Requests, or All work for those who have it); its link is the one guests get.
  const portal: LinkProps = {
    icon: Globe,
    label: "Portal",
    lead: allWork ? "Requests and all work." : "Departments see their work.",
    href: allWork ? routes.portalAllWork(ws.slug) : routes.workspacePortal(ws.slug),
    url: guest ? urls.portal : null,
    sameTab: true,
    serving: allWork || !!guest?.enabled,
    testId: "home-portal-link",
  };
  const booking = guest ? { icon: ClipboardPen, label: "Booking form", lead: "Anyone books a task.", href: routes.workspaceBooking(ws.slug), url: urls.booking, serving: guest.allowBooking, testId: "home-booking-link" } : null;
  return (
    <section>
      {heading}
      {cards ? (
        // Side by side while each has room for its name, else one above the other.
        <ul className={cn("grid grid-cols-[repeat(auto-fill,minmax(min(18rem,100%),1fr))] gap-3", className)} data-testid="home-portal-links">
          <LinkCard {...portal} />
          {booking && <LinkCard {...booking} />}
        </ul>
      ) : (
        <ul className={cn("space-y-1", className)} data-testid="home-portal-links">
          <LinkRow {...portal} />
          {booking && <LinkRow {...booking} />}
        </ul>
      )}
    </section>
  );
}

interface LinkProps {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  lead: string;
  href: string;
  /** The address to copy; null when there is nothing to hand out. */
  url: string | null;
  /** Opened in this tab (the portal, which leads back to the workspace); otherwise a new one. */
  sameTab?: boolean;
  serving: boolean;
  testId: string;
}

/** One of the links as a card: what it is, whether it is serving, open (the card) and copy. */
function LinkCard({ icon: Icon, label, lead, href, url, sameTab = url === null, serving, testId }: LinkProps) {
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <li className="group relative flex min-h-[84px] items-center gap-3.5 rounded-xl border border-border/70 bg-card px-4 py-3 shadow-xs transition-[border-color,box-shadow] hover:shadow-md">
      {/* The whole card opens the link, in a new tab (a page in the app, here); the copy button is its own. */}
      {sameTab ? (
        <Link href={href} className="absolute inset-0 rounded-xl" aria-label={`Open the ${label.toLowerCase()}`} data-testid={testId} />
      ) : (
        <a href={href} target="_blank" rel="noopener noreferrer" className="absolute inset-0 rounded-xl" aria-label={`Open the ${label.toLowerCase()} in a new tab`} data-testid={testId} />
      )}
      <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl", serving ? "bg-accent-soft text-accent-soft-foreground" : "bg-surface text-muted-foreground")}>
        <Icon className="size-5" />
      </span>
      <span className="pointer-events-none min-w-0 flex-1">
        <span className={cn("block truncate text-[15px] font-semibold tracking-tight", !serving && "text-muted-foreground")}>{label}</span>
        <span className="block truncate text-[13px] text-muted-foreground">{serving ? lead : "Not serving"}</span>
      </span>
      {sameTab ? (
        <ArrowRight className="pointer-events-none size-4 shrink-0 text-muted-foreground/60 transition-colors group-hover:text-foreground" aria-hidden />
      ) : (
        <ExternalLink className="pointer-events-none size-4 shrink-0 text-muted-foreground/60 transition-colors group-hover:text-foreground" aria-hidden />
      )}
      {url !== null && (
      <button
        type="button"
        className="relative flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/70 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        aria-label={`Copy the ${label.toLowerCase()} link`}
        title="Copy link"
        onClick={() => {
          void copyToClipboard(url, "Link copied");
          setCopied(true);
        }}
        data-testid={`${testId}-copy`}
      >
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      </button>
      )}
    </li>
  );
}

function LinkRow({ icon: Icon, label, href, url, sameTab = url === null, serving, testId }: Omit<LinkProps, "lead">) {
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  if (url === null) {
    return (
      <li className="group flex h-11 items-center md:h-10 gap-1 rounded-md hover:bg-accent">
        <Link href={href} className="flex h-full min-w-0 flex-1 items-center gap-2 px-2 text-[13px]" data-testid={testId}>
          <Icon className="size-4 shrink-0 text-foreground/80" />
          <span className="truncate font-medium">{label}</span>
          <ArrowRight className="ml-auto mr-2 size-3.5 shrink-0 text-muted-foreground/70" aria-hidden />
        </Link>
      </li>
    );
  }
  return (
    <li className="group flex h-11 items-center md:h-10 gap-1 rounded-md hover:bg-accent">
      {sameTab ? (
        <Link href={href} className="flex h-full min-w-0 flex-1 items-center gap-2 px-2 text-[13px]" data-testid={testId}>
          <Icon className={cn("size-4 shrink-0", serving ? "text-foreground/80" : "text-muted-foreground")} />
          <span className={cn("truncate font-medium", !serving && "text-muted-foreground")}>{label}</span>
          {!serving && <span className="shrink-0 text-2xs text-muted-foreground">Not serving</span>}
          <ArrowRight className="ml-auto size-3.5 shrink-0 text-muted-foreground/70" aria-hidden />
        </Link>
      ) : (
        <a href={href} target="_blank" rel="noopener noreferrer" className="flex h-full min-w-0 flex-1 items-center gap-2 px-2 text-[13px]" data-testid={testId}>
          <Icon className={cn("size-4 shrink-0", serving ? "text-foreground/80" : "text-muted-foreground")} />
          <span className={cn("truncate font-medium", !serving && "text-muted-foreground")}>{label}</span>
          {!serving && <span className="shrink-0 text-2xs text-muted-foreground">Not serving</span>}
          <ExternalLink className="ml-auto size-3.5 shrink-0 text-muted-foreground/70" aria-hidden />
        </a>
      )}
      <button
        type="button"
        className="mr-1 flex size-9 shrink-0 md:size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
        aria-label={`Copy the ${label.toLowerCase()} link`}
        title="Copy link"
        onClick={() => {
          void copyToClipboard(url, "Link copied");
          setCopied(true);
        }}
        data-testid={`${testId}-copy`}
      >
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      </button>
    </li>
  );
}
