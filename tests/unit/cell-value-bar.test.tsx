import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { TrackerColumn, TrackerColumnType, TrackerRow, User } from "@/domain";
import { CellValueBar, type CellValueBarProps } from "@/features/trackers/cell-value-bar";

const now = "2026-12-01T00:00:00.000Z";
const person = (id: string, name: string): User => ({ id, email: `${id}@rmit.local`, firstName: name, lastName: "", displayName: name, avatarUrl: null, jobTitle: null, department: null, timezone: "Asia/Ho_Chi_Minh", deactivatedAt: null, createdAt: now, updatedAt: now });
const users = [person("u-duc", "Duc"), person("u-tuyet", "Tuyet")];

const col = (type: TrackerColumnType, extra: Partial<TrackerColumn> = {}): TrackerColumn => ({ id: `c-${type}`, name: type.toUpperCase(), type, width: 120, ...extra });
const data = (cells: TrackerRow["cells"]): TrackerRow => ({ id: "r1", kind: "data", cells });

function bar(props: Partial<CellValueBarProps> & Pick<CellValueBarProps, "column" | "row">) {
  const handlers = { onWrite: vi.fn(), onLabel: vi.fn(), onAddOption: vi.fn(), onDone: vi.fn() };
  const view = render(<CellValueBar address="C3" canEdit users={users} {...handlers} {...props} />);
  return { ...handlers, ...view };
}

describe("cell value bar", () => {
  it("says to pick a cell when nothing is picked", () => {
    bar({ address: null, column: null, row: null });
    expect(screen.getByTestId("cell-value-bar")).toHaveTextContent("Pick a cell");
  });

  it("shows the address and column, and keeps a typed text on Enter, for that cell", async () => {
    const { onWrite, onDone } = bar({ column: col("text"), row: data({ "c-text": "Traffic" }) });
    expect(screen.getByTestId("cell-value-address")).toHaveTextContent("C3");
    const input = screen.getByTestId("cell-value-input");
    expect(input).toHaveValue("Traffic");
    await userEvent.clear(input);
    await userEvent.type(input, "Leads{Enter}");
    expect(onWrite).toHaveBeenCalledTimes(1);
    expect(onWrite).toHaveBeenCalledWith("r1", "c-text", "Leads");
    expect(onDone).toHaveBeenCalled();
  });

  it("puts the value back on Escape and writes nothing", async () => {
    const { onWrite } = bar({ column: col("text"), row: data({ "c-text": "Traffic" }) });
    const input = screen.getByTestId("cell-value-input");
    await userEvent.type(input, " more{Escape}");
    expect(input).toHaveValue("Traffic");
    input.blur();
    expect(onWrite).not.toHaveBeenCalled();
  });

  it("keeps what was typed when another cell is picked before the field hears its blur", async () => {
    const { onWrite, rerender } = bar({ column: col("text"), row: data({ "c-text": "Traffic" }) });
    await userEvent.type(screen.getByTestId("cell-value-input"), "!");
    const other: TrackerRow = { id: "r2", kind: "data", cells: { "c-text": "Other" } };
    rerender(<CellValueBar address="C4" column={col("text")} row={other} canEdit users={users} onWrite={onWrite} onLabel={vi.fn()} onAddOption={vi.fn()} onDone={vi.fn()} />);
    expect(onWrite).toHaveBeenCalledWith("r1", "c-text", "Traffic!");
    expect(onWrite).not.toHaveBeenCalledWith("r2", expect.anything(), expect.anything());
  });

  it("is read-only for someone who cannot edit", () => {
    bar({ column: col("text"), row: data({ "c-text": "Traffic" }), canEdit: false });
    expect(screen.getByTestId("cell-value-input")).toHaveAttribute("readonly");
  });

  it("edits a number as typed, raw rather than formatted", async () => {
    const { onWrite } = bar({ column: col("number"), row: data({ "c-number": 1250 }) });
    const input = screen.getByTestId("cell-value-input");
    expect(input).toHaveValue("1250");
    expect(input).toHaveAttribute("inputmode", "decimal");
    await userEvent.clear(input);
    await userEvent.type(input, "1300{Enter}");
    expect(onWrite).toHaveBeenCalledWith("r1", "c-number", "1300");
  });

  it("offers a dropdown's chips and writes the one picked", async () => {
    const { onWrite } = bar({ column: col("list", { options: ["BRIEFED", "IN PROGRESS"] }), row: data({ "c-list": "BRIEFED" }) });
    expect(screen.getByTestId("cell-value-bar")).toHaveAttribute("data-type", "list");
    await userEvent.click(screen.getByTestId("cell-value-list"));
    await userEvent.click(screen.getByRole("option", { name: /IN PROGRESS/ }));
    expect(onWrite).toHaveBeenCalledWith("r1", "c-list", "IN PROGRESS");
    expect(screen.queryByTestId("chip-picker")).not.toBeInTheDocument();
  });

  it("adds a typed value to the dropdown", async () => {
    const { onWrite, onAddOption } = bar({ column: col("list", { options: ["BRIEFED"] }), row: data({}) });
    await userEvent.click(screen.getByTestId("cell-value-list"));
    await userEvent.type(screen.getByLabelText("Search options"), "ON HOLD");
    await userEvent.click(screen.getByTestId("chip-add-option"));
    expect(onAddOption).toHaveBeenCalledWith("ON HOLD");
    expect(onWrite).toHaveBeenCalledWith("r1", "c-list", "ON HOLD");
  });

  it("picks people and writes their ids", async () => {
    const { onWrite } = bar({ column: col("person"), row: data({}) });
    await userEvent.click(screen.getByTestId("cell-value-people"));
    expect(screen.getByTestId("people-picker")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("option", { name: /Tuyet/ }));
    await userEvent.click(screen.getByTestId("people-picker-done"));
    expect(onWrite).toHaveBeenCalledWith("r1", "c-person", "u-tuyet");
    expect(screen.queryByTestId("people-picker")).not.toBeInTheDocument();
  });

  it("ticks a checkbox", async () => {
    const { onWrite } = bar({ column: col("checkbox"), row: data({ "c-checkbox": false }) });
    await userEvent.click(screen.getByTestId("cell-value-checkbox"));
    expect(onWrite).toHaveBeenCalledWith("r1", "c-checkbox", "true");
  });

  it("shows a date and opens a calendar for it", async () => {
    bar({ column: col("date"), row: data({ "c-date": "2026-12-05" }) });
    const button = screen.getByTestId("cell-value-date");
    expect(button).toHaveTextContent("05/12/2026");
    await userEvent.click(button);
    expect(await screen.findByTestId("date-picker")).toBeInTheDocument();
  });

  it("renames a band row", async () => {
    const { onLabel, onWrite } = bar({ column: col("text"), row: { id: "s1", kind: "section", label: "Display", cells: {} } });
    expect(screen.getByTestId("cell-value-bar")).toHaveAttribute("data-type", "band");
    const input = screen.getByLabelText("Band name");
    await userEvent.clear(input);
    await userEvent.type(input, "Social{Enter}");
    expect(onLabel).toHaveBeenCalledWith("s1", "Social");
    expect(onWrite).not.toHaveBeenCalled();
  });
});
