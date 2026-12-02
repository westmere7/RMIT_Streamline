"use client";

import * as React from "react";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type { ISODate, Item } from "@/domain";
import { dateTrio, groupAssetBlocks, readDateState, resolveColumnRoles } from "@/domain";
import { useBoardMutations } from "@/features/boards/hooks/use-board-mutations";
import { useBoardSnapshot } from "@/features/boards/hooks/use-board-snapshot";
import { formatShortDate } from "@/lib/dates/dates";
import { AssetComposer } from "@/features/assets/asset-composer";
import { copyOfAssetLine, useAssetMutations, useItemAssets } from "@/features/items/asset-hooks";
import { MyAssetsStrip, MyAssetsToggle } from "@/features/items/my-assets-filter";
import { ItemTrackerSheet, MoveIntoSheetButton, UseTrackerSheetButton } from "@/features/items/item-tracker-sheet";
import { useItemTrackerSheet } from "@/features/trackers/hooks";
import { useWorkspaceList } from "@/features/workspace/list-hooks";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { useBoardUiStore } from "@/stores/board-ui-store";

/**
 * The Assets tab: the task's deliverables in the shared asset composer, saved as
 * they are edited. How much of it is finished is read above the tabs (see
 * AssetsRecapStrip), not here.
 *
 * The booking form composes its deliverables with the same component, so the two
 * never drift apart; only the fields differ, since a stakeholder booking work has
 * nobody to put in charge and nothing to tick off yet. Beside Block, To-do
 * narrows the list to the lines on the person looking (see MyAssetsToggle).
 * Adding is off while it does: a new line is nobody's yet, so it would vanish.
 */
