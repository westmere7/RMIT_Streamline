"use client";

import { CircleDot, Layers, Lock, Package, Sheet, SquareKanban, Table2, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { SimpleTooltip } from "@/components/ui/tooltip";
import type { TagKind, TagRef } from "@/lib/rich-text";
import { cn } from "@/lib/utils";

export const TAG_ICONS: Record<TagKind, LucideIcon> = {
  task: CircleDot,
  board: SquareKanban,
  team: Users,
  tracker: Table2,
  sheet: Sheet,
  asset: Package,
  block: Layers,
};

/** The kind as a word: what a chip shows when it may not show a name. */
export const TAG_KIND_WORDS: Record<TagKind, string> = { task: "Task", board: "Board", team: "Team", tracker: "Spreadsheet", sheet: "Sheet", asset: "Asset", block: "Asset block" };

/** The kind as a category in the picker, and the heading over its rows. */
export const TAG_KIND_HEADINGS: Record<TagKind, string> = {
  task: "Tasks",
  board: "Boards",
  team: "Teams",
  tracker: "Spreadsheets",
  sheet: "Sheets",
  asset: "Assets on this task",
  block: "Asset blocks on this task",
};

/**
 * What one tag shows the reader (the app works it out: features/comments/tag-model).
 *
 * `plain` is a page with nobody signed in (a shared link, a portal): the kind,
 * and nothing to open or explain.
 */
export type TagChipView =
  | { state: "open"; kind: TagKind; label: string; context: string | null; href: string | null; asset: { itemId: string; assetId: string } | null }
  | { state: "locked"; kind: TagKind; reason: string }
  | { state: "loading"; kind: TagKind }
  | { state: "plain"; kind: TagKind };

/** How the tags in a piece of rich text are shown. */
export interface RichTextTags {
  resolve: (ref: TagRef) => TagChipView;
  /** Opens an asset of the task being read, in place. */
  openAsset?: (itemId: string, assetId: string) => void;
}

const CHIP = "inline-flex max-w-full items-baseline gap-1 rounded px-1 align-baseline font-medium [&>svg]:size-3 [&>svg]:shrink-0 [&>svg]:self-center";
const OPEN = "bg-violet-50 text-violet-800 hover:underline underline-offset-2 dark:bg-violet-500/15 dark:text-violet-200 focus-visible:outline-2 focus-visible:outline-ring";
const QUIET = "bg-muted text-muted-foreground";

/** A tag in an update: a link to what it names, or the kind alone behind a lock. */
export function TagChip({ tag, view, openAsset }: { tag: TagRef; view: TagChipView; openAsset?: RichTextTags["openAsset"] }) {
  const Icon = TAG_ICONS[tag.kind];
  const word = TAG_KIND_WORDS[tag.kind];
  const common = { "data-testid": "tag-chip", "data-kind": tag.kind, "data-state": view.state } as const;

  if (view.state === "open") {
    const inner = (
      <>
        <Icon aria-hidden />
        <span className="truncate">{view.label}</span>
      </>
    );
    const tip = view.context ? `${word} · ${view.context}` : word;
    if (view.asset && openAsset) {
      const { itemId, assetId } = view.asset;
      return (
        <SimpleTooltip label={tip}>
          <button type="button" onClick={() => openAsset(itemId, assetId)} className={cn(CHIP, OPEN, "cursor-pointer")} {...common}>
            {inner}
          </button>
        </SimpleTooltip>
      );
    }
    if (view.href)
      return (
        <SimpleTooltip label={tip}>
          <Link href={view.href} className={cn(CHIP, OPEN)} {...common}>
            {inner}
          </Link>
        </SimpleTooltip>
      );
    return (
      <span className={cn(CHIP, QUIET)} {...common}>
        {inner}
      </span>
    );
  }

  if (view.state === "locked")
    return (
      <SimpleTooltip label={view.reason} instant>
        {/* Focusable so the reason reaches a keyboard too; never a link. */}
        <span role="link" aria-disabled="true" tabIndex={0} aria-label={`${word}: ${view.reason}`} className={cn(CHIP, QUIET, "cursor-not-allowed")} {...common}>
          <Lock aria-hidden />
          <span>{word}</span>
        </span>
      </SimpleTooltip>
    );

  return (
    <span className={cn(CHIP, QUIET, view.state === "loading" && "animate-pulse")} {...common}>
      <Icon aria-hidden />
      <span>{word}</span>
    </span>
  );
}
