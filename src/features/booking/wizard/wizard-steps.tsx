"use client";

import { ArrowRight, Boxes, Info, Link2, SkipForward } from "lucide-react";
import * as React from "react";
import { InlineRichText } from "@/components/shared/inline-rich-text";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RichText } from "@/components/shared/rich-text";
import type { BookingBlock, BookingForm as BookingFormData, BookingFormTemplate, BookingRequest, BookingServiceType, BookingStandardKey } from "@/domain";
import { BASICS_SLOT_KEYS, basicsEntryId, basicsLayout, bookingDestination, bookingQuestionNumbers, isAnswerEmpty, isQuestionBlock, openFollowUps, serviceById, usableAnswer, visibleBlocks } from "@/domain";
import { SPAN } from "../booking-fields";
import { colorClasses } from "@/lib/colors";
import { formatShortDate } from "@/lib/dates/dates";
import { cn } from "@/lib/utils";
import { SERVICE_ERROR_KEY, SUBSERVICE_ERROR_KEY, composeBrief } from "@/services/booking";
import { AssetList, AssetTypePicker, BlockField, NumberBadge, Chip, ChipGroup, Field, SeparatorBlockView, ServiceCardShell, SpaceBlockView, StandardField, TextBlockView, slug, toggle, type AssetRow, type EmailCheck } from "../booking-fields";
import { plainLabel } from "@/lib/rich-text";

/**
 * The four steps of the booking wizard, each one a plain function of the
 * request being built. The wizard itself (booking-wizard.tsx) owns the state,
 * the validation and the bar at the top; these only render.
 */

export interface StepProps {
  form: BookingFormData;
  template: BookingFormTemplate;
  request: BookingRequest;
  /** A patch, or a function of the request as it stands. See `patch` in booking-wizard.tsx. */
  patch: (patch: Partial<BookingRequest> | ((prev: BookingRequest) => Partial<BookingRequest>)) => void;
  errors: Record<string, string>;
  /** Standard questions this caller does not ask, whatever the template says. */
  omit?: readonly BookingStandardKey[];
}

// ---- 1. who is asking, and what kind of work this is --------------------------

