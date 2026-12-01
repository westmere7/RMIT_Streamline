"use client";

import { Check, Plus } from "lucide-react";
import * as React from "react";
import type { TrackerColumn } from "@/domain";
import { Chip } from "@/features/trackers/chip";
import { nextChipColor, resolveOptionColors } from "@/features/trackers/tracker-template";
import { cn } from "@/lib/utils";

/**
 * A dropdown column's picker: search the options, pick one, or add what was
 * typed to the dropdown (or use it once). Floats at the top left of the nearest
 * positioned box: the cell it edits, or the value bar's field.
 */
export function ListEditor({
  column,
  value,
  initial,
  onCommit,
  onAddOption,
  onCancel,
}: {
  column: TrackerColumn;
  value: string;
  initial?: string;
  onCommit: (value: string) => void;
  onAddOption: (option: string) => void;
  onCancel: () => void;
}) {
  const options = column.options ?? [];
  const colors = resolveOptionColors(column);
  const [filter, setFilter] = React.useState(initial ?? "");
  const query = filter.trim();
  const visible = options.filter((o) => o.toLowerCase().includes(query.toLowerCase()));
  const exact = options.some((o) => o.toLowerCase() === query.toLowerCase());
  // Rows the arrow keys walk: the matching options, then the two "custom value" actions.
  const extra = query && !exact ? ["__add__", "__use__"] : [];
  const items = [...visible, ...extra];
  const [highlight, setHighlight] = React.useState(Math.max(0, options.indexOf(value)));
  const inputRef = React.useRef<HTMLInputElement>(null);
  const rootRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    inputRef.current?.focus();
  }, []);
  const pick = (item: string | undefined) => {
    if (item === undefined) return;
    if (item === "__add__") onAddOption(query);
    else if (item === "__use__") onCommit(query);
    else onCommit(item);
  };
  return (
    <div
      ref={rootRef}
      className="absolute top-0 left-0 z-40 w-72 overflow-hidden rounded-lg border bg-popover shadow-xl"
      onMouseDown={(e) => e.stopPropagation()}
      onBlur={(e) => {
        if (!rootRef.current?.contains(e.relatedTarget as Node)) onCancel();
      }}
      role="listbox"
      aria-label={`Choose ${column.name}`}
      data-testid="chip-picker"
    >
      <div className="flex items-center gap-2 border-b px-2.5">
        <input
          ref={inputRef}
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setHighlight(0);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") onCancel();
            else if (e.key === "ArrowDown") {
              e.preventDefault();
              setHighlight((h) => Math.min(items.length - 1, h + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setHighlight((h) => Math.max(0, h - 1));
            } else if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              pick(items[highlight] ?? (query ? query : ""));
            } else if (e.key === "Backspace" && filter === "" && value) onCommit("");
          }}
          placeholder="Search or type a new value…"
          aria-label="Search options"
          className="h-9 min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground/70"
        />
        {value && (
          <button type="button" onClick={() => onCommit("")} className="shrink-0 rounded px-1.5 py-0.5 text-2xs text-muted-foreground hover:bg-accent hover:text-foreground">
            Clear
          </button>
        )}
      </div>
      <ul className="max-h-64 overflow-y-auto p-1.5">
        {visible.map((option, i) => (
          <li key={option}>
            <button
              type="button"
              role="option"
              aria-selected={option === value}
              onClick={() => pick(option)}
              onMouseEnter={() => setHighlight(i)}
              className={cn("flex h-8 w-full items-center gap-2 rounded-md px-1.5 text-left", i === highlight && "bg-accent")}
            >
              <Chip label={option} color={colors[option]} />
              {option === value && <Check className="ml-auto size-3.5 text-muted-foreground" />}
            </button>
          </li>
        ))}
        {visible.length === 0 && !query && <li className="px-2 py-3 text-center text-2xs text-muted-foreground">No options yet — type to add one.</li>}
        {extra.length > 0 && (
          <>
            {visible.length > 0 && <li className="my-1 h-px bg-border" aria-hidden />}
            <li>
              <button
                type="button"
                role="option"
                aria-selected={false}
                onClick={() => pick("__add__")}
                onMouseEnter={() => setHighlight(visible.length)}
                className={cn("flex h-8 w-full items-center gap-2 rounded-md px-1.5 text-left text-[13px]", highlight === visible.length && "bg-accent")}
                data-testid="chip-add-option"
              >
                <Plus className="size-3.5 text-muted-foreground" />
                <span className="truncate">
                  Add <Chip label={query} color={nextChipColor(column)} size="sm" className="mx-0.5 align-middle" /> to the dropdown
                </span>
              </button>
            </li>
            <li>
              <button
                type="button"
                role="option"
                aria-selected={false}
                onClick={() => pick("__use__")}
                onMouseEnter={() => setHighlight(visible.length + 1)}
                className={cn("flex h-8 w-full items-center gap-2 rounded-md px-1.5 text-left text-[13px]", highlight === visible.length + 1 && "bg-accent")}
              >
                <span className="size-3.5" />
                <span className="truncate text-muted-foreground">
                  Use <Chip label={query} size="sm" className="mx-0.5 align-middle" /> once
                </span>
              </button>
            </li>
          </>
        )}
      </ul>
    </div>
  );
}
