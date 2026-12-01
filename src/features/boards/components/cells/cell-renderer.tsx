"use client";

import { Check, ExternalLink, FileText, Link2, Pencil, Undo2 } from "lucide-react";
import * as React from "react";
import { PriorityPill, PrioritySignal } from "@/components/shared/priority-signal";
import { AvatarStack, PersonHover, UserAvatar } from "@/components/shared/user-avatar";
import type { BoardColumn, ColumnValue, ColumnValueOf, DateState, Item, LinkTarget, User } from "@/domain";
import { dateTrio, lockedPicHolders, resolveColumnRoles, readDateState, assetsRecapSettings, columnLabels, columnTagOptions, formatHours, dropdownStyle, countdownRemaining, countdownSettings, dateTimeSettings, emptyValueFor, formatAssetsRecap, formatDateTime, formatProgress, formatProgressNumber, progressColumnValue, progressCounts, progressPercent, progressSettings, formatPlainDate, formatTimeOfDay, isProgressLabel, isStuckLabel, priorityStrength, readCountdown, recapAssets, statusRoleIds, type CountdownTone } from "@/domain";
import { LabelPicker } from "@/features/boards/components/pickers/label-picker";
import { PersonPicker } from "@/features/boards/components/pickers/person-picker";
import { DatePicker, TimelinePicker } from "@/features/boards/components/pickers/date-picker";
import { CountdownPicker, DateTimePicker, TimePicker } from "@/features/boards/components/pickers/time-picker";
import { DependencyPicker } from "@/features/boards/components/pickers/dependency-picker";
import { TagsEditor } from "@/features/boards/components/pickers/tags-editor";
import { SizePicker, SizePill } from "@/features/boards/components/pickers/size-picker";
import { itemHours } from "@/features/boards/components/views/workload-hours";
import { sizeEvidence, useAssetRates, useSizeScale } from "@/features/boards/size-fit";
import { routes } from "@/lib/routes";
import { useBoardContext, useBoardContextMaybe, useItemSpecialStatus, type SpecialStatus } from "@/features/boards/board-context";
import type { DateSuggestion } from "@/features/boards/components/pickers/date-picker";
import { SPECIAL_STATUSES } from "@/features/booking/sent-back-pill";
import { BRIEF_TEXT_WIDTH, columnAlign, columnAlignAt } from "@/features/boards/board-model";
import { formatTag, normalizeTagName, tagColor, tagOptionsFor } from "@/features/boards/tag-palette";
import { colorClasses, tagColorFor } from "@/lib/colors";
import { useBoardAssets, useItemAssetProgress, useItemAssets } from "@/features/items/asset-hooks";
import { useBriefSource } from "@/features/items/brief-source";
import { RichTextDocBody, richTextSummary } from "@/features/items/rich-text-field";
import { useWorkspaceList } from "@/features/workspace/list-hooks";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { formatDateRange, formatShortDate, isOverdue, isToday, todayISO } from "@/lib/dates/dates";
import { normalizeLinkHref } from "@/lib/rich-text";
import { useBoardUiStore } from "@/stores/board-ui-store";
import { TagChip } from "@/components/shared/tag-chip";
import { TagTargetPicker } from "@/features/comments/tag-target-picker";
import { useTagTarget } from "@/features/comments/tags";
import { useClockTick } from "@/hooks/use-clock";
import { cn } from "@/lib/utils";
import { CellShell, PopoverCell, useCellStretchMode } from "./cell-shell";
import { ButtonCell, LastUpdatedCell } from "./activity-cells";
import { DropdownChip } from "./dropdown-chip";

export interface CellProps {
  item: Item;
  column: BoardColumn;
  value: ColumnValue | undefined;
  onChange: (value: ColumnValue) => void;
  readOnly: boolean;
  /** Item is done → de-emphasise dates. */
  isDone?: boolean;
  width?: number;
}

/**
 * The task's Start day, Due date and Timeline as the board holds them now, for
 * the pickers to offer one from another. Null outside a board.
 */
function useTaskDates(itemId: string): DateState | null {
  const ctx = useBoardContextMaybe();
  if (!ctx) return null;
  const trio = dateTrio(ctx.model.columns);
  return readDateState(trio, (id) => ctx.model.getValue(itemId, id));
}

function valueOf<T extends ColumnValue["type"]>(type: T, value: ColumnValue | undefined): ColumnValueOf<T> {
  if (value && value.type === type) return value as ColumnValueOf<T>;
  return emptyValueFor(type) as ColumnValueOf<T>;
}

export function CellRenderer(props: CellProps) {
  switch (props.column.type) {
    case "STATUS":
      return <StatusOrSentBack {...props} />;
    case "DROPDOWN":
      return <DropdownCell {...props} />;
    case "PRIORITY":
      return <PriorityCell {...props} />;
    case "PERSON":
    case "PEOPLE":
    case "REQUESTER":
      return <PersonCell {...props} />;
    case "DATE":
      return <DateCell {...props} />;
    case "START_DATE":
      return <StartDateCell {...props} />;
    case "TIMELINE":
      return <TimelineCell {...props} />;
    case "TEXT":
      return <TextCell {...props} />;
    case "LONG_TEXT":
      return <LongTextCell {...props} />;
    case "RICH_TEXT":
    case "BRIEF":
      return <RichTextCell {...props} />;
    case "NUMBER":
      return <NumberCell {...props} />;
    case "PLAIN_DATE":
      return <PlainDateCell {...props} />;
    case "TIME":
      return <TimeCell {...props} />;
    case "DATETIME":
      return <DateTimeCell {...props} />;
    case "COUNTDOWN":
      return <CountdownCell {...props} />;
    case "BOOKED_AT":
      return <BookedAtCell {...props} />;
    case "CHECKBOX":
      return <CheckboxCell {...props} />;
    case "LINK":
      return <LinkCell {...props} />;
    case "TAGS":
      return <TagsCell {...props} />;
    case "STAKEHOLDER":
      return <StakeholderCell {...props} />;
    case "SIZE":
      return <SizeCell {...props} />;
    case "ASSETS_RECAP":
      return <AssetsRecapCell {...props} />;
    case "PROGRESS":
      return <ProgressCell {...props} />;
    case "DEPENDENCY":
      return <DependencyCell {...props} />;
    case "LAST_UPDATED":
      return <LastUpdatedCell {...props} />;
    case "BUTTON":
      return <ButtonCell {...props} />;
  }
}

/**
 * How many chips fit in a cell before the rest become "+N".
 *
 * Estimated from the column width rather than measured: a board renders
 * hundreds of these cells and measuring each one costs a layout pass per row.
 * The estimate errs on the low side, so a chip is dropped before it would be
 * half-clipped — a cut-off chip reads as "there is more, but no idea how much".
 */
function fitChips(labels: readonly string[], width: number): number {
  const CHAR = 6.6;
  const CHIP_PADDING = 18;
  const GAP = 4;
  const MORE_BADGE = 26;
  const CELL_PADDING = 14;

  let used = CELL_PADDING;
  for (let index = 0; index < labels.length; index++) {
    const chip = (labels[index]?.length ?? 0) * CHAR + CHIP_PADDING + (index > 0 ? GAP : 0);
    const rest = labels.length - index - 1;
    if (used + chip + (rest > 0 ? MORE_BADGE : 0) > width) return Math.max(1, index);
    used += chip;
  }
  return labels.length;
}

/** The "+N" marker shown when a cell holds more than it can show. */
function MoreCount({ count }: { count: number }) {
  return <span className="shrink-0 text-2xs font-medium text-muted-foreground">+{count}</span>;
}