export function StepBasics({
  form,
  template,
  request,
  patch,
  errors,
  omit,
  identity,
  hiddenKeys,
  emailCheck,
}: StepProps & {
  identity?: React.ReactNode;
  /** What the workspace makes of the email typed, shown under the email box. */
  emailCheck?: EmailCheck | null;
  /** Questions the account has answered: the card above carries them, so they are not on the form. */
  hiddenKeys?: readonly BookingStandardKey[];
}) {
  const omitted = new Set<BookingStandardKey>([...(omit ?? []), ...(hiddenKeys ?? [])]);
  const fields = template.basics.fields.filter((field) => !omitted.has(field.key));
  // Signed in, the card answers the name and email, and the department sits
  // beside it on one line: three facts about one person, still in one row.
  // Signed out the three are boxes in the grid, as they always were.
  const accountRow = !!identity && !!hiddenKeys?.includes("requesterName") && hiddenKeys.includes("requesterEmail");
  const besideCard = accountRow ? (fields.find((f) => f.key === "department") ?? null) : null;
  // Who is asking stays at the top; everything under it goes in the form's own order.
  const placed = new Set<BookingStandardKey>([...BASICS_SLOT_KEYS["@title"], ...BASICS_SLOT_KEYS["@timing"]]);
  const gridFields = fields.filter((f) => f !== besideCard && !placed.has(f.key));
  const layout = basicsLayout(template.basics);
  // Numbered as the brief numbers them: Overview's questions first, Details carrying on after.
  const numbers = bookingQuestionNumbers(template, null);
  // One number to a part, on its first question: the three about the requester are one, Needed by with urgency is one.
  const fieldGrid = (keys: readonly BookingStandardKey[], number: string | null) => {
    const shown = fields.filter((f) => keys.includes(f.key));
    if (!shown.length) return null;
    return (
      <div className="grid gap-4 sm:grid-cols-6">
        {shown.map((field, i) => (
          <div key={field.id} className={cn("col-span-6 min-w-0", SPAN[field.width])}>
            <StandardField field={field} form={form} draft={request} onChange={patch} error={errors[field.id]} number={i === 0 ? number : null} />
          </div>
        ))}
      </div>
    );
  };
  const whoNumber = numbers.get("@who") ?? null;
  const service = serviceById(template, request.serviceTypeId);
  // A service with one work type: that one is the answer, picked and kept.
  const lone = service?.subServices.length === 1 ? (service.subServices[0]?.name ?? null) : null;
  const loneMissing = !!lone && !request.subServices.includes(lone);
  React.useEffect(() => {
    // A form that opens on such a service already (a restored draft) picks it too.
    if (loneMissing && lone) patch({ subServices: [lone] });
  }, [loneMissing, lone, patch]);
  return (
    <div className="space-y-7" data-testid="booking-step-basics">
      {/* The step's own heading, in the workspace's words. Shown only when
          there is one: emptying both boxes in the editor takes it off, the way
          it does on every other step. */}
      {(template.basics.title || template.basics.hint) && (
        <div>
          {template.basics.title && <h2 className="text-[15px] font-semibold tracking-tight">{template.basics.title}</h2>}
          {template.basics.hint && (
            <p className="text-[13px] text-muted-foreground">
              <InlineRichText text={template.basics.hint} />
            </p>
          )}
        </div>
      )}
      {besideCard ? (
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,16rem)] md:items-end" data-testid="booking-account-row">
          {identity}
          <StandardField field={besideCard} form={form} draft={request} onChange={patch} error={errors[besideCard.id]} tall number={whoNumber} />
        </div>
      ) : (
        identity
      )}

      {gridFields.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-6">
          {gridFields.map((field, i) => (
            <div key={field.id} className={cn("col-span-6 min-w-0", SPAN[field.width])}>
              <StandardField field={field} form={form} draft={request} onChange={patch} error={errors[field.id]} emailCheck={field.key === "requesterEmail" ? emailCheck : undefined} number={!besideCard && i === 0 ? whoNumber : null} />
            </div>
          ))}
        </div>
      )}

      {layout.map((entry) => {
        const id = basicsEntryId(entry);
        if (entry.kind === "block") return <BriefBlocks key={id} blocks={[entry.block]} numbers={numbers} request={request} patch={patch} errors={errors} />;
        if (entry.slot !== "@service") return <React.Fragment key={id}>{fieldGrid(BASICS_SLOT_KEYS[entry.slot], numbers.get(entry.slot) ?? null)}</React.Fragment>;
        return (
      // The one answer that decides the rest of the form, set a little apart from the questions around it.
      <div key={id} className="space-y-3 rounded-2xl border border-border p-4" data-testid="booking-service-block">
        <Field label={template.basics.serviceLabel} required description={template.basics.serviceHint} error={errors[SERVICE_ERROR_KEY]} number={numbers.get("@service")}>
          {/* Cards rather than a dropdown: this is the one answer that decides
              what the rest of the form asks, so it is worth the room. As many
              to a row as fit at a width that holds the name, then another row:
              the form is a fixed card, so the window's width says nothing. */}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(17rem,100%),1fr))] gap-2" role="radiogroup" aria-label={plainLabel(template.basics.serviceLabel)} data-testid="booking-services">
            {template.services.map((option) => (
              <ServiceCard
                key={option.id}
                service={option}
                selected={option.id === request.serviceTypeId}
                onSelect={() =>
                  patch((prev) => ({
                    serviceTypeId: option.id,
                    // Sub-services belong to the service that offered them; a
                    // switch keeps nothing the new one does not recognise.
                    subServices:
                      option.subServices.length === 1
                        ? option.subServices.map((s) => s.name)
                        : prev.subServices.filter((name) => option.subServices.some((s) => s.name === name)),
                  }))
                }
              />
            ))}
          </div>
        </Field>

        {service && service.subServices.length > 0 && (
          <Field label={service.subServiceLabel} required description={service.subServiceHint} error={errors[SUBSERVICE_ERROR_KEY]}>
            <ChipGroup ariaLabel={service.subServiceLabel}>
              {service.subServices.map((option) => (
                <Chip
                  key={option.name}
                  color={option.color}
                  active={option.name === lone || request.subServices.includes(option.name)}
                  locked={option.name === lone}
                  onClick={() => patch((prev) => ({ subServices: toggle(prev.subServices, option.name) }))}
                  testId={`booking-sub-${slug(option.name)}`}
                >
                  {option.name}
                </Chip>
              ))}
            </ChipGroup>
          </Field>
        )}

        {service && <RoutingNote service={service} form={form} workTypes={request.subServices} />}
      </div>
        );
      })}
    </div>
  );
}

