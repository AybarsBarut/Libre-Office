import { describe, expect, it } from "vitest";
import {
  buildPivotSheet,
  colToLetters,
  evaluateConditionalRule,
  evaluateSheetClient,
  evaluateWorkbookClient,
  parseCellRef,
  solveGoalSeek,
} from "../formula";
import type { CellData, ConditionalRule, Sheet } from "../../types/document";

function makeCell(
  row: number,
  col: number,
  val: string | number | boolean,
  formula: string | null = null,
): CellData {
  const value =
    formula !== null
      ? ({ kind: "empty" } as const)
      : typeof val === "number"
        ? ({ kind: "number", value: val } as const)
        : typeof val === "boolean"
          ? ({ kind: "bool", value: val } as const)
          : ({ kind: "text", value: val } as const);
  return {
    row,
    col,
    value,
    formula,
    display: formula ? "" : String(val),
    style: { bold: false, italic: false },
    dirty: formula !== null,
  };
}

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
        makeCell(0, 0, 120),
        makeCell(1, 0, 80),
        makeCell(2, 0, "", "=SUM(A1:A2)"),
        makeCell(3, 0, "", "=AVERAGE(A1:A2)"),
        makeCell(4, 0, "", '=IF(A3>150, "HIGH", "LOW")'),
      ],
    };

    const evaluated = evaluateSheetClient(sheet);
    expect(evaluated.cells[2].display).toBe("200");
    expect(evaluated.cells[3].display).toBe("100");
    expect(evaluated.cells[4].display).toBe("HIGH");
  });

  it("evaluates VLOOKUP, XLOOKUP, INDEX/MATCH, SUMIFS, COUNTIFS, AVERAGEIFS", () => {
    const sheet: Sheet = {
      name: "Sales",
      frozen_rows: 0,
      frozen_cols: 0,
      col_widths: [],
      row_heights: [],
      merged_ranges: [],
      protected: false,
      cells: [
        makeCell(0, 0, "SKU-1"),
        makeCell(0, 1, "EMEA"),
        makeCell(0, 2, 100),
        makeCell(1, 0, "SKU-2"),
        makeCell(1, 1, "EMEA"),
        makeCell(1, 2, 250),
        makeCell(2, 0, "SKU-3"),
        makeCell(2, 1, "APAC"),
        makeCell(2, 2, 400),
        makeCell(4, 0, "", '=VLOOKUP("SKU-2", A1:C3, 3, FALSE)'),
        makeCell(5, 0, "", '=XLOOKUP("SKU-3", A1:A3, C1:C3, "MISSING")'),
        makeCell(6, 0, "", '=INDEX(C1:C3, MATCH("SKU-1", A1:A3, 0))'),
        makeCell(7, 0, "", '=SUMIFS(C1:C3, B1:B3, "EMEA")'),
        makeCell(8, 0, "", '=COUNTIFS(B1:B3, "EMEA", C1:C3, ">150")'),
        makeCell(9, 0, "", '=AVERAGEIFS(C1:C3, B1:B3, "EMEA")'),
      ],
    };

    const evaluated = evaluateSheetClient(sheet);
    expect(evaluated.cells[9].display).toBe("250");
    expect(evaluated.cells[10].display).toBe("400");
    expect(evaluated.cells[11].display).toBe("100");
    expect(evaluated.cells[12].display).toBe("350");
    expect(evaluated.cells[13].display).toBe("1");
    expect(evaluated.cells[14].display).toBe("175");
  });

  it("evaluates financial, statistical, logical, and string functions", () => {
    const sheet: Sheet = {
      name: "Finance",
      frozen_rows: 0,
      frozen_cols: 0,
      col_widths: [],
      row_heights: [],
      merged_ranges: [],
      protected: false,
      cells: [
        makeCell(0, 0, -1000),
        makeCell(1, 0, 400),
        makeCell(2, 0, 500),
        makeCell(3, 0, 600),
        makeCell(0, 1, 10),
        makeCell(1, 1, 20),
        makeCell(2, 1, 30),
        makeCell(3, 1, 40),
        makeCell(4, 0, "", "=ROUND(PMT(0.05/12, 12, -1200), 2)"),
        makeCell(5, 0, "", "=ROUND(NPV(0.1, B1:B3), 2)"),
        makeCell(6, 0, "", "=ROUND(IRR(A1:A4), 3)"),
        makeCell(7, 0, "", "=MEDIAN(B1:B4)"),
        makeCell(8, 0, "", "=ROUND(STDEV(B1:B4), 2)"),
        makeCell(9, 0, "", '=IFS(B1>100, "A", B2=20, "B")'),
        makeCell(10, 0, "", '=SWITCH(2, 1, "One", 2, "Two", "Other")'),
        makeCell(11, 0, "", '=IFERROR(1/0, "SAFE")'),
        makeCell(12, 0, "", '=TEXTJOIN("-", TRUE, "q1", "2026", "")'),
        makeCell(13, 0, "", '=PROPER("hello libre office")'),
        makeCell(14, 0, "", '=SUBSTITUTE("v0.2.0", "2", "3")'),
      ],
    };

    const evaluated = evaluateSheetClient(sheet);
    expect(evaluated.cells[8].display).toBe("102.73");
    expect(evaluated.cells[9].display).toBe("48.16");
    expect(Number(evaluated.cells[10].display)).toBeGreaterThan(0.2);
    expect(evaluated.cells[11].display).toBe("25");
    expect(evaluated.cells[12].display).toBe("12.91");
    expect(evaluated.cells[13].display).toBe("B");
    expect(evaluated.cells[14].display).toBe("Two");
    expect(evaluated.cells[15].display).toBe("SAFE");
    expect(evaluated.cells[16].display).toBe("q1-2026");
    expect(evaluated.cells[17].display).toBe("Hello Libre Office");
    expect(evaluated.cells[18].display).toBe("v0.3.0");
  });

  it("evaluates cross-sheet references and named ranges", () => {
    const sheet1: Sheet = {
      name: "Summary",
      frozen_rows: 0,
      frozen_cols: 0,
      col_widths: [],
      row_heights: [],
      merged_ranges: [],
      protected: false,
      cells: [
        makeCell(0, 0, 200),
        makeCell(1, 0, "", "=A1*TaxRate + Sheet2!B1"),
      ],
    };
    const sheet2: Sheet = {
      name: "Sheet2",
      frozen_rows: 0,
      frozen_cols: 0,
      col_widths: [],
      row_heights: [],
      merged_ranges: [],
      protected: false,
      cells: [
        makeCell(0, 0, 0.2),
        makeCell(0, 1, 50),
      ],
    };

    const evaluated = evaluateWorkbookClient([sheet1, sheet2], { TaxRate: "Sheet2!A1" });
    expect(evaluated[0].cells[1].display).toBe("90");
  });

  it("solves Goal Seek, builds Pivot Tables, and evaluates Conditional Formatting rules", () => {
    const sheet: Sheet = {
      name: "Model",
      frozen_rows: 0,
      frozen_cols: 0,
      col_widths: [],
      row_heights: [],
      merged_ranges: [],
      protected: false,
      cells: [
        makeCell(0, 0, 10),
        makeCell(0, 1, 5),
        makeCell(0, 2, "", "=A1*B1"),
      ],
    };

    const goal = solveGoalSeek(sheet, "C1", 125, "A1");
    expect(goal.success).toBe(true);
    expect(Math.round(goal.value)).toBe(25);

    const sales: Sheet = {
      name: "Orders",
      frozen_rows: 0,
      frozen_cols: 0,
      col_widths: [],
      row_heights: [],
      merged_ranges: [],
      protected: false,
      cells: [
        makeCell(0, 0, "Region"),
        makeCell(0, 1, "Revenue"),
        makeCell(1, 0, "North"),
        makeCell(1, 1, 300),
        makeCell(2, 0, "South"),
        makeCell(2, 1, 150),
        makeCell(3, 0, "North"),
        makeCell(3, 1, 200),
      ],
    };
    const pivot = buildPivotSheet(sales, "A1:B4", 0, 1, "SUM", "Pivot_Orders");
    expect(pivot.name).toBe("Pivot_Orders");
    const northVal = pivot.cells.find((c) => c.row === 1 && c.col === 1);
    expect(northVal?.display).toBe("500");

    const gtRule: ConditionalRule = {
      id: "r1",
      range: "A1:A3",
      rule_type: "highlight",
      operator: "gt",
      value1: "25",
      fill_color: "#bbf7d0",
    };
    const barRule: ConditionalRule = {
      id: "r2",
      range: "A1:A3",
      rule_type: "data_bar",
      operator: "gt",
      value1: "",
    };
    const scaleRule: ConditionalRule = {
      id: "r3",
      range: "A1:A3",
      rule_type: "color_scale",
      operator: "gt",
      value1: "",
    };
    const sampleCells = [makeCell(0, 0, 10), makeCell(1, 0, 30), makeCell(2, 0, 50)];
    expect(evaluateConditionalRule(gtRule, sampleCells[0], 0, 0, sampleCells)).toBeNull();
    expect(evaluateConditionalRule(gtRule, sampleCells[1], 1, 0, sampleCells)?.bg).toBe("#bbf7d0");
    expect(evaluateConditionalRule(barRule, sampleCells[2], 2, 0, sampleCells)?.dataBarPct).toBe(100);
    expect(evaluateConditionalRule(scaleRule, sampleCells[0], 0, 0, sampleCells)?.bg).toBe("#fecaca");
  });
});
