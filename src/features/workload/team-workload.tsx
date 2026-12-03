"use client";

import * as React from "react";
import { DynamicIcon } from "@/components/shared/dynamic-icon";
import type { Team } from "@/domain";
import { colorClasses } from "@/lib/colors";
import { cn } from "@/lib/utils";
import { historyFor, useHistoryKind, useTeamWorkload } from "./hooks";
import { workloadTeams } from "./workload-data";
import { HoursLeft, WorkloadGaugeCard, WorkloadGaugeSkeleton } from "./workload-gauge-view";
import { HistoryKindToggle } from "./workload-history-line";

/**
 * The team page's workload: the team's gauge, what makes it up and its history,
 * the same figures as its card on the dashboard. Teams the gauge leaves out
 * (archived, or the built-in Admin team) show nothing.
 */
export function TeamWorkload({ team, className }: { team: Team; className?: string }) {
  if (workloadTeams([team]).length === 0) return null;
  return <TeamWorkloadCard team={team} className={className} />;
}

function TeamWorkloadCard({ team, className }: { team: Team; className?: string }) {
  const { gauge, inputs, failed, freshness } = useTeamWorkload(team.id);
  const [kind, setKind] = useHistoryKind();
  const points = React.useMemo(() => (inputs ? historyFor(inputs, { kind: "team", teamId: team.id }, kind) : []), [inputs, team.id, kind]);
  if (failed) return null;
  if (!gauge) return <WorkloadGaugeSkeleton wide className={className} testId="team-workload-loading" />;
  const members = gauge.people.length;
  return (
    <WorkloadGaugeCard
      gauge={gauge}
      title="Current workload"
      subtitle={
        <>
          {members} {members === 1 ? "member" : "members"} · <HoursLeft gauge={gauge} /> available
        </>
      }
      icon={
        <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg", colorClasses(team.color).soft)}>
          <DynamicIcon name={team.icon} className="size-4" />
        </span>
      }
      history={{ points, kind, control: <HistoryKindToggle kind={kind} onChange={setKind} /> }}
      wide
      live={freshness}
      className={className}
      testId="team-workload"
    />
  );
}
