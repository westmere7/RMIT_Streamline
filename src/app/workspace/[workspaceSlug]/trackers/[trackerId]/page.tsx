import { redirect } from "next/navigation";
import { routes } from "@/lib/routes";
import { carriedQuery } from "../carried-query";

export const dynamic = "force-dynamic";

/** A spreadsheet's old address, kept for bookmarks and links in updates; ?sheet= and the rest come along. */
export default async function OldTrackerRoute({ params, searchParams }: { params: Promise<{ workspaceSlug: string; trackerId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { workspaceSlug, trackerId } = await params;
  redirect(`${routes.trackers(workspaceSlug)}/${trackerId}${carriedQuery(await searchParams)}`);
}