/** The colour the board gives its "Done" label, whatever that label is called. Null when it has none. */
function doneLabelColor(column: BoardColumn): string | null {
  if (column.settings.kind !== "status") return null;
  const ids = statusRoleIds(column.settings, "done");
  const label = columnLabels(column).find((l) => ids.includes(l.id));
  return label ? colorClasses(label.color).hex : null;
}

// ---- Status / Priority -----------------------------------------------------

/** The status, or a special status (Waiting allocation, Sent back, Archived) frozen in its place. */
function StatusOrSentBack(props: CellProps) {
  const special = useItemSpecialStatus(props.item);
  return special ? <SpecialStatusCell kind={special} {...props} /> : <StatusCell {...props} />;
}

/**
 * Where the status would be while a special status holds: one chip that says
 * so, in the board's table, the panels and both portals. Nothing to pick: the
 * status underneath comes back when the special one ends.
 */
export function SpecialStatusCell({ kind, item, column, width }: Pick<CellProps, "item" | "column" | "width"> & { kind: SpecialStatus }) {
  const pill = useCellStretchMode() !== "table";
  const s = SPECIAL_STATUSES[kind];
  const Icon = s.icon;
  return (
    <CellShell
      width={width ?? column.width}
      interactive={false}
      align={columnAlign(column.type)}
      aria-label={`${column.name}: ${s.label} for ${item.name}`}
      data-testid="status-cell"
      data-sent-back={kind === "sent_back" ? "true" : undefined}
      data-special-status={kind}
    >
      <span className={cn("flex h-full w-full items-center", pill ? "justify-center py-1" : "p-1.5")} title={s.hint}>
        <span
          className={cn(
            "flex items-center justify-center gap-1.5 truncate font-semibold shadow-xs ring-2 ring-inset",
            pill ? "h-7 min-w-36 max-w-full rounded-md px-2.5 text-[13px]" : "h-full w-full rounded-lg px-2 text-xs",
            s.solid,
            s.ring,
          )}
          data-testid={s.testId}
        >
          <Icon className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">{s.label}</span>
        </span>
      </span>
    </CellShell>
  );
}

export function StatusCell({ item, column, value, onChange, readOnly, width }: CellProps) {
  const { openEditLabels } = useBoardContext();
  const v = valueOf("STATUS", value);
  const labels = columnLabels(column);
  const label = labels.find((l) => l.id === v.labelId) ?? null;
  const stuck = isStuckLabel(column, v.labelId);
  const w = width ?? column.width;
  // In the board's table the chip is a band down the cell, so a column of
  // statuses reads as one strip of colour. Anywhere else — the task panel, a
  // phone's field list — it is a pill, centred like the values around it and
  // wide enough that a short word still reads as the status.
  const pill = useCellStretchMode() !== "table";
  // Work under way says how far along its deliverables are: the chip itself is
  // the track, and the done share is a slightly lighter tint of its own colour.
  // Only there: before it starts there is nothing to show, and once it is done
  // the chip already says so.
  //
  // The last line ticked takes the tint away again and rings the chip instead:
  // a tint across the whole pill only washes out the colour the status is read
  // by, and the ring says "all in" more plainly than a full bar.
  const assets = useItemAssetProgress(item.boardId, item.id);
  const progress = isProgressLabel(column, v.labelId) && assets && assets.lines > 0 ? assets : null;
  // Every line ticked while the status still says the work is under way: ring the
  // chip in the board's own "Done" colour, so finished deliverables show before
  // anyone gets round to moving the status.
  const allDone = progress?.percent === 100 ? doneLabelColor(column) : null;
  return (
    <PopoverCell
      width={w}
      disabled={readOnly}
      ariaLabel={`${column.name}: ${label?.name ?? "not set"} for ${item.name}`}
      testId="status-cell"
      align={columnAlign(column.type)}
      contentClassName="p-2"
      trigger={
        label ? (
          <span className={cn("flex h-full w-full items-center", pill ? "justify-center py-1" : "p-1.5")}>
            <span
              className={cn(
                "relative flex items-center truncate font-medium shadow-xs",
                pill ? "h-7 min-w-36 max-w-full justify-center rounded-md px-1 text-[13px]" : "h-full w-full justify-center rounded-lg text-xs",
                colorClasses(label.color).solid,
                stuck && "zebra",
              )}
              style={allDone ? { outline: `2px solid ${allDone}`, outlineOffset: "1px" } : undefined}
              data-assets-complete={allDone ? "true" : undefined}
              data-shape={pill ? "pill" : "band"}
              title={progress ? `${label.name} — assets ${progress.done} of ${progress.lines} done` : undefined}
            >
              {progress && !allDone && (
                <span aria-hidden className={cn("pointer-events-none absolute inset-0 overflow-hidden", pill ? "rounded-md" : "rounded-lg")} data-testid="status-asset-progress" data-percent={progress.percent}>
                  <span className="block h-full bg-white/20 transition-[width] duration-300" style={{ width: `${progress.percent}%` }} />
                </span>
              )}
              <span className="relative truncate px-2">{label.name}</span>
            </span>
          </span>
        ) : pill ? (
          <span className="flex h-full w-full items-center justify-center py-1">
            <span className="inline-flex h-7 min-w-36 items-center justify-center rounded-md border border-dashed border-border px-3 text-[13px] text-muted-foreground">Set status</span>
          </span>
        ) : (
          <span className="flex h-full w-full items-center p-1.5">
            <span className="flex h-full w-full items-center justify-center rounded-lg bg-surface-strong/50 text-2xs text-muted-foreground">—</span>
          </span>
        )
      }
    >
      {(close) => (
        <LabelPicker
          labels={labels}
          value={v.labelId}
          stripedIds={column.settings.kind === "status" ? statusRoleIds(column.settings, "stuck") : []}
          onChange={(labelId) => {
            onChange({ type: "STATUS", labelId });
            close();
          }}
          onEditLabels={() => {
            close();
            openEditLabels(column);
          }}
        />
      )}
    </PopoverCell>
  );
}

/**
 * A status chip without the status.
 *
 * Same picker, same coloured pill, none of the reading-between-the-lines: no
 * stripes for stuck, no asset progress, no done ring. A dropdown is a list of
 * choices, and which one is chosen is the whole of what it says.
 */
export function DropdownCell({ item, column, value, onChange, readOnly, width }: CellProps) {
  const { openEditLabels } = useBoardContext();
  const v = valueOf("DROPDOWN", value);
  const labels = columnLabels(column);
  const label = labels.find((l) => l.id === v.labelId) ?? null;
  const style = dropdownStyle(column.settings);
  return (
    <PopoverCell
      width={width ?? column.width}
      disabled={readOnly}
      ariaLabel={`${column.name}: ${label?.name ?? "not set"} for ${item.name}`}
      testId="dropdown-cell"
      align={columnAlign(column.type)}
      contentClassName="p-2"
      trigger={
        <span className="flex h-full w-full items-center justify-center p-1.5">
          {label ? (
            <DropdownChip label={label} {...style} />
          ) : (
            <span className="flex h-full w-full items-center justify-center rounded-lg bg-surface-strong/50 text-2xs text-muted-foreground">—</span>
          )}
        </span>
      }
    >
      {(close) => (
        <LabelPicker
          labels={labels}
          value={v.labelId}
          onChange={(labelId) => {
            onChange({ type: "DROPDOWN", labelId });
            close();
          }}
          onEditLabels={() => {
            close();
            openEditLabels(column);
          }}
        />
      )}
    </PopoverCell>
  );
}

