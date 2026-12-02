"use client";

import { ChevronRight, FileSpreadsheet } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { isMappingUsable, sheetAssetLines, type Item } from "@/domain";
import { useItemTrackerSheet, useTracker } from "@/features/trackers/hooks";
import { useWorkspaceOptional } from "@/features/workspace/workspace-context";
import { formatRelative } from "@/lib/dates/dates";
import { routes } from "@/lib/routes";

/**
 * The trackers the task's assets are kept in, one line each: the tracker and
 * its sheet, how many assets and how many done, when it was last edited, and
 * a way there. Small, under the description and above the columns, in every
 * view of the task. Nothing when there are none, nor on a shared page or a
 * portal (outside the workspace, where a tracker cannot be opened).
 */
export function ItemTrackersSection({ item }: { item: Item }) {
  const ws = useWorkspaceOptional();
  const linked = useItemTrackerSheet(ws ? item.id : null);
  const sheet = linked.data ?? null;
  const tracker = useTracker(sheet?.trackerId ?? null);
  const lines = React.useMemo(() => (sheet?.assetMapping && isMappingUsable(sheet.assetMapping) ? sheetAssetLines(sheet, sheet.assetMapping) : []), [sheet]);
  if (!ws || !sheet) return null;
  const done = lines.filter((l) => l.done).length;
  const sheets = [sheet];
  return (
    <section data-testid="item-trackers">
      <h3 className="mb-1.5 flex items-center justify-between label-quiet">
        Linked spreadsheets <span className="tabular">{sheets.length}</span>
      </h3>
      <ul className="divide-y divide-border/60 rounded-xl border border-border/70 bg-card shadow-xs">
        {sheets.map((s) => (
          <li key={s.id}>
            <Link
              href={routes.tracker(ws.slug, s.trackerId, s.id)}
              className="group flex min-h-10 items-center gap-2.5 rounded-xl px-3 py-1.5 text-[13px] hover:bg-accent/60"
              data-testid="item-tracker-line"
            >
              <FileSpreadsheet className="size-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium" data-testid="item-tracker-name">
                  {tracker.data?.name ?? "Spreadsheet"}
                  <span className="font-normal text-muted-foreground"> › {s.name}</span>
                </span>
                <span className="block truncate text-2xs text-muted-foreground" data-testid="item-tracker-info">
                  {lines.length} asset{lines.length === 1 ? "" : "s"} · {done} done · edited {formatRelative(s.updatedAt)}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