function ServiceCard({ service, selected, onSelect }: { service: BookingServiceType; selected: boolean; onSelect: () => void }) {
  return (
    <ServiceCardShell
      color={service.color}
      icon={service.icon}
      selected={selected}
      onSelect={onSelect}
      name={<span className="block break-words">{service.name}</span>}
      description={
        service.description ? (
          <span className="text-2xs leading-relaxed text-muted-foreground">
            <InlineRichText text={service.description} links={false} />
          </span>
        ) : undefined
      }
      testId={`booking-service-${slug(service.name)}`}
    />
  );
}

/** Where this booking will go, said before it is sent rather than after; it follows the work types picked when the service routes by them. */
function RoutingNote({ service, form, workTypes }: { service: BookingServiceType; form: BookingFormData; workTypes: readonly string[] }) {
  const where = bookingDestination(service, workTypes, form);
  const text =
    where.kind === "board"
      ? `This goes straight to ${where.teamName ?? where.boardName}.`
      : where.teamName
        ? `This goes to our allocation queue, marked for ${where.teamName}.`
        : "This goes to our allocation queue, and a manager places it with the right team.";
  return (
    <p className="flex items-start gap-1.5 text-2xs text-muted-foreground" data-testid="booking-routing">
      <Info className="mt-px size-3 shrink-0" aria-hidden />
      {text}
    </p>
  );
}

// ---- 2. the brief the service opens -------------------------------------------

export function StepBrief({ template, request, patch, errors }: StepProps) {
  const service = serviceById(template, request.serviceTypeId);
  if (!service) {
    return (
      <p className="text-[13px] text-muted-foreground" data-testid="booking-step-brief">
        Go back a step and tell us what kind of work this is — the questions here depend on it.
      </p>
    );
  }
  const numbers = bookingQuestionNumbers(template, service);
  return (
    <div className="space-y-5" data-testid="booking-step-brief">
      {(service.briefTitle || service.briefHint) && (
        <div>
          {service.briefTitle && <h2 className="text-[15px] font-semibold tracking-tight">{service.briefTitle}</h2>}
          {service.briefHint && (
            <p className="text-[13px] text-muted-foreground">
              <InlineRichText text={service.briefHint} />
            </p>
          )}
        </div>
      )}
      {service.blocks.length === 0 && <p className="text-[13px] text-muted-foreground">Nothing else to ask — carry on.</p>}
      <BriefBlocks blocks={service.blocks} numbers={numbers} request={request} patch={patch} errors={errors} />
    </div>
  );
}

/**
 * The blocks of a brief, and the questions its answers open.
 *
 * A follow-up appears under the question that opened it, bracketed by a rule
 * that runs down the left of the group — the same bracket the form editor draws
 * around the same questions, so what an administrator built and what a
 * stakeholder meets are visibly the same shape. Nothing appears until the
 * choice that opens it is made, and nothing has to be scrolled past when it is
 * not: a question behind "Yes" is not a question anybody answering "No" has to
 * read and skip.
 */
