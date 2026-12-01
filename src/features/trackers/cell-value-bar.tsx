"use client";

import { CalendarDays, ChevronDown, Users } from "lucide-react";
import * as React from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { TrackerCellValue, TrackerColumn, TrackerRow, User } from "@/domain";
import { DatePicker } from "@/features/boards/components/pickers/date-picker";
import { Chip } from "@/features/trackers/chip";
import { formatCell } from "@/features/trackers/grid-model";
import { ListEditor } from "@/features/trackers/list-editor";
import { PeopleCellView, PeopleEditor } from "@/features/trackers/tracker-asset-ui";
import { resolveOptionColors } from "@/features/trackers/tracker-template";
import { cn } from "@/lib/utils";

/** A data cell the bar writes, named by ids so a late write lands where it was meant. */
export interface CellTarget {
  rowId: string;
  columnId: string;
}

/** A data cell in the selection, with what it holds. */
export interface BarCell {
  row: TrackerRow;
  column: TrackerColumn;
  /** The cell's formula as typed (A1 references), when it holds one; `row` holds its value. */
  formula?: string;
}

export interface CellValueBarProps {
  /** "C5", "C5:E9", or null with nothing picked. */
  address: string | null;
  /** The selection's data cells (band rows left out). */
  cells: BarCell[];
  /** The heading row picked, when a heading and nothing else is picked. */
  band: TrackerRow | null;
  canEdit: boolean;
  users: User[];
  /** Writes the same value to every target, as the cell editor would, in one go. */
  onWrite: (targets: CellTarget[], raw: string) => void;
  /** Renames a heading row. */
  onLabel: (rowId: string, label: string) => void;
  /** Adds an option to these dropdown columns. */
  onAddOption: (columnIds: string[], option: string) => void;
  /** Hands the keys back to the grid. */
  onDone: () => void;
  /** On the right of the same row: the sheet's search, filters and sort. */
  trailing?: React.ReactNode;
}

const FIELD = "h-7 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 text-[13px] outline-none placeholder:text-muted-foreground/70 hover:border-border focus:border-ring focus:bg-background";
const BUTTON = "flex h-7 min-w-0 max-w-full items-center gap-1.5 rounded-md border border-transparent px-2 text-left text-[13px] hover:border-border hover:bg-accent/50 focus-visible:border-ring focus-visible:outline-none disabled:pointer-events-none";
const MULTIPLE = "Multiple values";

/** What the selection holds, read once: its one type (or none), and its one value (or a mix). */
export function readSelection(cells: readonly BarCell[]): { type: TrackerColumn["type"] | null; column: TrackerColumn | null; value: TrackerCellValue; mixed: boolean } {
  if (cells.length === 0) return { type: null, column: null, value: null, mixed: false };
  const types = new Set(cells.map((c) => c.column.type));
  if (types.size > 1) return { type: null, column: null, value: null, mixed: true };
  const columns = [...new Map(cells.map((c) => [c.column.id, c.column])).values()];
  const first = columns[0]!;
  // Several dropdown columns offer every option any of them has.
  const column: TrackerColumn =
    columns.length === 1
      ? first
      : {
          ...first,
          name: `${columns.length} columns`,
          options: [...new Set(columns.flatMap((c) => c.options ?? []))],
          optionColors: Object.assign({}, ...columns.map((c) => resolveOptionColors(c))),
        };
  const values = cells.map((c) => c.row.cells[c.column.id] ?? null);
  const same = values.every((v) => v === values[0]);
  return { type: first.type, column, value: same ? values[0]! : null, mixed: !same };
}

/**
 * The picked cells' value above the sheet, like a spreadsheet's formula bar,
 * but edited the way their column is: a field for text and numbers, a calendar
 * for dates, the dropdown's chips, the people picker, a tick box. Several
 * cells of one type are edited together (an edit overwrites them all); cells
 * of different types are shown, not edited.
 */
