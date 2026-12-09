import { handleRoute, json } from "@/server/http";
import { moveSnapshotsToStorage, requireSnapshotOwner, snapshotWorkspaceSchema } from "@/server/snapshots";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Moves snapshot files still kept in the database into file storage, as many as
 * twenty seconds allows. Owners only. The Snapshots page calls it while any are
 * left; calling it with none left does nothing.
 */
export const POST = handleRoute(async (request: Request) => {
  snapshotWorkspaceSchema.parse({ workspaceId: new URL(request.url).searchParams.get("workspaceId") });
  await requireSnapshotOwner(request);
  return json(await moveSnapshotsToStorage());
});
