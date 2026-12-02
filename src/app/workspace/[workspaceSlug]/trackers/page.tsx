import { redirect } from "next/navigation";
import { routes } from "@/lib/routes";
import { carriedQuery } from "./carried-query";

export const dynamic = "force-dynamic";

/** The old address of the Spreadsheets page, kept for bookmarks and links in updates. */
export default async function OldTrackersRoute({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { workspaceSlug } = await params;
  redirect(`${routes.trackers(workspaceSlug)}${carriedQuery(await searchParams)}`);
}
