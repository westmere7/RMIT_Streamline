import { describe, expect, it } from "vitest";
import { createLocalRepositories } from "@/data/local";
import type { AssetRates, DashboardSnapshot, ISODate } from "@/domain";
import { DEFAULT_SIZE_SCALE, workloadPeriods } from "@/domain";
import { buildFacts } from "@/features/dashboard/analytics";
import { workloadHistoryTasksFrom, workloadTasksFrom } from "@/features/workload/workload-data";
import { loadDashboardSnapshot } from "@/services/dashboard-service";
import { workloadOnly } from "@/services/workload-snapshot";

/**
 * The person and team reads are cut down to what the workload reads
 * (workloadOnly). The cut must not move a figure: the gauge's tasks are the
 * same, and every task the history line can reach is there, unchanged.
 */
async function wholeSnapshot(): Promise<DashboardSnapshot> {
  const repos = createLocalRepositories({ databaseName: `workload-snapshot-${Date.now()}-${Math.random()}` });
  const workspace = (await repos.workspaces.list())[0]!;
  return loadDashboardSnapshot(repos, workspace.id, await repos.boards.listByWorkspace(workspace.id));
}

function compare(full: DashboardSnapshot, today: ISODate) {
  expect(full.items.length).toBeGreaterThan(50);
  const slim = workloadOnly(full, today);
  const rates = (full.workspace.assetRates ?? {}) as AssetRates;
  const [a, b] = [buildFacts(full), buildFacts(slim)];
  // The gauge: every open task, as it was.
  expect(workloadTasksFrom(b, rates, DEFAULT_SIZE_SCALE)).toEqual(workloadTasksFrom(a, rates, DEFAULT_SIZE_SCALE));
  // The history: every task with a piece due inside its twelve months, as it was.
  const first = workloadPeriods(today, "month", 12)[0]!.from;
  const reaches = (t: { parts: ReadonlyArray<{ dueDate: string | null }> }) => t.parts.some((p) => !!p.dueDate && p.dueDate >= first);
  const before = workloadHistoryTasksFrom(a, rates, DEFAULT_SIZE_SCALE).filter(reaches);
  const after = workloadHistoryTasksFrom(b, rates, DEFAULT_SIZE_SCALE).filter(reaches);
  expect(after).toEqual(before);
  return slim;
}

describe("workloadOnly", () => {
  it("keeps every workload figure today, and carries only the cells the workload reads", async () => {
    const full = await wholeSnapshot();
    const slim = compare(full, "2026-12-02");
    expect(new Set(slim.values.map((v) => v.value.type))).toEqual(new Set(slim.values.map((v) => v.value.type).filter((t) => ["STATUS", "DATE", "TIMELINE", "START_DATE", "SIZE", "PERSON"].includes(t))));
    expect(slim.items.every((i) => i.parentItemId === null && i.description === null)).toBe(true);
    expect(slim.assets.every((a) => a.notes === null && a.links.length === 0)).toBe(true);
    expect(JSON.stringify(slim).length).toBeLessThan(JSON.stringify(full).length);
  });

  it("drops done work past the history's reach, and nothing the figures need, years later", async () => {
    const full = await wholeSnapshot();
    const slim = compare(full, "2029-06-15");
    // By then most of the demo's done work is out of reach.
    expect(slim.items.length).toBeLessThan(full.items.filter((i) => i.parentItemId === null).length);
  });

  it("keeps a linked set whole while any copy has to stay", async () => {
    const full = await wholeSnapshot();
    const link = full.links[0];
    if (!link) return;
    for (const today of ["2026-12-02", "2027-09-01", "2029-06-15"]) {
      const slim = workloadOnly(full, today);
      const kept = new Set(slim.items.map((i) => i.id));
      for (const l of full.links) expect(kept.has(l.itemAId)).toBe(kept.has(l.itemBId) || !full.items.some((i) => i.id === l.itemBId && i.parentItemId === null) || !full.items.some((i) => i.id === l.itemAId && i.parentItemId === null));
    }
  });
});
