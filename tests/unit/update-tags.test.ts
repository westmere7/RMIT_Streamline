import { describe, expect, it } from "vitest";
import type { Board, Team, Tracker } from "@/domain";
import type { TagAssetRow, TagBlockRow, TagSheetRow, TagTaskRow } from "@/data/repositories";
import { browseTagOptions, localTagOptions, lockedReason, resolveTag, taskOptions, type TagLinks, type TagLookups, tagCategories, type TagWorld } from "@/features/comments/tag-model";
import { buildPermissionContext } from "@/lib/permissions/permissions";
import { checklistKeys, parseInline, parseRichText, plainInline, richTextToPlain, tagRefs, tagToken } from "@/lib/rich-text";
import { docToRichText, richTextToDoc, type DocNode } from "@/lib/rich-text-doc";

describe("tag tokens in the update markup", () => {
  it("stores a tag by kind and id and reads it back as a tag node", () => {
    expect(tagToken({ kind: "board", id: "b-1" })).toBe("{#board:b-1}");
    expect(parseInline("see {#task:abc_123} now")).toEqual([
      { type: "text", text: "see " },
      { type: "tag", kind: "task", id: "abc_123" },
      { type: "text", text: " now" },
    ]);
  });

  it("finds each tag once, in order, and never an escaped or unknown one", () => {
    const body = "{#board:b1} and {#team:t1}\n- [ ] check {#board:b1}\n{\\#board:typed} {#user:u1} {#task:}";
    expect(tagRefs(body)).toEqual([
      { kind: "board", id: "b1" },
      { kind: "team", id: "t1" },
    ]);
  });

  it("reads tags inside formatting and list items", () => {
    const blocks = parseRichText("**look at {#sheet:s9}**\n- {#asset:a1}");
    expect(blocks[0]).toEqual({ type: "paragraph", children: [{ type: "bold", children: [{ type: "text", text: "look at " }, { type: "tag", kind: "sheet", id: "s9" }] }] });
    expect(blocks[1]).toEqual({ type: "list", ordered: false, items: [[{ type: "tag", kind: "asset", id: "a1" }]] });
  });

  it("shows a generic word in plain text, so a notification names nothing the recipient may not see", () => {
    expect(richTextToPlain("Moved to {#board:secret} with {#task:t7}")).toBe("Moved to #board with #task");
    expect(plainInline(parseInline("{#team:t1}"))).toBe("#team");
  });

  it("keeps checklist boxes apart when they differ only by what they tag", () => {
    expect(checklistKeys("- [ ] check {#board:a}\n- [ ] check {#board:b}")).toEqual(["check #board", "check #board#2"]);
  });

  it("survives the composer: document and back gives the same token, and the label is never stored", () => {
    const body = "Brief for {#task:t1}, assets {#asset:a1}\n- [ ] ask {#team:t2}";
    const doc = richTextToDoc(body, [], (ref) => (ref.kind === "task" ? "Grad film" : null));
    const tagNode = doc.content![0]!.content!.find((n) => n.type === "entityTag")!;
    expect(tagNode.attrs).toEqual({ kind: "task", id: "t1", label: "Grad film" });
    expect(docToRichText(doc)).toBe(body);
  });

  it("writes a tag picked in the composer as its token, and typed braces stay words", () => {
    const doc: DocNode = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "typed {#board:x} " },
            { type: "entityTag", attrs: { kind: "board", id: "b-2", label: "Events" } },
            { type: "entityTag", attrs: { kind: "nope", id: "b-3", label: "Bad" } },
          ],
        },
      ],
    };
    const stored = docToRichText(doc);
    expect(stored).toBe("typed {\\#board:x} {#board:b-2}");
    expect(tagRefs(stored)).toEqual([{ kind: "board", id: "b-2" }]);
  });
});

// ---------------------------------------------------------------------------

const ME = "me";
const board = (id: string, overrides: Partial<Board> = {}): Board =>
  ({ id, workspaceId: "ws", teamId: "team-open", name: `Board ${id}`, slug: id, description: null, type: "TEAM", visibility: "WORKSPACE", ownerId: "owner", color: "blue", icon: "x", archivedAt: null, createdAt: "", updatedAt: "", ...overrides }) as Board;