function BriefBlocks({
  blocks,
  numbers,
  request,
  patch,
  errors,
}: {
  blocks: readonly BookingBlock[];
  numbers: Map<string, string>;
  request: BookingRequest;
  patch: StepProps["patch"];
  errors: Record<string, string>;
}) {
  return (
    <div className="space-y-5">
      {blocks.map((block) => {
        if (block.kind === "separator") return <SeparatorBlockView key={block.id} />;
        if (block.kind === "space") return <SpaceBlockView key={block.id} block={block} />;
        if (block.kind === "text") return <TextBlockView key={block.id} block={block} />;
        const answer = request.answers[block.id];
        const opened = openFollowUps(block, answer);
        // The rule down the branch is drawn in the colour of the chip that
        // opened it, so the answer and the questions it caused are tied
        // together by something other than their position.
        const chosen = answer?.kind === "choice" ? answer.values[0] : null;
        const branchColor = (block.kind === "single" ? block.options.find((o) => o.name === chosen)?.color : null) ?? null;
        return (
          <div key={block.id} className="space-y-4">
            <BlockField
              block={block}
              number={numbers.get(block.id) ?? null}
              value={answer}
              onChange={(next) => patch((prev) => ({ answers: { ...prev.answers, [block.id]: next } }))}
              error={errors[block.id]}
            />
            {opened.length > 0 && (
              <div className="relative pl-5" data-testid={`booking-followups-${block.id}`}>
                {/* An element rather than a ::before, because the colour is the
                    chip's and a pseudo-element cannot take a class per branch. */}
                <span aria-hidden className={cn("absolute inset-y-0 left-1.5 w-0.5 rounded-full", branchColor ? colorClasses(branchColor).dot : "bg-border")} />
                <BriefBlocks blocks={opened} numbers={numbers} request={request} patch={patch} errors={errors} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ---- 3. the deliverables, all of it optional ----------------------------------

export function StepAssets({ form, template, request, patch, assets, onAssets, derivedTypes, onSkip }: StepProps & { assets: AssetRow[]; onAssets: (rows: AssetRow[]) => void; derivedTypes: readonly string[]; onSkip: () => void }) {
  const step = template.assets;
  // What the rows above already said, first and fixed; anything else is the requester's own addition.
  const shownTypes = [...derivedTypes, ...request.assetTypes.filter((t) => !derivedTypes.includes(t))];
  // Numbered on from the service's questions, as the form counts them.
  const numbers = bookingQuestionNumbers(template, serviceById(template, request.serviceTypeId));
  return (
    <div className="space-y-5" data-testid="booking-step-assets">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
            {numbers.get("@assets-list") ? <NumberBadge n={numbers.get("@assets-list")!} /> : <Boxes className="size-4 shrink-0 text-muted-foreground" aria-hidden />} {step.title}
          </h2>
          {step.hint && (
            <p className="max-w-prose text-[13px] text-muted-foreground">
              <InlineRichText text={step.hint} />
            </p>
          )}
        </div>
        {/* Skipping is a button, not an absence of one. Somebody who has not
            worked the list out yet should be able to say so and move on,
            instead of wondering whether the step is broken. */}
        <button type="button" onClick={onSkip} className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" data-testid="booking-skip-assets">
          <SkipForward className="size-3.5" aria-hidden /> Skip this step
        </button>
      </div>

      <AssetList rows={assets} onChange={onAssets} options={form.assetTypes} />

      {step.askAssetTypes && (
        <Field label={step.assetTypesLabel} number={numbers.get("@asset-types")} description={derivedTypes.length > 0 ? "We picked these from your deliverables. List any other types here." : "Helps us plan; pick as many as apply."}>
          <AssetTypePicker options={form.assetTypes} value={shownTypes} fixed={derivedTypes} onChange={(next) => patch({ assetTypes: next.filter((t) => !derivedTypes.includes(t)) })} />
        </Field>
      )}

      {step.askLink && (
        <div className="rounded-xl border border-border/60 bg-surface/50 p-3.5" data-testid="booking-asset-link-panel">
          <Label htmlFor="booking-reference" className="flex items-center gap-1.5 text-[13px] font-medium">
            {numbers.get("@assets-link") ? <NumberBadge n={numbers.get("@assets-link")!} /> : <Link2 className="size-3.5 text-muted-foreground" aria-hidden />} {step.linkLabel}
          </Label>
          {step.linkHint && (
            <p className="mt-0.5 text-2xs text-muted-foreground">
              <InlineRichText text={step.linkHint} />
            </p>
          )}
          <Input id="booking-reference" type="url" inputMode="url" placeholder="https://" className="mt-2 h-11" value={request.referenceUrl ?? ""} onChange={(event) => patch({ referenceUrl: event.target.value || null })} data-testid="booking-reference" />
        </div>
      )}
    </div>
  );
}

// ---- 4. the recap ------------------------------------------------------------

export function StepReview({ form, template, request, assets, omit, onEditStep }: StepProps & { assets: AssetRow[]; onEditStep: (step: number) => void }) {
  const omitted = new Set<BookingStandardKey>(omit ?? []);
  const service = serviceById(template, request.serviceTypeId);
  const where = service ? bookingDestination(service, request.subServices, form) : null;
  const named = assets.filter((a) => a.name.trim());
  const answered = visibleBlocks([...(template.basics.blocks ?? []), ...(service?.blocks ?? [])], request.answers)
    .filter(isQuestionBlock)
    .filter((b) => !isAnswerEmpty(usableAnswer(b, request.answers[b.id]))).length;
  const brief = composeBrief(request, template);

  const rows: Array<[string, React.ReactNode]> = [];
  const ask = (key: BookingStandardKey) => !omitted.has(key) && template.basics.fields.some((f) => f.key === key);
  rows.push(["Task", <span key="task" className="font-medium">{request.title || <Missing />}</span>]);
  rows.push(["From", request.requesterName ? `${request.requesterName} · ${request.requesterEmail}` : <Missing />]);
  if (ask("department")) rows.push(["Department", request.department?.trim() || <NotGiven />]);
  rows.push(["Service", service ? (request.subServices.length ? `${service.name} — ${request.subServices.join(", ")}` : service.name) : <Missing />]);
  if (ask("priority")) rows.push(["Urgency", request.priority ?? "Normal turnaround"]);
  if (ask("dueDate")) rows.push(["Needed by", request.dueDate ? formatShortDate(request.dueDate) : <NotGiven />]);
  rows.push([
    "Goes to",
    where?.kind === "board" ? (where.teamName ? `${where.teamName} (${where.boardName})` : where.boardName) : where?.teamName ? `The allocation queue, marked for ${where.teamName}` : "The allocation queue",
  ]);

  return (
    <div className="space-y-5" data-testid="booking-step-review">
      {(template.review.title || template.review.hint) && (
        <div>
          {template.review.title && <h2 className="text-[15px] font-semibold tracking-tight">{template.review.title}</h2>}
          {template.review.hint && (
            <p className="text-[13px] text-muted-foreground">
              <InlineRichText text={template.review.hint} />
            </p>
          )}
        </div>
      )}

      <RecapCard title="The request" onEdit={() => onEditStep(0)}>
        <dl className="grid gap-x-4 gap-y-1.5 text-[13px] sm:grid-cols-[7.5rem_minmax(0,1fr)]">
          {rows.map(([label, value], i) => (
            <React.Fragment key={`${label}-${i}`}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 break-words">{value}</dd>
            </React.Fragment>
          ))}
        </dl>
      </RecapCard>

      {/* The brief as the team will read it, and nothing else.
          It used to be shown twice here — once as a list of question-and-answer
          rows, and again underneath as "see it as the team will" — which asked
          the requester to check the same answers twice and still left them
          guessing which of the two was the one that got sent. There is one
          document; this is it. */}
      <RecapCard title="The brief" onEdit={() => onEditStep(1)} count={answered}>
        {brief ? (
          <div className="scrollbar-thin max-h-80 overflow-y-auto rounded-lg border border-border/60 bg-card p-3" data-testid="booking-recap-brief">
            <RichText body={brief} />
          </div>
        ) : (
          <p className="text-[13px] text-muted-foreground">Nothing answered yet.</p>
        )}
      </RecapCard>

      {template.assets.enabled && (
        <RecapCard title="Assets" onEdit={() => onEditStep(2)} count={named.length}>
          {named.length === 0 && !request.referenceUrl && !request.assetTypes.length ? (
            <p className="text-[13px] text-muted-foreground">Skipped — we will work this out with you.</p>
          ) : (
            <div className="space-y-2 text-[13px]">
              {named.length > 0 && (
                <ul className="space-y-1" data-testid="booking-recap-assets">
                  {named.map((row) => (
                    <li key={row.id} className="flex flex-wrap items-baseline gap-x-1.5">
                      <span className="font-medium">{row.name.trim()}</span>
                      {row.quantity && row.quantity > 1 && <span className="text-muted-foreground tabular">×{row.quantity}</span>}
                      {row.notes?.trim() && <span className="text-muted-foreground">— {row.notes.trim()}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {request.assetTypes.length > 0 && <p className="text-muted-foreground">Types: {request.assetTypes.join(", ")}</p>}
              {request.referenceUrl && (
                <p className="min-w-0 break-all text-muted-foreground">
                  Link: <span className="text-foreground">{request.referenceUrl}</span>
                </p>
              )}
            </div>
          )}
        </RecapCard>
      )}
    </div>
  );
}

function RecapCard({ title, count, onEdit, children }: { title: string; count?: number; onEdit: () => void; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border/60 bg-surface/40 p-4">
      <div className="mb-2.5 flex items-center gap-2">
        <h3 className="min-w-0 flex-1 text-[13px] font-semibold tracking-tight">
          {title}
          {typeof count === "number" && count > 0 && <span className="ml-1.5 font-normal text-muted-foreground tabular">{count}</span>}
        </h3>
        <button type="button" onClick={onEdit} className="inline-flex shrink-0 items-center gap-1 text-2xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" data-testid={`booking-recap-edit-${slug(title)}`}>
          Change <ArrowRight className="size-3" aria-hidden />
        </button>
      </div>
      {children}
    </section>
  );
}

function Missing() {
  return <span className="text-destructive">Still needed</span>;
}

function NotGiven() {
  return <span className="text-muted-foreground italic">Not given</span>;
}
