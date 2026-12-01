import { describe, expect, it } from "vitest";
import { evaluateFormulas, formulaBlocks, formulaToA1, formulaToStored, isFormula, shiftFormula, type TrackerColumn, type TrackerRow } from "@/domain";

/**
 * Sheet formulas (v0.187.0): typed with A1 references, stored with ids,
 * evaluated with the basics Excel has.
 */
const columns: Pick<TrackerColumn, "id">[] = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
const row = (id: string, cells: TrackerRow["cells"]): TrackerRow => ({ id, kind: "data", cells });

/** Evaluates `formula` in D1 of a sheet whose A1:C3 hold the given values. */
function calc(formula: string, grid: TrackerRow["cells"][] = [{ a: 1, b: 2, c: "x" }, { a: 3, b: "4", c: true }, { a: 5 }]): unknown {
  const rows = grid.map((cells, i) => row(`r${i + 1}`, cells));
  rows[0] = { ...rows[0]!, cells: { ...rows[0]!.cells, d: formulaToStored(formula, rows, columns) } };
  return evaluateFormulas(rows, columns)[0]!.cells.d;
}

describe("formula values", () => {
  it("arithmetic, precedence, percent, unary minus and number-like text", () => {
    expect(calc("=1+2*3")).toBe(7);
    expect(calc("=(1+2)*3")).toBe(9);
    expect(calc("=2^3^2")).toBe(64);
    expect(calc("=-A1+B2")).toBe(3);
    expect(calc("=50%*A3")).toBe(2.5);
    expect(calc("=0.1+0.2")).toBe(0.3);
    expect(calc("=A1/0")).toBe("#DIV/0!");
    expect(calc("=C1+1")).toBe("#VALUE!");
    // An empty cell is 0.
    expect(calc("=B3+1")).toBe(1);
  });

  it("text, joining and comparing", () => {
    expect(calc('="Size "&A1&"x"&B1')).toBe("Size 1x2");
    expect(calc('="say ""hi"""')).toBe('say "hi"');
    expect(calc("=A1<B1")).toBe(true);
    expect(calc('=C1="X"')).toBe(true);
    expect(calc("=A1<>1")).toBe(false);
    expect(calc("=C2")).toBe(true);
  });

  it("the functions", () => {
    expect(calc("=SUM(A1:B3)")).toBe(15);
    expect(calc("=SUM(A1,A2,10)")).toBe(14);
    expect(calc("=sum(a1:a3)")).toBe(9);
    expect(calc("=AVERAGE(A1:A3)")).toBe(3);
    expect(calc("=AVERAGE(C1)")).toBe("#VALUE!");
    expect(calc("=MIN(A1:B3)")).toBe(1);
    expect(calc("=MAX(A1:B3)")).toBe(5);
    expect(calc("=COUNT(A1:C3)")).toBe(5);
    expect(calc("=COUNTA(A1:C3)")).toBe(7);
    expect(calc('=IF(A2>2,"big","small")')).toBe("big");
    expect(calc("=IF(A1>2,1)")).toBe(false);
    expect(calc("=ROUND(2.345,2)")).toBe(2.35);
    expect(calc("=ROUND(-2.5)")).toBe(-3);
    expect(calc("=ABS(-4)")).toBe(4);
    expect(calc("=CONCAT(A1:B1,\"-\",C1)")).toBe("12-x");
    expect(calc("=NOPE(1)")).toBe("#NAME?");
    expect(calc("=SUM(1;2)")).toBe(3);
  });

  it("whole columns, and a formula reading itself", () => {
    expect(calc("=SUM(A:A)")).toBe(9);
    expect(calc("=D1+1")).toBe("#CYCLE!");
    expect(calc("=SUM(D:D)")).toBe("#CYCLE!");
  });

  it("formulas reading formulas, and errors carried along", () => {
    const rows = [row("r1", { a: 2 }), row("r2", {}), row("r3", {})];
    rows[1] = row("r2", { a: formulaToStored("=A1*10", rows, columns) });
    rows[2] = row("r3", { a: formulaToStored("=A2+A1", rows, columns), b: formulaToStored("=A1/0", rows, columns), c: formulaToStored("=B3+1", rows, columns) });
    const out = evaluateFormulas(rows, columns);
    expect(out.map((r) => r.cells.a)).toEqual([2, 20, 22]);
    expect(out[2]!.cells.b).toBe("#DIV/0!");
    expect(out[2]!.cells.c).toBe("#DIV/0!");
    // A task's assets read an error as an empty cell.
    expect(evaluateFormulas(rows, columns, { errorsAsEmpty: true })[2]!.cells).toEqual({ a: 22 });
  });

  it("what can't be read is an error, not a crash", () => {
    for (const bad of ["=", "=1+", "=SUM(", '="open', "=1 2", "=A1:", "=)"]) expect(String(calc(bad))).toMatch(/^#|^=$/);
    expect(calc("=Z9")).toBe("#REF!");
    expect(isFormula("=")).toBe(false);
    expect(isFormula("= 1")).toBe(true);
    expect(isFormula("1=1")).toBe(false);
  });
});

describe("references follow their cells", () => {
  const rows = [row("r1", {}), row("r2", {}), row("r3", {})];

  it("stores ids and reads back as typed, $ included", () => {
    const stored = formulaToStored("=SUM($A$1:B2)+c3*2+SUM(B:$C)", rows, columns);
    expect(stored).toBe("=SUM([[a|r1|cr]]:[[b|r2|]])+[[c|r3|]]*2+SUM([[b|*|]]:[[c|*|c]])");
    expect(formulaToA1(stored, rows, columns)).toBe("=SUM($A$1:B2)+C3*2+SUM(B:$C)");
    // In a workbook, below its row of column names.
    expect(formulaToA1(stored, rows, columns, 1)).toBe("=SUM($A$2:B3)+C4*2+SUM(B:$C)");
  });

  it("never reads a reference inside text or a function's name", () => {
    expect(formulaToStored('="A1"&LOG10(2)', rows, columns)).toBe('="A1"&LOG10(2)');
  });

  it("follows rows and columns when they move, and reads #REF! once they are deleted", () => {
    const stored = formulaToStored("=A1+B3", rows, columns);
    const moved = [rows[2]!, rows[0]!, rows[1]!];
    const swapped = [columns[1]!, columns[0]!, columns[2]!, columns[3]!];
    expect(formulaToA1(stored, moved, swapped)).toBe("=B2+A1");
    expect(formulaToA1(stored, [rows[0]!, rows[1]!], columns)).toBe("=A1+#REF!");
    expect(evaluateFormulas([row("r1", { a: 1, d: stored }), row("r2", {})], columns)[0]!.cells.d).toBe("#REF!");
  });

  it("past the sheet is #REF! when typed", () => {
    expect(formulaToStored("=A9+E1", rows, columns)).toBe("=#REF!+#REF!");
  });

  it("shifts as fill does, keeping $ parts", () => {
    const stored = formulaToStored("=A1+$B1+C$1+$D$1", rows, columns);
    expect(formulaToA1(shiftFormula(stored, rows, columns, 1, 0), rows, columns)).toBe("=A2+$B2+C$1+$D$1");
    expect(formulaToA1(shiftFormula(stored, rows, columns, 0, 1), rows, columns)).toBe("=B1+$B1+D$1+$D$1");
    expect(formulaToA1(shiftFormula(stored, rows, columns, 5, 0), rows, columns)).toBe("=#REF!+#REF!+C$1+$D$1");
  });

  it("knows which cells a formula reads", () => {
    const stored = formulaToStored("=SUM(A1:B2)+C3+SUM(D:D)", rows, columns);
    expect(formulaBlocks(stored, rows, columns)).toEqual([
      { top: 0, bottom: 1, left: 0, right: 1 },
      { top: 2, bottom: 2, left: 2, right: 2 },
      { top: 0, bottom: 2, left: 3, right: 3 },
    ]);
  });
});