export function PriorityCell({ item, column, value, onChange, readOnly, width }: CellProps) {
  const v = valueOf("PRIORITY", value);
  const labels = columnLabels(column);
  const label = labels.find((l) => l.id === v.labelId) ?? null;
  return (
    <PopoverCell
      width={width ?? column.width}
      disabled={readOnly}
      ariaLabel={`${column.name}: ${label?.name ?? "not set"} for ${item.name}`}
      testId="priority-cell"
      align={columnAlign(column.type)}
      contentClassName="p-2"
      // A block of one width, centred in the cell and left-aligned inside it: the
      // bars land on the same pixel down the whole column, and the block still sits
      // in the middle rather than against an edge. shrink-0 or the flex parent
      // squeezes it back to the width of its own text.
      trigger={<PriorityPill label={label} className="w-[70px] shrink-0 justify-start" />}
    >
      {(close) => (
        <LabelPicker
          labels={labels}
          value={v.labelId}
          appearance="soft"
          leading={(label) => <PrioritySignal level={priorityStrength(label.id)} />}
          onChange={(labelId) => {
            onChange({ type: "PRIORITY", labelId });
            close();
          }}
        />
      )}
    </PopoverCell>
  );
}

// ---- T-shirt size -----------------------------------------------------------

export function SizeCell({ item, column, value, onChange, readOnly, width }: CellProps) {
  const v = valueOf("SIZE", value);
  return (
    <PopoverCell
      width={width ?? column.width}
      disabled={readOnly}
      ariaLabel={`${column.name}: ${v.size ?? "not set"} for ${item.name}`}
      testId="size-cell"
      align={columnAlign(column.type)}
      contentClassName="w-auto p-0"
      trigger={<SizePill size={v.size} auto={!!v.auto && !!v.size} />}
    >
      {(close) => (
        <SizePickerFor
          itemId={item.id}
          value={v.size}
          auto={!!v.auto}
          onChange={(size, auto, keepOpen) => {
            onChange(auto ? { type: "SIZE", size, auto: true } : { type: "SIZE", size });
            // Turning "Follow assets" on or off is a setting, not a choice: the picker stays open for it.
            if (!keepOpen) close();
          }}
        />
      )}
    </PopoverCell>
  );
}

/** The picker with what it needs to describe the sizes and the task's fit, read only once it is open. */
function SizePickerFor({ itemId, value, auto, onChange }: { itemId: string; value: ColumnValueOf<"SIZE">["size"]; auto: boolean; onChange: (size: ColumnValueOf<"SIZE">["size"], auto: boolean, keepOpen?: boolean) => void }) {
  const { board } = useBoardContext();
  const ws = useWorkspace();
  const scale = useSizeScale();
  const rates = useAssetRates();
  const assets = useBoardAssets(board.id);
  const evidence = React.useMemo(() => (assets.data ? sizeEvidence(assets.data.byItem.get(itemId), rates, scale) : null), [assets.data, itemId, rates, scale]);
  return <SizePicker value={value} auto={auto} onChange={onChange} scale={scale} evidence={evidence} settingsHref={ws.slug ? routes.settings(ws.slug, "sizes") : null} />;
}

// ---- Assets recap --------------------------------------------------------------

/**
 * Read-only: how much there is and how many people are on it, worked out from
 * the item's live asset lines when the board has them loaded and from the stored
 * summary until then. It reads as a small badge rather than a sentence, so a
 * column of these does not look like more text among the text. Clicking opens
 * the item straight on its Assets tab, where the lines are.
 */
export function AssetsRecapCell({ item, column, value, width }: CellProps) {
  const { board, openItem } = useBoardContext();
  const setRequestedItemTab = useBoardUiStore((s) => s.setRequestedItemTab);
  const assets = useBoardAssets(board.id);
  const stored = valueOf("ASSETS_RECAP", value);
  // The board's lines now arrive per row with anything shared into it through a
  // link already folded in, so a linked task counts the same here as it does in
  // the panel. This used to fall back to the stored recap on linked rows,
  // because the live lines were only the ones stored on this board and came out
  // short; the stored value is now just what stands in until the lines load.
  const live = React.useMemo(() => {
    const lines = assets.data?.byItem.get(item.id);
    return lines ? recapAssets(lines, todayISO()) : null;
  }, [assets.data, item.id]);
  const lines = live ? live.lines : stored.lines;
  const overdue = live ? live.overdue : stored.overdue;
  const quantity = live ? live.quantity : stored.quantity;
  const people = live ? live.assigneeIds.length : stored.people;
  const nextDue = live ? live.nextDue : stored.nextDue;
  const done = live ? live.done : null;
  const text = live ? formatAssetsRecap({ lines: live.lines, quantity: live.quantity, types: live.types, people: live.assigneeIds }) : formatAssetsRecap(stored);
  // Which parts the column shows (Format in its menu), and the effort in hours at the workspace's rates.
  const show = assetsRecapSettings(column.settings).show;
  const rates = useAssetRates();
  const hours = React.useMemo(() => {
    if (!show.includes("hours")) return null;
    const itemLines = assets.data?.byItem.get(item.id);
    return itemLines ? itemHours(itemLines, rates) : null;
  }, [show, assets.data, item.id, rates]);
  // Lines, not copies: "1 asset ×25" is one thing to make. The receipt and the subitem list count it that way too.
  const parts: Array<{ key: string; node: React.ReactNode }> = [];
  if (show.includes("assets"))
    parts.push({
      key: "assets",
      node: (
        <>
          <span className="font-medium text-foreground">{lines}</span> {lines === 1 ? "asset" : "assets"}
          {show.includes("quantity") && quantity > lines && <span className="ml-1 tabular">×{quantity}</span>}
        </>
      ),
    });
  else if (show.includes("quantity"))
    parts.push({
      key: "quantity",
      node: (
        <>
          <span className="font-medium text-foreground">{quantity}</span> {quantity === 1 ? "unit" : "units"}
        </>
      ),
    });
  if (show.includes("pic"))
    parts.push({
      key: "pic",
      node: (
        <>
          <span className="font-medium text-foreground">{people}</span> PIC
        </>
      ),
    });
  // No rate for any of its asset types: said so, rather than a quiet gap or a made-up number.
  if (show.includes("hours") && hours !== null)
    parts.push({
      key: "hours",
      node: hours > 0 ? <span className="font-medium text-foreground">{formatHours(hours)}</span> : <span title="No output rate for these asset types yet (Settings → Asset & Work types)">– h</span>,
    });
  if (show.includes("due") && (nextDue || overdue > 0))
    parts.push({
      key: "due",
      node: overdue > 0 ? <span className="font-medium text-red-600 dark:text-red-400">{overdue} overdue</span> : <span className="font-medium text-foreground">{formatShortDate(nextDue!)}</span>,
    });
  if (show.includes("done") && done !== null)
    parts.push({
      key: "done",
      node: (
        <>
          <span className="font-medium text-foreground">
            {done}/{lines}
          </span>{" "}
          done
        </>
      ),
    });
  const open = () => {
    setRequestedItemTab({ itemId: item.id, tab: "assets" });
    openItem(item.id);
  };
  return (
    <CellShell width={width ?? column.width} align={columnAlign(column.type)} aria-label={`${column.name}: ${text || "no assets"} for ${item.name}`} data-testid="assets-recap-cell">
      {/* Every part stays whole: a full badge starts at the left and is clipped at the right, so the first part always reads. */}
      <button type="button" onClick={open} className={cn("flex h-full min-w-0 flex-1 items-center gap-1 overflow-hidden px-1 text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring", parts.length > 3 ? "justify-start" : "justify-center")} title={text || "Open the Assets tab"}>
        {lines === 0 ? (
          <span className="text-2xs text-muted-foreground/60">—</span>
        ) : (
          <span
            className={cn(
              "inline-flex h-5.5 shrink-0 items-center rounded-md border border-border/60 bg-surface/70 text-2xs tabular",
              overdue > 0 && "border-red-300/80 dark:border-red-500/40",
            )}
          >
            {parts.map((part, index) => (
              <React.Fragment key={part.key}>
                {index > 0 && <span aria-hidden className="h-full w-px shrink-0 bg-border/70" />}
                <span className="shrink-0 px-1.5 whitespace-nowrap text-muted-foreground" data-testid={`assets-recap-${part.key}`}>
                  {part.node}
                </span>
              </React.Fragment>
            ))}
          </span>
        )}
      </button>
    </CellShell>
  );
}

