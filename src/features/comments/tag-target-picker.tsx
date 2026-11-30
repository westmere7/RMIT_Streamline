"use client";

import * as React from "react";
import { Picker, type PickerRow } from "@/components/shared/rich-text-editor";
import type { LinkTarget } from "@/domain";
import { useTagPicker } from "@/features/comments/tags";

/**
 * Pick something in the app to link to: the categories first, then that kind
 * alone, narrowed by what is typed. The same picker, rules and reads as "@" in
 * an update, without the people. Only what the reader may open is offered.
 */
export function TagTargetPicker({ itemId, onPick }: { itemId: string; onPick: (target: LinkTarget, label: string) => void }) {
  const tagging = useTagPicker(itemId, null);
  const [text, setText] = React.useState("");
  const [highlighted, setHighlighted] = React.useState(0);
  const setQuery = tagging?.setQuery;
  // Open while shown: the picker reads trackers, sheets and this task's assets only while something is asking.
  React.useEffect(() => {
    setQuery?.("");
    return () => setQuery?.(null);
  }, [setQuery]);

  if (!tagging) return null;
  const scope = tagging.scope;
  const rows: PickerRow[] =
    !scope && text.trim() === ""
      ? tagging.categories.map((category): PickerRow => ({ type: "category", scope: category.kind, count: category.count }))
      : tagging.options.map((option): PickerRow => ({ type: "option", option }));

  const pick = (row: PickerRow) => {
    if (row.type === "category") {
      tagging.setScope(row.scope);
      setHighlighted(0);
      return;
    }
    if (row.type === "option") onPick({ kind: row.option.kind, id: row.option.id }, row.option.label);
  };
  const back = () => {
    tagging.setScope(null);
    setHighlighted(0);
  };

  return (
    <div className="space-y-1.5">
      <input
        autoFocus
        aria-label="Find something to link to"
        placeholder="Search tasks, boards, teams…"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          tagging.setQuery(event.target.value);
          setHighlighted(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "Backspace" && text === "" && scope) {
            event.preventDefault();
            back();
          } else if (event.key === "ArrowDown" && rows.length) {
            event.preventDefault();
            setHighlighted((index) => (index + 1) % rows.length);
          } else if (event.key === "ArrowUp" && rows.length) {
            event.preventDefault();
            setHighlighted((index) => (index - 1 + rows.length) % rows.length);
          } else if (event.key === "Enter" && rows.length) {
            event.preventDefault();
            pick(rows[Math.min(highlighted, rows.length - 1)]!);
          }
        }}
        className="h-9 w-full rounded-lg border border-border px-2.5 text-[13px] outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
        data-testid="link-target-search"
      />
      <Picker
        rows={rows}
        scope={scope}
        loading={tagging.loading}
        highlighted={Math.min(highlighted, Math.max(0, rows.length - 1))}
        maxHeight={260}
        inline
        label="Things to link to"
        testId="link-target-list"
        onHighlight={setHighlighted}
        onPick={pick}
        onBack={back}
      />
    </div>
  );
}
