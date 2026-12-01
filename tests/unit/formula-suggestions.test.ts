import { describe, expect, it } from "vitest";
import { FORMULA_FUNCTIONS, FORMULA_FUNCTION_HINTS, FORMULA_REF_COLORS, formulaRefSpans, formulaSuggestions } from "@/domain";

/** The functions offered while a formula is typed, as Excel offers them (v0.187.0). */
const at = (text: string) => formulaSuggestions(text, text.length);

describe("formula suggestions", () => {
  it("offers every function right after the =", () => {
    expect(at("=")).toEqual({ start: 1, matches: [...FORMULA_FUNCTIONS] });
    expect(at("  =")).toEqual({ start: 3, matches: [...FORMULA_FUNCTIONS] });
  });

  it("narrows to the functions the typed name starts, in any case", () => {
    expect(at("=S")).toEqual({ start: 1, matches: ["SUM"] });
    expect(at("=co")).toEqual({ start: 1, matches: ["COUNT", "COUNTA", "CONCAT"] });
    expect(at("=A1+av")).toEqual({ start: 4, matches: ["AVERAGE"] });
    expect(at("=IF(A1>2,ro")).toEqual({ start: 9, matches: ["ROUND"] });
    expect(at("=SUM(1, m")).toEqual({ start: 8, matches: ["MIN", "MAX"] });
  });

  it("offers nothing on a cell reference, a number, text, outside a formula, or with nothing typed after ( or ,", () => {
    expect(at("=A1")).toBeNull();
    expect(at("=12")).toBeNull();
    expect(at("=xyz")).toBeNull();
    expect(at("SU")).toBeNull();
    expect(at("=SUM(")).toBeNull();
    expect(at("=SUM(A1,")).toBeNull();
  });

  it("reads up to the caret, so a name in the middle is suggested too", () => {
    expect(formulaSuggestions("=MA+1", 3)).toEqual({ start: 1, matches: ["MAX"] });
  });

  it("colours each reference, a range as one, the same reference twice in one colour", () => {
    const spans = formulaRefSpans("=SUM(B2:C4)+$b$2*D1+b2+SUM(E:E)", 10);
    expect(spans.map((s) => [s.start, s.end])).toEqual([
      [5, 10],
      [12, 16],
      [17, 19],
      [20, 22],
      [27, 30],
    ]);
    expect(spans.map((s) => s.block)).toEqual([
      { top: 1, bottom: 3, left: 1, right: 2 },
      { top: 1, bottom: 1, left: 1, right: 1 },
      { top: 0, bottom: 0, left: 3, right: 3 },
      { top: 1, bottom: 1, left: 1, right: 1 },
      { top: 0, bottom: 9, left: 4, right: 4 },
    ]);
    const [range, b2, d1, again, column] = spans.map((s) => s.color);
    expect(new Set([range, b2, d1, column]).size).toBe(4);
    expect(again).toBe(b2);
    expect(spans[0]!.color).toBe(FORMULA_REF_COLORS[0]);
    // Text and function names are never coloured.
    expect(formulaRefSpans('="A1"&LOG10(2)', 5)).toEqual([]);
  });

  it("has a hint for every function", () => {
    for (const name of FORMULA_FUNCTIONS) expect(FORMULA_FUNCTION_HINTS[name].syntax.startsWith(`${name}(`)).toBe(true);
  });
});