// ---- Progress ------------------------------------------------------------------

/**
 * Read-only: how many of the task's asset lines are ticked off, as a bar and a
 * percentage. Lines, not units, the same count as the strip on the task. Empty
 * when the task has no assets — there is nothing to be part way through.
 * Clicking opens the Assets tab.
 */
export function ProgressCell({ item, column, value, width }: CellProps) {
  const { board, openItem } = useBoardContext();
  const setRequestedItemTab = useBoardUiStore((s) => s.setRequestedItemTab);
  const assets = useBoardAssets(board.id);
  const settings = progressSettings(column.settings);
  const stored = valueOf("PROGRESS", value);
  const live = React.useMemo(() => {
    const lines = assets.data?.byItem.get(item.id);
    return lines ? progressColumnValue(recapAssets(lines, todayISO())) : null;
  }, [assets.data, item.id]);
  const progress = progressCounts(live ?? stored, settings.countBy);
  const percent = progressPercent(progress);
  const text = formatProgress(progress);
  const number = formatProgressNumber(progress, settings.number);
  const open = () => {
    setRequestedItemTab({ itemId: item.id, tab: "assets" });
    openItem(item.id);
  };
  return (
    <CellShell width={width ?? column.width} align={columnAlign(column.type)} aria-label={`${column.name}: ${text || "no assets"} for ${item.name}`} data-testid="progress-cell">
      {percent === null ? (
        <span className="flex-1" />
      ) : (
        <button type="button" onClick={open} className={cn("flex h-full min-w-0 flex-1 items-center gap-2 px-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring", settings.display === "number" && "justify-center")} title={text}>
          {settings.display !== "number" && (
            <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-strong" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={text}>
              <span className={cn("block h-full rounded-full bg-emerald-500", percent > 0 && percent < 100 && "progress-stripes")} style={{ width: `${percent}%` }} />
            </span>
          )}
          {settings.display !== "bar" && (
            <span className={cn("shrink-0 text-2xs tabular", settings.display === "both" && "min-w-8 text-right", percent === 100 ? "font-medium text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")} data-testid="progress-number">
              {number}
            </span>
          )}
        </button>
      )}
    </CellShell>
  );
}

// ---- People ------------------------------------------------------------------

/**
 * One cell for both people columns.
 *
 * The PIC and a plain list of people are picked the same way; the only
 * difference is the type the value is written as, which is what tells the
 * workload view and My Work whether these are the people doing the work.
 */
export function PersonCell({ item, column, value, onChange, readOnly, width }: CellProps) {
  const { users, people = users } = useBoardContext();
  const type = column.type === "PEOPLE" || column.type === "REQUESTER" ? column.type : "PERSON";
  const v = valueOf(type, value);
  const assigned = v.userIds.map((id) => people.find((u) => u.id === id)).filter((u): u is NonNullable<typeof u> => !!u);
  const allowMultiple = column.settings.kind === "person" ? column.settings.allowMultiple : true;
  return (
    <PopoverCell
      width={width ?? column.width}
      disabled={readOnly}
      align={columnAlign(column.type)}
      ariaLabel={`${column.name}: ${assigned.map((u) => u.displayName).join(", ") || "unassigned"} for ${item.name}`}
      testId={type === "PEOPLE" ? "people-cell" : type === "REQUESTER" ? "requester-cell" : "person-cell"}
      trigger={
        assigned.length === 0 ? (
          <UserAvatar user={null} size="sm" />
        ) : assigned.length === 1 ? (
          <PersonHover user={assigned[0]!}>
            <span className="flex items-center gap-1.5 truncate px-0.5">
              <UserAvatar user={assigned[0]} size="sm" tooltip={false} />
              <span className="truncate text-xs">{assigned[0]!.firstName}</span>
            </span>
          </PersonHover>
        ) : (
          <AvatarStack users={assigned} size="sm" max={3} />
        )
      }
    >
      {(close) =>
        type === "PERSON" ? (
          <PicPicker item={item} column={column} users={users} people={people} value={v.userIds} allowMultiple={allowMultiple} onChange={(userIds) => onChange({ type, userIds })} onDone={close} />
        ) : (
          <PersonPicker users={users} known={people} value={v.userIds} allowMultiple={allowMultiple} onChange={(userIds) => onChange({ type, userIds })} onDone={close} />
        )
      }
    </PopoverCell>
  );
}

/**
 * The PIC's picker: whoever is on it and still has asset lines on the task
 * stays (pic-guard), with a lock saying so. The server refuses it too; this
 * says why before anyone tries. Read when the picker opens, not for every cell.
 */
function PicPicker({ item, column, users, people, value, allowMultiple, onChange, onDone }: { item: Item; column: BoardColumn; users: User[]; people: User[]; value: string[]; allowMultiple: boolean; onChange: (userIds: string[]) => void; onDone: () => void }) {
  const { model } = useBoardContext();
  const isPic = resolveColumnRoles(model.columns).pic?.id === column.id;
  const assets = useItemAssets(isPic ? item.id : null);
  const locked = React.useMemo(() => (isPic && assets.data ? lockedPicHolders(item.id, value, assets.data) : undefined), [isPic, assets.data, item.id, value]);
  return <PersonPicker users={users} known={people} value={value} allowMultiple={allowMultiple} onChange={onChange} onDone={onDone} locked={locked} />;
}

// ---- Dates -----------------------------------------------------------------

export function DateCell({ item, column, value, onChange, readOnly, isDone, width }: CellProps) {
  const v = valueOf("DATE", value);
  const dates = useTaskDates(item.id);
  const suggestions: DateSuggestion[] = dates?.timelineEnd && dates.timelineEnd !== v.date ? [{ label: `Timeline end · ${formatShortDate(dates.timelineEnd)}`, onPick: () => onChange({ type: "DATE", date: dates.timelineEnd }) }] : [];
  const overdue = !isDone && isOverdue(v.date);
  const today = !isDone && isToday(v.date);
  return (
    <PopoverCell
      width={width ?? column.width}
      disabled={readOnly}
      align={columnAlign(column.type)}
      ariaLabel={`${column.name}: ${v.date ? formatShortDate(v.date) : "not set"} for ${item.name}`}
      testId="date-cell"
      trigger={
        v.date ? (
          <span className={cn("flex items-center gap-1 text-xs tabular", overdue ? "font-medium text-red-600 dark:text-red-400" : today ? "font-medium" : isDone ? "text-muted-foreground" : "")}>
            
            {formatShortDate(v.date)}
          </span>
        ) : (
          <span className="text-2xs text-muted-foreground/60">—</span>
        )
      }
    >
      {(close) => <DatePicker value={v.date} onChange={(date) => onChange({ type: "DATE", date })} onDone={close} suggestions={suggestions} />}
    </PopoverCell>
  );
}

/** The day the team begins: a date like the deadline, with no overdue colour. */
export function StartDateCell({ item, column, value, onChange, readOnly, isDone, width }: CellProps) {
  const v = valueOf("START_DATE", value);
  const dates = useTaskDates(item.id);
  const suggestions: DateSuggestion[] = dates?.timelineStart && dates.timelineStart !== v.date ? [{ label: `Timeline start · ${formatShortDate(dates.timelineStart)}`, onPick: () => onChange({ type: "START_DATE", date: dates.timelineStart }) }] : [];
  return (
    <PopoverCell
      width={width ?? column.width}
      disabled={readOnly}
      align={columnAlign(column.type)}
      ariaLabel={`${column.name}: ${v.date ? formatShortDate(v.date) : "not set"} for ${item.name}`}
      testId="start-date-cell"
      trigger={v.date ? <span className={cn("text-xs tabular", isDone && "text-muted-foreground")}>{formatShortDate(v.date)}</span> : <span className="text-2xs text-muted-foreground/60">—</span>}
    >
      {(close) => <DatePicker value={v.date} onChange={(date) => onChange({ type: "START_DATE", date })} onDone={close} suggestions={suggestions} />}
    </PopoverCell>
  );
}

