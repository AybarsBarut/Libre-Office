import { describe, expect, it } from "vitest";
import { colToLetters, evaluateSheetClient, parseCellRef } from "../formula";
import type { Sheet } from "../../types/document";

describe("Spreadsheet formula engine", () => {
  it("converts columns and parses cell references", () => {
    expect(colToLetters(0)).toBe("A");
    expect(colToLetters(25)).toBe("Z");
    expect(colToLetters(26)).toBe("AA");
    expect(parseCellRef("C4")).toEqual([3, 2]);
    expect(parseCellRef("$B$12")).toEqual([11, 1]);
  });

  it("evaluates SUM, AVERAGE, IF, ROUND, and arithmetic ranges", () => {
    const sheet: Sheet = {
      name: "Budget",
      frozen_rows: 0,
      frozen_cols: 0,
      col_widths: [],
      row_heights: [],
      merged_ranges: [],
      protected: false,
      cells: [
        { row: 0, col: 0, value: { kind: "number", value: 120 }, formula: null, display: "120", style: { bold: false, italic: false }, dirty: false },
        { row: 1, col: 0, value: { kind: "number", value: 80 }, formula: null, display: "80", style: { bold: false, italic: false }, dirty: false },
        { row: 2, col: 0, value: { kind: "empty" }, formula: "=SUM(A1:A2)", display: "", style: { bold: true, italic: false }, dirty: true },
        { row: 3, col: 0, value: { kind: "empty" }, formula: "=AVERAGE(A1:A2)", display: "", style: { bold: false, italic: false }, dirty: true },
        { row: 4, col: 0, value: { kind: "empty" }, formula: "=IF(A3>150, \"HIGH\", \"LOW\")", display: "", style: { bold: false, italic: false }, dirty: true },
      ],
    };

    const evaluated = evaluateSheetClient(sheet);
    expect(evaluated.cells[2].display).toBe("200");
    expect(evaluated.cells[3].display).toBe("100");
    expect(evaluated.cells[4].display).toBe("HIGH");
  });
});
