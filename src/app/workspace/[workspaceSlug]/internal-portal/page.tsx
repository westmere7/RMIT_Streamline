import { redirect } from "next/navigation";
import { routes } from "@/lib/routes";

export const dynamic = "force-dynamic";

/**
 * The old internal portal's address: now the portal's All work view, with
 * whatever the link asked for (a department, a team, a period, a task).
 */
export default async function InternalPortalRoute({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { workspaceSlug } = await params;
  const asked = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(asked)) {
    if (key === "scope" || key === "as") continue;
    for (const one of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, one);
  }
  query.set("scope", "all");
  redirect(`${routes.workspacePortal(decodeURIComponent(workspaceSlug))}?${query.toString()}`);
}