// ---- Plain date, time, date + time, booking time ---------------------------
//
// Dates that mean nothing to deadlines: no overdue colour, no calendar view.
// Each column writes its value in the format it was given (Format, in the
// column's menu); the defaults are the compact ones.

const EMPTY_DASH = <span className="text-2xs text-muted-foreground/60">—</span>;

export function PlainDateCell({ item, column, value, onChange, readOnly, width }: CellProps) {
  const v = valueOf("PLAIN_DATE", value);
  const shown = formatPlainDate(v.date, dateTimeSettings(column.settings).dateFormat);
  return (
    <PopoverCell width={width ?? column.width} disabled={readOnly} align={columnAlign(column.type)} ariaLabel={`${column.name}: ${shown ?? "not set"} for ${item.name}`} testId="plain-date-cell"
      trigger={shown ? <span className="truncate text-xs tabular">{shown}</span> : EMPTY_DASH}
    >
      {(close) => <DatePicker value={v.date} onChange={(date) => onChange({ type: "PLAIN_DATE", date })} onDone={close} />}
    </PopoverCell>
  );
}

export function TimeCell({ item, column, value, onChange, readOnly, width }: CellProps) {
  const v = valueOf("TIME", value);
  const shown = formatTimeOfDay(v.time, dateTimeSettings(column.settings).timeFormat);
  return (
    <PopoverCell width={width ?? column.width} disabled={readOnly} align={columnAlign(column.type)} ariaLabel={`${column.name}: ${shown ?? "not set"} for ${item.name}`} testId="time-cell"
      trigger={shown ? <span className="truncate text-xs tabular">{shown}</span> : EMPTY_DASH}
    >
      {(close) => <TimePicker value={v.time} onChange={(time) => onChange({ type: "TIME", time })} onDone={close} />}
    </PopoverCell>
  );
}

export function DateTimeCell({ item, column, value, onChange, readOnly, width }: CellProps) {
  const v = valueOf("DATETIME", value);
  const shown = formatDateTime(v.at, dateTimeSettings(column.settings));
  return (
    <PopoverCell width={width ?? column.width} disabled={readOnly} align={columnAlign(column.type)} ariaLabel={`${column.name}: ${shown ?? "not set"} for ${item.name}`} testId="datetime-cell"
      trigger={shown ? <span className="truncate text-xs tabular">{shown}</span> : EMPTY_DASH}
    >
      {(close) => <DateTimePicker value={v.at} onChange={(at) => onChange({ type: "DATETIME", at })} onDone={close} />}
    </PopoverCell>
  );
}

const COUNTDOWN_TONES: Record<CountdownTone, string> = {
  normal: "",
  warning: "font-medium text-amber-600 dark:text-amber-400",
  over: "font-medium text-destructive",
  ended: "text-muted-foreground",
};

/** The ring's colour: green while there is time, amber in the warning window, red once over. */
const COUNTDOWN_RING_TONES: Record<CountdownTone, string> = {
  normal: "text-emerald-600 dark:text-emerald-400",
  warning: "text-amber-600 dark:text-amber-400",
  over: "text-destructive",
  ended: "text-muted-foreground",
};

/**
 * How much of the time is left, as a small ring that empties clockwise from
 * the top. Once it is over the ring is whole again, in the colour that says so.
 */
function CountdownRing({ remaining, tone }: { remaining: number; tone: CountdownTone }) {
  const shown = tone === "over" || tone === "ended" ? 1 : remaining;
  return (
    <svg viewBox="0 0 16 16" className={cn("size-3 shrink-0 -rotate-90", COUNTDOWN_RING_TONES[tone])} aria-hidden data-testid="countdown-ring" data-remaining={shown.toFixed(2)}>
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeOpacity={0.2} strokeWidth="2.5" />
      {shown > 0 && <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" pathLength={100} strokeDasharray={`${shown * 100} 100`} />}
    </svg>
  );
}

/**
 * Time left until the moment the cell holds, in the unit that suits it, and
 * redrawn as it runs down. The end itself is in the label and the tooltip.
 */
export function CountdownCell({ item, column, value, onChange, readOnly, width }: CellProps) {
  useClockTick();
  const v = valueOf("COUNTDOWN", value);
  const settings = countdownSettings(column.settings);
  const reading = readCountdown(v.at, settings);
  const ends = formatDateTime(v.at, dateTimeSettings(null));
  // Measured from when it was set; one set before that was kept counts from the task's creation.
  const remaining = countdownRemaining(v.at, v.from ?? item.createdAt) ?? 1;
  return (
    <PopoverCell width={width ?? column.width} disabled={readOnly} align={columnAlign(column.type)} ariaLabel={`${column.name}: ${reading ? `${reading.text}, ends ${ends}` : "not set"} for ${item.name}`} testId="countdown-cell"
      trigger={
        reading ? (
          // With the ring alone, the time left moves to the tooltip.
          <span title={settings.display === "ring" ? `${reading.text} · Ends ${ends}` : `Ends ${ends}`} className="inline-flex min-w-0 items-center gap-1.5">
            {settings.display !== "text" && <CountdownRing remaining={remaining} tone={reading.tone} />}
            {settings.display !== "ring" && <span className={cn("truncate text-xs tabular", COUNTDOWN_TONES[reading.tone])}>{reading.text}</span>}
          </span>
        ) : (
          EMPTY_DASH
        )
      }
    >
      {(close) => <CountdownPicker value={v.at} onChange={(at) => onChange({ type: "COUNTDOWN", at, from: at ? new Date().toISOString() : null })} onDone={close} />}
    </PopoverCell>
  );
}

/** When the task was booked: its own creation time, shown and never edited. */
export function BookedAtCell({ item, column, width }: CellProps) {
  const shown = formatDateTime(item.createdAt, dateTimeSettings(column.settings));
  return (
    <CellShell width={width ?? column.width} interactive={false} align={columnAlign(column.type)} aria-label={`${column.name}: ${shown ?? "not set"} for ${item.name}`} data-testid="booked-at-cell">
      {shown ? <span className="truncate text-xs text-muted-foreground tabular">{shown}</span> : EMPTY_DASH}
    </CellShell>
  );
}

export function TimelineCell({ item, column, value, onChange, readOnly, isDone, width }: CellProps) {
  const v = valueOf("TIMELINE", value);
  const dates = useTaskDates(item.id);
  const suggestions: DateSuggestion[] = [];
  if (dates?.start && dates.due && dates.start <= dates.due) {
    if (dates.start !== v.start || dates.due !== v.end) suggestions.push({ label: `Start day → Due date · ${formatDateRange(dates.start, dates.due)}`, onPick: () => onChange({ type: "TIMELINE", start: dates.start, end: dates.due }) });
  } else if (dates?.start && dates.start !== v.start) {
    suggestions.push({ label: `From Start day · ${formatShortDate(dates.start)}`, onPick: () => onChange({ type: "TIMELINE", start: dates.start, end: v.end && v.end >= dates.start! ? v.end : dates.start }) });
  } else if (dates?.due && dates.due !== v.end) {
    suggestions.push({ label: `Until Due date · ${formatShortDate(dates.due)}`, onPick: () => onChange({ type: "TIMELINE", start: v.start && v.start <= dates.due! ? v.start : dates.due, end: dates.due }) });
  }
  const overdue = !isDone && isOverdue(v.end);
  return (
    <PopoverCell
      width={width ?? column.width}
      disabled={readOnly}
      align={columnAlign(column.type)}
      ariaLabel={`${column.name}: ${formatDateRange(v.start, v.end) || "not set"} for ${item.name}`}
      trigger={
        v.start || v.end ? (
          <span
            className={cn(
              "flex h-6 w-[calc(100%-8px)] items-center justify-center rounded-full px-2 text-2xs font-medium tabular",
              overdue ? "bg-red-100 text-red-800 dark:bg-red-500/25 dark:text-red-200" : isDone ? "bg-surface-strong text-muted-foreground" : "bg-navy-100 text-navy-800 dark:bg-navy-500/50 dark:text-navy-50",
            )}
          >
            <span className="truncate">{formatDateRange(v.start, v.end)}</span>
          </span>
        ) : (
          <span className="h-6 w-[calc(100%-8px)] rounded-full bg-surface-strong/60" />
        )
      }
    >
      {(close) => <TimelinePicker start={v.start} end={v.end} onChange={(range) => onChange({ type: "TIMELINE", ...range })} suggestions={suggestions} onDone={close} />}
    </PopoverCell>
  );
}

// ---- Text ------------------------------------------------------------------

function useInlineText(initial: string, commit: (next: string) => void) {
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(initial);
  const start = () => {
    setDraft(initial);
    setEditing(true);
  };
  const finish = (save: boolean) => {
    setEditing(false);
    if (save && draft !== initial) commit(draft);
  };
  return { editing, draft, setDraft, start, finish };
}

export function TextCell({ item, column, value, onChange, readOnly, width }: CellProps) {
  const v = valueOf("TEXT", value);
  const { editing, draft, setDraft, start, finish } = useInlineText(v.text, (text) => onChange({ type: "TEXT", text }));
  const w = width ?? column.width;
  const align = columnAlign(column.type);
  if (editing) {
    return (
      <CellShell width={w} interactive={false} className="px-0.5">
        <input
          autoFocus
          aria-label={`${column.name} for ${item.name}`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter") finish(true);
            if (e.key === "Escape") finish(false);
          }}
          className={cn("h-8 w-full rounded-lg border border-ring bg-card px-2 text-[13px] outline-none ring-2 ring-ring/20", align === "center" && "text-center")}
        />
      </CellShell>
    );
  }
  return (
    <CellShell
      width={w}
      align={align}
      interactive={!readOnly}
      onClick={readOnly ? undefined : start}
      onKeyDown={(e) => !readOnly && e.key === "Enter" && start()}
      tabIndex={readOnly ? -1 : 0}
      aria-label={`${column.name}: ${v.text || "empty"} for ${item.name}`}
      className={cn(!readOnly && "cursor-text")}
    >
      <span className="truncate px-1">{v.text}</span>
    </CellShell>
  );
}

