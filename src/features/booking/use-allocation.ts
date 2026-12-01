"use client";

import { useMutation, useMutationState, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import type { Board } from "@/domain";
import { useCurrentUser } from "@/features/auth/auth-context";
import { useBoardContext } from "@/features/boards/board-context";
import { useServices } from "@/features/data/data-context";
import { askLeaveIntake } from "@/features/booking/leave-intake-confirm";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { canViewBoard } from "@/lib/permissions/permissions";
import { queryKeys } from "@/lib/query/keys";
import { publishDataChange } from "@/lib/realtime/local-realtime";
import type { ColorToken } from "@/domain";

/** Every allocation, from the row, the selection or the panel, carries this key and `{ itemIds, boardId }`; the request lands in the board's landing group. */
export const ALLOCATE_KEY = ["allocate"] as const;

/**
 * The requests on their way to another board, and where each is going.
 *
 * Allocating takes a moment — the task is moved, its values carried and the
 * board read again — and until it lands the row would sit there as if nothing
 * had been asked of it. Read off the mutation cache rather than one row's own
 * mutation, so every row a bulk allocation touches knows it is moving.
 */
export function useMovingItems(): ReadonlyMap<string, string> {
  const pending = useMutationState({
    filters: { mutationKey: ALLOCATE_KEY, status: "pending" },
    select: (mutation) => mutation.state.variables as { itemIds: string[]; boardId: string } | undefined,
  });
  return React.useMemo(() => {
    const moving = new Map<string, string>();
    for (const vars of pending) if (vars) for (const id of vars.itemIds) moving.set(id, vars.boardId);
    return moving;
  }, [pending]);
}

/** A board a request can be sent to, under the team that owns it. */
export interface AllocationTarget {
  team: { id: string; name: string; color: ColorToken; icon: string } | null;
  boards: Board[];
}

/**
 * Placing requests with a team, from wherever a manager is looking at them.
 *
 * The detail panel has had this since bookings existed, and it is the right
 * place for one request being read carefully. It is the wrong place for a
 * morning's queue: twenty requests meant twenty panels opened and closed to
 * make twenty one-word decisions. The same move belongs on the row and on the
 * selection, which is where a manager actually is.
 *
 * Allocating *moves* the request onto the chosen board — nothing is copied and
 * nothing is linked, so the task the team works on is the one the stakeholder
 * booked, and it carries its own progress back to the portal.
 */
export function useAllocation() {
  const { board, canEdit, openItem } = useBoardContext();
  const ws = useWorkspace();
  const user = useCurrentUser();
  const services = useServices();
  const queryClient = useQueryClient();
  const router = useRouter();

  const allocate = useMutation({
    mutationKey: ALLOCATE_KEY,
    mutationFn: async ({ itemIds, boardId }: { itemIds: string[]; boardId: string }) => {
      // One request at a time: the service moves an item and rewrites its
      // group, and a failure halfway through should leave the ones that
      // worked where they were sent rather than rolling the lot back.
      const results = [];
      for (const id of itemIds) results.push(await services.booking.allocate(id, boardId, user.id));
      return { target: results[0]!.board, count: results.length, first: results[0]!.item };
    },
    onSuccess: async ({ target, count, first }) => {
      // Whatever was allocated has left this board, so a panel showing one of
      // them has nothing left to show.
      openItem(null);
      publishDataChange({ kinds: ["items", "links", "board"] });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.boardSnapshot(board.id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.boardSnapshot(target.id) }),
        // The sidebar counts on both boards: one less here, more there.
        queryClient.invalidateQueries({ queryKey: queryKeys.boardItemCount(board.id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.boardItemCount(target.id) }),
      ]);
      // Open goes to the task, or to the board when several went.
      toast.success(`${count === 1 ? "Allocated" : `${count} requests allocated`} to ${target.name}`, {
        action: { label: "Open", onClick: () => router.push(ws.boardPath(target, count === 1 ? { itemId: first.id } : undefined)) },
      });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not allocate the request"),
  });

  /** Every board a request can be sent to, grouped by the team that owns it. */
  const targets = React.useMemo<AllocationTarget[]>(() => {
    const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);
    const teams = ws.teams
      .filter((team) => team.archivedAt === null && !team.system)
      .sort(byName)
      .map((team) => ({
        team: { id: team.id, name: team.name, color: team.color, icon: team.icon },
        boards: ws.boardsForTeam(team.id).filter((b) => !b.system && canViewBoard(ws.permissions, b)).sort(byName),
      }))
      .filter((group) => group.boards.length > 0);
    const loose = ws.boards.filter((b) => b.archivedAt === null && !b.system && !b.teamId && canViewBoard(ws.permissions, b)).sort(byName);
    return loose.length > 0 ? [...teams, { team: null, boards: loose }] : teams;
  }, [ws]);

  /**
   * Only the allocation queue allocates, and only somebody who may edit it.
   * The entry stays in place even with nowhere to send a request, so the menu
   * does not change shape under the cursor; it is shown blocked instead.
   */
  const available = board.system === "TASK_ALLOCATION" && canEdit;
  /**
   * No board to send a request to. Not a wait: the workspace's boards are
   * loaded before any board renders, so an empty list is the answer. This
   * used to read as "still loading" and spun for ever.
   */
  const empty = targets.length === 0;

  /**
   * Allocating takes a request out of Booked by Form for good, so it is asked
   * first: its own words, not a group move's. Requests already elsewhere on
   * the queue go without a question.
   */
  const { model } = useBoardContext();
  const confirmed = React.useMemo(
    () => ({
      ...allocate,
      mutate: (vars: { itemIds: string[]; boardId: string }) => {
        const leaving = vars.itemIds.filter((id) => model.intakeGroupId && model.itemById.get(id)?.groupId === model.intakeGroupId).length;
        if (leaving === 0) return allocate.mutate(vars);
        const to = ws.boardById(vars.boardId)?.name ?? "that board";
        void askLeaveIntake({ kind: "allocate", count: vars.itemIds.length, to }).then((yes) => {
          if (yes) allocate.mutate(vars);
        });
      },
    }),
    [allocate, model, ws],
  );

  return { available, empty, targets, allocate: confirmed, pending: allocate.isPending };
}
