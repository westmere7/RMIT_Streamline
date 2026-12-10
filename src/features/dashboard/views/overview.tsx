"use client";

import * as React from "react";
import { effortHours, formatHours, hasAnyRate } from "@/domain";
import { assetEffortMix, assetMix, priorityMix, sizeMix, teamHex } from "@/features/dashboard/analytics";
import { MEASURE_LABELS, MEASURE_UNITS, operationsDetails } from "@/features/dashboard/metrics";
import { formatCount } from "@/features/dashboard/charts/chart-utils";
import { RankedBars } from "@/features/dashboard/charts/ranked-bars";
import { TreemapChart } from "@/features/dashboard/charts/treemap";
import { CoverageNote, HeadlineFigure, OperationsStrip } from "@/features/dashboard/components/figures";
import { YearComparisonChart, type ChartGeometry } from "@/features/dashboard/components/year-comparison";
import { departmentHex } from "@/features/dashboard/metrics";
import { Panel } from "@/features/dashboard/panels";
import { cn } from "@/lib/utils";
import { amountOfLines, amountOfTasks, assetTypeTasks, monthTasks, useDrill } from "@/features/dashboard/drill/drill";
import { FlowSection } from "./flow-section";
import { WorkTypeProfilePanel } from "./work-types-section";
import type { DashboardViewProps } from "./types";
import { ActivityCalendar } from "./activity-panel";
import { WorkloadSection } from "./workload-section";

/**
 * The dashboard: one page.
 *
 * It was three tabs — Overview, Demand & Delivery, Resourcing — and they cost
 * more than they gave. Two of them drew the same by-month chart, one restated
 * that chart as a twelve-row table underneath it, and answering "are we busier
 * than last year, and who is carrying it" meant visiting all three and holding
 * the first in your head. Folded together the duplication goes and the page
 * reads in one pass, top to bottom:
 *
 *   what the period came to      the three headline figures
 *   how it arrived               the year against last year, and how it divides
 *   where it came from           requests in, and the period by team or department
 *   what is true right now       the operations strip
 *   who is carrying it           a bar per person, split by stakeholder group
 *
 * Read as a picture, not a page. Almost everything is a shape; where a figure
 * has to be exact it sits behind a disclosure rather than beside the shape,
 * because a manager reporting upwards needs the exact one and everybody else
 * needs the picture first.
 *
 * Nothing here mixes the two kinds of time. Everything above the operations
 * strip is *reporting* and moves with the period control; everything from the
 * strip down is *now* and does not, because a manager reading last year's
 * volume still needs to know what is late today.
 */
