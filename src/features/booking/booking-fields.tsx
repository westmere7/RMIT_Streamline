"use client";

import { Check, ChevronDown, CircleCheck, LoaderCircle, Plus, X } from "lucide-react";
import dynamic from "next/dynamic";
import * as React from "react";
import { InlineRichText } from "@/components/shared/inline-rich-text";
import { DynamicIcon } from "@/components/shared/dynamic-icon";
import { ColorDot } from "@/components/shared/label-pill";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PrioritySignal } from "@/components/shared/priority-signal";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { AssetComposerRow } from "@/features/assets/asset-composer";
import type { BookingAnswer, BookingFieldWidth, BookingForm as BookingFormData, BookingQuestionBlock, BookingRequest, BookingSpaceBlock, BookingSpaceSize, BookingStandardField, BookingTextBlock, ColorToken, TagOption } from "@/domain";
import { MAX_OWN_CHOICES, MAX_OWN_CHOICE_LENGTH, allowsOwnChoices, emptyAnswerFor, isRichTextQuestion, priorityStrength, textBlockBody, usableAnswer } from "@/domain";
import { RichText } from "@/components/shared/rich-text";
import { todayISO } from "@/lib/dates/dates";
import { colorClasses } from "@/lib/colors";
import { cn } from "@/lib/utils";
import { plainLabel } from "@/lib/rich-text";

/**
 * The controls of the booking wizard, one per kind of question, shared by the
 * wizard itself and by the editor that shapes it — which shows each block as a
 * disabled preview, so an administrator words a question while looking at the
 * control it labels.
 */

export const NO_PRIORITY = "__normal__";

/** The dropdown item that means "nothing chosen" on a single choice nobody has to answer. */
const NO_CHOICE = "__none__";


/**
 * What each width spans on step one's six-column row.
 *
 * Written out rather than computed, because Tailwind reads the class names out
 * of the source: a span built from a variable would never reach the stylesheet.
 */
export const SPAN: Record<BookingFieldWidth, string> = { full: "sm:col-span-6", half: "sm:col-span-3", third: "sm:col-span-2" };

/** What the wizard is holding: the request being built, and the deliverable rows. */
export type BookingDraft = BookingRequest;

/**
 * A deliverable on a booking: what it is, what kind, how many and the spec. No
 * links, no people, no dates — a stakeholder has none of those to give, and the
 * team adds them on the item once the request is in.
 */
export type AssetRow = Pick<AssetComposerRow, "id" | "name" | "assetType" | "quantity" | "notes">;

let assetKey = 0;

/** A new row for the composer to open: quantity one, everything else to be filled in. */
export function newAssetRow(name: string): AssetRow {
  return { id: `asset-${++assetKey}`, name, assetType: null, quantity: 1, notes: null };
}

// ---- the shell every question wears -------------------------------------------

export interface FieldShellProps {
  id?: string;
  label: string;
  required?: boolean;
  /** The explaining line, under the label. */
  description?: string | null;
  error?: string;
  /** A subtle rounded badge before the label: which question of the brief this is ("4", "4a"). */
  number?: string | null;
  /** The editor words the label in a box of its own, so the control goes without one. */
  hideLabel?: boolean;
  children: React.ReactNode;
}

/**
 * Label, control, and whatever has to be said about them.
 *
 * The description goes under the label, always: one place to look for the
 * explanation, on every question. An error always wins the line under the
 * control — a hint nobody can act on is not what somebody stuck needs to read.
 */