/**
 * A long answer: shown to be read, and edited only when somebody asks.
 *
 * The popup used to open straight onto a textarea the width of a tooltip, which
 * is the wrong shape for the two things these columns actually hold — a booking
 * brief and a list of deliverables. Both are read far more often than they are
 * changed, and both carry links somebody wants to follow. So it opens as a page
 * of text at a readable width with its links live, and "Edit" turns it into the
 * box it used to be.
 */
export function LongTextCell({ item, column, value, onChange, readOnly, width }: CellProps) {
  const v = valueOf("LONG_TEXT", value);
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(v.text);
  return (
    <PopoverCell
      width={width ?? column.width}
      disabled={readOnly}
      align={columnAlign(column.type)}
      ariaLabel={`${column.name} for ${item.name}`}
      contentClassName="w-[min(34rem,calc(100vw-2rem))] p-0"
      trigger={<span className="truncate px-1 text-muted-foreground">{v.text}</span>}
    >
      {(close) => (
        <div className="flex max-h-[min(30rem,70vh)] flex-col">
          <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 py-2">
            <p className="min-w-0 flex-1 truncate text-[13px] font-medium">{column.name}</p>
            {!editing && (
              <button
                type="button"
                onClick={() => {
                  setDraft(v.text);
                  setEditing(true);
                }}
                className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                data-testid="long-text-edit"
              >
                <Pencil className="size-3.5" /> Edit
              </button>
            )}
          </div>
          {editing ? (
            <div className="space-y-2 p-3">
              <textarea
                autoFocus
                aria-label={column.name}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={12}
                className="w-full resize-y rounded-lg border border-border p-2.5 text-[13px] outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
                data-testid="long-text-input"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditing(false)} className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent">
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChange({ type: "LONG_TEXT", text: draft });
                    setEditing(false);
                    close();
                  }}
                  className="h-7 rounded-md bg-foreground px-2.5 text-xs font-medium text-background"
                  data-testid="long-text-save"
                >
                  Save
                </button>
              </div>
            </div>
          ) : v.text.trim() ? (
            <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-3 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap" data-testid="long-text-view">
              <Linked text={v.text} />
            </div>
          ) : (
            <p className="px-3 py-6 text-center text-[13px] text-muted-foreground">Nothing here yet.</p>
          )}
        </div>
      )}
    </PopoverCell>
  );
}

/**
 * A formatted document — the booking brief, and anything else a team writes as
 * one.
 *
 * The cell is deliberately a brief of the brief: the first line of it, flat,
 * because a column two hundred pixels wide cannot show a document and pretending
 * otherwise gives every row three lines of clipped markup. The whole of it,
 * formatted and with its links live, is one click away.
 *
 * A Brief column narrower than BRIEF_TEXT_WIDTH says only "Brief": a few
 * clipped words tell nobody anything, and widening the column brings them back.
 */
export function RichTextCell({ item, column, value, onChange, readOnly, width }: CellProps) {
  const v = valueOf("RICH_TEXT", value);
  const { mutations } = useBoardContext();
  const source = useBriefSource(item, column, v.text);
  const summary = React.useMemo(() => richTextSummary(v.text), [v.text]);
  const compact = column.type === "BRIEF" && (width ?? column.width) < BRIEF_TEXT_WIDTH;
  return (
    <PopoverCell
      width={width ?? column.width}
      disabled={readOnly && !summary}
      align={columnAlignAt(column, width ?? column.width)}
      ariaLabel={`${column.name} for ${item.name}`}
      contentClassName="w-[min(40rem,calc(100vw-2rem))] p-0"
      testId="rich-text-cell"
      trigger={
        summary ? (
          <span className="flex min-w-0 items-center gap-1.5 px-1 text-muted-foreground">
            <FileText className="size-3.5 shrink-0 opacity-70" aria-hidden />
            <span className="truncate">{compact ? "Brief" : summary}</span>
          </span>
        ) : (
          <span className="px-1" />
        )
      }
    >
      {(close) => (
        <RichTextDocBody
          title={column.name}
          fileName={`${item.name} - ${column.name}`}
          body={v.text}
          canEdit={!readOnly}
          onSave={(text) => onChange({ type: "RICH_TEXT", text })}
          source={source}
          onRevert={source ? () => void mutations.setValue(item, column, { type: "RICH_TEXT", text: source.sourceText }, { reverted: true }) : undefined}
          onDone={close}
          testId="rich-text-popup"
        />
      )}
    </PopoverCell>
  );
}

/**
 * Plain text with its web addresses turned into links.
 *
 * These columns are written by the booking form and by people typing into the
 * box above, so there is no markup to trust and nothing to sanitise — the text
 * is rendered as text, and only runs that look like an http address become
 * anchors. A trailing full stop or bracket is left out of the link, because it
 * is almost always the sentence's and not the address's.
 */
