import { z } from "zod";
import { handleRoute, json } from "@/server/http";
import { staffTaskLink } from "@/server/task-link";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ itemId: string }> };

/** A booked task's receipt link, for its Share dialog (src/server/task-link.ts). */
export const GET = handleRoute(async (request: Request, { params }: Context) => {
  const itemId = z.uuid().parse((await params).itemId);
  return json(await staffTaskLink(request, itemId));
});