export function DashboardBody(props: DashboardViewProps) {
  // Destructured for the body, and kept whole for the sections that take the
  // lot — they are handed the same figures this page is drawn from, so the two
  // cannot disagree about the period they describe.
  const { facts, report, monthly, monthlyTasks, monthlyAssets, monthlyEffort, rates, ops, gaps, prefs, set, measure, valueOf, links } = props;
  const drill = useDrill();
  const unitWord = MEASURE_UNITS[measure];
  const basisLine = `${prefs.basis === "created" ? "Requested" : "Scheduled"} in ${report.period.label}${report.period.partial ? " · partial actuals" : ""}`;

  const scoped = report.current.tasks;
  const scopedAssets = report.current.assets;
  const priority = React.useMemo(() => priorityMix(scoped), [scoped]);
  const sizes = React.useMemo(() => sizeMix(scoped), [scoped]);
  // The month the chart's mouse is on, which the activity calendar under it lights,
  // and where the chart's month columns sit, which the calendar lines up with.
  const [hoverMonth, setHoverMonth] = React.useState<number | null>(null);
  const [geometry, setGeometry] = React.useState<ChartGeometry | null>(null);
  const keepGeometry = React.useCallback(
    (next: ChartGeometry) =>
      setGeometry((current) => (current && current.padLeft === next.padLeft && current.padRight === next.padRight && current.months.join() === next.months.join() ? current : next)),
    [],
  );
  const mix = React.useMemo(() => assetMix(scopedAssets), [scopedAssets]);
  const mixUnits = React.useMemo(() => mix.reduce((sum, row) => sum + row.value, 0), [mix]);
  // The same deliverables weighed into hours, for when the page is read in
  // effort: which types there are most of and which take the most work are
  // two different questions, and the answers rarely agree.
  const mixEffort = React.useMemo(() => assetEffortMix(scopedAssets, rates), [scopedAssets, rates]);
  const byTeam = React.useMemo(() => {
    const rowsByTeam = new Map<string, { name: string; value: number; color: string }>();
    for (const task of scoped) {
      const entry = rowsByTeam.get(task.team.id) ?? { name: task.team.name, value: 0, color: teamHex(task.team) };
      entry.value += valueOf(task);
      rowsByTeam.set(task.team.id, entry);
    }
    return [...rowsByTeam.entries()].map(([id, row]) => ({ id, ...row })).sort((a, b) => b.value - a.value);
  }, [scoped, valueOf]);
  const byDepartment = React.useMemo(() => {
    const rowsByDept = new Map<string, { name: string; value: number; color: string }>();
    for (const task of scoped) {
      // Only the groups on the list; the rest is the coverage line's.
      if (!task.department) continue;
      const name = task.department.name;
      const entry = rowsByDept.get(name) ?? { name, value: 0, color: departmentHex(name) };
      entry.value += valueOf(task);
      rowsByDept.set(name, entry);
    }
    return [...rowsByDept.values()].sort((a, b) => b.value - a.value);
  }, [scoped, valueOf]);

  // Effort leads only when somebody has recorded a rate. With none, the figure
  // would be a confident nought against a thousand deliverables, so the row
  // goes back to the two counts and the Settings link says what is missing.
  const ratesOn = hasAnyRate(rates);
  // The tasks carrying any effort: a deliverable of a type with a rate.
  const rated = React.useMemo(() => new Set(facts.assets.filter((a) => effortHours([{ type: a.type, units: a.units }], rates) > 0).map((a) => a.taskId)), [facts.assets, rates]);
  const byEffort = measure === "effort";
  const effortTotal = React.useMemo(() => mixEffort.reduce((sum, row) => sum + row.value, 0), [mixEffort]);
  const coverageLines: string[] = [];
  if (prefs.basis === "due" && report.current.undatedTasks > 0) coverageLines.push(`${report.current.undatedTasks} tasks have no due date and are not counted here`);
  if (gaps.withoutDepartment > 0) coverageLines.push(`${gaps.withoutDepartment} of ${gaps.tasks} have no department`);
  if (gaps.withoutStatus > 0) coverageLines.push(`${gaps.withoutStatus} have no status`);
  if (!ratesOn) coverageLines.push("no output rates recorded, so there is no effort figure — Settings → Asset & Work types");
  const opsDetails = operationsDetails(ops);
  const operationsItems = [
    { key: "overdue", label: "open and overdue", count: ops.overdue.length, tone: "urgent" as const, hint: "Open, non-done work with a due date before today.", details: opsDetails.overdue },
    { key: "week", label: "due within 7 days", count: ops.dueThisWeek.length, hint: "Open work due in the next seven days.", details: opsDetails.week },
    { key: "unallocated", label: "awaiting allocation", count: ops.unallocated.length, hint: "Requests with no team and nobody assigned.", details: opsDetails.unallocated },
    { key: "blocked", label: "blocked", count: ops.blocked.length, hint: "Work whose board says it is stuck.", details: opsDetails.blocked },
  ];

  return (
    <div className="flex flex-col gap-3">
      {/* The three measures, and the one the page is being read in is lit.
          These cards *are* the toolbar's three choices — the same three
          figures, the same three words — so the selected one wears the brand
          tint and a card is itself a way to switch, which is where a reader
          reaches first. The wide column follows the selection rather than
          belonging to effort, so whatever is being read has the most room. */}
      <div className={cn("grid gap-3", ratesOn ? "xl:grid-cols-3" : "xl:grid-cols-2")}>
        {ratesOn && (
          <HeadlineFigure
            label="Effort"
            unitWord="hours"
            valueFormat={formatHours}
            comparison={report.effort}
            periodLabel={report.period.label}
            comparisonLabel={report.period.comparisonLabel}
            basisLine={basisLine}
            trend={monthlyEffort.map((row) => row.current)}
            trendLabels={monthlyEffort.map((row) => row.label)}
            accent={measure === "effort"}
            onSelect={() => set({ measure: "effort" })}
            onDrill={drill ? () => drill({ title: "Effort", subtitle: `${basisLine} · tasks with rated deliverables`, tasks: scoped.filter((t) => rated.has(t.id)), amount: amountOfLines(scopedAssets, "effort", rates) }) : undefined}
            help="effort"
            testId="dashboard-headline-effort"
          />
        )}
        <HeadlineFigure
          label="Tasks"
          unitWord="tasks"
          comparison={report.tasks}
          periodLabel={report.period.label}
          comparisonLabel={report.period.comparisonLabel}
          basisLine={basisLine}
          trend={monthlyTasks.map((row) => row.current)}
          trendLabels={monthlyTasks.map((row) => row.label)}
          accent={measure === "tasks"}
          onSelect={() => set({ measure: "tasks" })}
          onDrill={drill ? () => drill({ title: "Tasks", subtitle: basisLine, tasks: scoped }) : undefined}
          help="tasks"
          testId="dashboard-headline-tasks"
        />
        <HeadlineFigure
          label="Asset units"
          unitWord="units"
          comparison={report.assetUnits}
          periodLabel={report.period.label}
          comparisonLabel={report.period.comparisonLabel}
          basisLine={basisLine}
          trend={monthlyAssets.map((row) => row.current)}
          trendLabels={monthlyAssets.map((row) => row.label)}
          accent={measure === "assets"}
          onSelect={() => set({ measure: "assets" })}
          onDrill={drill ? () => drill({ title: "Asset units", subtitle: `${basisLine} · tasks with deliverables`, tasks: scoped.filter((t) => t.assetUnits > 0), amount: amountOfLines(scopedAssets, "assets", rates) }) : undefined}
          help="assets"
          testId="dashboard-headline-assets"
        />
      </div>

      {/* The year against last year, with what the period is made of beside
          it. The four splits are a column rather than a row of their own:
          read down the right-hand side they answer "and of what?" about the
          chart they sit next to, which is the question the chart raises. */}
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        {/* The year in one panel, twice and month under month: the totals by
            month, then the days they were made of, the month labels between. */}
        <Panel
          title={`${MEASURE_LABELS[measure]} by month and day`}
          subtitle={`${report.period.label} against ${report.period.comparisonLabel} by month, then day by day`}
          help="byMonth"
          testId="dashboard-year-comparison"
          className="min-h-[30rem] min-w-0 p-4"
        >
          {/* The chart takes the height the four splits beside it leave over the days. */}
          <div className="flex min-h-[14rem] flex-1 flex-col">
          <YearComparisonChart
            onHoverMonth={setHoverMonth}
            onGeometry={keepGeometry}
            labelBand
            rows={monthly}
            currentLabel={report.period.label}
            comparisonLabel={report.period.comparisonLabel}
            unitWord={unitWord}
            onSelectMonth={
              drill
                ? (month, series) => {
                    const { label, tasks, lines } = monthTasks(facts, report.period, prefs.basis, prefs.teamIds, measure, month, series);
                    drill({ title: label, subtitle: `${prefs.basis === "created" ? "Requested" : "Scheduled"} in ${label}${series === "outlook" ? " · the rest of last year" : ""}${measure === "tasks" ? "" : ` · tasks with ${measure === "effort" ? "the hours" : "the units"} in that month`}`, tasks, amount: amountOfLines(lines, measure, rates) });
                  }
                : undefined
            }
          />
          </div>
          {/* The year day by day, the way a code host draws a year of contributions, lined up with the months above. */}
          <ActivityCalendar {...props} geometry={geometry} highlightMonth={hoverMonth} />
        </Panel>

        {/* What the period is made of, in four splits beside the year: by team,
            by department, by priority and by T-shirt size. */}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1" data-testid="dashboard-composition">
          <Panel title="By team" subtitle={unitWord} help="byTeam" className="p-4" testId="dashboard-by-team">
            <RankedBars
              data={byTeam.slice(0, 5)}
              compact
              emptyMessage="No work in this period."
              hrefOf={links ? (row) => (row.id ? links.team(row.id) : null) : undefined}
              onSelect={
                drill
                  ? (row) => {
                      const tasks = scoped.filter((t) => t.team.id === row.id);
                      drill({ title: row.name, subtitle: `${basisLine} · by team`, tasks, amount: amountOfTasks(tasks, measure, valueOf) });
                    }
                  : undefined
              }
            />
          </Panel>
          <Panel title="By department" subtitle={unitWord} help="byDepartment" className="p-4" testId="dashboard-by-department">
            <RankedBars
              data={byDepartment.slice(0, 5)}
              compact
              emptyMessage="Nothing carries a department."
              onSelect={
                drill
                  ? (row) => {
                      const tasks = scoped.filter((t) => t.department?.name === row.name);
                      drill({ title: row.name, subtitle: `${basisLine} · by department`, tasks, amount: amountOfTasks(tasks, measure, valueOf) });
                    }
                  : undefined
              }
            />
          </Panel>
          <Panel title="Priority" subtitle="tasks" help="priority" className="p-4" testId="dashboard-fourth-mix">
            <RankedBars
              data={priority.slice(0, 5)}
              compact
              emptyMessage="Nothing to split yet."
              onSelect={drill ? (row) => drill({ title: `${row.name} priority`, subtitle: basisLine, tasks: scoped.filter((t) => (t.priority ?? "No priority") === row.name) }) : undefined}
            />
          </Panel>
          <Panel title="T-shirt size" subtitle="tasks" help="size" className="p-4" testId="dashboard-size-mix">
            <RankedBars
              data={sizes}
              compact
              emptyMessage="No task has a size yet."
              onSelect={drill ? (row) => drill({ title: row.name === "No size" ? "No size" : `Size ${row.name}`, subtitle: basisLine, tasks: scoped.filter((t) => (t.size ?? "No size") === row.name) }) : undefined}
            />
          </Panel>
        </div>
      </div>

      {/* Where the work came from, and what it was made of. Asset types is
          twenty categories and cannot be a stacked bar — half of them become
          slivers, and a slice too thin to hover is a category nobody can ask
          about — so it takes the map and two thirds of the row. The column
          beside it sets the height and the map scales to whatever that comes
          to, rather than the row being as tall as a map wants to be. */}
      <div className="grid gap-3 xl:grid-cols-3" data-testid="dashboard-shares">
        {/* A grid, not a flex column: every Panel is `h-full` so that a panel
            given a column span fills it, and in a flex column that height wins
            against `flex-1` and the first panel eats the lot. Grid rows size
            the panels instead, and `h-full` then means the row it is in. */}
        {/* What is true right now, beside what the period was made of: two
            rows of big figures, so the morning's four numbers read at a glance. */}
        <OperationsStrip
          asOf={ops.asOf}
          items={operationsItems}
          layout="grid"
          onSelect={
            drill
              ? (key) => {
                  const item = operationsItems.find((i) => i.key === key);
                  const tasks = key === "overdue" ? ops.overdue : key === "week" ? ops.dueThisWeek : key === "unallocated" ? ops.unallocated : ops.blocked;
                  drill({ title: item ? `${item.label[0]!.toUpperCase()}${item.label.slice(1)}` : "Tasks", subtitle: `As of today · ${item?.hint ?? ""}`, tasks });
                }
              : undefined
          }
        />
        {/* The one split that cannot answer in tasks: one task holds three
            types, so a count of tasks by type does not add up to the tasks
            there are. Reading the page in tasks, this stays in units and the
            subtitle says so rather than the panel disappearing. */}
        <Panel
          title="Asset types"
          subtitle={
            byEffort
              ? `${formatHours(effortTotal)} across ${mixEffort.length} rated types · area is effort`
              : `${formatCount(mixUnits)} units across ${mix.length} types · area is units${measure === "tasks" ? " — one task can hold several" : ""}`
          }
          className="p-4 xl:col-span-2"
          bodyClassName="flex min-h-0 flex-1 flex-col"
          help="assetTypes"
          testId="dashboard-asset-mix"
        >
          <TreemapChart
            data={byEffort ? mixEffort : mix}
            totalLabel={byEffort ? "hours" : "units"}
            format={byEffort ? formatHours : formatCount}
            emptyMessage={byEffort ? "Nothing in this period has a rate to weigh it by." : "No deliverables in this period."}
            testId="dashboard-asset-treemap"
            // Units or hours of this type alone, as the map weighs it (units when the page reads tasks).
            onSelect={
              drill
                ? (row) =>
                    drill({
                      title: row.name,
                      subtitle: `${basisLine} · tasks with this asset type`,
                      tasks: assetTypeTasks(facts.tasks, scopedAssets, row.name),
                      amount: amountOfLines(
                        scopedAssets.filter((a) => a.type === row.name),
                        byEffort ? "effort" : "assets",
                        rates,
                      ),
                    })
                : undefined
            }
            className="min-h-0 flex-1"
          />
        </Panel>
      </div>

      {/* What kind of work it was: the deliverables as a profile across work types. */}
      <WorkTypeProfilePanel facts={facts} report={report} rates={rates} measure={measure} workTypes={props.workTypes} />

      {/* Who is carrying it: on the Workload tab for those signed in; the public link has no tab, so here. */}
      {!props.links && <WorkloadSection {...props} />}

      {/* How the work moves: speed, punctuality, rework, backlog and waits. */}
      <FlowSection {...props} />

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <CoverageNote lines={coverageLines} />
        <p className="text-2xs text-muted-foreground">
          {prefs.teamIds && (
            <>
              <button type="button" onClick={() => set({ teamIds: null })} className="font-medium text-foreground/80 underline-offset-4 hover:underline">
                Clear the {prefs.teamIds.length}-team filter
              </button>
            </>
          )}
        </p>
      </div>
    </div>
  );
}

