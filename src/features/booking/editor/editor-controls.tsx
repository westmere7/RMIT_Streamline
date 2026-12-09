"use client";

import { ChartNoAxesColumn, GripVertical, Lock } from "lucide-react";
import { SimpleTooltip } from "@/components/ui/tooltip";
import * as React from "react";
import { ContextActions, type MenuAction } from "@/components/layout/row-menu";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FormattingTextBox } from "./formatting-text-box";

/** The controls every part of the form editor is built from. */

/**
 * A box for one line of the form's wording.
 *
 * It is styled like the text it stands for — a heading's box is heading-sized,
 * a hint's box is hint-sized — but it is visibly a box: a faint edge at rest and
 * the ring on focus. Long words wrap and the box grows to hold them, so nothing
 * is cut off at the edge; a one-line box still takes no line breaks.
 */
export function TextBox({
  value,
  onChange,
  ariaLabel,
  placeholder,
  className,
  testId,
  multiline,
  rows,
  formatting,
}: {
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  placeholder?: string;
  className?: string;
  testId?: string;
  multiline?: boolean;
  rows?: number;
  /** Bold, italic, underline and links, offered over a selection: for hints, help lines and notes. */
  formatting?: boolean;
}) {
  if (formatting) return <FormattingTextBox value={value} onChange={onChange} ariaLabel={ariaLabel} placeholder={placeholder} className={className} testId={testId} multiline={multiline} rows={rows} />;
  return <PlainTextBox value={value} onChange={onChange} ariaLabel={ariaLabel} placeholder={placeholder} className={className} testId={testId} multiline={multiline} rows={rows} />;
}

function PlainTextBox({
  value,
  onChange,
  ariaLabel,
  placeholder,
  className,
  testId,
  multiline,
  rows,
}: {
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  placeholder?: string;
  className?: string;
  testId?: string;
  multiline?: boolean;
  rows?: number;
}) {
  const ref = React.useRef<HTMLTextAreaElement>(null);
  // Fit the height to the wrapped text, again whenever the width changes.
  const fit = React.useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, []);
  React.useLayoutEffect(fit, [fit, value]);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [fit]);
  return (
    <textarea
      ref={ref}
      value={value}
      onChange={(e) => onChange(multiline ? e.target.value : e.target.value.replace(/[\r\n]+/g, " "))}
      onKeyDown={multiline ? undefined : (e) => e.key === "Enter" && e.preventDefault()}
      aria-label={ariaLabel}
      placeholder={placeholder}
      rows={multiline ? (rows ?? 2) : 1}
      // No width of its own: a textarea asks for 20 columns, which pushed narrow grids apart.
      cols={1}
      className={cn(
        "block w-full resize-none overflow-hidden whitespace-pre-wrap break-words rounded-md border border-border/50 bg-transparent px-2 py-1 text-inherit outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-ring focus:bg-background focus:ring-2 focus:ring-ring/20",
        className,
      )}
      data-testid={testId}
    />
  );
}

/**
 * One editable part of the form: a card with a quiet title bar.
 *
 * The bar carries the name of the thing and whatever controls it needs — a
 * switch, a menu, the duplicate and remove buttons — all of them shown all the
 * time. Nothing here waits for a hover.
 */
/**
 * The top-level block under the pointer, outlined in the accent, so in a
 * column of cards that all show their controls the one being pointed at stands
 * out. Top level only: a block inside another has no outline of its own, and
 * pointing at it outlines the one it sits in. Drawn as an outline over the
 * card's own border, so nothing moves.
 */
export const EDITOR_HOVER_OUTLINE = "rounded-xl outline-2 -outline-offset-1 outline-transparent transition-[outline-color] duration-150 hover:outline-ring/60";

/**
 * What every part of the form offers on a right-click, whatever else it has:
 * Undo, Redo and Find in the form. The editor provides them.
 */
export const EditorCommonActions = React.createContext<() => MenuAction[]>(() => []);