const team = (id: string, overrides: Partial<Team> = {}): Team =>
  ({ id, workspaceId: "ws", name: `Team ${id}`, description: null, color: "blue", icon: "x", archivedAt: null, system: null, bookingBoardId: null, boardVisibility: "WORKSPACE", boardEdit: "ADDED", membersCanEdit: false, createdAt: "", updatedAt: "", ...overrides }) as Team;
const tracker = (id: string, teamId: string | null): Tracker => ({ id, workspaceId: "ws", teamId, name: `Tracker ${id}`, description: null, createdBy: "x", createdAt: "", updatedAt: "" });

const teams = [team("team-open"), team("team-closed", { boardVisibility: "TEAM", name: "Secret team" })];
function world(role: "MEMBER" | "ADMIN" = "MEMBER"): TagWorld {
  const permissions = buildPermissionContext({
    userId: ME,
    workspaceMembers: [{ id: "wm", workspaceId: "ws", userId: ME, role, status: "ACTIVE", joinedAt: "" }],
    teamMembers: [{ id: "tm", teamId: "team-open", userId: ME, role: "MEMBER" }],
    boardMembers: [],
    teams,
  });
  return {
    boards: [board("open", { name: "Grad campaign" }), board("private", { visibility: "PRIVATE", name: "Private plans" }), board("closed", { teamId: "team-closed", name: "Grad secrets" }), board("old", { archivedAt: "2026-01-01", name: "Grad archive" })],
    teams,
    trackers: [tracker("tr-open", "team-open"), tracker("tr-closed", "team-closed")],
    sheets: [
      { id: "sh-open", trackerId: "tr-open", name: "Grad sheet" },
      { id: "sh-closed", trackerId: "tr-closed", name: "Grad hidden sheet" },
    ] satisfies TagSheetRow[],
    permissions,
  };
}

const links: TagLinks = {
  board: (b, itemId) => `/b/${b.slug}${itemId ? `?item=${itemId}` : ""}`,
  archived: (b, itemId) => `/b/${b.slug}/archive?item=${itemId}`,
  team: (id) => `/t/${id}`,
  tracker: (id, sheetId) => `/tr/${id}${sheetId ? `?sheet=${sheetId}` : ""}`,
  assets: (b, itemId) => `/b/${b.slug}?item=${itemId}&tab=assets`,
};

