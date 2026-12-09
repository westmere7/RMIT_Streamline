import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Tooltip as RadixTooltip } from "radix-ui";
import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Snapshots page moves files still kept in the database into file storage
 * on its own, once per visit, and says how many are left; after a failure it
 * offers the move as a button rather than retrying by itself.
 */

type Stored = "storage" | "database";
const state = vi.hoisted(() => ({
  stored: [] as Array<"storage" | "database">,
  moveCalls: 0,
  moveFails: false,
}));

vi.mock("@/data/supabase/api-call", () => ({
  callApi: vi.fn(async (path: string, init: { method: string }) => {
    if (path.startsWith("/api/snapshots/move")) {
      state.moveCalls += 1;
      if (state.moveFails) throw new Error("Could not move a snapshot to file storage: storage is down");
      const moved = state.stored.filter((s) => s === "database").length;
      state.stored = state.stored.map(() => "storage");
      return { moved, left: 0, freedBytes: moved * 1000 };
    }
    if (path.startsWith("/api/snapshots") && init.method === "GET") {
      return {
        snapshots: state.stored.map((stored, i) => ({
          id: `s${i}`,
          name: `Snapshot ${i}`,
          kind: "manual",
          createdAt: "2026-12-01T00:00:00.000Z",
          createdByName: "Owner",
          appVersion: "0.213.1",
          sizeBytes: 1000,
          rowCount: 10,
          tableCount: 3,
          restoredAt: null,
          restoredByName: null,
          stored,
        })),
      };
    }
    throw new Error(`unexpected call ${init.method} ${path}`);
  }),
}));
vi.mock("@/features/workspace/workspace-context", () => ({ useWorkspace: () => ({ workspace: { id: "ws-1" } }) }));
vi.mock("@/lib/supabase/client", () => ({ getSupabaseClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { SnapshotsSection } = await import("@/features/workspace/snapshots-section");
const { toast } = await import("sonner");

function renderSection() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RadixTooltip.Provider>
        <SnapshotsSection />
      </RadixTooltip.Provider>
    </QueryClientProvider>,
  );
}

function given(stored: Stored[], moveFails = false) {
  state.stored = stored;
  state.moveCalls = 0;
  state.moveFails = moveFails;
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
}

describe("Snapshots page: moving files out of the database", () => {
  beforeEach(() => given([]));

  it("moves the ones still in the database on its own, once, and says so", async () => {
    given(["database", "database", "storage"]);
    renderSection();
    await waitFor(() => expect(state.moveCalls).toBe(1));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("2 snapshots moved to file storage", expect.anything()));
    await waitFor(() => expect(screen.queryByTestId("snapshot-in-database")).toBeNull());
    expect(state.moveCalls).toBe(1);
  });

  it("does not call the move when every snapshot is already in storage", async () => {
    given(["storage", "storage"]);
    renderSection();
    await screen.findByText("Snapshot 0");
    await new Promise((r) => setTimeout(r, 50));
    expect(state.moveCalls).toBe(0);
    expect(screen.queryByTestId("snapshot-in-database")).toBeNull();
  });

  it("after a failure shows how many are left and offers the move, without retrying by itself", async () => {
    given(["database", "storage"], true);
    renderSection();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    const left = await screen.findByTestId("snapshot-in-database");
    expect(left.textContent).toContain("1 still in the database");
    await new Promise((r) => setTimeout(r, 50));
    expect(state.moveCalls).toBe(1);
    state.moveFails = false;
    fireEvent.click(await screen.findByTestId("snapshot-move"));
    await waitFor(() => expect(state.moveCalls).toBe(2));
    await waitFor(() => expect(screen.queryByTestId("snapshot-in-database")).toBeNull());
  });
});
