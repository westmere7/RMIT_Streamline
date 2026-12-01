import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { TrackerColumn, TrackerColumnType, TrackerRow, User } from "@/domain";
import { type BarCell, CellValueBar, type CellValueBarProps, readSelection } from "@/features/trackers/cell-value-bar";

const now = "2026-12-01T00:00:00.000Z";
const person = (id: string, name: string): User => ({ id, email: `${id}@rmit.local`, firstName: name, lastName: "", displayName: name, avatarUrl: null, jobTitle: null, department: null, timezone: "Asia/Ho_Chi_Minh", deactivatedAt: null, createdAt: now, updatedAt: now });
const users = [person("u-duc", "Duc"), person("u-tuyet", "Tuyet")];

const col = (type: TrackerColumnType, extra: Partial<TrackerColumn> = {}): TrackerColumn => ({ id: `c-${type}`, name: type.toUpperCase(), type, width: 120, ...extra });
const data = (cells: TrackerRow["cells"], id = "r1"): TrackerRow => ({ id, kind: "data", cells });
/** One cell: a row holding `value` in `column`. */
const one = (column: TrackerColumn, value: TrackerRow["cells"][string] | undefined, rowId = "r1"): BarCell => ({ row: data(value === undefined ? {} : { [column.id]: value }, rowId), column });

function bar(props: Partial<CellValueBarProps>) {
  const handlers = { onWrite: vi.fn(), onLabel: vi.fn(), onAddOption: vi.fn(), onDone: vi.fn() };
  const view = render(<CellValueBar address="C3" cells={[]} band={null} canEdit users={users} {...handlers} {...props} />);
  return { ...handlers, ...view };
}