describe("what the picker offers", () => {
  it("offers only boards, teams, trackers and sheets the reader may open", () => {
    const options = localTagOptions(world(), [{ id: "a1", name: "Grad poster", blockId: null, blockName: null }], "grad");
    const ids = options.map((o) => `${o.kind}:${o.id}`);
    expect(ids).toEqual(["asset:a1", "board:open", "sheet:sh-open"]);
    expect(ids.join()).not.toMatch(/private|closed|old/);
  });

  it("offers the team-only team and its tracker to an admin", () => {
    const options = localTagOptions(world("ADMIN"), [], "secret");
    expect(options.map((o) => `${o.kind}:${o.id}`)).toEqual(["board:closed", "team:team-closed"]);
  });

  it("offers this task's assets and a few boards before anything is typed", () => {
    const options = localTagOptions(world(), [{ id: "a1", name: "Poster", blockId: "blk-print", blockName: "Print" }], "");
    expect(options[0]).toEqual({ kind: "asset", id: "a1", label: "Poster", context: "Print" });
    expect(options[1]).toEqual({ kind: "block", id: "blk-print", label: "Print", context: "1 item" });
    expect(options.filter((o) => o.kind === "team" || o.kind === "tracker" || o.kind === "sheet")).toEqual([]);
  });

  it("offers this task's blocks by name, once each, by block id", () => {
    const assets = [
      { id: "a1", name: "A1 poster", blockId: "blk-kit", blockName: "Event kit" },
      { id: "a2", name: "Banner", blockId: "blk-kit", blockName: "Event kit" },
      { id: "a3", name: "Flyer", blockId: null, blockName: null },
    ];
    expect(localTagOptions(world(), assets, "kit").filter((o) => o.kind === "block")).toEqual([{ kind: "block", id: "blk-kit", label: "Event kit", context: "2 items" }]);
    expect(localTagOptions(world(), assets, "flyer").filter((o) => o.kind === "block")).toEqual([]);
  });

  it("offers categories first, each only with what the reader may tag", () => {
    expect(tagCategories(world(), [])).toEqual([
      { kind: "task", count: null },
      { kind: "board", count: 1 },
      { kind: "team", count: 1 },
      { kind: "tracker", count: 1 },
      { kind: "sheet", count: 1 },
    ]);
    const assets = [{ id: "a1", name: "Poster", blockId: "blk", blockName: "Kit" }];
    expect(tagCategories(world("ADMIN"), assets).map((c) => `${c.kind}:${c.count}`)).toEqual(["asset:1", "block:1", "task:null", "board:3", "team:2", "tracker:2", "sheet:2"]);
  });

  it("lists all of a category it may open before anything is typed, and narrows as you type", () => {
    expect(browseTagOptions(world(), [], "sheet", "").map((o) => o.id)).toEqual(["sh-open"]);
    expect(browseTagOptions(world(), [], "tracker", "").map((o) => o.id)).toEqual(["tr-open"]);
    expect(browseTagOptions(world(), [], "team", "").map((o) => o.id)).toEqual(["team-open"]);
    expect(browseTagOptions(world("ADMIN"), [], "sheet", "").map((o) => o.id).sort()).toEqual(["sh-closed", "sh-open"]);
    expect(browseTagOptions(world("ADMIN"), [], "sheet", "hidden").map((o) => o.id)).toEqual(["sh-closed"]);
    expect(browseTagOptions(world(), [], "board", "").map((o) => o.id)).toEqual(["open"]);
  });

  it("keeps server-found tasks to readable boards, without the task itself", () => {
    const rows: TagTaskRow[] = [
      { id: "t1", name: "Grad film", ticket: "CT_001", boardId: "open", archived: false },
      { id: "t2", name: "Grad secret", ticket: "CT_002", boardId: "closed", archived: false },
      { id: "t3", name: "Grad private", ticket: null, boardId: "private", archived: false },
      { id: "here", name: "Grad here", ticket: null, boardId: "open", archived: false },
    ];
    const options = taskOptions(world(), rows, "grad", "here");
    expect(options).toEqual([{ kind: "task", id: "t1", label: "Grad film", context: "CT_001 · Grad campaign" }]);
  });
});

