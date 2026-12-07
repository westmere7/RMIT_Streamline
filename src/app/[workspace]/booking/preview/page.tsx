import type { Metadata } from "next";
import { WorkspacePortalPage } from "@/features/portal/short-links";

export const metadata: Metadata = {
  title: "Booking form preview",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export const dynamic = "force-dynamic";

/**
 * The booking form to look at, for stakeholders before they book:
 * /<workspace>/booking/preview. The same page as /<workspace>/booking, run in
 * preview: every step can be gone through, and nothing is sent, kept or looked
 * up. `?form=draft` shows the form being edited instead of the live one.
 */
export default async function Page({ params, searchParams }: { params: Promise<{ workspace: string }>; searchParams: Promise<{ form?: string }> }) {
  const { workspace } = await params;
  const { form } = await searchParams;
  return <WorkspacePortalPage workspaceSlug={decodeURIComponent(workspace)} preview={form === "draft" ? "draft" : "live"} />;
}