describe("cell value bar: one cell", () => {
  it("says to pick a cell when nothing is picked", () => {
    bar({ address: null });
    expect(screen.getByTestId("cell-value-bar")).toHaveTextContent("Pick a cell");
  });

  it("shows the address and column, and keeps a typed text on Enter, for that cell", async () => {
    const { onWrite, onDone } = bar({ cells: [one(col("text"), "Traffic")] });
    expect(screen.getByTestId("cell-value-address")).toHaveTextContent("C3");
    const input = screen.getByTestId("cell-value-input");
    expect(input).toHaveValue("Traffic");
    await userEvent.clear(input);
    await userEvent.type(input, "Leads{Enter}");
    expect(onWrite).toHaveBeenCalledTimes(1);
    expect(onWrite).toHaveBeenCalledWith([{ rowId: "r1", columnId: "c-text" }], "Leads");
    expect(onDone).toHaveBeenCalled();
  });

  it("puts the value back on Escape and writes nothing", async () => {
    const { onWrite } = bar({ cells: [one(col("text"), "Traffic")] });
    const input = screen.getByTestId("cell-value-input");
    await userEvent.type(input, " more{Escape}");
    expect(input).toHaveValue("Traffic");
    input.blur();
    expect(onWrite).not.toHaveBeenCalled();
  });

  it("keeps what was typed when another cell is picked before the field hears its blur", async () => {
    const { onWrite, rerender } = bar({ cells: [one(col("text"), "Traffic")] });
    await userEvent.type(screen.getByTestId("cell-value-input"), "!");
    rerender(<CellValueBar address="C4" cells={[one(col("text"), "Other", "r2")]} band={null} canEdit users={users} onWrite={onWrite} onLabel={vi.fn()} onAddOption={vi.fn()} onDone={vi.fn()} />);
    expect(onWrite).toHaveBeenCalledWith([{ rowId: "r1", columnId: "c-text" }], "Traffic!");
    expect(onWrite).toHaveBeenCalledTimes(1);
  });

  it("is read-only for someone who cannot edit", () => {
    bar({ cells: [one(col("text"), "Traffic")], canEdit: false });
    expect(screen.getByTestId("cell-value-input")).toHaveAttribute("readonly");
  });

  it("edits a number as typed, raw rather than formatted", async () => {
    const { onWrite } = bar({ cells: [one(col("number"), 1250)] });
    const input = screen.getByTestId("cell-value-input");
    expect(input).toHaveValue("1250");
    expect(input).toHaveAttribute("inputmode", "decimal");
    await userEvent.clear(input);
    await userEvent.type(input, "1300{Enter}");
    expect(onWrite).toHaveBeenCalledWith([{ rowId: "r1", columnId: "c-number" }], "1300");
  });

  it("offers a dropdown's chips and writes the one picked", async () => {
    const { onWrite } = bar({ cells: [one(col("list", { options: ["BRIEFED", "IN PROGRESS"] }), "BRIEFED")] });
    expect(screen.getByTestId("cell-value-bar")).toHaveAttribute("data-type", "list");
    await userEvent.click(screen.getByTestId("cell-value-list"));
    await userEvent.click(screen.getByRole("option", { name: /IN PROGRESS/ }));
    expect(onWrite).toHaveBeenCalledWith([{ rowId: "r1", columnId: "c-list" }], "IN PROGRESS");
    expect(screen.queryByTestId("chip-picker")).not.toBeInTheDocument();
  });

  it("adds a typed value to the dropdown", async () => {
    const { onWrite, onAddOption } = bar({ cells: [one(col("list", { options: ["BRIEFED"] }), undefined)] });
    await userEvent.click(screen.getByTestId("cell-value-list"));
    await userEvent.type(screen.getByLabelText("Search options"), "ON HOLD");
    await userEvent.click(screen.getByTestId("chip-add-option"));
    expect(onAddOption).toHaveBeenCalledWith(["c-list"], "ON HOLD");
    expect(onWrite).toHaveBeenCalledWith([{ rowId: "r1", columnId: "c-list" }], "ON HOLD");
  });

  it("picks people and writes their ids", async () => {
    const { onWrite } = bar({ cells: [one(col("person"), undefined)] });
    await userEvent.click(screen.getByTestId("cell-value-people"));
    expect(screen.getByTestId("people-picker")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("option", { name: /Tuyet/ }));
    await userEvent.click(screen.getByTestId("people-picker-done"));
    expect(onWrite).toHaveBeenCalledWith([{ rowId: "r1", columnId: "c-person" }], "u-tuyet");
    expect(screen.queryByTestId("people-picker")).not.toBeInTheDocument();
  });

  it("ticks a checkbox", async () => {
    const { onWrite } = bar({ cells: [one(col("checkbox"), false)] });
    await userEvent.click(screen.getByTestId("cell-value-checkbox"));
    expect(onWrite).toHaveBeenCalledWith([{ rowId: "r1", columnId: "c-checkbox" }], "true");
  });

  it("shows a date and opens a calendar for it", async () => {
    bar({ cells: [one(col("date"), "2026-12-05")] });
    const button = screen.getByTestId("cell-value-date");
    expect(button).toHaveTextContent("05/12/2026");
    await userEvent.click(button);
    expect(await screen.findByTestId("date-picker")).toBeInTheDocument();
  });

  it("renames a band row", async () => {
    const { onLabel, onWrite } = bar({ band: { id: "s1", kind: "section", label: "Display", cells: {} } });
    expect(screen.getByTestId("cell-value-bar")).toHaveAttribute("data-type", "band");
    const input = screen.getByLabelText("Sheet/asset header");
    await userEvent.clear(input);
    await userEvent.type(input, "Social{Enter}");
    expect(onLabel).toHaveBeenCalledWith("s1", "Social");
    expect(onWrite).not.toHaveBeenCalled();
  });

  it("shows a formula as typed, in any column, and writes the new one", async () => {
    const date = col("date");
    const { onWrite } = bar({ cells: [{ ...one(date, "2026-12-05"), formula: "=C2" }] });
    expect(screen.getByTestId("cell-value-bar")).toHaveAttribute("data-type", "formula");
    const input = screen.getByLabelText("DATE");
    expect(input).toHaveValue("=C2");
    await userEvent.clear(input);
    await userEvent.type(input, "=C3{Enter}");
    expect(onWrite).toHaveBeenCalledWith([{ rowId: "r1", columnId: "c-date" }], "=C3");
  });
});