describe("what a tag in a posted update shows", () => {
  const lookups = (overrides: Partial<TagLookups> = {}): TagLookups => ({
    itemId: "here",
    ownAssets: [
      { id: "a1", name: "Poster", itemId: "here", boardId: "open", blockId: null, blockName: null },
      { id: "a2", name: "A1 poster", itemId: "here", boardId: "open", blockId: "blk-kit", blockName: "Event kit" },
      { id: "a3", name: "Banner", itemId: "here", boardId: "open", blockId: "blk-kit", blockName: "Event kit" },
    ],
    tasks: new Map<string, TagTaskRow>([
      ["t1", { id: "t1", name: "Grad film", ticket: "CT_001", boardId: "open", archived: false }],
      ["t2", { id: "t2", name: "Hidden", ticket: "CT_002", boardId: "closed", archived: false }],
      ["t9", { id: "t9", name: "Done one", ticket: null, boardId: "open", archived: true }],
    ]),
    assets: new Map<string, TagAssetRow>([
      ["a-linked", { id: "a-linked", itemId: "other", boardId: "open", name: "Linked tile" }],
      ["a-hidden", { id: "a-hidden", itemId: "secret", boardId: "closed", name: "Secret tile" }],
    ]),
    blocks: new Map<string, TagBlockRow>([
      ["blk-linked", { blockId: "blk-linked", itemId: "other", boardId: "open", name: "Linked kit" }],
      ["blk-hidden", { blockId: "blk-hidden", itemId: "secret", boardId: "closed", name: "Secret kit" }],
    ]),
    trackersLoaded: true,
    ...overrides,
  });

  it("opens what the reader may see, by its current name", () => {
    expect(resolveTag({ kind: "board", id: "open" }, world(), lookups(), links)).toEqual({ state: "open", kind: "board", label: "Grad campaign", context: "Team team-open", href: "/b/open", asset: null });
    expect(resolveTag({ kind: "task", id: "t1" }, world(), lookups(), links)).toMatchObject({ state: "open", label: "Grad film", context: "CT_001 · Grad campaign", href: "/b/open?item=t1" });
    expect(resolveTag({ kind: "task", id: "t9" }, world(), lookups(), links)).toMatchObject({ state: "open", href: "/b/open/archive?item=t9" });
    expect(resolveTag({ kind: "sheet", id: "sh-open" }, world(), lookups(), links)).toMatchObject({ state: "open", label: "Grad sheet", href: "/tr/tr-open?sheet=sh-open" });
    expect(resolveTag({ kind: "team", id: "team-open" }, world(), lookups(), links)).toMatchObject({ state: "open", href: "/t/team-open" });
  });

  it("locks what the reader may not open, and names only its kind", () => {
    for (const ref of [
      { kind: "board", id: "private" },
      { kind: "board", id: "closed" },
      { kind: "board", id: "gone" },
      { kind: "team", id: "team-closed" },
      { kind: "tracker", id: "tr-closed" },
      { kind: "sheet", id: "sh-closed" },
      { kind: "task", id: "t2" },
      { kind: "task", id: "not-returned" },
      { kind: "asset", id: "a-hidden" },
      { kind: "asset", id: "a-gone" },
      { kind: "block", id: "blk-hidden" },
      { kind: "block", id: "blk-gone" },
    ] as const) {
      const shown = resolveTag(ref, world(), lookups(), links);
      expect(shown).toEqual({ state: "locked", kind: ref.kind, reason: lockedReason(ref.kind) });
      expect(JSON.stringify(shown)).not.toMatch(/Secret|Hidden|Private|CT_002/);
    }
    expect(lockedReason("board")).toBe("You don't have access to this board, or it was deleted.");
    expect(lockedReason("task")).toBe("You don't have access to this task's board, or it was deleted.");
  });

  it("opens this task's assets in place, and another task's on its Assets tab", () => {
    expect(resolveTag({ kind: "asset", id: "a1" }, world(), lookups(), links)).toEqual({ state: "open", kind: "asset", label: "Poster", context: null, href: null, asset: { itemId: "here", assetId: "a1" } });
    expect(resolveTag({ kind: "asset", id: "a-linked" }, world(), lookups(), links)).toMatchObject({ state: "open", label: "Linked tile", href: "/b/open?item=other&tab=assets", asset: null });
  });

  it("opens this task's blocks in place by block id, and another task's on its Assets tab", () => {
    expect(resolveTag({ kind: "block", id: "blk-kit" }, world(), lookups(), links)).toEqual({ state: "open", kind: "block", label: "Event kit", context: "2 items", href: null, asset: { itemId: "here", assetId: "blk-kit" } });
    expect(resolveTag({ kind: "block", id: "blk-linked" }, world(), lookups(), links)).toMatchObject({ state: "open", label: "Linked kit", href: "/b/open?item=other&tab=assets", asset: null });
    expect(resolveTag({ kind: "block", id: "blk-linked" }, world(), lookups({ blocks: undefined }), links).state).toBe("loading");
    expect(resolveTag({ kind: "block", id: "blk-kit" }, world(), lookups({ blocks: undefined }), links).state).toBe("open");
    expect(lockedReason("block")).toBe("You don't have access to this asset block's task, or it was deleted.");
    expect(richTextToPlain("see {#block:blk-kit}")).toBe("see #block");
  });

  it("waits for the reads before deciding", () => {
    expect(resolveTag({ kind: "task", id: "t1" }, world(), lookups({ tasks: undefined }), links).state).toBe("loading");
    expect(resolveTag({ kind: "sheet", id: "sh-open" }, world(), lookups({ trackersLoaded: false }), links).state).toBe("loading");
    expect(resolveTag({ kind: "asset", id: "a-linked" }, world(), lookups({ assets: undefined }), links).state).toBe("loading");
    // The task's own asset needs nothing more.
    expect(resolveTag({ kind: "asset", id: "a1" }, world(), lookups({ assets: undefined }), links).state).toBe("open");
  });

  it("follows the access rules, not the tag: an admin opens the team-only board", () => {
    expect(resolveTag({ kind: "board", id: "closed" }, world("ADMIN"), lookups(), links)).toMatchObject({ state: "open", label: "Grad secrets" });
  });
});