export function CellValueBar({ address, cells, band, canEdit, users, onWrite: writeCells, onLabel, onAddOption, onDone, trailing }: CellValueBarProps) {
  const { type, column, value, mixed } = readSelection(cells);
  const targets = cells.map((c) => ({ rowId: c.row.id, columnId: c.column.id }));
  const onWrite = (raw: string) => writeCells(targets, raw);
  const editable = canEdit && cells.length > 0 && type !== null;
  const many = cells.length > 1;
  // Pickers start over for each selection; a typed field also whenever its value changes.
  const selection = targets.map((t) => `${t.rowId}:${t.columnId}`).join("|") || (band ? `${band.id}:label` : "none");
  const key = `${selection}:${band && cells.length === 0 ? band.label : mixed ? MULTIPLE : String(value)}`;

  let field: React.ReactNode;
  let kind = "";
  if (cells.length === 1 && cells[0]!.formula) {
    // A formula is edited as text, as in Excel's formula bar.
    kind = "formula";
    field = <TextValue key={`${selection}:${cells[0]!.formula}`} value={cells[0]!.formula} label={cells[0]!.column.name} editable={editable || (canEdit && cells.length === 1)} onWrite={onWrite} onDone={onDone} />;
  } else if (cells.length === 0 && band) {
    kind = "band";
    field = <TextValue key={key} value={band.label ?? ""} label="Sheet/asset header" editable={canEdit} onWrite={(label) => onLabel(band.id, label)} onDone={onDone} />;
  } else if (cells.length === 0) field = <span className="px-2 text-[13px] text-muted-foreground/70">Pick a cell</span>;
  else if (!column) {
    kind = "mixed";
    field = (
      <span className="truncate px-2 text-[13px] text-muted-foreground" data-testid="cell-value-mixed-types">
        {MULTIPLE} · different types, edited one type at a time
      </span>
    );
  } else {
    kind = column.type;
    const text = typeof value === "string" ? value : "";
    if (column.type === "checkbox")
      field = (
        <span className="flex h-7 items-center gap-2 px-2">
          <Checkbox checked={mixed ? "indeterminate" : value === true} disabled={!editable} onCheckedChange={(checked) => onWrite(checked === true ? "true" : "false")} aria-label={column.name} data-testid="cell-value-checkbox" />
          {mixed && <span className="text-[13px] text-muted-foreground/70">{MULTIPLE}</span>}
        </span>
      );
    else if (column.type === "date") field = <DateValue key={selection} column={column} value={value} mixed={mixed} editable={editable} onWrite={onWrite} onDone={onDone} />;
    else if (column.type === "list")
      field = <ListValue key={selection} column={column} value={text} mixed={mixed} editable={editable} onWrite={onWrite} onAddOption={(option) => onAddOption([...new Set(cells.map((c) => c.column.id))], option)} onDone={onDone} />;
    else if (column.type === "person") field = <PeopleValue key={selection} value={text} mixed={mixed} users={users} editable={editable} onWrite={onWrite} onDone={onDone} />;
    else field = <TextValue key={key} value={value === null || mixed ? "" : String(value)} placeholder={mixed ? MULTIPLE : undefined} label={column.name} multiline={column.type === "longText"} numeric={column.type === "number"} editable={editable} onWrite={onWrite} onDone={onDone} />;
  }

  const label = cells.length === 0 && band ? "Sheet/asset header" : column ? (many ? `${column.name} · ${cells.length} cells` : column.name) : many ? `${cells.length} cells` : null;
  return (
    <div className="flex min-h-12 items-center gap-3 border-b bg-surface/50 px-3 py-1.5">
      {/* The cells' value: on a phone the row editor does this, so only the search stays. */}
      {/* A card of its own, lit while it is being edited: the one place on the row that holds data. */}
      <div
        className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-card p-1 pr-1.5 shadow-sm transition-shadow focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/25 max-md:hidden"
        data-testid="cell-value-bar" data-type={kind} data-mixed={mixed || undefined}>
        <span className="flex h-7 min-w-14 shrink-0 items-center justify-center rounded-md bg-accent-soft px-2 text-xs font-semibold tabular text-accent-soft-foreground" data-testid="cell-value-address">
          {address ?? ""}
        </span>
        {label && (
          <span className="max-w-48 shrink-0 truncate border-r border-border/70 pr-2 text-2xs font-semibold tracking-wide text-muted-foreground uppercase" data-testid="cell-value-label">
            {label}
          </span>
        )}
        <div className="flex min-w-0 flex-1 items-center">{field}</div>
      </div>
      {trailing && <div className="flex min-w-0 shrink items-center justify-end max-md:flex-1 md:max-w-[55%]">{trailing}</div>}
    </div>
  );
}

/** Text, numbers, links and long text: typed, kept on Enter or on leaving, Escape puts it back. */
function TextValue({ value, placeholder, label, multiline, numeric, editable, onWrite, onDone }: { value: string; placeholder?: string; label: string; multiline?: boolean; numeric?: boolean; editable: boolean; onWrite: (raw: string) => void; onDone: () => void }) {
  const [draft, setDraft] = React.useState(value);
  const settled = React.useRef(false);
  // Over several values an untouched (empty) field writes nothing: it would clear them all.
  const changed = (text: string) => text !== value && !(placeholder && text === "");
  const keep = () => {
    if (settled.current) return;
    settled.current = true;
    if (changed(draft)) onWrite(draft);
  };
  // Picking another cell swaps this field out, sometimes before it hears its
  // blur: whatever was typed is kept on the way out.
  const latest = React.useRef({ keep, typed: false });
  React.useEffect(() => {
    latest.current = { keep, typed: changed(draft) };
  });
  React.useEffect(
    () => () => {
      if (latest.current.typed) latest.current.keep();
    },
    [],
  );
  // Typing again after a keep is a new edit to keep.
  const type = (text: string) => {
    settled.current = false;
    setDraft(text);
  };
  const keys = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !(multiline && e.shiftKey)) {
      e.preventDefault();
      keep();
      onDone();
    } else if (e.key === "Escape") {
      e.preventDefault();
      settled.current = true;
      setDraft(value);
      onDone();
    }
  };
  const common = {
    value: draft,
    placeholder,
    readOnly: !editable,
    onFocus: () => (settled.current = false),
    onBlur: keep,
    onKeyDown: keys,
    "aria-label": label,
    "data-testid": "cell-value-input",
  };
  return multiline ? (
    <textarea {...common} rows={1} onChange={(e) => type(e.target.value)} className={cn(FIELD, "h-7 resize-none py-1 leading-snug focus:h-24 focus:shadow-md")} />
  ) : (
    <input {...common} onChange={(e) => type(e.target.value)} inputMode={numeric ? "decimal" : undefined} className={cn(FIELD, numeric && "tabular")} />
  );
}

