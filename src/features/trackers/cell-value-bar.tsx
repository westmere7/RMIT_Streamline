"use client";

import { CalendarDays, ChevronDown, Users } from "lucide-react";
import * as React from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { TrackerColumn, TrackerRow, User } from "@/domain";
import { DatePicker } from "@/features/boards/components/pickers/date-picker";
import { Chip } from "@/features/trackers/chip";
import { formatCell } from "@/features/trackers/grid-model";
import { ListEditor } from "@/features/trackers/list-editor";
import { PeopleCellView, PeopleEditor } from "@/features/trackers/tracker-asset-ui";
import { resolveOptionColors } from "@/features/trackers/tracker-template";
import { cn } from "@/lib/utils";

export interface CellValueBarProps {
  /** "C5", or null with nothing picked. */
  address: string | null;
  column: TrackerColumn | null;
  row: TrackerRow | null;
  canEdit: boolean;
  users: User[];
  /**
   * Writes a data cell, as the cell editor would. Named by ids, not by the
   * selection: a value typed here and kept as the pointer picks another cell
   * still lands on the cell it was typed for.
   */
  onWrite: (rowId: string, columnId: string, raw: string) => void;
  /** Renames a band row. */
  onLabel: (rowId: string, label: string) => void;
  onAddOption: (option: string) => void;
  /** Hands the keys back to the grid. */
  onDone: () => void;
  /** On the right of the same row: the sheet's search, filters and sort. */
  trailing?: React.ReactNode;
}

const FIELD = "h-7 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 text-[13px] outline-none hover:border-border focus:border-ring focus:bg-background";
const BUTTON = "flex h-7 min-w-0 max-w-full items-center gap-1.5 rounded-md border border-transparent px-2 text-left text-[13px] hover:border-border hover:bg-accent/50 focus-visible:border-ring focus-visible:outline-none disabled:pointer-events-none";

/**
 * The picked cell's value above the sheet, like a spreadsheet's formula bar,
 * but edited the way its column is: a field for text and numbers, a calendar
 * for dates, the dropdown's chips, the people picker, a tick box.
 */
export function CellValueBar({ address, column, row, canEdit, users, onWrite: writeCell, onLabel, onAddOption, onDone, trailing }: CellValueBarProps) {
  const band = row && row.kind !== "data";
  const rowId = row?.id ?? "";
  const columnId = column?.id ?? "";
  const onWrite = (raw: string) => writeCell(rowId, columnId, raw);
  const value = row && column && !band ? (row.cells[column.id] ?? null) : null;
  const editable = canEdit && !!row;
  // Pickers start over for each cell; a typed field also whenever its value changes.
  const cell = row && column ? `${row.id}:${band ? "label" : column.id}` : "none";
  const key = `${cell}:${band ? row?.label : String(value)}`;

  let field: React.ReactNode;
  if (!row || !column) field = <span className="px-2 text-[13px] text-muted-foreground/70">Pick a cell</span>;
  else if (band) field = <TextValue key={key} value={row.label ?? ""} label="Band name" editable={editable} onWrite={(label) => onLabel(rowId, label)} onDone={onDone} />;
  else if (column.type === "checkbox")
    field = (
      <span className="flex h-7 items-center px-2">
        <Checkbox checked={value === true} disabled={!editable} onCheckedChange={(checked) => onWrite(checked === true ? "true" : "false")} aria-label={column.name} data-testid="cell-value-checkbox" />
      </span>
    );
  else if (column.type === "date") field = <DateValue key={cell} column={column} value={value} editable={editable} onWrite={onWrite} onDone={onDone} />;
  else if (column.type === "list") field = <ListValue key={cell} column={column} value={typeof value === "string" ? value : ""} editable={editable} onWrite={onWrite} onAddOption={onAddOption} onDone={onDone} />;
  else if (column.type === "person") field = <PeopleValue key={cell} value={typeof value === "string" ? value : ""} users={users} editable={editable} onWrite={onWrite} onDone={onDone} />;
  else field = <TextValue key={key} value={value === null ? "" : String(value)} label={column.name} multiline={column.type === "longText"} numeric={column.type === "number"} editable={editable} onWrite={onWrite} onDone={onDone} />;

  return (
    <div className="flex min-h-11 items-center gap-2 border-b px-3 py-1.5">
      {/* The cell's value: on a phone the row editor does this, so only the search stays. */}
      <div className="flex min-w-0 flex-1 items-center gap-2 max-md:hidden" data-testid="cell-value-bar" data-type={band ? "band" : (column?.type ?? "")}>
        <span className="flex h-7 w-14 shrink-0 items-center justify-center rounded-md border bg-surface text-xs font-medium tabular text-muted-foreground" data-testid="cell-value-address">
          {address ?? ""}
        </span>
        {column && <span className="max-w-40 shrink-0 truncate text-2xs font-medium text-muted-foreground">{band ? "Band" : column.name}</span>}
        <div className="flex min-w-0 flex-1 items-center">{field}</div>
      </div>
      {trailing && <div className="flex min-w-0 shrink items-center justify-end max-md:flex-1 md:max-w-[55%]">{trailing}</div>}
    </div>
  );
}