export function EditorSection({
  title,
  aside,
  children,
  className,
  bodyClassName,
  headerClassName,
  testId,
  innerRef,
  style,
  hoverOutline = false,
}: {
  title?: React.ReactNode;
  /** Controls on the right of the title bar. */
  aside?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  /** Extra classes for the title bar — a follow-up tints its own in the colour of the choice that opens it. */
  headerClassName?: string;
  testId?: string;
  innerRef?: (node: HTMLElement | null) => void;
  style?: React.CSSProperties;
  /**
   * A top-level block: outlined under the pointer (EDITOR_HOVER_OUTLINE). One
   * that cannot be moved (a block that moves outlines its own wrapper, not this)
   * shows a lock where a movable block has its grip.
   */
  hoverOutline?: boolean;
}) {
  const common = React.useContext(EditorCommonActions);
  const section = (
    <section ref={innerRef} style={style} className={cn("rounded-xl border border-border/70 bg-card", hoverOutline && EDITOR_HOVER_OUTLINE, className)} data-testid={testId} data-fade-unit={hoverOutline ? "" : undefined}>
      {(title || aside) && (
        <header className={cn("flex min-h-9 items-center gap-2 rounded-t-xl border-b border-border/60 bg-surface/40 px-2.5 py-1", headerClassName)}>
          <div className="flex min-w-0 flex-1 items-center gap-1.5 label-quiet">
            {hoverOutline && <LockedMark testId={testId ? `${testId}-locked` : undefined} />}
            {title}
          </div>
          {aside && <div className="flex shrink-0 items-center gap-1">{aside}</div>}
        </header>
      )}
      {children ? <div className={cn("grid gap-2 p-3", bodyClassName)}>{children}</div> : null}
    </section>
  );
  // A locked part has no menu of its own: it still answers a right-click with the editor's common actions.
  return hoverOutline ? (
    <ContextActions actions={common()} fieldsKeepMenu isolate>
      {section}
    </ContextActions>
  ) : (
    section
  );
}

/** The grip that starts a drag. Always visible; quiet until it is wanted. */
export function DragHandle({
  label,
  testId,
  setRef,
  listeners,
  attributes,
  className,
}: {
  label: string;
  testId?: string;
  setRef?: (node: HTMLElement | null) => void;
  /** dnd-kit's own handle props, passed straight through. */
  listeners?: React.DOMAttributes<HTMLElement>;
  attributes?: React.HTMLAttributes<HTMLElement>;
  className?: string;
}) {
  return (
    <button
      ref={setRef}
      type="button"
      aria-label={label}
      className={cn("flex size-6 shrink-0 cursor-grab items-center justify-center rounded text-muted-foreground/60 transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing", className)}
      data-testid={testId}
      {...attributes}
      {...listeners}
    >
      <GripVertical className="size-4" />
    </button>
  );
}

/** A small icon button in a section's title bar. */
/** In place of a grip, on a part of the form that stays where it is. */
export function LockedMark({ testId }: { testId?: string }) {
  return (
    <SimpleTooltip label="Fixed in place: this part can't be moved." instant>
      <span tabIndex={0} aria-label="Fixed in place: this part can't be moved" className="-ml-1 inline-flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground/50 focus-visible:outline-2 focus-visible:outline-ring" data-testid={testId ?? "locked-mark"}>
        <Lock className="size-3" aria-hidden />
      </span>
    </SimpleTooltip>
  );
}

/**
 * Marks a part of the form whose answer the Dashboard and the reports count,
 * as against one that only goes into the brief. `what` says what it feeds.
 */
export function TrackedMark({ what, testId }: { what: string; testId?: string }) {
  return (
    <SimpleTooltip label={`Tracked: ${what}`} instant>
      <span tabIndex={0} aria-label={`Tracked: ${what}`} className="inline-flex shrink-0 items-center rounded p-0.5 text-accent-soft-foreground focus-visible:outline-2 focus-visible:outline-ring" data-testid={testId ?? "tracked-mark"}>
        <ChartNoAxesColumn className="size-3.5" aria-hidden />
      </span>
    </SimpleTooltip>
  );
}

/** What each tracked part of the form feeds, for its mark's tip. */
export const TRACKED = {
  who: "requests are counted by who asked and their department on the Dashboard.",
  timing: "due dates and urgency feed the on-time, overdue and urgency figures.",
  service: "decides the team and board the work is counted under.",
  assetsList: "each deliverable counts as an asset, by type, on the Dashboard.",
  assetTypes: "counted by asset type on the Dashboard.",
} as const;

export function Handle({ label, onClick, disabled, destructive, testId, children }: { label: string; onClick: () => void; disabled?: boolean; destructive?: boolean; testId?: string; children: React.ReactNode }) {
  return (
    <Button type="button" variant="ghost" size="icon-xs" aria-label={label} title={label} onClick={onClick} disabled={disabled} className={cn("text-muted-foreground", destructive && "hover:text-destructive")} data-testid={testId}>
      {children}
    </Button>
  );
}

/** A few options, one of them chosen: the pill group used wherever a select would be too much. */
export function Segmented<T extends string>({ options, value, onChange, label, testId }: { options: ReadonlyArray<{ value: T; label: string }>; value: T; onChange: (value: T) => void; label: string; testId?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex items-center rounded-full border border-border/70 p-0.5" data-testid={testId}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn("h-6 rounded-full px-2.5 text-2xs font-medium transition-colors", value === option.value ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}
          data-testid={testId ? `${testId}-${option.value}` : undefined}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