export function Field({ id, label, required, description, error, number, hideLabel, children }: FieldShellProps) {
  const hint = description?.trim() ? description.trim() : null;
  const text = (
    <>
      {number && <NumberBadge n={number} />}
      <span className="min-w-0">
        {typeof label === "string" ? <InlineRichText text={label} /> : label}
        {required && (
          <span aria-hidden className="ml-0.5 text-primary">
            *
          </span>
        )}
      </span>
    </>
  );
  return (
    <div className="grid gap-1.5">
      {!hideLabel &&
        (id ? (
          <Label htmlFor={id} className="flex items-center gap-1.5">
            {text}
          </Label>
        ) : (
          <span className="flex items-center gap-1.5 text-[13px] font-medium">{text}</span>
        ))}
      {hint && (
        <p className="-mt-0.5 text-2xs text-muted-foreground">
          <InlineRichText text={hint} />
        </p>
      )}
      {children}
      {error && (
        <p className="text-2xs text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Which question of the brief this is: quiet, round, and never in the way of the words. */
export function NumberBadge({ n }: { n: number | string }) {
  return (
    <span aria-hidden className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-accent-soft px-1 text-[10px] leading-none font-semibold text-accent-soft-foreground ring-1 ring-accent-soft-foreground/20 tabular">
      {n}
    </span>
  );
}

// ---- step one: the fixed questions --------------------------------------------

/**
 * What the workspace makes of the email typed: still asking, or a person it
 * knows by this name. Nothing to say about an email it has not seen.
 */
export type EmailCheck = { state: "checking" } | { state: "known"; name: string; onUseName: (() => void) | null };

export interface StandardFieldProps {
  field: BookingStandardField;
  form: BookingFormData;
  draft: BookingDraft;
  onChange: (patch: Partial<BookingDraft>) => void;
  error?: string;
  /** The editor's preview: disabled, with ids kept apart from the live form's and no test ids. */
  preview?: boolean;
  /** The form's number for the part this question opens, beside its label. */
  number?: string | null;
  /**
   * Filled in by the app and not to be typed over.
   *
   * Read-only rather than disabled: the words are still worth selecting and
   * copying, and the field stays in the tab order so nobody lands on a gap.
   */
  readOnly?: boolean;
  /** The email box's own answer, as it is typed. */
  emailCheck?: EmailCheck | null;
  hideLabel?: boolean;
  /** Drawn as tall as the identity card it sits beside. Only the department takes this. */
  tall?: boolean;
}

/** One of the fixed questions, worded by the template, with the control it calls for. */
export function StandardField({ field, form, draft, onChange, error, preview, readOnly, hideLabel, tall, emailCheck, number }: StandardFieldProps) {
  const id = (base: string) => (preview ? `preview-${base}` : base);
  const tid = (base: string) => (preview ? undefined : base);
  const shell = { label: field.label, required: field.required, description: field.description, error, hideLabel, number: number ?? undefined };
  // The three about the requester share one row, so they share one height.
  const locked = readOnly ? { readOnly: true as const, className: "h-11 text-muted-foreground" } : { className: "h-11" };
  switch (field.key) {
    case "requesterName":
      return (
        <Field id={id("booking-name")} {...shell}>
          <Input id={id("booking-name")} autoComplete="name" value={draft.requesterName} onChange={(e) => onChange({ requesterName: e.target.value })} aria-invalid={!!error} disabled={preview} {...locked} data-testid={tid("booking-name")} />
        </Field>
      );
    case "requesterEmail":
      return (
        <Field id={id("booking-email")} {...shell}>
          <div className="relative">
            <Input
              id={id("booking-email")}
              type="email"
              autoComplete="email"
              value={draft.requesterEmail}
              onChange={(e) => onChange({ requesterEmail: e.target.value })}
              aria-invalid={!!error}
              aria-busy={emailCheck?.state === "checking" || undefined}
              disabled={preview}
              {...locked}
              className={cn(locked.className, emailCheck && "pr-8")}
              data-testid={tid("booking-email")}
            />
            {emailCheck?.state === "checking" && <LoaderCircle aria-label="Checking email" className="absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 animate-spin text-muted-foreground" data-testid="booking-email-checking" />}
            {emailCheck?.state === "known" && <CircleCheck aria-hidden className="absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-emerald-600 dark:text-emerald-400" />}
          </div>
          {emailCheck?.state === "known" && (
            <p className="text-2xs text-muted-foreground" role="status" data-testid="booking-email-known">
              {emailCheck.onUseName ? (
                <>
                  Used before as {emailCheck.name}.{" "}
                  <button type="button" onClick={emailCheck.onUseName} className="font-medium text-foreground underline-offset-2 hover:underline">
                    Use this name
                  </button>
                </>
              ) : (
                "Used before. Name filled in."
              )}
            </p>
          )}
        </Field>
      );
    case "department": {
      // Picked from the workspace's departments, and only from them, on every
      // link: a department not on the list is one the dashboard cannot count,
      // and the server refuses it. Never locked: the one on an account is a
      // default, not a fact, and one the list does not know is shown as nothing
      // chosen. With no departments set up there is nothing to pick, and so no
      // booking, until the team adds them.
      if (form.departments.length === 0) {
        return (
          <Field id={id("booking-department")} {...shell}>
            <Select value="" disabled>
              <SelectTrigger id={id("booking-department")} aria-label={plainLabel(field.label)} aria-invalid className="h-11 border-dashed text-[13px]" data-testid={tid("booking-department")}>
                <SelectValue placeholder="No departments set up yet" />
              </SelectTrigger>
            </Select>
          </Field>
        );
      }
      const listed = form.departments.find((d) => d.name === (draft.department ?? "").trim()) ?? null;
      const tint = listed ? colorClasses(listed.color) : null;
      return (
        <Field id={id("booking-department")} {...shell}>
          {/* Louder than the boxes around it, and in the department's own colour
              once one is chosen: this is the answer that decides who the request
              is filed under, and it should not look like one more field. */}
          <Select value={listed?.name ?? ""} onValueChange={(v) => onChange({ department: v })} disabled={preview}>
            <SelectTrigger
              id={id("booking-department")}
              aria-label={plainLabel(field.label)}
              aria-invalid={!!error}
              className={cn("text-[13px] font-semibold", tall ? "h-[58px] rounded-xl px-4" : "h-11", tint ? cn(tint.soft, "border-transparent hover:border-transparent") : "border-dashed")}
              data-testid={tid("booking-department")}
              data-department={listed?.name}
            >
              <SelectValue placeholder="Pick your department">
                {listed && (
                  <span className="flex items-center gap-2">
                    <ColorDot color={listed.color} className="size-3" />
                    {listed.name}
                  </span>
                )}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {form.departments.map((option) => (
                <SelectItem key={option.name} value={option.name} data-testid={tid(`booking-department-${slug(option.name)}`)}>
                  <span className="flex items-center gap-2">
                    <ColorDot color={option.color} />
                    {option.name}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      );
    }
    case "title":
      return (
        <Field id={id("booking-title")} {...shell}>
          <Input id={id("booking-title")} value={draft.title} onChange={(e) => onChange({ title: e.target.value })} aria-invalid={!!error} disabled={preview} className="h-11" data-testid={tid("booking-title")} />
        </Field>
      );
    case "dueDate": {
      // The team is closed then: said, not refused. The requester may still mean it.
      const due = draft.dueDate;
      const closed = due ? form.closures?.find((c) => c.startsOn <= due && due <= c.endsOn && !c.halfDay) : undefined;
      const weekend = due ? [0, 6].includes(new Date(`${due}T00:00:00Z`).getUTCDay()) : false;
      return (
        <Field id={id("booking-due")} {...shell}>
          <Input id={id("booking-due")} type="date" min={todayISO()} value={draft.dueDate ?? ""} onChange={(e) => onChange({ dueDate: e.target.value || null })} aria-invalid={!!error} disabled={preview} className="h-11" data-testid={tid("booking-due")} />
          {(closed || weekend) && (
            <p className="mt-1.5 text-[12.5px] text-amber-700 dark:text-amber-300" data-testid={tid("booking-due-closed")}>
              {closed ? `The team is closed then: ${closed.name}.` : "That is a weekend."}
            </p>
          )}
        </Field>
      );
    }
    case "priority":
      return (
        <Field id={id("booking-priority")} {...shell}>
          {/* The same signal bars a priority wears everywhere else in the app:
              rising bars say "critical" before the eye reaches the word, so a
              stakeholder choosing one here sees what the team will see. */}
          <Select value={draft.priority ?? NO_PRIORITY} onValueChange={(v) => onChange({ priority: v === NO_PRIORITY ? null : v })} disabled={preview}>
            <SelectTrigger id={id("booking-priority")} aria-label={plainLabel(field.label)} className="h-11" data-testid={tid("booking-priority")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_PRIORITY}>Not sure — normal turnaround</SelectItem>
              {form.priorities.map((option) => (
                <SelectItem key={option.name} value={option.name} data-testid={tid(`booking-priority-${slug(option.name)}`)}>
                  <span className="flex items-center gap-2">
                    <PrioritySignal level={priorityStrength(option.name.toLowerCase())} className={cn("size-4", colorClasses(option.color).text)} />
                    {option.name}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      );
  }
}

// ---- step two: the blocks of a brief -------------------------------------------

export interface BlockFieldProps {
  block: BookingQuestionBlock;
  /** Which question of this brief it is, for the badge: "4", or "4a" for one a choice opened. */
  number: string | null;
  value: BookingAnswer | undefined;
  onChange: (answer: BookingAnswer) => void;
  error?: string;
  preview?: boolean;
  hideLabel?: boolean;
  /** Prefix for element ids and test ids, e.g. "booking-answer" → "booking-answer-<id>". */
  idPrefix?: string;
}

/**
 * The formatting editor, fetched only when a question asks for it: most forms
 * have none, and the public form should not carry an editor nobody uses.
 */
const RichTextEditor = dynamic(() => import("@/components/shared/rich-text-editor").then((m) => m.RichTextEditor), {
  ssr: false,
  loading: () => <div className="h-24 animate-pulse rounded-lg border border-border/60 bg-surface/40" />,
});

/** Nobody to mention on a booking form: the workspace's people are not the requester's to see. */
const NO_PEOPLE: readonly never[] = [];

/** One question of a service's brief, rendered by kind. */
export function BlockField({ block, number, value, onChange, error, preview, hideLabel, idPrefix = "booking-answer" }: BlockFieldProps) {
  // An answer left from before the question changed kind shows as none.
  const answer = usableAnswer(block, value) ?? emptyAnswerFor(block.kind);
  const id = `${preview ? "preview-" : ""}${idPrefix}-${block.id}`;
  const testId = preview ? undefined : `${idPrefix}-${block.id}`;
  const shell = { label: block.label, required: block.required, description: block.description, error, number, hideLabel };
  const text = answer.kind === "text" ? answer.text : "";
  const values = answer.kind === "choice" ? answer.values : [];
  if (isRichTextQuestion(block)) {
    return (
      <Field id={id} {...shell}>
        <div className={cn("rounded-lg", error && "ring-1 ring-destructive/60")} data-testid={testId}>
          <RichTextEditor
            value={text}
            onChange={(next) => onChange({ kind: "text", text: next })}
            people={NO_PEOPLE}
            rows={block.kind === "long" ? 5 : 2}
            ariaLabel={plainLabel(block.label)}
            testId={testId ? `${testId}-rich` : undefined}
          />
        </div>
      </Field>
    );
  }
  switch (block.kind) {
    case "short":
      return (
        <Field id={id} {...shell}>
          <Input id={id} value={text} onChange={(e) => onChange({ kind: "text", text: e.target.value })} aria-invalid={!!error} disabled={preview} className="h-11" data-testid={testId} />
        </Field>
      );
    case "long":
      return (
        <Field id={id} {...shell}>
          <Textarea id={id} rows={4} value={text} onChange={(e) => onChange({ kind: "text", text: e.target.value })} aria-invalid={!!error} className="resize-y" disabled={preview} data-testid={testId} />
        </Field>
      );
    case "multi": {
      const offered = new Set(block.options.map((o) => o.name));
      const own = values.filter((v) => !offered.has(v));
      return (
        <Field {...shell}>
          <ChipGroup ariaLabel={plainLabel(block.label)}>
            {block.options.map((option) => (
              <Chip
                key={option.name}
                color={option.color}
                active={values.includes(option.name)}
                disabled={preview}
                onClick={() => onChange({ kind: "choice", values: toggle(values, option.name) })}
                testId={testId ? `${testId}-${slug(option.name)}` : undefined}
              >
                {option.name}
              </Chip>
            ))}
            {/* Their own: chosen by being added, and gone when clicked again. */}
            {own.map((value) => (
              <Chip key={`own-${value}`} active disabled={preview} onClick={() => onChange({ kind: "choice", values: values.filter((v) => v !== value) })} testId={testId ? `${testId}-own-${slug(value)}` : undefined}>
                {value}
                <X className="size-3.5 opacity-70" aria-hidden />
              </Chip>
            ))}
            {allowsOwnChoices(block) && own.length < MAX_OWN_CHOICES && (
              <OwnChoiceAdder
                disabled={preview}
                onAdd={(value) => {
                  const taken = values.some((v) => v.toLowerCase() === value.toLowerCase());
                  if (!taken) onChange({ kind: "choice", values: [...values, value] });
                }}
                testId={testId ? `${testId}-own` : undefined}
              />
            )}
          </ChipGroup>
        </Field>
      );
    }
    case "single":
      if (block.display === "dropdown") {
        // A dropdown for choices that are sentences: chips that long wrap into
        // a paragraph. Optional questions get a way back to "no answer".
        // Nothing chosen shows the placeholder, whether or not the question must be answered.
        const chosen = values[0] && block.options.some((o) => o.name === values[0]) ? values[0] : "";
        return (
          <Field id={id} {...shell}>
            <Select value={chosen} onValueChange={(v) => onChange({ kind: "choice", values: v === NO_CHOICE ? [] : [v] })} disabled={preview}>
              <SelectTrigger id={id} aria-label={plainLabel(block.label)} aria-invalid={!!error} className="h-11" data-testid={testId}>
                <SelectValue placeholder="Pick one" />
              </SelectTrigger>
              <SelectContent>
                {!block.required && <SelectItem value={NO_CHOICE}>No answer</SelectItem>}
                {block.options.map((option) => (
                  <SelectItem key={option.name} value={option.name} data-testid={testId ? `${testId}-${slug(option.name)}` : undefined}>
                    <span className="flex items-center gap-2">
                      <ColorDot color={option.color} />
                      {option.name}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        );
      }
      return (
        <Field {...shell}>
          <ChipGroup ariaLabel={plainLabel(block.label)}>
            {block.options.map((option) => (
              <Chip
                key={option.name}
                color={option.color}
                active={values[0] === option.name}
                disabled={preview}
                // Choosing the one already chosen clears it, which is the only
                // way back to "no answer" on a question that never had to be answered.
                onClick={() => onChange({ kind: "choice", values: values[0] === option.name ? [] : [option.name] })}
                testId={testId ? `${testId}-${slug(option.name)}` : undefined}
              >
                {option.name}
              </Chip>
            ))}
          </ChipGroup>
        </Field>
      );
    case "ack": {
      // The statement is the label, beside its box: ticking it is saying it.
      const agreed = answer.kind === "ack" && answer.agreed;
      const hint = block.description?.trim() || null;
      return (
        <div className="grid gap-1.5">
          <label
            htmlFor={id}
            className={cn(
              "flex cursor-pointer items-start gap-2.5 rounded-xl border bg-surface/40 px-3.5 py-3 text-[13px] transition-colors",
              agreed ? "border-ring/50 bg-accent-soft/40" : error ? "border-destructive/60" : "border-border/70",
              preview && "cursor-default",
            )}
          >
            <Checkbox
              id={id}
              checked={agreed}
              disabled={preview}
              onCheckedChange={(on) => onChange({ kind: "ack", agreed: on === true })}
              aria-invalid={!!error}
              className="mt-0.5"
              data-testid={testId}
            />
            <span className="grid min-w-0 gap-0.5">
              <span className="flex items-start gap-1.5 font-medium">
                {number && <NumberBadge n={number} />}
                <span className="min-w-0">
                  {plainLabel(block.label)}
                  <span aria-hidden className="ml-0.5 text-primary">
                    *
                  </span>
                </span>
              </span>
              {hint && (
                <span className="text-2xs text-muted-foreground">
                  <InlineRichText text={hint} />
                </span>
              )}
            </span>
          </label>
          {error && (
            <p className="text-2xs text-destructive" role="alert">
              {error}
            </p>
          )}
        </div>
      );
    }
    case "date": {
      // A day, or a day and a time; for a range, the same twice. Native inputs, as "Needed by" is.
      const value = answer.kind === "date" ? answer : { start: "", end: "" };
      const kind = block.time ? "datetime-local" : "date";
      const box = (which: "start" | "end", label: string | null) => {
        const v = value[which];
        return (
          <div className="grid gap-1">
            {label && <span className="text-2xs font-medium text-muted-foreground">{label}</span>}
            <Input
              id={which === "start" ? id : `${id}-end`}
              type={kind}
              aria-label={label ? `${label}: ${plainLabel(block.label)}` : undefined}
              // A date input holds "2026-12-12", a date-and-time one "2026-12-12T14:30"; an answer of the other shape starts again.
              value={block.time ? (v.includes("T") ? v : "") : v.slice(0, 10)}
              min={which === "end" && value.start ? (block.time ? value.start : value.start.slice(0, 10)) : undefined}
              onChange={(e) => onChange({ kind: "date", start: which === "start" ? e.target.value : value.start, end: which === "end" ? e.target.value : block.range ? value.end : "" })}
              aria-invalid={!!error}
              disabled={preview}
              className="h-11"
              data-testid={testId ? (which === "start" ? testId : `${testId}-end`) : undefined}
            />
          </div>
        );
      };
      return (
        <Field id={id} {...shell}>
          {block.range ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {box("start", "From")}
              {box("end", "To")}
            </div>
          ) : (
            <div className="sm:max-w-64">{box("start", null)}</div>
          )}
        </Field>
      );
    }
    case "link": {
      const link = answer.kind === "link" ? answer : { url: "", label: "" };
      return (
        <Field id={id} {...shell}>
          {/* Two boxes, because a bare URL in a brief tells nobody what they are
              about to open. The words are optional; the address is the answer. */}
          <div className="grid gap-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]">
            <Input
              id={id}
              type="url"
              inputMode="url"
              placeholder="https://"
              value={link.url}
              onChange={(e) => onChange({ kind: "link", url: e.target.value, label: link.label })}
              aria-invalid={!!error}
              disabled={preview}
              className="h-11"
              data-testid={testId}
            />
            <Input
              aria-label={`What to call the link for “${plainLabel(block.label)}”`}
              placeholder="What to call it (optional)"
              value={link.label}
              onChange={(e) => onChange({ kind: "link", url: link.url, label: e.target.value })}
              disabled={preview}
              className="h-11"
              data-testid={testId ? `${testId}-label` : undefined}
            />
          </div>
        </Field>
      );
    }
  }
}

/** A heading or a note the team wrote into the middle of a brief. */
export function TextBlockView({ block }: { block: BookingTextBlock }) {
  const text = textBlockBody(block);
  if (!text) return null;
  // As rich as it was written: headings, paragraphs, lists, links.
  return (
    <div className="text-[13px]">
      <RichText body={text} />
    </div>
  );
}

/** The rule between two groups of questions. */
export function SeparatorBlockView() {
  return <hr className="my-1 border-border/70" />;
}

/** Room between blocks, as tall as the team chose; the form's own gaps come on top. */
export const SPACE_HEIGHT: Record<BookingSpaceSize, string> = { small: "h-2", medium: "h-6", large: "h-12" };

export function SpaceBlockView({ block }: { block: BookingSpaceBlock }) {
  return <div aria-hidden className={SPACE_HEIGHT[block.size] ?? SPACE_HEIGHT.medium} data-testid={`booking-space-${block.id}`} />;
}

/**
 * One service on the chooser of step one.
 *
 * The shell is shared with the form editor, which renders the same card with
 * its name and its line turned into boxes. Keeping one component is what makes
 * the editor a picture of the form rather than an approximation of it: a change
 * to the card shows up in both, and neither can drift.
 */
export function ServiceCardShell({
  color,
  icon,
  selected,
  onSelect,
  name,
  description,
  chrome,
  testId,
  className,
  hideCheck,
}: {
  color: ColorToken;
  icon: string;
  /** No tick on the picked card: the editor's cards, where the fill says it and the corner holds handles. */
  hideCheck?: boolean;
  selected?: boolean;
  onSelect?: () => void;
  /** The service's name: text in the form, an editable box in the editor. */
  name: React.ReactNode;
  description?: React.ReactNode;
  /** Handles the form has no room for; the editor passes its strip here. */
  chrome?: React.ReactNode;
  testId?: string;
  className?: string;
}) {
  const colors = colorClasses(color);
  const interactive = !!onSelect;
  return (
    <div
      role={interactive ? "radio" : undefined}
      aria-checked={interactive ? !!selected : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (!interactive) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect?.();
        }
      }}
      data-testid={testId}
      className={cn(
        "group/service relative flex min-w-0 flex-col gap-1 rounded-xl border p-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring",
        interactive && "cursor-pointer",
        // Picked: filled, like every other "on" state, rather than outlined.
        selected ? "state-on border-transparent" : "border-border bg-card",
        interactive && !selected && " hover:bg-accent/40",
        className,
      )}
    >
      {chrome}
      <span className="flex items-center gap-2">
        <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-lg", colors.soft)}>
          <DynamicIcon name={icon} className={cn("size-4", colors.text)} />
        </span>
        <span className="min-w-0 flex-1 text-[13px] font-semibold tracking-tight">{name}</span>
        {selected && !hideCheck && <CircleCheck className="size-4 shrink-0" aria-hidden />}
      </span>
      {description}
    </div>
  );
}

// ---- the asset list ------------------------------------------------------------------

/** One filled-in row, so the editor's preview shows what the step will look like. */
const PREVIEW_ROWS: AssetRow[] = [{ ...newAssetRow("A1 poster"), assetType: "Print", quantity: 6, notes: "594×841 mm, CMYK, print ready" }];

/** The select item that means "no type picked"; a Radix item cannot carry an empty value. */
const NO_ASSET_TYPE = "__none__";

/**
 * What exactly is being asked for: one row per deliverable, on one line — the
 * name, what kind of thing it is, how many, and the spec it has to meet. Each
 * becomes a line on the item's Assets tab, so the team can track them one by one.
 *
 * Its own step, because a list can be long and nobody has to fill it in: a
 * spreadsheet or the asset tracker does as well. The rows are plain inputs
 * rather than the item panel's composer: a stakeholder has four things to say
 * about a deliverable and nothing to open, tick off or hand to anybody, so a
 * row that folds out to be edited was a row that took two clicks to fill in.
 */
export function AssetList({ rows, onChange, options, preview }: { rows: AssetRow[]; onChange: (rows: AssetRow[]) => void; options: TagOption[]; preview?: boolean }) {
  const shown = preview ? PREVIEW_ROWS : rows;
  const [newName, setNewName] = React.useState("");
  const tid = (base: string) => (preview ? undefined : base);
  const patch = (id: string, p: Partial<AssetRow>) => onChange(rows.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const add = () => {
    const name = newName.trim();
    if (!name) return;
    onChange([...rows, newAssetRow(name)]);
    setNewName("");
  };

  return (
    <div className="grid gap-2" data-testid={tid("booking-assets")}>
      {shown.length > 0 && (
        <ul className="grid gap-1.5" data-testid={tid("asset-lines")}>
          {shown.map((row, index) => (
            <li key={row.id} className="grid gap-1.5 rounded-xl border border-border/60 bg-card p-2 sm:grid-cols-[1.25rem_minmax(0,1.5fr)_minmax(0,9rem)_4.5rem_minmax(0,1.5fr)_auto] sm:items-center" data-testid={tid("asset-line")} data-asset-name={row.name}>
              <span aria-hidden className="hidden text-center text-2xs font-medium tabular text-muted-foreground/60 sm:block">
                {index + 1}
              </span>
              <Input value={row.name} onChange={(e) => patch(row.id, { name: e.target.value })} aria-label="Deliverable" placeholder="What is it?" className="h-8 text-[13px]" disabled={preview} data-testid={tid("asset-name")} />
              <Select value={row.assetType ?? NO_ASSET_TYPE} onValueChange={(v) => patch(row.id, { assetType: v === NO_ASSET_TYPE ? null : v })} disabled={preview}>
                <SelectTrigger className="h-8 text-[13px]" aria-label={`Type of ${row.name || "this deliverable"}`} data-testid={tid("asset-type")}>
                  <SelectValue placeholder="Type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_ASSET_TYPE}>No type</SelectItem>
                  {options.map((option) => (
                    <SelectItem key={option.name} value={option.name}>
                      <span className="flex items-center gap-2">
                        <ColorDot color={option.color} />
                        {option.name}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={9999}
                value={row.quantity ?? ""}
                onChange={(e) => {
                  const n = Number.parseInt(e.target.value, 10);
                  patch(row.id, { quantity: Number.isFinite(n) && n > 0 ? Math.min(n, 9999) : null });
                }}
                aria-label={`How many of ${row.name || "this deliverable"}`}
                placeholder="Qty"
                className="h-8 text-[13px] tabular"
                disabled={preview}
                data-testid={tid("asset-quantity")}
              />
              <Input value={row.notes ?? ""} onChange={(e) => patch(row.id, { notes: e.target.value || null })} aria-label={`Spec for ${row.name || "this deliverable"}`} placeholder="Size, format, finish…" className="h-8 text-[13px]" disabled={preview} data-testid={tid("asset-notes")} />
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${row.name || "this deliverable"}`} onClick={() => onChange(rows.filter((r) => r.id !== row.id))} disabled={preview} className="justify-self-end text-muted-foreground hover:text-destructive" data-testid={tid("asset-remove")}>
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {/* The way in: name it and it is a row; the rest is filled in on the row. */}
      <div className="flex gap-1.5">
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          placeholder={shown.length === 0 ? "Add a deliverable, e.g. A1 poster" : "Add another"}
          aria-label="Add a deliverable"
          className="h-9 flex-1 text-[13px]"
          disabled={preview}
          data-testid={tid("asset-add-input")}
        />
        <Button type="button" variant="outline" size="sm" className="h-9 shrink-0" onClick={add} disabled={preview || !newName.trim()} data-testid={tid("asset-add-submit")}>
          <Plus /> Add
        </Button>
      </div>
    </div>
  );
}

// ---- small building blocks -----------------------------------------------------

export function Section({ title, hint, children, className }: { title: string; hint?: React.ReactNode; children?: React.ReactNode; className?: string }) {
  return (
    <fieldset className={cn("space-y-4", className)}>
      <legend className={cn("w-full", children ? "mb-3" : "mb-0")}>
        <span className="block text-[15px] font-semibold tracking-tight">{title}</span>
        {hint && <span className="block text-[13px] text-muted-foreground">{hint}</span>}
      </legend>
      {children}
    </fieldset>
  );
}

export function ChipGroup({ ariaLabel, children }: { ariaLabel: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={ariaLabel} className="flex flex-wrap gap-1.5">
      {children}
    </div>
  );
}

/**
 * "Add your own" on a multiple choice that allows it: a chip that becomes a
 * box. Enter adds what was typed as a chosen chip and keeps the box open for
 * another; Escape or leaving it empty closes it.
 */
function OwnChoiceAdder({ onAdd, disabled, testId }: { onAdd: (value: string) => void; disabled?: boolean; testId?: string }) {
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState("");
  const commit = () => {
    const value = text.trim();
    if (value) onAdd(value);
    setText("");
  };
  if (!open) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed border-border px-3 text-[13px] text-muted-foreground transition-colors enabled:hover:text-foreground disabled:opacity-70 max-md:h-11 max-md:text-[15px]"
        data-testid={testId}
      >
        <Plus className="size-3.5" aria-hidden /> Add your own
      </button>
    );
  }
  return (
    <Input
      autoFocus
      value={text}
      maxLength={MAX_OWN_CHOICE_LENGTH}
      placeholder="Type and press Enter"
      aria-label="Your own choice"
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        } else if (e.key === "Escape") {
          setText("");
          setOpen(false);
        }
      }}
      onBlur={() => {
        commit();
        setOpen(false);
      }}
      className="h-8 w-48 rounded-full px-3 text-[13px] max-md:h-11 max-md:text-[15px]"
      data-testid={testId ? `${testId}-input` : undefined}
    />
  );
}

export function Chip({
  active,
  onClick,
  color,
  testId,
  disabled,
  locked = false,
  children,
}: {
  active: boolean;
  onClick: () => void;
  color?: Parameters<typeof ColorDot>[0]["color"];
  testId?: string;
  disabled?: boolean;
  /** The only choice there is: shown picked, at full strength, and not to be cleared. */
  locked?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-disabled={locked || undefined}
      onClick={locked ? undefined : onClick}
      disabled={disabled}
      data-testid={testId}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default disabled:opacity-70 max-md:h-11 max-md:text-[15px]",
        // Picked: the same fill as a picked service card.
        active ? "state-on border-transparent" : "border-border bg-card text-foreground enabled:hover:bg-accent",
        locked && "cursor-default",
      )}
    >
      {color && <ColorDot color={color} />}
      {children}
    </button>
  );
}

/**
 * Asset types: a search box over twenty-odd options, answered in chips.
 *
 * Twenty chips in a wall is a wall — the eye has to read every one to find
 * "Flyer", and on a phone it was five rows deep before anything else on the
 * form could be seen. A picker asks for one line of the form, searches by
 * typing, and what has been chosen stays visible inside it as chips that can
 * be taken off one at a time.
 */
export function AssetTypePicker({
  options,
  value,
  fixed = [],
  onChange,
  disabled,
}: {
  options: TagOption[];
  value: string[];
  /** Types that came from the deliverables themselves: shown, but not for taking off here. */
  fixed?: readonly string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const tid = (base: string) => (disabled ? undefined : base);
  const chosen = value.map((name) => options.find((o) => o.name === name) ?? { name, color: "gray" as const });
  const isFixed = (name: string) => fixed.includes(name);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild disabled={disabled}>
        {/* The chips sit in the control, not under it: what has been chosen is
            the value of this field, and a box that said "3 types chosen" with
            the answer somewhere below it is a box you have to read twice. */}
        <div
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-haspopup="listbox"
          aria-expanded={open}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              setOpen(true);
            }
          }}
          className={cn(
            "flex min-h-11 w-full flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card px-2 py-1.5 text-left text-[13px] transition-colors",
            disabled ? "cursor-default opacity-70" : "cursor-pointer",
            "focus-visible:outline-2 focus-visible:outline-ring max-md:min-h-11 max-md:text-[15px]",
          )}
          data-testid={tid("booking-asset-picker")}
        >
          {chosen.map((option) => (
            <span
              key={option.name}
              className={cn("inline-flex h-7 max-w-full items-center gap-1 rounded-full border border-border/60 pl-2.5 text-xs", isFixed(option.name) ? "pr-2.5" : "pr-1", colorClasses(option.color).soft)}
              onClick={(event) => event.stopPropagation()}
              data-testid={tid(isFixed(option.name) ? "booking-asset-type-fixed" : "booking-asset-type-chosen")}
            >
              <span className="truncate">{option.name}</span>
              {!disabled && !isFixed(option.name) && (
                <button
                  type="button"
                  aria-label={`Remove ${option.name}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onChange(value.filter((name) => name !== option.name));
                  }}
                  className="rounded-full p-0.5 transition-colors hover:bg-background/60"
                >
                  <X className="size-3" />
                </button>
              )}
            </span>
          ))}
          <span className="flex min-w-0 flex-1 items-center gap-1.5 px-1 text-muted-foreground">
            <Plus className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{value.length === 0 ? "Choose what you need" : "Add another"}</span>
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </div>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(22rem,calc(100vw-2rem))] p-0">
        <Command>
          <CommandInput placeholder="Search asset types…" />
          <CommandList className="max-h-64">
            <CommandEmpty>Nothing matches. Describe it in the brief instead.</CommandEmpty>
            <CommandGroup>
              {options.map((option) => {
                const picked = value.includes(option.name);
                return (
                  <CommandItem key={option.name} value={option.name} disabled={isFixed(option.name)} onSelect={() => onChange(toggle(value, option.name))} data-testid={tid(`booking-asset-${slug(option.name)}`)}>
                    <ColorDot color={option.color} />
                    <span className="min-w-0 flex-1 truncate">{option.name}</span>
                    <Check className={cn("size-4 shrink-0", picked ? "opacity-100" : "opacity-0")} />
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function toggle(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}
