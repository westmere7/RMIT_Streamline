import { fireEvent, render, screen } from "@testing-library/react";
import { Tooltip as RadixTooltip } from "radix-ui";
import { describe, expect, it, vi } from "vitest";
import { RichText } from "@/components/shared/rich-text";
import type { RichTextTags, TagChipView } from "@/components/shared/tag-chip";

function renderBody(body: string, tags?: RichTextTags) {
  return render(
    <RadixTooltip.Provider>
      <RichText body={body} tags={tags} />
    </RadixTooltip.Provider>,
  );
}

const views: Record<string, TagChipView> = {
  "board:open": { state: "open", kind: "board", label: "Grad campaign", context: "Events", href: "/workspace/x/boards/grad", asset: null },
  "team:closed": { state: "locked", kind: "team", reason: "You don't have access to this team, or it was deleted." },
  "task:wait": { state: "loading", kind: "task" },
  "asset:a1": { state: "open", kind: "asset", label: "Poster", context: null, href: null, asset: { itemId: "here", assetId: "a1" } },
};

describe("tags in a posted update", () => {
  it("draws a readable tag as a link with its name, and a locked one as no link at all", () => {
    const openAsset = vi.fn();
    renderBody("{#board:open} {#team:closed} {#task:wait} {#asset:a1}", { resolve: (ref) => views[`${ref.kind}:${ref.id}`]!, openAsset });
    const chips = screen.getAllByTestId("tag-chip");
    expect(chips.map((c) => c.getAttribute("data-state"))).toEqual(["open", "locked", "loading", "open"]);

    const open = chips[0]!;
    expect(open.tagName).toBe("A");
    expect(open.getAttribute("href")).toBe("/workspace/x/boards/grad");
    expect(open.textContent).toBe("Grad campaign");

    const locked = chips[1]!;
    expect(locked.tagName).toBe("SPAN");
    expect(locked.querySelector("a")).toBeNull();
    expect(locked.getAttribute("aria-disabled")).toBe("true");
    expect(locked.getAttribute("aria-label")).toBe("Team: You don't have access to this team, or it was deleted.");
    // The kind, never a name.
    expect(locked.textContent).toBe("Team");

    expect(chips[2]!.textContent).toBe("Task");

    fireEvent.click(chips[3]!);
    expect(openAsset).toHaveBeenCalledWith("here", "a1");
  });

  it("shows the kind and nothing to open where nobody is signed in", () => {
    renderBody("see {#board:anything}");
    const chip = screen.getByTestId("tag-chip");
    expect(chip.getAttribute("data-state")).toBe("plain");
    expect(chip.textContent).toBe("Board");
    expect(chip.tagName).toBe("SPAN");
  });
});