/** Text, numbers, links and long text: typed, kept on Enter or on leaving, Escape puts it back. */
function TextValue({ value, label, multiline, numeric, editable, onWrite, onDone }: { value: string; label: string; multiline?: boolean; numeric?: boolean; editable: boolean; onWrite: (raw: string) => void; onDone: () => void }) {
  const [draft, setDraft] = React.useState(value);
  const settled = React.useRef(false);
  const keep = () => {
    if (settled.current) return;
    settled.current = true;
    if (draft !== value) onWrite(draft);
  };
  // Picking another cell swaps this field out, sometimes before it hears its
  // blur: whatever was typed is kept on the way out.
  const latest = React.useRef({ keep, typed: false });
  React.useEffect(() => {
    latest.current = { keep, typed: draft !== value };
  });
  React.useEffect(
    () => () => {
      if (latest.current.typed) latest.current.keep();
    },
    [],
  );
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
    readOnly: !editable,
    onFocus: () => (settled.current = false),
    onBlur: keep,
    onKeyDown: keys,
    "aria-label": label,
    "data-testid": "cell-value-input",
  };
  return multiline ? (
    <textarea {...common} rows={1} onChange={(e) => setDraft(e.target.value)} className={cn(FIELD, "h-7 resize-none py-1 leading-snug focus:h-24 focus:shadow-md")} />
  ) : (
    <input {...common} onChange={(e) => setDraft(e.target.value)} inputMode={numeric ? "decimal" : undefined} className={cn(FIELD, numeric && "tabular")} />
  );
}

function DateValue({ column, value, editable, onWrite, onDone }: { column: TrackerColumn; value: unknown; editable: boolean; onWrite: (raw: string) => void; onDone: () => void }) {
  const [open, setOpen] = React.useState(false);
  const iso = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
  const shown = formatCell(column, value as string | null);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" disabled={!editable} className={BUTTON} aria-label={`${column.name}: ${shown || "no date"}`} data-testid="cell-value-date">
          <CalendarDays className="size-3.5 shrink-0 text-muted-foreground" />
          <span className={cn("truncate", !shown && "text-muted-foreground/70")}>{shown || "Pick a date"}</span>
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
function ListValue({ column, value, editable, onWrite, onAddOption, onDone }: { column: TrackerColumn; value: string; editable: boolean; onWrite: (raw: string) => void; onAddOption: (option: string) => void; onDone: () => void }) {
  const [open, setOpen] = React.useState(false);
  const close = () => {
    setOpen(false);
    onDone();
  };
  return (
    <span className="relative">
      <button type="button" disabled={!editable} onClick={() => setOpen((o) => !o)} className={BUTTON} aria-label={`${column.name}: ${value || "empty"}`} aria-expanded={open} data-testid="cell-value-list">
        {value ? <Chip label={value} color={resolveOptionColors(column)[value]} size="sm" /> : <span className="text-muted-foreground/70">Choose</span>}
        {editable && <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />}
      </button>
      {open && (
        <span className="absolute top-full left-0 z-40 mt-1 block">
          <ListEditor
            column={column}
            value={value}
            onCommit={(next) => {
              if (next !== value) onWrite(next);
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
function PeopleValue({ value, users, editable, onWrite, onDone }: { value: string; users: User[]; editable: boolean; onWrite: (raw: string) => void; onDone: () => void }) {
  const [open, setOpen] = React.useState(false);
  const close = () => {
    setOpen(false);
    onDone();
  };
  return (
    <span className="relative">
      <button type="button" disabled={!editable} onClick={() => setOpen((o) => !o)} className={BUTTON} aria-label="People" aria-expanded={open} data-testid="cell-value-people">
        {value ? <PeopleCellView value={value} users={users} /> : (
          <span className="flex items-center gap-1.5 text-muted-foreground/70">
            <Users className="size-3.5" /> Choose people
          </span>
        )}
      </button>
      {open && (
        <span className="absolute top-full left-0 z-40 mt-1 block">
          <PeopleEditor
            value={value}
            users={users}
            onCommit={(ids) => {
              if ((ids ?? "") !== value) onWrite(ids ?? "");
              close();
            }}
            onCancel={close}
          />
        </span>
      )}
    </span>
  );
}
