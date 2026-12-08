import { describe, expect, it } from "vitest";
import type { TrackerAssetMapping, TrackerColumn } from "@/domain";
import { doneCellValue, doneRuleOf, isDoneCell } from "@/domain";

/** What counts as done in a sheet's Done column (v0.208.0): a tick, done words, your own words, or anything. */
const col = (type: TrackerColumn["type"], options?: string[]): TrackerColumn => ({ id: "d", name: "Done", type, width: 120, ...(options ? { options } : {}) }) as TrackerColumn;
const done = (rule?: TrackerAssetMapping["done"]["rule"], values: string[] = []): TrackerAssetMapping["done"] => ({ columnId: "d", values, ...(rule ? { rule } : {}) });

describe("what counts as done", () => {
  it("keeps the old reading when no rule is chosen", () => {
    expect(doneRuleOf(done(), col("checkbox"))).toBe("ticked");
    expect(doneRuleOf(done(), col("list", ["Draft", "Done"]))).toBe("values");
    expect(doneRuleOf(done(undefined, ["Ready"]), col("text"))).toBe("values");
    expect(doneRuleOf(done(), col("text"))).toBe("words");
    expect(isDoneCell("Delivered", col("text"), done())).toBe(true);
    expect(isDoneCell("✓", col("text"), done())).toBe(false);
  });

  it("reads a text column by each rule", () => {
    const text = col("text");
    for (const mark of ["✓", "✔", "x", "Yes"]) expect(isDoneCell(mark, text, done("ticked")), mark).toBe(true);
    expect(isDoneCell("Done", text, done("ticked"))).toBe(false);
    expect(isDoneCell("Approved", text, done("words"))).toBe(true);
    expect(isDoneCell("ok", text, done("words"))).toBe(false);
    expect(isDoneCell("shipped", text, done("values", ["Shipped", "OK"]))).toBe(true);
    expect(isDoneCell("Done", text, done("values", ["Shipped"]))).toBe(false);
    expect(isDoneCell("anything at all", text, done("filled"))).toBe(true);
    expect(isDoneCell("   ", text, done("filled"))).toBe(false);
    expect(isDoneCell(null, text, done("filled"))).toBe(false);
    // A checkbox is ticked or not, whatever the rule says.
    expect(isDoneCell(true, col("checkbox"), done("words"))).toBe(true);
    expect(isDoneCell(false, col("checkbox"), done("filled"))).toBe(false);
  });

  it("writes back the mark the rule reads, and nothing when a dropdown has none", () => {
    expect(doneCellValue(col("text"), done("ticked"))).toBe("✓");
    expect(doneCellValue(col("text"), done("words"))).toBe("Done");
    expect(doneCellValue(col("text"), done("values", ["Shipped", "OK"]))).toBe("Shipped");
    expect(doneCellValue(col("text"), done("filled"))).toBe("Done");
    expect(doneCellValue(col("checkbox"), done("words"))).toBe(true);
    expect(doneCellValue(col("list", ["Draft", "Approved"]), done("words"))).toBe("Approved");
    expect(doneCellValue(col("list", ["Draft"]), done("values"))).toBeNull();
    // What is written reads back as done.
    for (const rule of ["ticked", "words", "values", "filled"] as const) {
      const d = done(rule, ["Shipped"]);
      expect(isDoneCell(doneCellValue(col("text"), d), col("text"), d), rule).toBe(true);
    }
  });
});