export function ItemAssetsTab({ item, canEdit }: { item: Item; canEdit: boolean }) {
  const assets = useItemAssets(item.id);
  const mutations = useAssetMutations(item);
  const ws = useWorkspace();
  const assetTypes = useWorkspaceList(ws.workspace.id, "ASSET_TYPES");
  const all = React.useMemo(() => (assets.data ?? []).slice().sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt)), [assets.data]);
  // A tracker sheet's lines are listed apart and changed in the sheet; the
  // composer edits the task's own.
  const rows = React.useMemo(() => all.filter((line) => !line.trackerSheetId), [all]);
  const sheetLines = React.useMemo(() => all.filter((line) => line.trackerSheetId), [all]);
  const [onlyMine, setOnlyMine] = React.useState(false);
  // The linked sheet, read by the sheet section below: its lines wait for it, so the tab does too.
  const linkedSheet = useItemTrackerSheet(item.id);
  // The first paint is the skeleton; the list, which can be long, is drawn in a pass React may break up.
  const drawn = React.useDeferredValue(true, false);
  // The task's PIC and due date, from the board's PIC and due-date columns: offered in each asset's pickers.
  const snapshot = useBoardSnapshot(item.boardId);
  const taskDefaults = React.useMemo(() => {
    if (!snapshot.data) return null;
    const roles = resolveColumnRoles(snapshot.data.columns);
    const valueOf = (columnId: string | undefined) => (columnId ? snapshot.data!.values.find((v) => v.itemId === item.id && v.columnId === columnId)?.value : undefined);
    const pic = valueOf(roles.pic?.id);
    const due = valueOf(roles.dueDate?.id);
    return {
      assigneeIds: pic && pic.type === "PERSON" ? pic.userIds : [],
      dueDate: due?.type === "DATE" ? due.date : due?.type === "TIMELINE" ? due.end : null,
    };
  }, [snapshot.data, item.id]);
  // An asset due after the task moves the task's due date with it: asked first.
  const board = useBoardMutations(item.boardId);
  const [pushAsk, setPushAsk] = React.useState<{ from: ISODate; to: ISODate; resolve: (yes: boolean) => void } | null>(null);
  // The last question, kept while the dialog fades out so its words don't change as it goes.
  const [pushShown, setPushShown] = React.useState(pushAsk);
  if (pushAsk && pushAsk !== pushShown) setPushShown(pushAsk);
  const answerPush = (yes: boolean) => {
    pushAsk?.resolve(yes);
    setPushAsk(null);
  };
  /** The task's due date (and its timeline's end) moved to `date`. */
  const moveTaskDue = (date: ISODate) => {
    const snap = snapshot.data;
    if (!snap) return;
    const trio = dateTrio(snap.columns);
    const now = readDateState(trio, (columnId) => snap.values.find((v) => v.itemId === item.id && v.columnId === columnId)?.value);
    if (trio.due) void board.setValue(item, trio.due, { type: "DATE", date }, { sync: false });
    if (trio.timeline && (now.timelineEnd || !trio.due)) void board.setValue(item, trio.timeline, { type: "TIMELINE", start: now.timelineStart, end: date }, { sync: false });
  };
  /** Whether a save whose latest asset date is `latest` goes ahead: asks when it is past the task's due date, and moves that date on a yes. */
  const clearedFor = async (latest: ISODate | null | undefined): Promise<boolean> => {
    const taskDue = taskDefaults?.dueDate;
    if (!latest || !taskDue || latest <= taskDue) return true;
    const yes = await new Promise<boolean>((resolve) => setPushAsk({ from: taskDue, to: latest, resolve }));
    if (yes) moveTaskDue(latest);
    return yes;
  };
  const latestOf = (lines: ReadonlyArray<{ dueDate: ISODate | null }>) => lines.reduce<ISODate | null>((max, l) => (l.dueDate && (!max || l.dueDate > max) ? l.dueDate : max), null);

  // Opened straight after a sheet is linked here, while the task has assets to offer it.
  const [moveOpen, setMoveOpen] = React.useState(false);
  const meId = ws.currentUser.id;
  const mine = React.useMemo(() => rows.filter((row) => row.assigneeIds.includes(meId)), [rows, meId]);
  // The To-do count and strip cover the sheet's lines too: they are the task's.
  const mineAll = React.useMemo(() => all.filter((row) => row.assigneeIds.includes(meId)), [all, meId]);
  const todo = mineAll.filter((row) => !row.completedAt).length;
  // To-do narrows both lists, the sheet's and the task's own, to the viewer's lines.
  const shownSheetLines = onlyMine ? sheetLines.filter((line) => line.assigneeIds.includes(meId)) : sheetLines;
  // Numbered as the whole list numbers them, so "3" filtered is "3" in full.
  const numbers = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of groupAssetBlocks(rows)) for (const line of entry.kind === "line" ? [entry.line] : entry.lines) map.set(line.id, map.size + 1);
    return map;
  }, [rows]);

  const loading = assets.isLoading || (sheetLines.length > 0 && linkedSheet.isLoading) || !drawn;

  // An asset or a block asked for by a tag in an update: shown in full (To-do off), opened, brought into view and lit up for a moment.
  const requestedAsset = useBoardUiStore((s) => s.requestedAsset);
  const setRequestedAsset = useBoardUiStore((s) => s.setRequestedAsset);
  const focusId = requestedAsset?.itemId === item.id ? requestedAsset.assetId : null;
  const tabRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!focusId || loading) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      setOnlyMine(false);
      // A frame later still, once the row has opened and the full list is drawn.
      // The request is let go only then: letting it go re-runs this effect, and
      // its clean-up would cancel the scroll before it happened.
      timer = setTimeout(() => {
        setRequestedAsset(null);
        const row = tabRef.current?.querySelector<HTMLElement>(`[data-asset-id="${CSS.escape(focusId)}"], [data-block-id="${CSS.escape(focusId)}"]`);
        if (!row) return;
        row.scrollIntoView({ block: "center", behavior: "smooth" });
        row.dataset.flash = "true";
        setTimeout(() => delete row.dataset.flash, 1600);
      }, 60);
    });
    return () => {
      cancelAnimationFrame(frame);
      if (timer) clearTimeout(timer);
    };
  }, [focusId, loading, setRequestedAsset]);

  if (loading) {
    return <AssetsSkeleton sheetRows={Math.min(sheetLines.length, 6)} rows={assets.data ? Math.min(Math.max(rows.length, 1), 6) : 3} />;
  }

  // Nothing on this task is theirs: no toggle. Kept while it is on, so taking
  // the last line off yourself does not snap the list back.
  const toggle = mineAll.length > 0 || onlyMine ? <MyAssetsToggle on={onlyMine} todo={todo} onChange={setOnlyMine} /> : null;

  return (
    <div ref={tabRef} className="p-4" data-testid="assets-tab">
      <AssetComposer
        rows={onlyMine ? mine : rows}
        focusId={focusId}
        taskDefaults={taskDefaults}
        assetTypes={assetTypes}
        users={ws.users}
        canEdit={canEdit}
        addable={!onlyMine}
        numbers={numbers}
        emptyText={onlyMine ? (shownSheetLines.length > 0 ? "Nothing added on this task is on you." : "Nothing here is on you.") : sheetLines.length > 0 ? "Nothing added on this task." : canEdit ? "No items yet." : "No items listed."}
        beforeList={
          <>
            <ItemTrackerSheet item={item} lines={shownSheetLines} canEdit={canEdit} filtered={onlyMine} />
            {/* With a sheet above, the task's own lines get a name of their own, and can move into it. */}
            {(shownSheetLines.length > 0 || (canEdit && !onlyMine)) && (
              <div className="mb-1 flex min-h-7 items-center gap-2 px-0.5 empty:hidden">
                {shownSheetLines.length > 0 && <h4 className="text-2xs font-semibold tracking-wide text-muted-foreground uppercase" data-testid="own-assets-heading">Added on this task</h4>}
                {canEdit && !onlyMine && <MoveIntoSheetButton item={item} lines={rows} open={moveOpen} onOpenChange={setMoveOpen} />}
              </div>
            )}
          </>
        }
        actions={
          onlyMine ? (
            <>
              <MyAssetsStrip shown={mineAll.length} total={all.length} onShowAll={() => setOnlyMine(false)} />
              {toggle}
            </>
          ) : canEdit && sheetLines.length === 0 ? (
            <>
              {/* Beside Block: keep the assets in a tracker sheet instead. Only while there is none. */}
              <UseTrackerSheetButton item={item} onLinked={() => rows.length > 0 && setMoveOpen(true)} />
              {toggle}
            </>
          ) : (
            toggle
          )
        }
        onAdd={(name, block) =>
          mutations.add.mutate(block ? { name, quantity: 1, blockId: block.blockId, blockName: block.blockName, assigneeIds: block.assigneeIds, blockLinks: block.blockLinks } : { name, quantity: 1 })
        }
        onAddBlock={async (block) => {
          if (!(await clearedFor(latestOf(block.lines)))) return false;
          mutations.addBlock.mutate({ name: block.name, assigneeIds: block.assigneeIds, links: block.links, lines: block.lines.map(({ name, assetType, quantity, dueDate }) => ({ name, assetType, quantity, dueDate })) });
        }}
        onSaveBlock={async (blockId, form) => {
          if (!(await clearedFor(latestOf(form.lines)))) return false;
          mutations.saveBlock.mutate({ blockId, form });
        }}
        onPatchBlock={(blockId, patch) => mutations.updateBlock.mutate({ blockId, patch })}
        onRemoveBlock={(blockId) => mutations.removeBlock.mutate(blockId)}
        onPatch={(id, patch) => {
          if (!patch.dueDate) return mutations.update.mutate({ id, patch });
          void clearedFor(patch.dueDate).then((ok) => {
            if (ok) return mutations.update.mutate({ id, patch });
            // Kept: everything else in the change still saves, the date doesn't.
            const { dueDate: _kept, ...rest } = patch;
            if (Object.keys(rest).length) mutations.update.mutate({ id, patch: rest });
          });
        }}
        onDuplicate={(row) => mutations.add.mutate(copyOfAssetLine(row))}
        onRemove={(id) => mutations.remove.mutate(id)}
      />
      <ConfirmDialog
        open={pushAsk !== null}
        onOpenChange={(open) => !open && answerPush(false)}
        title="Due after its task"
        description={pushShown ? `This asset is due ${formatShortDate(pushShown.to)}, but its task is due ${formatShortDate(pushShown.from)}. Saving it moves the task's due date to ${formatShortDate(pushShown.to)}.` : ""}
        confirmLabel={pushShown ? `Move task to ${formatShortDate(pushShown.to)}` : "Move task"}
        cancelLabel="Don't save"
        onConfirm={() => answerPush(true)}
      />
    </div>
  );
}

/**
 * The Assets tab while it loads: a sheet section's frame when the task keeps
 * lines in a sheet, the toolbar, then the task's own lines, about as many as
 * there will be, so the tab does not jump when they arrive.
 */
function AssetsSkeleton({ sheetRows, rows }: { sheetRows: number; rows: number }) {
  return (
    <div className="space-y-3 p-4" data-testid="assets-loading" aria-busy="true" aria-label="Loading assets">
      {sheetRows > 0 && (
        <div className="space-y-1.5 rounded-lg border border-emerald-600/30 bg-emerald-600/[0.03] p-2 dark:border-emerald-400/25 dark:bg-emerald-400/[0.04]" data-testid="assets-loading-sheet">
          <Skeleton className="h-6 w-2/5" />
          {Array.from({ length: sheetRows }).map((_, i) => (
            <Skeleton key={i} className="h-9" />
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <Skeleton className="h-8 w-24" />
        <Skeleton className="h-8 w-20" />
      </div>
      <div className="space-y-2">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-11" />
        ))}
      </div>
    </div>
  );
}