function Linked({ text }: { text: string }) {
  const parts = React.useMemo(() => {
    const out: Array<{ text: string; href: string | null }> = [];
    const pattern = /https?:\/\/[^\s<>"']+/gi;
    let at = 0;
    for (const match of text.matchAll(pattern)) {
      const index = match.index ?? 0;
      let url = match[0];
      const trailing = /[.,;:!?)\]]+$/.exec(url);
      if (trailing) url = url.slice(0, url.length - trailing[0].length);
      if (index > at) out.push({ text: text.slice(at, index), href: null });
      out.push({ text: url, href: url });
      at = index + url.length;
    }
    if (at < text.length) out.push({ text: text.slice(at), href: null });
    return out;
  }, [text]);
  return (
    <>
      {parts.map((part, i) =>
        part.href ? (
          <a key={i} href={part.href} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline underline-offset-2 hover:no-underline" onClick={(e) => e.stopPropagation()}>
            {part.text}
          </a>
        ) : (
          <React.Fragment key={i}>{part.text}</React.Fragment>
        ),
      )}
    </>
  );
}

export function NumberCell({ item, column, value, onChange, readOnly, width }: CellProps) {
  const v = valueOf("NUMBER", value);
  const unit = column.settings.kind === "number" ? column.settings.unit : null;
  const display = v.number === null ? "" : `${v.number.toLocaleString()}${unit ? ` ${unit}` : ""}`;
  const { editing, draft, setDraft, start, finish } = useInlineText(v.number === null ? "" : String(v.number), (text) => {
    const parsed = text.trim() === "" ? null : Number(text);
    if (parsed === null || Number.isFinite(parsed)) onChange({ type: "NUMBER", number: parsed });
  });
  const w = width ?? column.width;
  const align = columnAlign(column.type);
  if (editing) {
    return (
      <CellShell width={w} interactive={false} className="px-0.5">
        <input
          autoFocus
          type="number"
          aria-label={`${column.name} for ${item.name}`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter") finish(true);
            if (e.key === "Escape") finish(false);
          }}
          className={cn("h-8 w-full rounded-lg border border-ring bg-card px-2 text-[13px] outline-none ring-2 ring-ring/20 tabular", align === "center" ? "text-center" : "text-right")}
        />
      </CellShell>
    );
  }
  return (
    <CellShell
      width={w}
      interactive={!readOnly}
      onClick={readOnly ? undefined : start}
      onKeyDown={(e) => !readOnly && e.key === "Enter" && start()}
      tabIndex={readOnly ? -1 : 0}
      aria-label={`${column.name}: ${display || "empty"} for ${item.name}`}
      align={align}
      className={cn(align === "left" && "justify-end", !readOnly && "cursor-text")}
    >
      <span className="truncate px-1 tabular">{display}</span>
    </CellShell>
  );
}

export function CheckboxCell({ item, column, value, onChange, readOnly, width }: CellProps) {
  const v = valueOf("CHECKBOX", value);
  return (
    <CellShell width={width ?? column.width} align={columnAlign(column.type)} interactive={!readOnly}>
      <button
        type="button"
        role="checkbox"
        aria-checked={v.checked}
        aria-label={`${column.name} for ${item.name}`}
        disabled={readOnly}
        onClick={() => onChange({ type: "CHECKBOX", checked: !v.checked })}
        className={cn(
          "flex size-4 items-center justify-center rounded-[4px] border transition-colors focus-visible:outline-2 focus-visible:outline-ring",
          v.checked ? "border-green-600 bg-green-600 text-white" : "border-input bg-card hover:border-ring",
        )}
      >
        {v.checked && <Check className="size-3" strokeWidth={3} />}
      </button>
    </CellShell>
  );
}