describe("cell value bar: several cells", () => {
  const status = col("list", { options: ["BRIEFED", "IN PROGRESS", "DONE"] });
  const r1r2 = [{ rowId: "r1", columnId: "c-list" }, { rowId: "r2", columnId: "c-list" }];

  it("shows the one value several cells share, and an edit goes to all of them", async () => {
    const { onWrite } = bar({ address: "E3:E4", cells: [one(status, "BRIEFED"), one(status, "BRIEFED", "r2")] });
    expect(screen.getByTestId("cell-value-address")).toHaveTextContent("E3:E4");
    expect(screen.getByTestId("cell-value-label")).toHaveTextContent("LIST · 2 cells");
    expect(screen.getByTestId("cell-value-list")).toHaveTextContent("BRIEFED");
    await userEvent.click(screen.getByTestId("cell-value-list"));
    await userEvent.click(screen.getByRole("option", { name: /DONE/ }));
    expect(onWrite).toHaveBeenCalledWith(r1r2, "DONE");
  });

  it("says Multiple values when they differ, and a pick overrides them all", async () => {
    const { onWrite } = bar({ cells: [one(status, "BRIEFED"), one(status, "IN PROGRESS", "r2")] });
    expect(screen.getByTestId("cell-value-bar")).toHaveAttribute("data-mixed", "true");
    expect(screen.getByTestId("cell-value-list")).toHaveTextContent("Multiple values");
    await userEvent.click(screen.getByTestId("cell-value-list"));
    await userEvent.click(screen.getByRole("option", { name: /BRIEFED/ }));
    expect(onWrite).toHaveBeenCalledWith(r1r2, "BRIEFED");
  });

  it("over different texts, an untouched field writes nothing and a typed one overrides them all", async () => {
    const text = col("text");
    const { onWrite } = bar({ cells: [one(text, "Traffic"), one(text, "Awareness", "r2")] });
    const input = screen.getByTestId("cell-value-input");
    expect(input).toHaveValue("");
    expect(input).toHaveAttribute("placeholder", "Multiple values");
    await userEvent.click(input);
    await userEvent.keyboard("{Enter}");
    expect(onWrite).not.toHaveBeenCalled();
    await userEvent.type(input, "Leads{Enter}");
    expect(onWrite).toHaveBeenCalledWith([{ rowId: "r1", columnId: "c-text" }, { rowId: "r2", columnId: "c-text" }], "Leads");
  });

  it("shows a half-ticked box over mixed ticks, and a click ticks them all", async () => {
    const tick = col("checkbox");
    const { onWrite } = bar({ cells: [one(tick, true), one(tick, false, "r2")] });
    expect(screen.getByTestId("cell-value-checkbox")).toHaveAttribute("data-state", "indeterminate");
    await userEvent.click(screen.getByTestId("cell-value-checkbox"));
    expect(onWrite).toHaveBeenCalledWith([{ rowId: "r1", columnId: "c-checkbox" }, { rowId: "r2", columnId: "c-checkbox" }], "true");
  });

  it("over mixed people, picking nobody leaves them be", async () => {
    const people = col("person");
    const { onWrite } = bar({ cells: [one(people, "u-duc"), one(people, "u-tuyet", "r2")] });
    expect(screen.getByTestId("cell-value-people")).toHaveTextContent("Multiple values");
    await userEvent.click(screen.getByTestId("cell-value-people"));
    await userEvent.click(screen.getByTestId("people-picker-done"));
    expect(onWrite).not.toHaveBeenCalled();
  });

  it("two dropdown columns offer every option either has, and a new option goes to both", async () => {
    const stage = col("list", { id: "c-stage", name: "STAGE", options: ["Connect"] });
    const phase = col("list", { id: "c-phase", name: "PHASE", options: ["Convert"] });
    const { onAddOption, onWrite } = bar({ cells: [one(stage, "Connect"), { row: data({ "c-phase": "Convert" }), column: phase }] });
    expect(screen.getByTestId("cell-value-label")).toHaveTextContent("2 columns · 2 cells");
    await userEvent.click(screen.getByTestId("cell-value-list"));
    expect(screen.getByRole("option", { name: /Connect/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Convert/ })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Search options"), "Retain");
    await userEvent.click(screen.getByTestId("chip-add-option"));
    expect(onAddOption).toHaveBeenCalledWith(["c-stage", "c-phase"], "Retain");
    expect(onWrite).toHaveBeenCalledWith([{ rowId: "r1", columnId: "c-stage" }, { rowId: "r1", columnId: "c-phase" }], "Retain");
  });

  it("cells of different types are shown, never edited together", () => {
    bar({ cells: [one(col("text"), "Traffic"), one(col("date"), "2026-12-05")] });
    expect(screen.getByTestId("cell-value-bar")).toHaveAttribute("data-type", "mixed");
    expect(screen.getByTestId("cell-value-mixed-types")).toHaveTextContent("Multiple values");
    expect(screen.queryByTestId("cell-value-input")).not.toBeInTheDocument();
    expect(screen.queryByTestId("cell-value-date")).not.toBeInTheDocument();
  });

  it("reads a selection: one type and one value, a mix, or no type at all", () => {
    const text = col("text");
    expect(readSelection([one(text, "A"), one(text, "A", "r2")])).toMatchObject({ type: "text", value: "A", mixed: false });
    expect(readSelection([one(text, "A"), one(text, "B", "r2")])).toMatchObject({ type: "text", value: null, mixed: true });
    expect(readSelection([one(text, "A"), one(col("number"), 1)])).toMatchObject({ type: null, column: null, mixed: true });
    expect(readSelection([])).toMatchObject({ type: null, mixed: false });
  });
});
