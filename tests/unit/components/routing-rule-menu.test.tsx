import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SEED_WORKSPACE_ID } from "@/data/seed/seed-data";
import type { BookingServiceType } from "@/domain";
import { newServiceType } from "@/domain";
import { RoutingDialog } from "@/features/booking/editor/routing-dialog";
import { AppReady, createTestApp } from "../helpers/render-app";

/** A routing rule's right-click menu (v0.205.0): move, duplicate, delete, and Save keeps the result. */
describe("a routing rule's right-click menu", () => {
  it("moves, duplicates and deletes rules", { timeout: 30_000 }, async () => {
    const app = await createTestApp("danh");
    const board = (await app.data.services.repos.boards.listByWorkspace(SEED_WORKSPACE_ID)).find((b) => !b.system && !b.archivedAt)!;
    const service: BookingServiceType = {
      ...newServiceType("Design"),
      subServices: [
        { name: "Print", color: "blue" },
        { name: "Web", color: "violet" },
      ],
      routing: {
        enabled: true,
        rules: [
          { id: "r-print", workTypes: ["Print"], boardId: board.id },
          { id: "r-web", workTypes: ["Web"], boardId: board.id },
        ],
        otherwise: { kind: "allocation" },
      },
    };
    const onSave = vi.fn();
    await app.render(
      <AppReady>
        <RoutingDialog service={service} open onOpenChange={() => {}} onSave={onSave} />
      </AppReady>,
    );
    const user = userEvent.setup();
    const rules = () => screen.getAllByTestId("routing-rule");
    const picked = (rule: HTMLElement) => within(rule).getAllByRole("button", { pressed: true }).map((b) => b.textContent);
    expect(rules().map(picked)).toEqual([["Print"], ["Web"]]);

    fireEvent.contextMenu(rules()[1]!);
    expect(await screen.findByTestId("routing-menu-down")).toHaveAttribute("data-disabled");
    await user.click(screen.getByTestId("routing-menu-up"));
    expect(rules().map(picked)).toEqual([["Web"], ["Print"]]);

    fireEvent.contextMenu(rules()[0]!);
    await user.click(await screen.findByTestId("routing-menu-duplicate"));
    expect(rules().map(picked)).toEqual([["Web"], ["Web"], ["Print"]]);

    fireEvent.contextMenu(rules()[1]!);
    await user.click(await screen.findByTestId("routing-menu-delete"));
    expect(rules().map(picked)).toEqual([["Web"], ["Print"]]);

    await user.click(screen.getByRole("button", { name: /save/i }));
    const saved = onSave.mock.calls[0]![0].routing.rules as Array<{ id: string; workTypes: string[] }>;
    expect(saved.map((r) => r.workTypes)).toEqual([["Web"], ["Print"]]);
  });
});
