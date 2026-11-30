import { describe, expect, it } from "vitest";
import { isEmptyValue, type BoardColumn, type ColumnValue } from "@/domain";
import { displayValue } from "@/services/column-display";

const column = { id: "c", boardId: "b", name: "Brief", type: "LINK", settings: { kind: "none" }, position: 0, width: 170, hidden: false } as unknown as BoardColumn;

describe("a Links cell pointing into the app", () => {
  const toBoard: ColumnValue = { type: "LINK", url: "", text: null, target: { kind: "board", id: "secret" } };

  it("is a value, though it has no address", () => {
    expect(isEmptyValue(toBoard)).toBe(false);
    expect(isEmptyValue({ type: "LINK", url: "", text: null })).toBe(true);
    expect(isEmptyValue({ type: "LINK", url: "", text: null, target: null })).toBe(true);
  });

  it("reads out only its kind where there is no reader to look the name up for (exports, the activity log)", () => {
    expect(displayValue(column, toBoard, [])).toBe("#board");
    expect(displayValue(column, { type: "LINK", url: "https://example.com", text: "Brief" }, [])).toBe("https://example.com");
  });
});
