"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import * as React from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useServices } from "@/features/data/data-context";
import { MemberPortal } from "@/features/portal/member-portal";
import { usePortalAudience } from "@/features/portal/portal-audience";
import { BookingScreenSkeleton } from "@/features/portal/portal-booking";
import { PortalPage } from "@/features/portal/portal-page";
import { PortalShell } from "@/features/portal/portal-shell";
import { routes } from "@/lib/routes";

/**
 * A workspace's portal, or its booking form, at the short address:
 * /<workspace>/portal and /<workspace>/booking. No key in the link; the page
 * finds the workspace's portal and opens it as the token link always did, so
 * the open and booking switches, the password and every setting still decide
 * what the visitor gets.
 *
 * The portal itself (not the booking form) has a second face: an active member
 * of the workspace gets its signed-in view (MemberPortal), unless they asked to
 * see it as a guest (?as=guest).
 */
export function WorkspacePortalPage({ workspaceSlug, startOnBooking = false, preview = null }: { workspaceSlug: string; startOnBooking?: boolean; /** The preview page (/<workspace>/booking/preview): the form to look at, nothing booked. */ preview?: "live" | "draft" | null }) {
  const services = useServices();
  const searchParams = useSearchParams();
  const asGuest = startOnBooking || !!preview || searchParams.get("as") === "guest";
  const { audience, workspace } = usePortalAudience(workspaceSlug, asGuest);
  const link = useQuery({
    queryKey: ["portal-link", workspaceSlug],
    queryFn: () => services.portals.publicTokenForWorkspace(workspaceSlug),
    retry: false,
    staleTime: 60_000,
  });
  // Nothing until it is known who is looking: a member never sees the guest view first.
  if (link.isPending || audience === "pending") return startOnBooking || preview ? <BookingScreenSkeleton /> : <Waiting />;
  if (audience === "member" && workspace) return <MemberPortal workspace={workspace} token={link.data ?? ""} />;
  // No such workspace, or one with no portal: the same closed page an unknown link gets.
  return <PortalPage token={link.data ?? ""} startOnBooking={startOnBooking || !!preview} workspaceSlug={workspaceSlug} preview={preview} />;
}

/**
 * An old token link (/portal/<token>, /portal/<token>/book): sent on to the
 * short address, with whatever it asked for (a request, a department, a
 * period). Only the current link moves; one that was replaced keeps its
 * "replaced" page, as it did.
 */
export function LegacyPortalLink({ token, startOnBooking = false }: { token: string; startOnBooking?: boolean }) {
  const services = useServices();
  const router = useRouter();
  const where = useQuery({
    queryKey: ["portal-where", token],
    queryFn: () => services.portals.publicWorkspaceForToken(token),
    retry: false,
    staleTime: 60_000,
  });
  const workspace = where.data ?? null;
  React.useEffect(() => {
    if (!workspace) return;
    const path = startOnBooking ? routes.workspaceBooking(workspace) : routes.workspacePortal(workspace);
    router.replace(`${path}${window.location.search}`);
  }, [workspace, startOnBooking, router]);
  if (where.isPending || workspace) return <Waiting />;
  return <PortalPage token={token} startOnBooking={startOnBooking} />;
}

function Waiting() {
  return (
    <PortalShell>
      <div className="mx-auto w-full max-w-5xl px-4 py-10" data-testid="portal-short-link-waiting">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="mt-4 h-40 w-full" />
      </div>
    </PortalShell>
  );
}