export function LinkCell({ item, column, value, onChange, readOnly, width }: CellProps) {
  const v = valueOf("LINK", value);
  const target = v.target ?? null;
  const [url, setUrl] = React.useState(v.url);
  const [text, setText] = React.useState(v.text ?? "");
  // A web address, or something in the app. The editor opens on whichever the cell holds.
  const [mode, setMode] = React.useState<"web" | "app">(target ? "app" : "web");
  // Only an address worth opening gets the open button: web and email, with a
  // bare "example.com" read as https. javascript:, data: and the rest stay text.
  const openHref = v.url ? normalizeLinkHref(v.url) : null;
  // An image kept inline (a screenshot in local mode) is a megabyte of base64: said by its text, never read out.
  const spoken = target ? `a ${target.kind} in the app` : v.url.startsWith("data:") ? v.text || "an inline image" : v.url;
  const empty: ColumnValue = { type: "LINK", url: "", text: null };
  return (
    <PopoverCell
      width={width ?? column.width}
      disabled={readOnly}
      align={columnAlign(column.type)}
      ariaLabel={`${column.name}: ${spoken || "empty"} for ${item.name}`}
      contentClassName="w-80 p-2"
      trigger={
        target ? (
          <LinkTargetChip target={target} />
        ) : v.url ? (
          // The text is not the link: clicking anywhere in the cell edits it,
          // like every other cell, and the icon is what opens the address. With
          // the value centred, an anchor across the middle would swallow the
          // click that opens the editor.
          <span className="flex min-w-0 items-center gap-1 px-1 text-xs text-ring">
            {openHref && (
              <a
                href={openHref}
                target="_blank"
                rel="noreferrer"
                aria-label={`Open ${v.text || v.url}`}
                onClick={(event) => event.stopPropagation()}
                onPointerDown={(event) => event.stopPropagation()}
                className="shrink-0 rounded p-0.5 hover:bg-black/5 dark:hover:bg-white/10"
              >
                <ExternalLink className="size-3" />
              </a>
            )}
            <span className="truncate hover:underline">{v.text || v.url.replace(/^https?:\/\//, "")}</span>
          </span>
        ) : (
          <span className="flex items-center px-1 text-muted-foreground/50">
            <Link2 className="size-3.5" />
          </span>
        )
      }
    >
      {(close) => (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-0.5 rounded-lg bg-muted p-0.5 text-xs font-medium" role="tablist" aria-label="Link to">
            {(["web", "app"] as const).map((which) => (
              <button
                key={which}
                type="button"
                role="tab"
                aria-selected={mode === which}
                onClick={() => setMode(which)}
                className={cn("h-7 rounded-md transition-colors", mode === which ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
                data-testid={`link-mode-${which}`}
              >
                {which === "web" ? "Web link" : "In the app"}
              </button>
            ))}
          </div>
          {mode === "app" ? (
            <>
              <TagTargetPicker
                itemId={item.id}
                onPick={(picked) => {
                  onChange({ type: "LINK", url: "", text: null, target: picked });
                  close();
                }}
              />
              {target && (
                <div className="flex justify-start">
                  <button
                    type="button"
                    onClick={() => {
                      onChange(empty);
                      close();
                    }}
                    className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent"
                    data-testid="link-remove"
                  >
                    Remove
                  </button>
                </div>
              )}
            </>
          ) : (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                onChange(url.trim() ? { type: "LINK", url: url.trim(), text: text.trim() || null } : empty);
                close();
              }}
            >
              <input
                autoFocus
                aria-label="URL"
                placeholder="https://"
                value={url}
                onFocus={() => {
                  setUrl(v.url);
                  setText(v.text ?? "");
                }}
                onChange={(e) => setUrl(e.target.value)}
                className="h-9 w-full rounded-lg border border-border px-2.5 text-[13px] outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
              />
              <input
                aria-label="Link text"
                placeholder="Display text (optional)"
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="h-9 w-full rounded-lg border border-border px-2.5 text-[13px] outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
              />
              <div className="flex justify-end gap-2">
                {(v.url || target) && (
                  <button
                    type="button"
                    onClick={() => {
                      onChange(empty);
                      close();
                    }}
                    className="mr-auto h-7 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent"
                    data-testid="link-remove"
                  >
                    Remove
                  </button>
                )}
                <button type="submit" className="h-7 rounded-md bg-foreground px-2.5 text-xs font-medium text-background">
                  Save
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </PopoverCell>
  );
}

/**
 * An in-app link in a cell: its name and a link where the reader may open it,
 * a locked chip naming only its kind where they may not. Clicking an open one
 * goes there (an asset or block: its task's Assets tab, that line in view);
 * clicking anywhere else in the cell edits it, as with a web link.
 */
function LinkTargetChip({ target }: { target: LinkTarget }) {
  const shown = useTagTarget(target);
  const setRequestedAsset = useBoardUiStore((s) => s.setRequestedAsset);
  if (!shown) return null;
  const open = shown.view.state === "open";
  return (
    <span
      className="flex min-w-0 items-center px-1 text-xs"
      data-testid="link-target"
      onClick={
        open
          ? (event) => {
              event.stopPropagation();
              if (shown.focus) setRequestedAsset(shown.focus);
            }
          : undefined
      }
      onPointerDown={open ? (event) => event.stopPropagation() : undefined}
    >
      <TagChip tag={target} view={shown.view} />
    </span>
  );
}

export function TagsCell({ item, column, value, onChange, readOnly, width }: CellProps) {
  const { model, mutations, openEditLabels } = useBoardContext();
  const v = valueOf("TAGS", value);
  const options = React.useMemo(() => tagOptionsFor(column, model.snapshot.values), [column, model.snapshot.values]);
  const visibleTags = fitChips(v.tags.map(formatTag), width ?? column.width);
  return (
    <PopoverCell
      width={width ?? column.width}
      disabled={readOnly}
      align={columnAlign(column.type)}
      ariaLabel={`${column.name}: ${v.tags.map(formatTag).join(", ") || "none"} for ${item.name}`}
      contentClassName="w-64 p-2"
      trigger={
        <span className="flex items-center gap-1 overflow-hidden px-1.5">
          {v.tags.slice(0, visibleTags).map((tag) => (
            <span key={tag} className={cn("min-w-0 shrink-0 truncate rounded-md px-2 py-0.5 text-2xs font-medium", colorClasses(tagColor(options, tag)).soft)}>
              {formatTag(tag)}
            </span>
          ))}
          {v.tags.length > visibleTags && <MoreCount count={v.tags.length - visibleTags} />}
        </span>
      }
    >
      {() => (
        <TagsEditor
          value={v.tags}
          options={options}
          onChange={(tags) => onChange({ type: "TAGS", tags })}
          onCreate={(raw) => {
            // A tag created here joins the column's palette, so the next item can reuse it.
            const name = normalizeTagName(raw);
            if (!name || v.tags.includes(name)) return;
            if (!columnTagOptions(column).some((o) => o.name.toLowerCase() === name.toLowerCase())) {
              void mutations.updateColumnTags(column.id, [...columnTagOptions(column), { name, color: tagColorFor(name) }], {});
            }
            onChange({ type: "TAGS", tags: [...v.tags, name] });
          }}
          onEditTags={() => openEditLabels(column)}
        />
      )}
    </PopoverCell>
  );
}

/**
 * Who the work is for: one of the workspace's stakeholder groups (Settings →
 * Lists), the same list on every board that asks.
 *
 * Deliberately unlike the other chips. A tag or a status is a filled pill; this
 * is a small outline over a wash of the group's colour, with the colour again as
 * a dot in front — a stakeholder is not a state of the work, it is who is
 * waiting for it, so it reads as a name rather than as another badge.
 */
export function StakeholderCell({ item, column, value, onChange, readOnly, width }: CellProps) {
  const ws = useWorkspace();
  const groups = useWorkspaceList(ws.workspace.id, "STAKEHOLDER_GROUPS");
  const v = valueOf("STAKEHOLDER", value);
  const chosen = groups.find((g) => g.name.toLowerCase() === (v.group ?? "").toLowerCase());
  return (
    <PopoverCell
      width={width ?? column.width}
      disabled={readOnly}
      align={columnAlign(column.type)}
      ariaLabel={`${column.name}: ${v.group ?? "not set"} for ${item.name}`}
      contentClassName="w-56 p-1"
      trigger={
        <span className="flex items-center gap-1.5 overflow-hidden px-1.5">
          {v.group ? (
            <span
              className={cn(
                "inline-flex min-w-0 items-center gap-1 rounded border border-border/60 py-px pr-1.5 pl-1 text-[10px] font-medium tracking-wide uppercase",
                colorClasses(chosen?.color ?? tagColorFor(v.group)).soft,
              )}
            >
              <span className={cn("size-1 shrink-0 rounded-full", colorClasses(chosen?.color ?? tagColorFor(v.group)).dot)} />
              <span className="truncate">{v.group}</span>
            </span>
          ) : null}
        </span>
      }
    >
      {(close) => (
        <div role="listbox" aria-label={column.name}>
          {groups.map((group) => {
            const active = group.name.toLowerCase() === (v.group ?? "").toLowerCase();
            return (
              <button
                key={group.name}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange({ type: "STAKEHOLDER", group: active ? null : group.name });
                  close();
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-accent"
                data-testid={`stakeholder-option-${group.name}`}
              >
                <span className={cn("size-2 shrink-0 rounded-full", colorClasses(group.color).dot)} />
                <span className="min-w-0 flex-1 truncate">{group.name}</span>
                {active && <Check className="size-3.5 shrink-0" />}
              </button>
            );
          })}
          {groups.length === 0 && <p className="px-2 py-3 text-center text-2xs text-muted-foreground">No departments yet. Add them in Settings → Departments.</p>}
          {v.group && (
            <button
              type="button"
              onClick={() => {
                onChange({ type: "STAKEHOLDER", group: null });
                close();
              }}
              className="mt-1 flex w-full items-center gap-2 border-t border-border/60 px-2 py-1.5 text-left text-2xs text-muted-foreground hover:text-foreground"
            >
              Clear
            </button>
          )}
        </div>
      )}
    </PopoverCell>
  );
}

export function DependencyCell({ item, column, value, onChange, readOnly, width }: CellProps) {
  const { model } = useBoardContext();
  const v = valueOf("DEPENDENCY", value);
  const deps = v.itemIds.map((id) => model.itemById.get(id)).filter((i): i is Item => !!i);
  const blocked = model.isBlocked(item.id);
  const names = deps.map((d) => d.name);
  // Names run together as text rather than chips, so the alarm icon is the only extra width.
  const visibleDeps = fitChips(names, (width ?? column.width) - (blocked ? 18 : 0));
  return (
    <PopoverCell
      width={width ?? column.width}
      disabled={readOnly}
      align={columnAlign(column.type)}
      ariaLabel={`${column.name}: ${deps.map((d) => d.name).join(", ") || "none"} for ${item.name}`}
      contentClassName="w-72 p-0"
      trigger={
        deps.length > 0 ? (
          <span className={cn("flex items-center gap-1 overflow-hidden px-1 text-xs", blocked ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
            {blocked && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-amber-500 dark:bg-amber-400" />}
            <span className="truncate">{names.slice(0, visibleDeps).join(", ")}</span>
            {names.length > visibleDeps && <MoreCount count={names.length - visibleDeps} />}
          </span>
        ) : (
          <span className="px-1 text-2xs text-muted-foreground/60">—</span>
        )
      }
    >
      {() => (
        <DependencyPicker
          items={model.snapshot.items.filter((i) => i.id !== item.id && i.parentItemId === null)}
          value={v.itemIds}
          isDone={model.isDone}
          onChange={(itemIds) => onChange({ type: "DEPENDENCY", itemIds })}
        />
      )}
    </PopoverCell>
  );
}
