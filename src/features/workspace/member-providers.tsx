"use client";

import { PersonCardProvider } from "@/components/shared/user-avatar";
import type { Workspace } from "@/domain";
import { AssetDueConfirm } from "@/features/boards/asset-due-confirm";
import { DateSyncConfirm } from "@/features/boards/date-sync-confirm";
import { LeaveIntakeConfirm } from "@/features/booking/leave-intake-confirm";
import { renderPersonCard } from "@/features/members/person-card";
import { WorkspaceProvider } from "@/features/workspace/workspace-context";

/**
 * What a page needs around it to open the app's own task panel for a member:
 * the workspace, person cards, and the two confirms a task's edits can raise.
 * The app's shell sits inside it; so does the portal's signed-in view, which
 * has no shell.
 */
export function MemberProviders({ workspace, children, fallback }: { workspace: Workspace; children: React.ReactNode; /** Shown while the workspace is first read. */ fallback?: React.ReactNode }) {
  return (
    <WorkspaceProvider workspace={workspace} fallback={fallback}>
      <PersonCardProvider value={renderPersonCard}>
        {children}
        <LeaveIntakeConfirm />
        <DateSyncConfirm />
        <AssetDueConfirm />
      </PersonCardProvider>
    </WorkspaceProvider>
  );
}