function DateValue({ column, value, mixed, editable, onWrite, onDone }: { column: TrackerColumn; value: TrackerCellValue; mixed: boolean; editable: boolean; onWrite: (raw: string) => void; onDone: () => void }) {
  const [open, setOpen] = React.useState(false);
  const iso = !mixed && typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
  const shown = mixed ? "" : formatCell(column, value);
  const empty = mixed ? MULTIPLE : "Pick a date";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" disabled={!editable} className={BUTTON} aria-label={`${column.name}: ${shown || empty}`} data-testid="cell-value-date">
          <CalendarDays className="size-3.5 shrink-0 text-muted-foreground" />
          <span className={cn("truncate", !shown && "text-muted-foreground/70")}>{shown || empty}</span>
        </button>
      </PopoverTrigger>
      {/* Closing hands the keys to the grid, not back to this button (a picked date redraws it). */}
      <PopoverContent
        align="start"
        className="w-auto p-0"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          onDone();
        }}
      >
        <DatePicker value={iso} onChange={(date) => onWrite(date ?? "")} onDone={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

/** The dropdown's own picker, opened under the field. */
function ListValue({ column, value, mixed, editable, onWrite, onAddOption, onDone }: { column: TrackerColumn; value: string; mixed: boolean; editable: boolean; onWrite: (raw: string) => void; onAddOption: (option: string) => void; onDone: () => void }) {
  const [open, setOpen] = React.useState(false);
  const close = () => {
    setOpen(false);
    onDone();
  };
  return (
    <span className="relative">
      <button type="button" disabled={!editable} onClick={() => setOpen((o) => !o)} className={BUTTON} aria-label={`${column.name}: ${mixed ? MULTIPLE : value || "empty"}`} aria-expanded={open} data-testid="cell-value-list">
        {value && !mixed ? <Chip label={value} color={resolveOptionColors(column)[value]} size="sm" /> : <span className="text-muted-foreground/70">{mixed ? MULTIPLE : "Choose"}</span>}
        {editable && <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />}
      </button>
      {open && (
        <span className="absolute top-full left-0 z-40 mt-1 block">
          <ListEditor
            column={column}
            value={mixed ? "" : value}
            onCommit={(next) => {
              if (mixed || next !== value) onWrite(next);
              close();
            }}
            onAddOption={(option) => {
              onAddOption(option);
              onWrite(option);
              close();
            }}
            onCancel={close}
          />
        </span>
      )}
    </span>
  );
}

/** The people picker, opened under the field: Done, Tab or clicking away keeps it. */
function PeopleValue({ value, mixed, users, editable, onWrite, onDone }: { value: string; mixed: boolean; users: User[]; editable: boolean; onWrite: (raw: string) => void; onDone: () => void }) {
  const [open, setOpen] = React.useState(false);
  const close = () => {
    setOpen(false);
    onDone();
  };
  return (
    <span className="relative">
      <button type="button" disabled={!editable} onClick={() => setOpen((o) => !o)} className={BUTTON} aria-label={mixed ? `People: ${MULTIPLE}` : "People"} aria-expanded={open} data-testid="cell-value-people">
        {value && !mixed ? (
          <PeopleCellView value={value} users={users} />
        ) : (
          <span className="flex items-center gap-1.5 text-muted-foreground/70">
            <Users className="size-3.5" /> {mixed ? MULTIPLE : "Choose people"}
          </span>
        )}
      </button>
      {open && (
        <span className="absolute top-full left-0 z-40 mt-1 block">
          <PeopleEditor
            value={mixed ? "" : value}
            users={users}
            onCommit={(ids) => {
              // Over several values, nobody picked leaves them as they were.
              if (mixed ? !!ids : (ids ?? "") !== value) onWrite(ids ?? "");
              close();
            }}
            onCancel={close}
          />
        </span>
      )}
    </span>
  );
}
