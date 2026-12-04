import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlertTriangle,
  Bold,
  Copy,
  Filter,
  Italic,
  Plus,
  Sigma,
  Table2,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import type {
  CanonicalDocument,
  CellData,
  CellStyle,
  CellValue,
  ConditionalRule,
  DataValidationRule,
  Sheet,
  SheetChart,
  SpreadsheetBody,
  TextAlign,
} from "../../types/document";
import { useWorkspaceStore } from "../../store/workspace";
import {
  buildPivotSheet,
  cellDisplay,
  collectFormulaDependents,
  collectFormulaPrecedents,
  colToLetters,
  evaluateConditionalRule,
  evaluateWorkbookClient,
  formatCellDisplay,
  FORMULA_CATALOG,
  parseRangeRef,
  solveGoalSeek,
} from "../../lib/formula";
import { t } from "../../i18n";

interface SpreadsheetEditorProps {
  doc: CanonicalDocument;
}

interface CellCoord {
  row: number;
  col: number;
}

type ModalKind =
  | null
  | "cond"
  | "pivot"
  | "chart"
  | "fx"
  | "names"
  | "validation"
  | "goalseek"
  | "analyze";

const MIN_ROWS = 36;
const MIN_COLS = 16;
const DEFAULT_COL_WIDTH_PX = 108;
const DEFAULT_ROW_HEIGHT_PX = 28;

function cellKey(row: number, col: number): string {
  return `${row}:${col}`;
}

function defaultCellStyle(): CellStyle {
  return {
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    wrap_text: false,
    vertical_align: "middle",
    border: null,
    decimals: null,
    text_color: null,
    background_color: null,
    align: null,
    number_format: null,
    font_family: null,
    font_size_pt: null,
  };
}

function createEmptyCell(row: number, col: number): CellData {
  return {
    row,
    col,
    value: { kind: "empty" },
    formula: null,
    display: "",
    style: defaultCellStyle(),
    dirty: false,
    comment: null,
    link_url: null,
  };
}

function cellRawInput(cell: CellData | undefined): string {
  if (!cell) return "";
  if (cell.formula) return cell.formula;
  switch (cell.value.kind) {
    case "empty":
      return "";
    case "text":
      return cell.value.value;
    case "number":
      return String(cell.value.value);
    case "bool":
      return cell.value.value ? "TRUE" : "FALSE";
    case "error":
      return cell.value.value;
  }
}

function parseRawInput(raw: string): {
  value: CellValue;
  formula: string | null;
  display: string;
} {
  if (raw === "") {
    return { value: { kind: "empty" }, formula: null, display: "" };
  }
  if (raw.startsWith("=")) {
    return { value: { kind: "empty" }, formula: raw, display: "" };
  }
  const trimmed = raw.trim();
  const upper = trimmed.toUpperCase();
  if (upper === "TRUE" || upper === "FALSE") {
    const val: CellValue = { kind: "bool", value: upper === "TRUE" };
    return { value: val, formula: null, display: cellDisplay(val) };
  }
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const val: CellValue = { kind: "number", value: Number(trimmed) };
    return { value: val, formula: null, display: cellDisplay(val) };
  }
  const val: CellValue = { kind: "text", value: raw };
  return { value: val, formula: null, display: raw };
}

function createEmptySheet(name: string): Sheet {
  return {
    name,
    frozen_rows: 0,
    frozen_cols: 0,
    col_widths: [],
    row_heights: [],
    merged_ranges: [],
    protected: false,
    cells: [],
    conditional_rules: [],
    charts: [],
    validations: [],
    auto_filter_range: null,
  };
}

function SparklineSvg({ raw }: { raw: string }) {
  const parts = raw.slice("__SPARKLINE__:".length).split(":");
  const kind = parts[0] || "line";
  const nums = (parts[1] || "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isFinite(n));
  if (nums.length === 0) return <span className="text-[10px] text-[var(--text-muted)]">-</span>;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;
  const w = 92;
  const h = 20;

  if (kind === "column" || kind === "winloss") {
    const bw = Math.max(2, (w - 4) / nums.length - 1);
    return (
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="inline-block align-middle">
        {nums.map((n, i) => {
          const bh = kind === "winloss" ? (n === 0 ? 2 : 8) : Math.max(2, ((n - min) / span) * (h - 4));
          const x = 2 + i * (bw + 1);
          const y = kind === "winloss" ? (n >= 0 ? 2 : h / 2 + 1) : h - bh - 2;
          return <rect key={i} x={x} y={y} width={bw} height={bh} fill={n < 0 ? "#dc2626" : "#2563eb"} rx={1} />;
        })}
      </svg>
    );
  }

  const pts = nums
    .map((n, i) => {
      const x = nums.length === 1 ? w / 2 : 2 + (i / (nums.length - 1)) * (w - 4);
      const y = h - 2 - ((n - min) / span) * (h - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="inline-block align-middle">
      <polyline fill="none" stroke="#2563eb" strokeWidth="1.5" points={pts} />
    </svg>
  );
}

function SheetChartCard({
  chart,
  sheet,
  onDelete,
}: {
  chart: SheetChart;
  sheet: Sheet;
  onDelete: () => void;
}) {
  const parsed = parseRangeRef(chart.data_range);
  const labels: string[] = [];
  const values: number[] = [];
  if (parsed) {
    const map = new Map<string, CellData>();
    for (const c of sheet.cells) map.set(`${c.row}:${c.col}`, c);
    for (let r = parsed.start[0]; r <= parsed.end[0]; r++) {
      const lbl = map.get(`${r}:${parsed.start[1]}`)?.display || `R${r + 1}`;
      const valCol = parsed.end[1] > parsed.start[1] ? parsed.start[1] + 1 : parsed.start[1];
      const cell = map.get(`${r}:${valCol}`);
      const num = cell?.value.kind === "number" ? cell.value.value : Number(cell?.display ?? NaN);
      if (Number.isFinite(num)) {
        labels.push(lbl);
        values.push(num);
      }
    }
  }

  const maxVal = Math.max(1, ...values.map((v) => Math.abs(v)));
  const w = 300;
  const h = 150;
  const palette = ["#2563eb", "#059669", "#d97706", "#dc2626", "#7c3aed", "#0891b2"];

  return (
    <div
      className="rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 shadow-[var(--shadow-popover)]"
      style={{ width: `${chart.w_px || 330}px` }}
    >
      <div className="mb-2 flex items-center justify-between text-xs font-semibold">
        <span>{chart.title || "Chart"}</span>
        <button type="button" onClick={onDelete} className="rounded p-0.5 hover:bg-[var(--bg-hover)]" title="Remove Chart">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {values.length === 0 ? (
        <div className="py-6 text-center text-[11px] text-[var(--text-muted)]">
          No numeric data in range {chart.data_range}
        </div>
      ) : chart.chart_type === "pie" ? (
        <div className="flex items-center gap-3">
          <svg width={120} height={120} viewBox="-1 -1 2 2" className="shrink-0 -rotate-90">
            {(() => {
              const total = values.reduce((s, v) => s + Math.max(0, v), 0) || 1;
              let cum = 0;
              return values.map((v, idx) => {
                const frac = Math.max(0, v) / total;
                const startA = cum * 2 * Math.PI;
                cum += frac;
                const endA = cum * 2 * Math.PI;
                const x1 = Math.cos(startA);
                const y1 = Math.sin(startA);
                const x2 = Math.cos(endA);
                const y2 = Math.sin(endA);
                const large = frac > 0.5 ? 1 : 0;
                return (
                  <path
                    key={idx}
                    d={`M 0 0 L ${x1} ${y1} A 1 1 0 ${large} 1 ${x2} ${y2} Z`}
                    fill={palette[idx % palette.length]}
                  />
                );
              });
            })()}
          </svg>
          <div className="space-y-1 text-[10px] overflow-hidden">
            {labels.slice(0, 6).map((l, idx) => (
              <div key={idx} className="flex items-center gap-1.5 truncate">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: palette[idx % palette.length] }} />
                <span className="truncate">{l}: {values[idx]}</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="w-full">
          <line x1={28} y1={10} x2={28} y2={h - 22} stroke="#cbd5e1" />
          <line x1={28} y1={h - 22} x2={w - 8} y2={h - 22} stroke="#cbd5e1" />
          {chart.chart_type === "line" || chart.chart_type === "area" ? (
            <>
              {chart.chart_type === "area" && (
                <polygon
                  fill="rgba(37,99,235,0.18)"
                  points={`32,${h - 22} ${values
                    .map((v, i) => {
                      const x = 32 + (i / Math.max(1, values.length - 1)) * (w - 48);
                      const y = h - 22 - (Math.max(0, v) / maxVal) * (h - 36);
                      return `${x},${y}`;
                    })
                    .join(" ")} ${w - 16},${h - 22}`}
                />
              )}
              <polyline
                fill="none"
                stroke="#2563eb"
                strokeWidth="2"
                points={values
                  .map((v, i) => {
                    const x = 32 + (i / Math.max(1, values.length - 1)) * (w - 48);
                    const y = h - 22 - (Math.max(0, v) / maxVal) * (h - 36);
                    return `${x},${y}`;
                  })
                  .join(" ")}
              />
            </>
          ) : chart.chart_type === "bar" ? (
            values.map((v, i) => {
              const bh = Math.max(6, (h - 36) / values.length - 4);
              const bw = (Math.max(0, v) / maxVal) * (w - 50);
              const y = 12 + i * (bh + 4);
              return <rect key={i} x={30} y={y} width={bw} height={bh} fill={palette[i % palette.length]} rx={2} />;
            })
          ) : (
            values.map((v, i) => {
              const bw = Math.max(8, (w - 46) / values.length - 6);
              const bh = (Math.max(0, v) / maxVal) * (h - 36);
              const x = 34 + i * (bw + 6);
              const y = h - 22 - bh;
              return (
                <g key={i}>
                  <rect x={x} y={y} width={bw} height={bh} fill={palette[i % palette.length]} rx={2} />
                  <text x={x + bw / 2} y={h - 8} fontSize="8" textAnchor="middle" fill="#64748b">
                    {labels[i]?.slice(0, 6)}
                  </text>
                </g>
              );
            })
          )}
        </svg>
      )}
    </div>
  );
}

export const SpreadsheetEditor: React.FC<SpreadsheetEditorProps> = ({ doc }) => {
  const language = useWorkspaceStore((s) => s.language);
  const updateActiveBody = useWorkspaceStore((s) => s.updateActiveBody);
  const unlockActive = useWorkspaceStore((s) => s.unlockActive);
  const setEditorActions = useWorkspaceStore((s) => s.setEditorActions);
  const setEditorState = useWorkspaceStore((s) => s.setEditorState);
  const addToast = useWorkspaceStore((s) => s.addToast);

  const [activeCell, setActiveCell] = useState<CellCoord>({ row: 0, col: 0 });
  const [selectionEnd, setSelectionEnd] = useState<CellCoord>({ row: 0, col: 0 });
  const [isSelecting, setIsSelecting] = useState<boolean>(false);
  const [editingCell, setEditingCell] = useState<CellCoord | null>(null);
  const [draftValue, setDraftValue] = useState<string>("");
  const [fxFocused, setFxFocused] = useState<boolean>(false);

  const [showFormulas, setShowFormulas] = useState<boolean>(false);
  const [showGridlines, setShowGridlines] = useState<boolean>(true);
  const [showHeaders, setShowHeaders] = useState<boolean>(true);
  const [showFxBar, setShowFxBar] = useState<boolean>(true);
  const [tracePrecedents, setTracePrecedents] = useState<boolean>(false);
  const [traceDependents, setTraceDependents] = useState<boolean>(false);
  const [painterCellStyle, setPainterCellStyle] = useState<CellStyle | null>(null);
  const [clipboardCells, setClipboardCells] = useState<{
    rows: number;
    cols: number;
    items: { dr: number; dc: number; cell: CellData }[];
  } | null>(null);

  const [undoStack, setUndoStack] = useState<SpreadsheetBody[]>([]);
  const [redoStack, setRedoStack] = useState<SpreadsheetBody[]>([]);
  const [hiddenRows, setHiddenRows] = useState<Set<number>>(new Set());
  const [filterColIdx, setFilterColIdx] = useState<number | null>(null);
  const [activeModal, setActiveModal] = useState<ModalKind>(null);
  const [renamingSheetIdx, setRenamingSheetIdx] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  // Modal form states
  const [condOp, setCondOp] = useState("gt");
  const [condType, setCondType] = useState("value");
  const [condVal1, setCondVal1] = useState("100");
  const [condVal2, setCondVal2] = useState("200");
  const [condFill, setCondFill] = useState("#bbf7d0");
  const [condFg, setCondFg] = useState("#166534");

  const [pivotRange, setPivotRange] = useState("A1:C10");
  const [pivotRowCol, setPivotRowCol] = useState(0);
  const [pivotValCol, setPivotValCol] = useState(1);
  const [pivotAgg, setPivotAgg] = useState<"SUM" | "AVERAGE" | "COUNT" | "MIN" | "MAX">("SUM");

  const [chartType, setChartType] = useState("column");
  const [chartTitle, setChartTitle] = useState("Data Overview");
  const [chartRange, setChartRange] = useState("A1:B6");

  const [fxSearch, setFxSearch] = useState("");
  const [newNameKey, setNewNameKey] = useState("");
  const [newNameRef, setNewNameRef] = useState("");
  const [valKind, setValKind] = useState("list");
  const [valCriteria, setValCriteria] = useState("Pending,Approved,Rejected");

  const [gsTargetCell, setGsTargetCell] = useState("B3");
  const [gsTargetVal, setGsTargetVal] = useState("1000");
  const [gsChangeCell, setGsChangeCell] = useState("B1");

  const suppressBlurRef = useRef<boolean>(false);
  const inlineInputRef = useRef<HTMLInputElement | null>(null);
  const fxInputRef = useRef<HTMLInputElement | null>(null);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);

  const body: SpreadsheetBody | null =
    doc.body.type === "spreadsheet" ? doc.body : null;

  const sheets = body?.sheets ?? [];
  const activeSheetIndex = body
    ? Math.min(Math.max(0, body.active_sheet_index), Math.max(0, sheets.length - 1))
    : 0;
  const activeSheet: Sheet | undefined = sheets[activeSheetIndex];

  const isDocReadOnly = doc.protection.is_read_only;
  const isSheetProtected = Boolean(activeSheet?.protected);
  const isLocked = isDocReadOnly || isSheetProtected;

  const selMinRow = Math.min(activeCell.row, selectionEnd.row);
  const selMaxRow = Math.max(activeCell.row, selectionEnd.row);
  const selMinCol = Math.min(activeCell.col, selectionEnd.col);
  const selMaxCol = Math.max(activeCell.col, selectionEnd.col);
  const selRangeLabel =
    selMinRow === selMaxRow && selMinCol === selMaxCol
      ? `${colToLetters(selMinCol)}${selMinRow + 1}`
      : `${colToLetters(selMinCol)}${selMinRow + 1}:${colToLetters(selMaxCol)}${selMaxRow + 1}`;

  const commitBodyWithHistory = useCallback(
    (nextBody: SpreadsheetBody) => {
      if (body) {
        setUndoStack((prev) => [...prev.slice(-24), body]);
        setRedoStack([]);
      }
      updateActiveBody(nextBody, true);
    },
    [body, updateActiveBody],
  );

  const cellMap = useMemo(() => {
    const map = new Map<string, CellData>();
    if (!activeSheet) return map;
    for (const cell of activeSheet.cells) {
      map.set(cellKey(cell.row, cell.col), cell);
    }
    return map;
  }, [activeSheet]);

  const { rowCount, colCount } = useMemo(() => {
    if (!activeSheet) return { rowCount: MIN_ROWS, colCount: MIN_COLS };
    let maxRow = -1;
    let maxCol = -1;
    for (const c of activeSheet.cells) {
      if (c.row > maxRow) maxRow = c.row;
      if (c.col > maxCol) maxCol = c.col;
    }
    return {
      rowCount: Math.max(MIN_ROWS, maxRow + 4),
      colCount: Math.max(MIN_COLS, maxCol + 4),
    };
  }, [activeSheet]);

  const colWidthsMap = useMemo(() => {
    const map = new Map<number, number>();
    if (!activeSheet) return map;
    for (const [colIdx, width] of activeSheet.col_widths) {
      if (width > 20) map.set(colIdx, width);
    }
    return map;
  }, [activeSheet]);

  const rowHeightsMap = useMemo(() => {
    const map = new Map<number, number>();
    if (!activeSheet) return map;
    for (const [rowIdx, height] of activeSheet.row_heights) {
      if (height > 16) map.set(rowIdx, height);
    }
    return map;
  }, [activeSheet]);

  useEffect(() => {
    setEditingCell(null);
    setFxFocused(false);
    setActiveCell({ row: 0, col: 0 });
    setSelectionEnd({ row: 0, col: 0 });
    setHiddenRows(new Set());
  }, [doc.id, activeSheetIndex]);

  useEffect(() => {
    if (editingCell && inlineInputRef.current && !fxFocused) {
      inlineInputRef.current.focus();
    }
  }, [editingCell, fxFocused]);

  useEffect(() => {
    if (!isSelecting) return;
    const onUp = () => setIsSelecting(false);
    window.addEventListener("mouseup", onUp);
    return () => window.removeEventListener("mouseup", onUp);
  }, [isSelecting]);

  const activeCellData = cellMap.get(cellKey(activeCell.row, activeCell.col));
  const activeCoordLabel = `${colToLetters(activeCell.col)}${activeCell.row + 1}`;
  const isEditingActiveCell =
    editingCell !== null &&
    editingCell.row === activeCell.row &&
    editingCell.col === activeCell.col;

  const formulaBarValue =
    isEditingActiveCell || fxFocused
      ? draftValue
      : cellRawInput(activeCellData);

  const commitCellValue = useCallback(
    (row: number, col: number, raw: string) => {
      if (!body || !activeSheet || isLocked) return;
      const parsed = parseRawInput(raw);
      const nextCells = [...activeSheet.cells];
      const idx = nextCells.findIndex((c) => c.row === row && c.col === col);
      const existing = idx >= 0 ? nextCells[idx] : createEmptyCell(row, col);

      const updatedCell: CellData = {
        ...existing,
        value: parsed.value,
        formula: parsed.formula,
        display: parsed.display,
        dirty: true,
      };

      if (idx >= 0) {
        nextCells[idx] = updatedCell;
      } else if (raw !== "") {
        nextCells.push(updatedCell);
      }

      const rawSheets = body.sheets.map((sheet, i) =>
        i === activeSheetIndex ? { ...sheet, cells: nextCells } : sheet,
      );
      const nextSheets = evaluateWorkbookClient(rawSheets, body.named_ranges);
      commitBodyWithHistory({ ...body, sheets: nextSheets });
    },
    [body, activeSheet, activeSheetIndex, isLocked, commitBodyWithHistory],
  );

  const startInlineEdit = useCallback(
    (row: number, col: number, initialText?: string) => {
      if (isLocked) return;
      const existing = cellMap.get(cellKey(row, col));
      const initial =
        initialText !== undefined ? initialText : cellRawInput(existing);
      suppressBlurRef.current = false;
      setActiveCell({ row, col });
      setSelectionEnd({ row, col });
      setEditingCell({ row, col });
      setDraftValue(initial);
      setFxFocused(false);
    },
    [cellMap, isLocked],
  );

  const commitActiveEdit = useCallback(() => {
    if (!editingCell) return;
    commitCellValue(editingCell.row, editingCell.col, draftValue);
    setEditingCell(null);
  }, [editingCell, draftValue, commitCellValue]);

  const cancelActiveEdit = useCallback(() => {
    suppressBlurRef.current = true;
    setEditingCell(null);
    setFxFocused(false);
    setDraftValue(cellRawInput(activeCellData));
    gridContainerRef.current?.focus();
  }, [activeCellData]);

  const moveSelection = useCallback(
    (dRow: number, dCol: number, extend = false) => {
      if (extend) {
        setSelectionEnd((prev) => ({
          row: Math.max(0, Math.min(rowCount - 1, prev.row + dRow)),
          col: Math.max(0, Math.min(colCount - 1, prev.col + dCol)),
        }));
      } else {
        setActiveCell((prev) => {
          const next = {
            row: Math.max(0, Math.min(rowCount - 1, prev.row + dRow)),
            col: Math.max(0, Math.min(colCount - 1, prev.col + dCol)),
          };
          setSelectionEnd(next);
          return next;
        });
      }
    },
    [rowCount, colCount],
  );

  const updateSelectedRangeStyle = useCallback(
    (patch: Partial<CellStyle> | ((cur: CellStyle) => Partial<CellStyle>)) => {
      if (!body || !activeSheet || isLocked) return;
      const nextCells = [...activeSheet.cells];
      for (let r = selMinRow; r <= selMaxRow; r++) {
        for (let c = selMinCol; c <= selMaxCol; c++) {
          const idx = nextCells.findIndex((x) => x.row === r && x.col === c);
          const base = idx >= 0 ? nextCells[idx] : createEmptyCell(r, c);
          const resolvedPatch = typeof patch === "function" ? patch(base.style) : patch;
          const updated: CellData = {
            ...base,
            style: { ...base.style, ...resolvedPatch },
            dirty: true,
          };
          if (idx >= 0) nextCells[idx] = updated;
          else nextCells.push(updated);
        }
      }
      const nextSheets = body.sheets.map((sheet, i) =>
        i === activeSheetIndex ? { ...sheet, cells: nextCells } : sheet,
      );
      commitBodyWithHistory({ ...body, sheets: nextSheets });
    },
    [body, activeSheet, activeSheetIndex, isLocked, selMinRow, selMaxRow, selMinCol, selMaxCol, commitBodyWithHistory],
  );

  const handleQuickSum = useCallback(() => {
    if (isLocked) return;
    let suggestion = "=SUM(A1:A1)";
    if (activeCell.row > 0) {
      const colLetter = colToLetters(activeCell.col);
      suggestion = `=SUM(${colLetter}1:${colLetter}${activeCell.row})`;
    } else if (activeCell.col > 0) {
      const prevCol = colToLetters(activeCell.col - 1);
      const rowNum = activeCell.row + 1;
      suggestion = `=SUM(A${rowNum}:${prevCol}${rowNum})`;
    }
    suppressBlurRef.current = false;
    setEditingCell({ ...activeCell });
    setDraftValue(suggestion);
    setFxFocused(true);
    requestAnimationFrame(() => {
      if (fxInputRef.current) {
        fxInputRef.current.focus();
        const openParen = suggestion.indexOf("(");
        const closeParen = suggestion.lastIndexOf(")");
        if (openParen >= 0 && closeParen > openParen) {
          fxInputRef.current.setSelectionRange(openParen + 1, closeParen);
        }
      }
    });
  }, [activeCell, isLocked]);

  const handleSelectSheet = useCallback(
    (index: number) => {
      if (!body || index === activeSheetIndex) return;
      if (editingCell) commitActiveEdit();
      setEditingCell(null);
      setFxFocused(false);
      setActiveCell({ row: 0, col: 0 });
      setSelectionEnd({ row: 0, col: 0 });
      updateActiveBody({ ...body, active_sheet_index: index }, false);
    },
    [body, activeSheetIndex, editingCell, commitActiveEdit, updateActiveBody],
  );

  const handleAddSheet = useCallback(() => {
    if (!body || isDocReadOnly) return;
    if (editingCell) commitActiveEdit();
    const existingNames = new Set(body.sheets.map((s) => s.name));
    let num = body.sheets.length + 1;
    let candidate = `Sheet${num}`;
    while (existingNames.has(candidate)) {
      num += 1;
      candidate = `Sheet${num}`;
    }
    const nextSheets = [...body.sheets, createEmptySheet(candidate)];
    setEditingCell(null);
    setFxFocused(false);
    setActiveCell({ row: 0, col: 0 });
    setSelectionEnd({ row: 0, col: 0 });
    commitBodyWithHistory({ ...body, sheets: nextSheets, active_sheet_index: nextSheets.length - 1 });
  }, [body, isDocReadOnly, editingCell, commitActiveEdit, commitBodyWithHistory]);

  // Selection summary metrics
  const selectionStats = useMemo(() => {
    if (!activeSheet) return null;
    if (selMinRow === selMaxRow && selMinCol === selMaxCol) return null;
    let count = 0;
    const nums: number[] = [];
    for (let r = selMinRow; r <= selMaxRow; r++) {
      for (let c = selMinCol; c <= selMaxCol; c++) {
        const cell = cellMap.get(cellKey(r, c));
        if (cell && cell.value.kind !== "empty") {
          count++;
          if (cell.value.kind === "number") nums.push(cell.value.value);
        }
      }
    }
    if (count === 0) return null;
    const sum = nums.reduce((s, n) => s + n, 0);
    return {
      count,
      numCount: nums.length,
      sum,
      avg: nums.length ? sum / nums.length : 0,
      min: nums.length ? Math.min(...nums) : 0,
      max: nums.length ? Math.max(...nums) : 0,
    };
  }, [activeSheet, cellMap, selMinRow, selMaxRow, selMinCol, selMaxCol]);

  // Precedents & Dependents sets for formula auditing
  const precedentKeys = useMemo(() => {
    if (!tracePrecedents) return new Set<string>();
    const coords = collectFormulaPrecedents(activeCellData?.formula);
    return new Set(coords.map(([r, c]) => cellKey(r, c)));
  }, [tracePrecedents, activeCellData]);

  const dependentKeys = useMemo(() => {
    if (!traceDependents || !activeSheet) return new Set<string>();
    const coords = collectFormulaDependents(activeSheet, activeCell.row, activeCell.col);
    return new Set(coords.map(([r, c]) => cellKey(r, c)));
  }, [traceDependents, activeSheet, activeCell]);

  // Merged cell lookup
  const mergedLookup = useMemo(() => {
    const anchors = new Map<string, { rowSpan: number; colSpan: number }>();
    const covered = new Set<string>();
    if (!activeSheet) return { anchors, covered };
    for (const mr of activeSheet.merged_ranges) {
      const rSpan = Math.max(1, mr.end_row - mr.start_row + 1);
      const cSpan = Math.max(1, mr.end_col - mr.start_col + 1);
      anchors.set(cellKey(mr.start_row, mr.start_col), { rowSpan: rSpan, colSpan: cSpan });
      for (let r = mr.start_row; r <= mr.end_row; r++) {
        for (let c = mr.start_col; c <= mr.end_col; c++) {
          if (r !== mr.start_row || c !== mr.start_col) {
            covered.add(cellKey(r, c));
          }
        }
      }
    }
    return { anchors, covered };
  }, [activeSheet]);

  const getValidationForCell = useCallback(
    (row: number, col: number): DataValidationRule | undefined => {
      if (!activeSheet?.validations) return undefined;
      return activeSheet.validations.find((v) => {
        const parsed = parseRangeRef(v.range);
        if (!parsed) return false;
        return (
          row >= parsed.start[0] &&
          row <= parsed.end[0] &&
          col >= parsed.start[1] &&
          col <= parsed.end[1]
        );
      });
    },
    [activeSheet],
  );

  // Register ribbon state
  useEffect(() => {
    setEditorState({
      "sheet.bold": Boolean(activeCellData?.style.bold),
      "sheet.italic": Boolean(activeCellData?.style.italic),
      "sheet.underline": Boolean(activeCellData?.style.underline),
      "sheet.strike": Boolean(activeCellData?.style.strike),
      "sheet.wrapText": Boolean(activeCellData?.style.wrap_text),
      "sheet.align": activeCellData?.style.align ?? "left",
      "sheet.fontFamily": activeCellData?.style.font_family ?? "Calibri",
      "sheet.fontSize": String(activeCellData?.style.font_size_pt ?? 11),
      "sheet.bgColor": activeCellData?.style.background_color ?? "#ffffff",
      "sheet.textColor": activeCellData?.style.text_color ?? "#1d1d1f",
      "sheet.border": activeCellData?.style.border ?? "none",
      "sheet.numFmt": activeCellData?.style.number_format ?? "general",
      "sheet.formatPainter": painterCellStyle !== null,
      "sheet.showFormulas": showFormulas,
      "sheet.tracePrecedents": tracePrecedents,
      "sheet.traceDependents": traceDependents,
      "sheet.autoFilter": Boolean(activeSheet?.auto_filter_range),
      "sheet.showGridlines": showGridlines,
      "sheet.showHeaders": showHeaders,
      "sheet.showFxBar": showFxBar,
      "sheet.protected": Boolean(activeSheet?.protected),
    });
  }, [
    activeCellData,
    activeSheet,
    painterCellStyle,
    showFormulas,
    tracePrecedents,
    traceDependents,
    showGridlines,
    showHeaders,
    showFxBar,
    setEditorState,
  ]);

  // Register ribbon actions
  useEffect(() => {
    if (!body || !activeSheet) return;

    const copyRange = () => {
      const items: { dr: number; dc: number; cell: CellData }[] = [];
      for (let r = selMinRow; r <= selMaxRow; r++) {
        for (let c = selMinCol; c <= selMaxCol; c++) {
          const cell = cellMap.get(cellKey(r, c)) ?? createEmptyCell(r, c);
          items.push({ dr: r - selMinRow, dc: c - selMinCol, cell });
        }
      }
      setClipboardCells({ rows: selMaxRow - selMinRow + 1, cols: selMaxCol - selMinCol + 1, items });
    };

    const pasteRange = (valuesOnly: boolean) => {
      if (isLocked || !clipboardCells) return;
      const nextCells = [...activeSheet.cells];
      for (const item of clipboardCells.items) {
        const tr = activeCell.row + item.dr;
        const tc = activeCell.col + item.dc;
        const idx = nextCells.findIndex((c) => c.row === tr && c.col === tc);
        const cloned: CellData = {
          ...item.cell,
          row: tr,
          col: tc,
          formula: valuesOnly ? null : item.cell.formula,
          style: valuesOnly ? (idx >= 0 ? nextCells[idx].style : defaultCellStyle()) : { ...item.cell.style },
          dirty: true,
        };
        if (idx >= 0) nextCells[idx] = cloned;
        else nextCells.push(cloned);
      }
      const nextSheets = evaluateWorkbookClient(
        body.sheets.map((s, i) => (i === activeSheetIndex ? { ...s, cells: nextCells } : s)),
        body.named_ranges,
      );
      commitBodyWithHistory({ ...body, sheets: nextSheets });
    };

    const clearSelectedRange = () => {
      if (isLocked) return;
      const nextCells = activeSheet.cells.filter(
        (c) => c.row < selMinRow || c.row > selMaxRow || c.col < selMinCol || c.col > selMaxCol,
      );
      const nextSheets = evaluateWorkbookClient(
        body.sheets.map((s, i) => (i === activeSheetIndex ? { ...s, cells: nextCells } : s)),
        body.named_ranges,
      );
      commitBodyWithHistory({ ...body, sheets: nextSheets });
    };

    const insertOrDeleteRow = (delta: 1 | -1) => {
      if (isLocked) return;
      const pivotRow = activeCell.row;
      const nextCells = activeSheet.cells
        .filter((c) => delta === 1 || c.row !== pivotRow)
        .map((c) => (c.row >= pivotRow ? { ...c, row: c.row + delta, dirty: true } : c));
      const nextSheets = evaluateWorkbookClient(
        body.sheets.map((s, i) => (i === activeSheetIndex ? { ...s, cells: nextCells } : s)),
        body.named_ranges,
      );
      commitBodyWithHistory({ ...body, sheets: nextSheets });
    };

    const insertOrDeleteCol = (delta: 1 | -1) => {
      if (isLocked) return;
      const pivotCol = activeCell.col;
      const nextCells = activeSheet.cells
        .filter((c) => delta === 1 || c.col !== pivotCol)
        .map((c) => (c.col >= pivotCol ? { ...c, col: c.col + delta, dirty: true } : c));
      const nextSheets = evaluateWorkbookClient(
        body.sheets.map((s, i) => (i === activeSheetIndex ? { ...s, cells: nextCells } : s)),
        body.named_ranges,
      );
      commitBodyWithHistory({ ...body, sheets: nextSheets });
    };

    setEditorActions({
      findReplace: (q: unknown, rep?: unknown, replaceAll?: unknown) => {
        const needle = String(q ?? "").trim().toLowerCase();
        if (!needle) return;
        const matches = activeSheet.cells.filter((c) =>
          (c.display || c.formula || "").toLowerCase().includes(needle),
        );
        if (matches.length === 0) {
          addToast("info", `No cells match "${String(q)}"`);
          return;
        }
        if (rep !== undefined && !isLocked) {
          const repStr = String(rep);
          const targets = replaceAll ? matches : [matches[0]];
          const targetKeys = new Set(targets.map((m) => cellKey(m.row, m.col)));
          const nextCells = activeSheet.cells.map((c) => {
            if (!targetKeys.has(cellKey(c.row, c.col))) return c;
            const raw = c.formula ?? c.display;
            const replaced = raw.replace(new RegExp(String(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), repStr);
            const parsed = parseRawInput(replaced);
            return { ...c, ...parsed, dirty: true };
          });
          const nextSheets = evaluateWorkbookClient(
            body.sheets.map((s, i) => (i === activeSheetIndex ? { ...s, cells: nextCells } : s)),
            body.named_ranges,
          );
          commitBodyWithHistory({ ...body, sheets: nextSheets });
          addToast("success", `Updated ${targets.length} cell(s).`);
          return;
        }
        const first = matches[0];
        setActiveCell({ row: first.row, col: first.col });
        setSelectionEnd({ row: first.row, col: first.col });
      },
      "sheet.undo": () => {
        if (undoStack.length === 0) return;
        const prev = undoStack[undoStack.length - 1];
        setUndoStack((s) => s.slice(0, -1));
        setRedoStack((s) => [...s, body]);
        updateActiveBody(prev, true);
      },
      "sheet.redo": () => {
        if (redoStack.length === 0) return;
        const next = redoStack[redoStack.length - 1];
        setRedoStack((s) => s.slice(0, -1));
        setUndoStack((s) => [...s, body]);
        updateActiveBody(next, true);
      },
      "sheet.copy": () => {
        copyRange();
        addToast("info", `Copied ${selRangeLabel}`);
      },
      "sheet.cut": () => {
        copyRange();
        clearSelectedRange();
      },
      "sheet.paste": () => pasteRange(false),
      "sheet.pasteValues": () => pasteRange(true),
      "sheet.formatPainter": () => {
        if (painterCellStyle) {
          setPainterCellStyle(null);
          return;
        }
        setPainterCellStyle(activeCellData?.style ?? defaultCellStyle());
        addToast("info", "Format Painter active: click a cell to apply style.");
      },
      "sheet.fontFamily": (v: unknown) => updateSelectedRangeStyle({ font_family: String(v) }),
      "sheet.fontSize": (v: unknown) => updateSelectedRangeStyle({ font_size_pt: Number(v) || 11 }),
      "sheet.bold": () => updateSelectedRangeStyle((cur) => ({ bold: !cur.bold })),
      "sheet.italic": () => updateSelectedRangeStyle((cur) => ({ italic: !cur.italic })),
      "sheet.underline": () => updateSelectedRangeStyle((cur) => ({ underline: !cur.underline })),
      "sheet.strike": () => updateSelectedRangeStyle((cur) => ({ strike: !cur.strike })),
      "sheet.wrapText": () => updateSelectedRangeStyle((cur) => ({ wrap_text: !cur.wrap_text })),
      "sheet.bgColor": (c: unknown) => updateSelectedRangeStyle({ background_color: String(c) }),
      "sheet.textColor": (c: unknown) => updateSelectedRangeStyle({ text_color: String(c) }),
      "sheet.border": (b: unknown) => updateSelectedRangeStyle({ border: b === "none" ? null : String(b) }),
      "sheet.align": (a: unknown) => updateSelectedRangeStyle({ align: a as TextAlign }),
      "sheet.numFmt": (nf: unknown) => updateSelectedRangeStyle({ number_format: nf === "general" ? null : String(nf) }),
      "sheet.decimals": (delta: unknown) =>
        updateSelectedRangeStyle((cur) => ({
          decimals: Math.max(0, Math.min(6, (cur.decimals ?? 2) + Number(delta))),
        })),
      "sheet.mergeToggle": () => {
        if (isLocked) return;
        const existing = activeSheet.merged_ranges;
        const hitIdx = existing.findIndex(
          (m) => m.start_row === selMinRow && m.start_col === selMinCol && m.end_row === selMaxRow && m.end_col === selMaxCol,
        );
        const nextMerged =
          hitIdx >= 0
            ? existing.filter((_, idx) => idx !== hitIdx)
            : selMinRow === selMaxRow && selMinCol === selMaxCol
              ? existing
              : [...existing, { start_row: selMinRow, start_col: selMinCol, end_row: selMaxRow, end_col: selMaxCol }];
        const nextSheets = body.sheets.map((s, i) =>
          i === activeSheetIndex ? { ...s, merged_ranges: nextMerged } : s,
        );
        commitBodyWithHistory({ ...body, sheets: nextSheets });
      },
      "sheet.formatAsTable": (preset: unknown) => {
        if (isLocked) return;
        const hdrBg = preset === "emerald" ? "#047857" : preset === "slate" ? "#334155" : "#1d4ed8";
        const bandBg = preset === "emerald" ? "#ecfdf5" : preset === "slate" ? "#f1f5f9" : "#eff6ff";
        const nextCells = [...activeSheet.cells];
        for (let r = selMinRow; r <= selMaxRow; r++) {
          for (let c = selMinCol; c <= selMaxCol; c++) {
            const idx = nextCells.findIndex((x) => x.row === r && x.col === c);
            const base = idx >= 0 ? nextCells[idx] : createEmptyCell(r, c);
            const isHdr = r === selMinRow;
            const updated: CellData = {
              ...base,
              style: {
                ...base.style,
                bold: isHdr ? true : base.style.bold,
                text_color: isHdr ? "#ffffff" : "#1d1d1f",
                background_color: isHdr ? hdrBg : (r - selMinRow) % 2 === 1 ? bandBg : "#ffffff",
                border: "all",
              },
              dirty: true,
            };
            if (idx >= 0) nextCells[idx] = updated;
            else nextCells.push(updated);
          }
        }
        const nextSheets = body.sheets.map((s, i) => (i === activeSheetIndex ? { ...s, cells: nextCells } : s));
        commitBodyWithHistory({ ...body, sheets: nextSheets });
      },
      "sheet.cellStylePreset": (id: unknown) => {
        if (id === "good") updateSelectedRangeStyle({ background_color: "#dcfce7", text_color: "#166534" });
        else if (id === "bad") updateSelectedRangeStyle({ background_color: "#fee2e2", text_color: "#991b1b" });
        else if (id === "neutral") updateSelectedRangeStyle({ background_color: "#fef3c7", text_color: "#92400e" });
        else if (id === "heading") updateSelectedRangeStyle({ bold: true, background_color: "#1e293b", text_color: "#ffffff" });
        else if (id === "total") updateSelectedRangeStyle({ bold: true, border: "top_bottom", background_color: "#f8fafc" });
        else if (id === "calc") updateSelectedRangeStyle({ text_color: "#1d4ed8", background_color: "#eff6ff" });
      },
      "sheet.insertRow": () => insertOrDeleteRow(1),
      "sheet.deleteRow": () => insertOrDeleteRow(-1),
      "sheet.insertCol": () => insertOrDeleteCol(1),
      "sheet.deleteCol": () => insertOrDeleteCol(-1),
      "sheet.quickSum": handleQuickSum,
      "sheet.fillDown": () => {
        if (isLocked || selMaxRow <= selMinRow) return;
        const nextCells = [...activeSheet.cells];
        for (let c = selMinCol; c <= selMaxCol; c++) {
          const src = cellMap.get(cellKey(selMinRow, c));
          if (!src) continue;
          for (let r = selMinRow + 1; r <= selMaxRow; r++) {
            const idx = nextCells.findIndex((x) => x.row === r && x.col === c);
            const copied: CellData = { ...src, row: r, col: c, dirty: true };
            if (idx >= 0) nextCells[idx] = copied;
            else nextCells.push(copied);
          }
        }
        const nextSheets = evaluateWorkbookClient(
          body.sheets.map((s, i) => (i === activeSheetIndex ? { ...s, cells: nextCells } : s)),
          body.named_ranges,
        );
        commitBodyWithHistory({ ...body, sheets: nextSheets });
      },
      "sheet.clearRange": clearSelectedRange,
      "sheet.addSheet": handleAddSheet,
      "sheet.openModal": (m: unknown) => {
        setPivotRange(selRangeLabel.includes(":") ? selRangeLabel : "A1:C10");
        setChartRange(selRangeLabel.includes(":") ? selRangeLabel : "A1:B6");
        setNewNameRef(`${activeSheet.name}!${selRangeLabel}`);
        setActiveModal(m as ModalKind);
      },
      "sheet.insertSparkline": () => {
        if (isLocked) return;
        const targetRow = activeCell.row;
        const endCol = Math.max(0, activeCell.col - 1);
        const expr = `=SPARKLINE(A${targetRow + 1}:${colToLetters(endCol)}${targetRow + 1}, "line")`;
        commitCellValue(activeCell.row, activeCell.col, expr);
      },
      "sheet.setLink": (url: unknown) => {
        if (isLocked) return;
        const clean = String(url ?? "").trim();
        if (!/^https?:\/\/|^mailto:/i.test(clean)) {
          addToast("error", "Use https://, http://, or mailto: for cell links.");
          return;
        }
        const nextCells = [...activeSheet.cells];
        const idx = nextCells.findIndex((c) => c.row === activeCell.row && c.col === activeCell.col);
        const base = idx >= 0 ? nextCells[idx] : createEmptyCell(activeCell.row, activeCell.col);
        const updated = { ...base, link_url: clean, style: { ...base.style, underline: true, text_color: "#0071e3" }, dirty: true };
        if (idx >= 0) nextCells[idx] = updated;
        else nextCells.push(updated);
        commitBodyWithHistory({
          ...body,
          sheets: body.sheets.map((s, i) => (i === activeSheetIndex ? { ...s, cells: nextCells } : s)),
        });
      },
      "sheet.setComment": (txt: unknown) => {
        if (isLocked) return;
        const nextCells = [...activeSheet.cells];
        const idx = nextCells.findIndex((c) => c.row === activeCell.row && c.col === activeCell.col);
        const base = idx >= 0 ? nextCells[idx] : createEmptyCell(activeCell.row, activeCell.col);
        const updated = { ...base, comment: String(txt ?? "").trim() || null, dirty: true };
        if (idx >= 0) nextCells[idx] = updated;
        else nextCells.push(updated);
        commitBodyWithHistory({
          ...body,
          sheets: body.sheets.map((s, i) => (i === activeSheetIndex ? { ...s, cells: nextCells } : s)),
        });
      },
      "sheet.freeze": (mode: unknown) => {
        const nextFrozen =
          mode === "top_row"
            ? { fr: 1, fc: 0 }
            : mode === "first_col"
              ? { fr: 0, fc: 1 }
              : mode === "selection"
                ? { fr: activeCell.row, fc: activeCell.col }
                : { fr: 0, fc: 0 };
        commitBodyWithHistory({
          ...body,
          sheets: body.sheets.map((s, i) =>
            i === activeSheetIndex ? { ...s, frozen_rows: nextFrozen.fr, frozen_cols: nextFrozen.fc } : s,
          ),
        });
      },
      "sheet.autoFitCols": () => {
        const widths = new Map<number, number>();
        for (const c of activeSheet.cells) {
          const est = Math.min(280, Math.max(72, (c.display.length + 3) * 8));
          widths.set(c.col, Math.max(widths.get(c.col) ?? 0, est));
        }
        commitBodyWithHistory({
          ...body,
          sheets: body.sheets.map((s, i) =>
            i === activeSheetIndex ? { ...s, col_widths: Array.from(widths.entries()) } : s,
          ),
        });
      },
      "sheet.toggleShowFormulas": () => setShowFormulas((v) => !v),
      "sheet.togglePrecedents": () => setTracePrecedents((v) => !v),
      "sheet.toggleDependents": () => setTraceDependents((v) => !v),
      "sheet.recalc": () => {
        commitBodyWithHistory({ ...body, sheets: evaluateWorkbookClient(body.sheets, body.named_ranges) });
        addToast("success", "Workbook recalculated.");
      },
      "sheet.sort": (dir: unknown) => {
        if (isLocked) return;
        const sortCol = activeCell.col;
        const rowsMap = new Map<number, CellData[]>();
        for (const c of activeSheet.cells) {
          if (!rowsMap.has(c.row)) rowsMap.set(c.row, []);
          rowsMap.get(c.row)!.push(c);
        }
        const startRow = selMaxRow > selMinRow ? selMinRow : 1;
        const entries = Array.from(rowsMap.entries()).filter(([r]) => r >= startRow);
        entries.sort(([, aCells], [, bCells]) => {
          const av = aCells.find((c) => c.col === sortCol)?.display ?? "";
          const bv = bCells.find((c) => c.col === sortCol)?.display ?? "";
          const an = Number(av);
          const bn = Number(bv);
          const cmp = !Number.isNaN(an) && !Number.isNaN(bn) && av !== "" && bv !== "" ? an - bn : av.localeCompare(bv);
          return dir === "desc" ? -cmp : cmp;
        });
        const kept = activeSheet.cells.filter((c) => c.row < startRow);
        const reordered: CellData[] = [...kept];
        entries.forEach(([, rowCells], idx) => {
          const newRow = startRow + idx;
          for (const rc of rowCells) reordered.push({ ...rc, row: newRow, dirty: true });
        });
        commitBodyWithHistory({
          ...body,
          sheets: evaluateWorkbookClient(
            body.sheets.map((s, i) => (i === activeSheetIndex ? { ...s, cells: reordered } : s)),
            body.named_ranges,
          ),
        });
      },
      "sheet.toggleAutoFilter": () => {
        const nextFilter = activeSheet.auto_filter_range ? null : "A1:Z1";
        setHiddenRows(new Set());
        setFilterColIdx(null);
        commitBodyWithHistory({
          ...body,
          sheets: body.sheets.map((s, i) => (i === activeSheetIndex ? { ...s, auto_filter_range: nextFilter } : s)),
        });
      },
      "sheet.textToCols": () => {
        if (isLocked) return;
        const nextCells = [...activeSheet.cells];
        for (let r = selMinRow; r <= selMaxRow; r++) {
          const cell = cellMap.get(cellKey(r, activeCell.col));
          if (!cell || !cell.display) continue;
          const parts = cell.display.split(/[,;\t|]/).map((s) => s.trim());
          parts.forEach((part, offset) => {
            const col = activeCell.col + offset;
            const parsed = parseRawInput(part);
            const idx = nextCells.findIndex((c) => c.row === r && c.col === col);
            const nextC: CellData = {
              ...(idx >= 0 ? nextCells[idx] : createEmptyCell(r, col)),
              ...parsed,
              dirty: true,
            };
            if (idx >= 0) nextCells[idx] = nextC;
            else nextCells.push(nextC);
          });
        }
        commitBodyWithHistory({
          ...body,
          sheets: body.sheets.map((s, i) => (i === activeSheetIndex ? { ...s, cells: nextCells } : s)),
        });
      },
      "sheet.removeDuplicates": () => {
        if (isLocked) return;
        const seen = new Set<string>();
        const rows = new Map<number, CellData[]>();
        for (const c of activeSheet.cells) {
          if (!rows.has(c.row)) rows.set(c.row, []);
          rows.get(c.row)!.push(c);
        }
        const sortedRows = Array.from(rows.entries()).sort((a, b) => a[0] - b[0]);
        const keptCells: CellData[] = [];
        let writeRow = 0;
        let removed = 0;
        for (const [, rowCells] of sortedRows) {
          const sig = rowCells
            .sort((a, b) => a.col - b.col)
            .map((c) => `${c.col}:${c.display}`)
            .join("|");
          if (seen.has(sig)) {
            removed++;
            continue;
          }
          seen.add(sig);
          for (const c of rowCells) keptCells.push({ ...c, row: writeRow, dirty: true });
          writeRow++;
        }
        commitBodyWithHistory({
          ...body,
          sheets: body.sheets.map((s, i) => (i === activeSheetIndex ? { ...s, cells: keptCells } : s)),
        });
        addToast("info", `Removed ${removed} duplicate row(s).`);
      },
      "sheet.toggleGridlines": () => setShowGridlines((v) => !v),
      "sheet.toggleHeaders": () => setShowHeaders((v) => !v),
      "sheet.toggleFxBar": () => setShowFxBar((v) => !v),
      "sheet.toggleProtect": () => {
        commitBodyWithHistory({
          ...body,
          sheets: body.sheets.map((s, i) => (i === activeSheetIndex ? { ...s, protected: !s.protected } : s)),
        });
      },
    });

    return () => {
      setEditorActions({});
      setEditorState({});
    };
  }, [
    body,
    activeSheet,
    activeSheetIndex,
    activeCell,
    activeCellData,
    selMinRow,
    selMaxRow,
    selMinCol,
    selMaxCol,
    selRangeLabel,
    cellMap,
    isLocked,
    undoStack,
    redoStack,
    clipboardCells,
    painterCellStyle,
    commitBodyWithHistory,
    commitCellValue,
    handleQuickSum,
    handleAddSheet,
    updateActiveBody,
    updateSelectedRangeStyle,
    setEditorActions,
    setEditorState,
    addToast,
  ]);

  const handleGridKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (editingCell) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        useWorkspaceStore.getState().editorActions["sheet.undo"]?.();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        useWorkspaceStore.getState().editorActions["sheet.redo"]?.();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        e.preventDefault();
        useWorkspaceStore.getState().editorActions["sheet.copy"]?.();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
        e.preventDefault();
        useWorkspaceStore.getState().editorActions["sheet.paste"]?.();
        return;
      }

      if (e.key === "ArrowUp") {
        e.preventDefault();
        moveSelection(-1, 0, e.shiftKey);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        moveSelection(1, 0, e.shiftKey);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        moveSelection(0, -1, e.shiftKey);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        moveSelection(0, 1, e.shiftKey);
      } else if (e.key === "Tab") {
        e.preventDefault();
        moveSelection(0, e.shiftKey ? -1 : 1);
      } else if (e.key === "Enter" || e.key === "F2") {
        e.preventDefault();
        startInlineEdit(activeCell.row, activeCell.col);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        if (!isLocked) commitCellValue(activeCell.row, activeCell.col, "");
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !isLocked) {
        e.preventDefault();
        startInlineEdit(activeCell.row, activeCell.col, e.key);
      }
    },
    [editingCell, moveSelection, startInlineEdit, activeCell, isLocked, commitCellValue],
  );

  const handleInlineKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        e.preventDefault();
        suppressBlurRef.current = true;
        commitActiveEdit();
        moveSelection(e.shiftKey ? -1 : 1, 0);
        gridContainerRef.current?.focus();
      } else if (e.key === "Tab") {
        e.preventDefault();
        suppressBlurRef.current = true;
        commitActiveEdit();
        moveSelection(0, e.shiftKey ? -1 : 1);
        gridContainerRef.current?.focus();
      } else if (e.key === "Escape") {
        e.preventDefault();
        cancelActiveEdit();
      }
    },
    [commitActiveEdit, moveSelection, cancelActiveEdit],
  );

  const handleInlineBlur = useCallback(() => {
    if (suppressBlurRef.current) {
      suppressBlurRef.current = false;
      return;
    }
    commitActiveEdit();
  }, [commitActiveEdit]);

  const handleFxFocus = useCallback(() => {
    if (isLocked) return;
    suppressBlurRef.current = false;
    setFxFocused(true);
    if (!isEditingActiveCell) {
      setEditingCell({ ...activeCell });
      setDraftValue(cellRawInput(activeCellData));
    }
  }, [isLocked, isEditingActiveCell, activeCell, activeCellData]);

  const handleFxBlur = useCallback(() => {
    setFxFocused(false);
    if (suppressBlurRef.current) {
      suppressBlurRef.current = false;
      return;
    }
    if (editingCell) commitActiveEdit();
  }, [editingCell, commitActiveEdit]);

  const handleFxKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        e.preventDefault();
        suppressBlurRef.current = true;
        if (editingCell) commitActiveEdit();
        else commitCellValue(activeCell.row, activeCell.col, draftValue);
        setFxFocused(false);
        moveSelection(e.shiftKey ? -1 : 1, 0);
        gridContainerRef.current?.focus();
      } else if (e.key === "Tab") {
        e.preventDefault();
        suppressBlurRef.current = true;
        if (editingCell) commitActiveEdit();
        else commitCellValue(activeCell.row, activeCell.col, draftValue);
        setFxFocused(false);
        moveSelection(0, e.shiftKey ? -1 : 1);
        gridContainerRef.current?.focus();
      } else if (e.key === "Escape") {
        e.preventDefault();
        cancelActiveEdit();
      }
    },
    [editingCell, commitActiveEdit, commitCellValue, activeCell, draftValue, moveSelection, cancelActiveEdit],
  );

  // Statistical Analysis for Analyze Data modal
  const analyzeSummary = useMemo(() => {
    if (!activeSheet) return null;
    const nums = activeSheet.cells
      .map((c) => (c.value.kind === "number" ? c.value.value : null))
      .filter((n): n is number => n !== null);
    if (nums.length === 0) return { count: 0, sum: 0, mean: 0, median: 0, min: 0, max: 0, stdev: 0 };
    const sorted = [...nums].sort((a, b) => a - b);
    const sum = nums.reduce((s, n) => s + n, 0);
    const mean = sum / nums.length;
    const mid = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    const stdev =
      nums.length > 1
        ? Math.sqrt(nums.reduce((s, n) => s + (n - mean) ** 2, 0) / (nums.length - 1))
        : 0;
    return { count: nums.length, sum, mean, median, min: sorted[0], max: sorted[sorted.length - 1], stdev };
  }, [activeSheet]);

  if (!body) return null;

  const isBold = Boolean(activeCellData?.style.bold);
  const isItalic = Boolean(activeCellData?.style.italic);
  const activeAlign: TextAlign | null = activeCellData?.style.align ?? null;

  return (
    <div
      className="flex h-full w-full flex-col overflow-hidden select-none"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-primary)" }}
    >
      {isLocked && (
        <div
          className="flex items-center justify-between gap-3 border-b px-4 py-2 text-xs"
          style={{
            backgroundColor: "var(--status-warning-bg)",
            borderColor: "var(--border-subtle)",
            color: "var(--status-warning)",
          }}
        >
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              {isDocReadOnly
                ? `${t(language, "readOnlyBannerTitle")} - ${t(language, "readOnlyBannerDesc")}`
                : `${t(language, "readOnlyLocked")}: ${activeSheet?.name ?? ""}`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void unlockActive()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors cursor-pointer"
            style={{
              backgroundColor: "var(--bg-surface)",
              color: "var(--text-primary)",
              border: "1px solid var(--border-strong)",
            }}
          >
            <Unlock className="h-3.5 w-3.5" />
            <span>{t(language, "unlockAction")}</span>
          </button>
        </div>
      )}

      {showFxBar && (
        <div
          className="flex flex-wrap items-center gap-2 border-b px-3 py-1.5"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <div
            className="tabular-nums flex h-7 min-w-[68px] items-center justify-center rounded-md border px-2 font-mono text-xs font-semibold"
            style={{
              backgroundColor: "var(--bg-muted)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-primary)",
            }}
            aria-label="Active cell coordinate"
          >
            {selMinRow === selMaxRow && selMinCol === selMaxCol ? activeCoordLabel : selRangeLabel}
          </div>

          <div
            className="flex items-center gap-0.5 rounded-md border p-0.5"
            style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
          >
            <button
              type="button"
              disabled={isLocked}
              onClick={() => updateSelectedRangeStyle({ bold: !isBold })}
              title="Bold"
              aria-label="Bold"
              aria-pressed={isBold}
              className="inline-flex h-6 w-6 items-center justify-center rounded cursor-pointer disabled:opacity-40"
              style={{
                backgroundColor: isBold ? "var(--bg-active)" : "transparent",
                color: isBold ? "var(--accent-primary)" : "var(--text-secondary)",
              }}
            >
              <Bold className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={isLocked}
              onClick={() => updateSelectedRangeStyle({ italic: !isItalic })}
              title="Italic"
              aria-label="Italic"
              aria-pressed={isItalic}
              className="inline-flex h-6 w-6 items-center justify-center rounded cursor-pointer disabled:opacity-40"
              style={{
                backgroundColor: isItalic ? "var(--bg-active)" : "transparent",
                color: isItalic ? "var(--accent-primary)" : "var(--text-secondary)",
              }}
            >
              <Italic className="h-3.5 w-3.5" />
            </button>
            <div className="mx-0.5 h-4 w-px" style={{ backgroundColor: "var(--border-subtle)" }} />
            <button
              type="button"
              disabled={isLocked}
              onClick={() => updateSelectedRangeStyle({ align: "left" })}
              title="Align Left"
              aria-label="Align Left"
              aria-pressed={activeAlign === "left"}
              className="inline-flex h-6 w-6 items-center justify-center rounded cursor-pointer disabled:opacity-40"
              style={{
                backgroundColor: activeAlign === "left" ? "var(--bg-active)" : "transparent",
                color: activeAlign === "left" ? "var(--accent-primary)" : "var(--text-secondary)",
              }}
            >
              <AlignLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={isLocked}
              onClick={() => updateSelectedRangeStyle({ align: "center" })}
              title="Align Center"
              aria-label="Align Center"
              aria-pressed={activeAlign === "center"}
              className="inline-flex h-6 w-6 items-center justify-center rounded cursor-pointer disabled:opacity-40"
              style={{
                backgroundColor: activeAlign === "center" ? "var(--bg-active)" : "transparent",
                color: activeAlign === "center" ? "var(--accent-primary)" : "var(--text-secondary)",
              }}
            >
              <AlignCenter className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={isLocked}
              onClick={() => updateSelectedRangeStyle({ align: "right" })}
              title="Align Right"
              aria-label="Align Right"
              aria-pressed={activeAlign === "right"}
              className="inline-flex h-6 w-6 items-center justify-center rounded cursor-pointer disabled:opacity-40"
              style={{
                backgroundColor: activeAlign === "right" ? "var(--bg-active)" : "transparent",
                color: activeAlign === "right" ? "var(--accent-primary)" : "var(--text-secondary)",
              }}
            >
              <AlignRight className="h-3.5 w-3.5" />
            </button>
            <div className="mx-0.5 h-4 w-px" style={{ backgroundColor: "var(--border-subtle)" }} />
            <button
              type="button"
              disabled={isLocked}
              onClick={handleQuickSum}
              title="Insert =SUM(...)"
              aria-label="Insert SUM formula"
              className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium cursor-pointer disabled:opacity-40"
              style={{ color: "var(--text-secondary)" }}
            >
              <Sigma className="h-3.5 w-3.5" />
              <span className="font-mono">SUM</span>
            </button>
          </div>

          <div
            className="flex min-w-[200px] flex-1 items-center rounded-md border px-2 py-0.5"
            style={{
              backgroundColor: "var(--bg-canvas)",
              borderColor: fxFocused ? "var(--accent-primary)" : "var(--border-subtle)",
            }}
          >
            <button
              type="button"
              onClick={() => setActiveModal("fx")}
              className="mr-2 font-serif text-xs font-semibold italic select-none hover:text-[var(--accent-primary)]"
              style={{ color: "var(--text-muted)" }}
              title="Insert Function Wizard"
            >
              fx
            </button>
            <input
              ref={fxInputRef}
              type="text"
              readOnly={isLocked}
              value={formulaBarValue}
              onFocus={handleFxFocus}
              onBlur={handleFxBlur}
              onChange={(e) => setDraftValue(e.target.value)}
              onKeyDown={handleFxKeyDown}
              placeholder="Enter value or =FORMULA(...)"
              aria-label="Formula bar"
              className="w-full bg-transparent font-mono text-xs outline-none"
              style={{ color: "var(--text-primary)" }}
            />
          </div>
        </div>
      )}

      {/* Main Scrollable Grid + Floating Charts */}
      <div
        ref={gridContainerRef}
        tabIndex={0}
        onKeyDown={handleGridKeyDown}
        className="relative flex-1 overflow-auto outline-none"
        style={{ backgroundColor: "var(--bg-surface)" }}
      >
        {activeSheet ? (
          <>
            <table className="border-collapse table-fixed" style={{ minWidth: "max-content" }}>
              {showHeaders && (
                <thead>
                  <tr>
                    <th
                      className="sticky top-0 left-0 z-30 h-7 w-12 border-r border-b text-center text-[11px] font-medium"
                      style={{
                        backgroundColor: "var(--bg-muted)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-muted)",
                      }}
                    />
                    {Array.from({ length: colCount }, (_, colIdx) => {
                      const colW = colWidthsMap.get(colIdx) ?? DEFAULT_COL_WIDTH_PX;
                      const isColActive = colIdx >= selMinCol && colIdx <= selMaxCol;
                      const isFrozenCol = colIdx < activeSheet.frozen_cols;
                      return (
                        <th
                          key={colIdx}
                          className={`sticky top-0 ${isFrozenCol ? "z-30" : "z-20"} h-7 border-r border-b px-2 text-center text-xs font-semibold relative`}
                          style={{
                            width: `${colW}px`,
                            minWidth: `${colW}px`,
                            maxWidth: `${colW}px`,
                            backgroundColor: isColActive ? "var(--bg-active)" : "var(--bg-muted)",
                            borderColor: "var(--border-subtle)",
                            color: isColActive ? "var(--accent-primary)" : "var(--text-secondary)",
                          }}
                        >
                          <div className="flex items-center justify-center gap-1">
                            <span>{colToLetters(colIdx)}</span>
                            {activeSheet.auto_filter_range && (
                              <button
                                type="button"
                                onClick={() => setFilterColIdx((prev) => (prev === colIdx ? null : colIdx))}
                                className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
                                title="Filter column"
                              >
                                <Filter className="h-2.5 w-2.5" />
                              </button>
                            )}
                          </div>
                          {filterColIdx === colIdx && (
                            <div className="absolute left-0 top-full z-40 mt-1 w-44 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2 text-left text-[11px] font-normal shadow-lg">
                              <div className="mb-1 flex items-center justify-between font-semibold">
                                <span>Filter {colToLetters(colIdx)}</span>
                                <button type="button" onClick={() => setFilterColIdx(null)}><X className="h-3 w-3" /></button>
                              </div>
                              <div className="flex gap-1 mb-1">
                                <button
                                  type="button"
                                  onClick={() => { setHiddenRows(new Set()); setFilterColIdx(null); }}
                                  className="rounded border px-1.5 py-0.5 text-[10px]"
                                >
                                  Show All
                                </button>
                              </div>
                              <div className="max-h-36 overflow-y-auto space-y-0.5">
                                {Array.from(
                                  new Set(
                                    activeSheet.cells
                                      .filter((c) => c.col === colIdx && c.row > 0 && c.display)
                                      .map((c) => c.display),
                                  ),
                                ).map((val) => (
                                  <button
                                    key={val}
                                    type="button"
                                    onClick={() => {
                                      const nextHidden = new Set<number>();
                                      for (let r = 1; r < rowCount; r++) {
                                        const cVal = cellMap.get(cellKey(r, colIdx))?.display ?? "";
                                        if (cVal !== val) nextHidden.add(r);
                                      }
                                      setHiddenRows(nextHidden);
                                      setFilterColIdx(null);
                                    }}
                                    className="block w-full truncate rounded px-1.5 py-0.5 text-left hover:bg-[var(--bg-hover)]"
                                  >
                                    Only: {val}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
              )}
              <tbody>
                {Array.from({ length: rowCount }, (_, rowIdx) => {
                  if (hiddenRows.has(rowIdx)) return null;
                  const rowH = rowHeightsMap.get(rowIdx) ?? DEFAULT_ROW_HEIGHT_PX;
                  const isRowActive = rowIdx >= selMinRow && rowIdx <= selMaxRow;
                  const isFrozenRow = rowIdx < activeSheet.frozen_rows;
                  const stickyTopPx = showHeaders ? 28 + rowIdx * DEFAULT_ROW_HEIGHT_PX : rowIdx * DEFAULT_ROW_HEIGHT_PX;

                  return (
                    <tr key={rowIdx} style={{ height: `${rowH}px` }}>
                      {showHeaders && (
                        <th
                          className={`tabular-nums sticky left-0 ${isFrozenRow ? "z-20" : "z-10"} w-12 border-r border-b px-1.5 text-center text-[11px] font-medium`}
                          style={{
                            top: isFrozenRow ? `${stickyTopPx}px` : undefined,
                            backgroundColor: isRowActive ? "var(--bg-active)" : "var(--bg-muted)",
                            borderColor: "var(--border-subtle)",
                            color: isRowActive ? "var(--accent-primary)" : "var(--text-secondary)",
                          }}
                        >
                          {rowIdx + 1}
                        </th>
                      )}
                      {Array.from({ length: colCount }, (__, colIdx) => {
                        const key = cellKey(rowIdx, colIdx);
                        if (mergedLookup.covered.has(key)) return null;
                        const mergeSpan = mergedLookup.anchors.get(key);
                        const cell = cellMap.get(key);
                        const isAnchor = activeCell.row === rowIdx && activeCell.col === colIdx;
                        const isInRange =
                          rowIdx >= selMinRow &&
                          rowIdx <= selMaxRow &&
                          colIdx >= selMinCol &&
                          colIdx <= selMaxCol;
                        const isEditing =
                          editingCell !== null &&
                          editingCell.row === rowIdx &&
                          editingCell.col === colIdx;
                        const isPrec = precedentKeys.has(key);
                        const isDep = dependentKeys.has(key);

                        const isNumeric = cell?.value.kind === "number";
                        const isError = cell?.value.kind === "error";
                        const isSparkline =
                          cell?.value.kind === "text" && cell.value.value.startsWith("__SPARKLINE__:");
                        const resolvedAlign: TextAlign =
                          cell?.style.align ?? (isNumeric ? "right" : "left");

                        let condOverride: { bg?: string; fg?: string; dataBarPct?: number } | null = null;
                        for (const rule of activeSheet.conditional_rules ?? []) {
                          const res = evaluateConditionalRule(rule, cell, rowIdx, colIdx, activeSheet.cells);
                          if (res) condOverride = res;
                        }

                        const bgColor =
                          condOverride?.bg && !condOverride.dataBarPct
                            ? condOverride.bg
                            : cell?.style.background_color ??
                              (isInRange ? "var(--bg-active)" : "var(--bg-surface)");

                        const textColor = isError
                          ? "var(--status-danger)"
                          : (condOverride?.fg ?? cell?.style.text_color ?? "var(--text-primary)");

                        const validation = getValidationForCell(rowIdx, colIdx);
                        const listOptions =
                          validation?.kind === "list"
                            ? validation.criteria.split(",").map((s) => s.trim()).filter(Boolean)
                            : null;

                        const isFrozenCol = colIdx < activeSheet.frozen_cols;
                        const borderClass = showGridlines ? "border-r border-b" : "";
                        const customBorder =
                          cell?.style.border === "all" || cell?.style.border === "outside"
                            ? "1px solid #334155"
                            : cell?.style.border === "thick"
                              ? "2px solid #0f172a"
                              : undefined;

                        const displayStr =
                          showFormulas && cell?.formula
                            ? cell.formula
                            : cell
                              ? formatCellDisplay(cell)
                              : "";

                        return (
                          <td
                            key={colIdx}
                            colSpan={mergeSpan?.colSpan}
                            rowSpan={mergeSpan?.rowSpan}
                            onMouseDown={(e) => {
                              if (e.button !== 0) return;
                              if (painterCellStyle && !isLocked) {
                                const nextCells = [...activeSheet.cells];
                                const idx = nextCells.findIndex((c) => c.row === rowIdx && c.col === colIdx);
                                const base = idx >= 0 ? nextCells[idx] : createEmptyCell(rowIdx, colIdx);
                                const updated = { ...base, style: { ...painterCellStyle }, dirty: true };
                                if (idx >= 0) nextCells[idx] = updated;
                                else nextCells.push(updated);
                                if (body) {
                                  commitBodyWithHistory({
                                    ...body,
                                    sheets: body.sheets.map((s, i) => (i === activeSheetIndex ? { ...s, cells: nextCells } : s)),
                                  });
                                }
                                setPainterCellStyle(null);
                                return;
                              }
                              if (editingCell && (editingCell.row !== rowIdx || editingCell.col !== colIdx)) {
                                commitActiveEdit();
                              }
                              setActiveCell({ row: rowIdx, col: colIdx });
                              setSelectionEnd({ row: rowIdx, col: colIdx });
                              setIsSelecting(true);
                              setFxFocused(false);
                              gridContainerRef.current?.focus();
                            }}
                            onMouseEnter={() => {
                              if (isSelecting) {
                                setSelectionEnd({ row: rowIdx, col: colIdx });
                              }
                            }}
                            onDoubleClick={() => startInlineEdit(rowIdx, colIdx)}
                            title={cell?.comment ?? undefined}
                            className={`relative ${borderClass} px-2 py-0.5 text-xs overflow-hidden ${
                              cell?.style.wrap_text ? "whitespace-normal break-words" : "whitespace-nowrap text-ellipsis"
                            } cursor-cell ${isFrozenRow || isFrozenCol ? "sticky z-10" : ""}`}
                            style={{
                              top: isFrozenRow ? `${stickyTopPx}px` : undefined,
                              left: isFrozenCol ? `${(showHeaders ? 48 : 0) + colIdx * DEFAULT_COL_WIDTH_PX}px` : undefined,
                              height: `${rowH}px`,
                              backgroundColor: bgColor,
                              borderColor: "var(--border-subtle)",
                              border: customBorder,
                              borderBottom:
                                cell?.style.border === "bottom"
                                  ? "1.5px solid #0f172a"
                                  : cell?.style.border === "top_bottom"
                                    ? "3px double #0f172a"
                                    : undefined,
                              borderTop: cell?.style.border === "top_bottom" ? "1px solid #0f172a" : undefined,
                              color: textColor,
                              fontWeight: cell?.style.bold ? 700 : 400,
                              fontStyle: cell?.style.italic ? "italic" : "normal",
                              textDecoration: [
                                cell?.style.underline ? "underline" : "",
                                cell?.style.strike ? "line-through" : "",
                              ]
                                .filter(Boolean)
                                .join(" ") || undefined,
                              textAlign: resolvedAlign,
                              fontFamily: cell?.style.font_family ?? "var(--font-sans)",
                              fontSize: cell?.style.font_size_pt ? `${cell.style.font_size_pt}pt` : undefined,
                              boxShadow: isAnchor
                                ? "inset 0 0 0 2px var(--accent-primary)"
                                : isPrec
                                  ? "inset 0 0 0 1.5px #2563eb"
                                  : isDep
                                    ? "inset 0 0 0 1.5px #059669"
                                    : undefined,
                            }}
                          >
                            {condOverride?.dataBarPct !== undefined && (
                              <div
                                className="pointer-events-none absolute inset-y-0.5 left-0.5 opacity-25 rounded-xs"
                                style={{
                                  width: `${condOverride.dataBarPct}%`,
                                  backgroundColor: condOverride.bg ?? "#3b82f6",
                                }}
                              />
                            )}
                            {cell?.comment && (
                              <span
                                className="pointer-events-none absolute right-0 top-0 h-0 w-0 border-l-[6px] border-t-[6px] border-l-transparent border-t-amber-500"
                                title={cell.comment}
                              />
                            )}
                            {isEditing && !fxFocused ? (
                              <input
                                ref={inlineInputRef}
                                type="text"
                                value={draftValue}
                                onChange={(e) => setDraftValue(e.target.value)}
                                onKeyDown={handleInlineKeyDown}
                                onBlur={handleInlineBlur}
                                className="absolute inset-0 h-full w-full px-2 text-xs outline-none z-20"
                                style={{
                                  backgroundColor: "var(--bg-surface)",
                                  color: "var(--text-primary)",
                                  fontWeight: cell?.style.bold ? 700 : 400,
                                  fontStyle: cell?.style.italic ? "italic" : "normal",
                                  textAlign: resolvedAlign,
                                }}
                              />
                            ) : listOptions && isAnchor && !isLocked ? (
                              <select
                                value={cell?.display ?? ""}
                                onChange={(e) => commitCellValue(rowIdx, colIdx, e.target.value)}
                                onClick={(e) => e.stopPropagation()}
                                className="h-full w-full bg-transparent text-xs outline-none"
                              >
                                <option value="">-- Select --</option>
                                {listOptions.map((opt) => (
                                  <option key={opt} value={opt}>{opt}</option>
                                ))}
                              </select>
                            ) : isSparkline && cell?.value.kind === "text" ? (
                              <SparklineSvg raw={cell.value.value} />
                            ) : cell?.link_url ? (
                              <a
                                href={cell.link_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="underline text-[#0071e3]"
                              >
                                {displayStr || cell.link_url}
                              </a>
                            ) : (
                              <span className={`relative z-10 ${isNumeric ? "tabular-nums" : ""}`}>
                                {displayStr}
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {(activeSheet.charts?.length ?? 0) > 0 && (
              <div className="flex flex-wrap gap-3 p-4">
                {activeSheet.charts!.map((ch) => (
                  <SheetChartCard
                    key={ch.id}
                    chart={ch}
                    sheet={activeSheet}
                    onDelete={() => {
                      const nextSheets = body.sheets.map((s, i) =>
                        i === activeSheetIndex
                          ? { ...s, charts: (s.charts ?? []).filter((x) => x.id !== ch.id) }
                          : s,
                      );
                      commitBodyWithHistory({ ...body, sheets: nextSheets });
                    }}
                  />
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="flex h-full items-center justify-center text-sm" style={{ color: "var(--text-muted)" }}>
            No sheets available in workbook.
          </div>
        )}
      </div>

      {/* Bottom Sheet Tabs + Live Selection Summary */}
      <div
        className="flex items-center justify-between gap-2 border-t px-2 py-1.5"
        style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center gap-1 overflow-x-auto">
          <div className="flex items-center gap-1 pr-1" style={{ color: "var(--text-muted)" }}>
            <Table2 className="h-3.5 w-3.5" />
          </div>

          {sheets.map((sheet, idx) => {
            const isActive = idx === activeSheetIndex;
            if (renamingSheetIdx === idx) {
              return (
                <input
                  key={`rename-${idx}`}
                  type="text"
                  autoFocus
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onBlur={() => {
                    const nextName = renameDraft.trim();
                    if (nextName) {
                      commitBodyWithHistory({
                        ...body,
                        sheets: body.sheets.map((s, i) => (i === idx ? { ...s, name: nextName } : s)),
                      });
                    }
                    setRenamingSheetIdx(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                    if (e.key === "Escape") setRenamingSheetIdx(null);
                  }}
                  className="w-24 rounded border border-[var(--accent-primary)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs"
                />
              );
            }
            return (
              <div key={`${sheet.name}-${idx}`} className="inline-flex items-center">
                <button
                  type="button"
                  onClick={() => handleSelectSheet(idx)}
                  onDoubleClick={() => {
                    if (!isDocReadOnly) {
                      setRenamingSheetIdx(idx);
                      setRenameDraft(sheet.name);
                    }
                  }}
                  title="Click to switch, double-click to rename"
                  className="inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                  style={{
                    backgroundColor: isActive ? "var(--bg-surface)" : "transparent",
                    color: isActive ? "var(--accent-primary)" : "var(--text-secondary)",
                    border: isActive ? "1px solid var(--border-strong)" : "1px solid transparent",
                  }}
                >
                  <span>{sheet.name}</span>
                  {sheet.protected && (
                    <span className="text-[10px] font-semibold" style={{ color: "var(--status-warning)" }}>
                      (Protected)
                    </span>
                  )}
                </button>
              </div>
            );
          })}

          <button
            type="button"
            disabled={isDocReadOnly}
            onClick={handleAddSheet}
            title="Add Sheet"
            className="ml-1 inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer disabled:opacity-40 whitespace-nowrap"
            style={{
              backgroundColor: "var(--bg-muted)",
              color: "var(--text-primary)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Sheet</span>
          </button>
          {activeSheet && (
            <button
              type="button"
              disabled={isDocReadOnly}
              onClick={() => {
                const clone: Sheet = {
                  ...activeSheet,
                  name: `${activeSheet.name} (2)`,
                  cells: activeSheet.cells.map((c) => ({ ...c, dirty: true })),
                };
                commitBodyWithHistory({
                  ...body,
                  sheets: [...body.sheets, clone],
                  active_sheet_index: body.sheets.length,
                });
              }}
              title="Duplicate Active Sheet"
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
            >
              <Copy className="h-3 w-3" />
            </button>
          )}
          {sheets.length > 1 && (
            <button
              type="button"
              disabled={isDocReadOnly}
              onClick={() => {
                const nextSheets = body.sheets.filter((_, idx) => idx !== activeSheetIndex);
                commitBodyWithHistory({
                  ...body,
                  sheets: nextSheets,
                  active_sheet_index: Math.max(0, activeSheetIndex - 1),
                });
              }}
              title="Delete Active Sheet"
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)] disabled:opacity-40"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          )}
        </div>

        {selectionStats && (
          <div className="flex shrink-0 items-center gap-3 px-2 text-[11px] tabular-nums text-[var(--text-secondary)]">
            <span>Count: <strong>{selectionStats.count}</strong></span>
            {selectionStats.numCount > 0 && (
              <>
                <span>Avg: <strong>{Math.round(selectionStats.avg * 100) / 100}</strong></span>
                <span>Min: <strong>{selectionStats.min}</strong></span>
                <span>Max: <strong>{selectionStats.max}</strong></span>
                <span>Sum: <strong>{Math.round(selectionStats.sum * 100) / 100}</strong></span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Modals for Extreme Excel Features */}
      {activeModal && activeSheet && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="w-full max-w-md rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-popover)] text-xs space-y-3">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
              <h3 className="text-sm font-semibold">
                {activeModal === "cond" && "Conditional Formatting"}
                {activeModal === "pivot" && "Create Pivot Table"}
                {activeModal === "chart" && "Insert Sheet Chart"}
                {activeModal === "fx" && "Insert Function (fx)"}
                {activeModal === "names" && "Named Ranges Manager"}
                {activeModal === "validation" && "Data Validation"}
                {activeModal === "goalseek" && "What-If Analysis: Goal Seek"}
                {activeModal === "analyze" && "Analyze Data Profile"}
              </h3>
              <button type="button" onClick={() => setActiveModal(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>

            {activeModal === "cond" && (
              <div className="space-y-2">
                <div>Target Range: <strong>{selRangeLabel}</strong></div>
                <div className="grid grid-cols-2 gap-2">
                  <select value={condType} onChange={(e) => setCondType(e.target.value)} className="rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1">
                    <option value="value">Highlight Rule</option>
                    <option value="data_bar">Data Bars</option>
                    <option value="color_scale">3-Color Heatmap</option>
                  </select>
                  <select value={condOp} onChange={(e) => setCondOp(e.target.value)} disabled={condType !== "value"} className="rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1">
                    <option value="gt">Greater Than</option>
                    <option value="lt">Less Than</option>
                    <option value="eq">Equal To</option>
                    <option value="between">Between</option>
                    <option value="contains">Text Contains</option>
                    <option value="duplicate">Duplicate Values</option>
                  </select>
                </div>
                {condType === "value" && condOp !== "duplicate" && (
                  <div className="flex gap-2">
                    <input type="text" value={condVal1} onChange={(e) => setCondVal1(e.target.value)} placeholder="Value 1" className="flex-1 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1" />
                    {condOp === "between" && (
                      <input type="text" value={condVal2} onChange={(e) => setCondVal2(e.target.value)} placeholder="Value 2" className="flex-1 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1" />
                    )}
                  </div>
                )}
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1">Fill <input type="color" value={condFill} onChange={(e) => setCondFill(e.target.value)} /></label>
                  <label className="flex items-center gap-1">Text <input type="color" value={condFg} onChange={(e) => setCondFg(e.target.value)} /></label>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const rule: ConditionalRule = {
                        id: `cf-${Date.now()}`,
                        range: selRangeLabel,
                        rule_type: condType,
                        operator: condOp,
                        value1: condVal1,
                        value2: condVal2,
                        fill_color: condFill,
                        text_color: condFg,
                      };
                      commitBodyWithHistory({
                        ...body,
                        sheets: body.sheets.map((s, i) =>
                          i === activeSheetIndex
                            ? { ...s, conditional_rules: [...(s.conditional_rules ?? []), rule] }
                            : s,
                        ),
                      });
                      setActiveModal(null);
                    }}
                    className="flex-1 rounded bg-[var(--accent-primary)] py-1.5 font-medium text-white"
                  >
                    Apply Rule
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      commitBodyWithHistory({
                        ...body,
                        sheets: body.sheets.map((s, i) =>
                          i === activeSheetIndex ? { ...s, conditional_rules: [] } : s,
                        ),
                      });
                      setActiveModal(null);
                    }}
                    className="rounded border border-[var(--border-strong)] px-3 py-1.5"
                  >
                    Clear All
                  </button>
                </div>
              </div>
            )}

            {activeModal === "pivot" && (
              <div className="space-y-2">
                <label className="block">
                  <span>Source Range</span>
                  <input type="text" value={pivotRange} onChange={(e) => setPivotRange(e.target.value)} className="mt-1 w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1" />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label>
                    <span>Row Field Column Offset (0-based)</span>
                    <input type="number" min={0} value={pivotRowCol} onChange={(e) => setPivotRowCol(Number(e.target.value) || 0)} className="mt-1 w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1" />
                  </label>
                  <label>
                    <span>Value Field Column Offset (0-based)</span>
                    <input type="number" min={0} value={pivotValCol} onChange={(e) => setPivotValCol(Number(e.target.value) || 0)} className="mt-1 w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1" />
                  </label>
                </div>
                <label className="block">
                  <span>Aggregation</span>
                  <select value={pivotAgg} onChange={(e) => setPivotAgg(e.target.value as typeof pivotAgg)} className="mt-1 w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1">
                    <option value="SUM">SUM</option>
                    <option value="AVERAGE">AVERAGE</option>
                    <option value="COUNT">COUNT</option>
                    <option value="MIN">MIN</option>
                    <option value="MAX">MAX</option>
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const pivotSheet = buildPivotSheet(
                      activeSheet,
                      pivotRange,
                      pivotRowCol,
                      pivotValCol,
                      pivotAgg,
                      `Pivot_${body.sheets.length + 1}`,
                    );
                    commitBodyWithHistory({
                      ...body,
                      sheets: [...body.sheets, pivotSheet],
                      active_sheet_index: body.sheets.length,
                    });
                    setActiveModal(null);
                    addToast("success", `Created pivot sheet ${pivotSheet.name}`);
                  }}
                  className="w-full rounded bg-[var(--accent-primary)] py-1.5 font-medium text-white"
                >
                  Create Pivot Sheet
                </button>
              </div>
            )}

            {activeModal === "chart" && (
              <div className="space-y-2">
                <label className="block">
                  <span>Chart Title</span>
                  <input type="text" value={chartTitle} onChange={(e) => setChartTitle(e.target.value)} className="mt-1 w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1" />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label>
                    <span>Type</span>
                    <select value={chartType} onChange={(e) => setChartType(e.target.value)} className="mt-1 w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1">
                      <option value="column">Column</option>
                      <option value="bar">Horizontal Bar</option>
                      <option value="line">Line</option>
                      <option value="area">Area</option>
                      <option value="pie">Pie</option>
                    </select>
                  </label>
                  <label>
                    <span>Data Range (e.g. A1:B6)</span>
                    <input type="text" value={chartRange} onChange={(e) => setChartRange(e.target.value)} className="mt-1 w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1" />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const ch: SheetChart = {
                      id: `chart-${Date.now()}`,
                      chart_type: chartType,
                      title: chartTitle,
                      data_range: chartRange,
                      x_px: 20,
                      y_px: 20,
                      w_px: 340,
                      h_px: 210,
                    };
                    commitBodyWithHistory({
                      ...body,
                      sheets: body.sheets.map((s, i) =>
                        i === activeSheetIndex ? { ...s, charts: [...(s.charts ?? []), ch] } : s,
                      ),
                    });
                    setActiveModal(null);
                  }}
                  className="w-full rounded bg-[var(--accent-primary)] py-1.5 font-medium text-white"
                >
                  Insert Chart
                </button>
              </div>
            )}

            {activeModal === "fx" && (
              <div className="space-y-2">
                <input
                  type="text"
                  value={fxSearch}
                  onChange={(e) => setFxSearch(e.target.value)}
                  placeholder="Search 70+ Excel functions (e.g. VLOOKUP, PMT, SUMIFS)..."
                  autoFocus
                  className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1"
                />
                <div className="max-h-64 space-y-1 overflow-y-auto">
                  {FORMULA_CATALOG.filter(
                    (f) =>
                      !fxSearch.trim() ||
                      f.name.toLowerCase().includes(fxSearch.toLowerCase()) ||
                      f.category.toLowerCase().includes(fxSearch.toLowerCase()) ||
                      f.description.toLowerCase().includes(fxSearch.toLowerCase()),
                  ).map((item) => (
                    <button
                      key={item.name}
                      type="button"
                      onClick={() => {
                        setActiveModal(null);
                        startInlineEdit(activeCell.row, activeCell.col, `=${item.syntax}`);
                      }}
                      className="flex w-full flex-col rounded border border-[var(--border-subtle)] px-2 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold text-[var(--accent-primary)]">={item.syntax}</span>
                        <span className="text-[10px] text-[var(--text-muted)]">{item.category}</span>
                      </div>
                      <span className="text-[11px] text-[var(--text-secondary)]">{item.description}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeModal === "names" && (
              <div className="space-y-2">
                <div className="flex gap-1.5">
                  <input type="text" value={newNameKey} onChange={(e) => setNewNameKey(e.target.value)} placeholder="Name (e.g. TaxRate)" className="w-32 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1" />
                  <input type="text" value={newNameRef} onChange={(e) => setNewNameRef(e.target.value)} placeholder="Sheet1!A1:A5" className="flex-1 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1" />
                  <button
                    type="button"
                    onClick={() => {
                      const k = newNameKey.trim();
                      if (!k || !newNameRef.trim()) return;
                      const nextNamed = { ...(body.named_ranges ?? {}), [k]: newNameRef.trim() };
                      commitBodyWithHistory({
                        ...body,
                        named_ranges: nextNamed,
                        sheets: evaluateWorkbookClient(body.sheets, nextNamed),
                      });
                      setNewNameKey("");
                    }}
                    className="rounded bg-[var(--accent-primary)] px-2.5 py-1 text-white"
                  >
                    Add
                  </button>
                </div>
                <div className="max-h-40 space-y-1 overflow-y-auto">
                  {Object.entries(body.named_ranges ?? {}).map(([k, ref]) => (
                    <div key={k} className="flex items-center justify-between rounded border border-[var(--border-subtle)] px-2 py-1">
                      <span className="font-mono font-semibold">{k}</span>
                      <span className="font-mono text-[var(--text-secondary)]">{ref}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeModal === "validation" && (
              <div className="space-y-2">
                <div>Target Range: <strong>{selRangeLabel}</strong></div>
                <select value={valKind} onChange={(e) => setValKind(e.target.value)} className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1">
                  <option value="list">Dropdown List (comma-separated)</option>
                  <option value="number">Number Range (min,max)</option>
                </select>
                <input type="text" value={valCriteria} onChange={(e) => setValCriteria(e.target.value)} placeholder="Pending,Approved,Rejected" className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1" />
                <button
                  type="button"
                  onClick={() => {
                    const rule: DataValidationRule = {
                      id: `dv-${Date.now()}`,
                      range: selRangeLabel,
                      kind: valKind,
                      criteria: valCriteria,
                      allow_blank: true,
                    };
                    commitBodyWithHistory({
                      ...body,
                      sheets: body.sheets.map((s, i) =>
                        i === activeSheetIndex
                          ? { ...s, validations: [...(s.validations ?? []), rule] }
                          : s,
                      ),
                    });
                    setActiveModal(null);
                  }}
                  className="w-full rounded bg-[var(--accent-primary)] py-1.5 font-medium text-white"
                >
                  Save Validation Rule
                </button>
              </div>
            )}

            {activeModal === "goalseek" && (
              <div className="space-y-2">
                <label className="block">
                  <span>Set Formula Cell</span>
                  <input type="text" value={gsTargetCell} onChange={(e) => setGsTargetCell(e.target.value)} className="mt-1 w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1 font-mono" />
                </label>
                <label className="block">
                  <span>To Value</span>
                  <input type="number" value={gsTargetVal} onChange={(e) => setGsTargetVal(e.target.value)} className="mt-1 w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1 font-mono" />
                </label>
                <label className="block">
                  <span>By Changing Cell</span>
                  <input type="text" value={gsChangeCell} onChange={(e) => setGsChangeCell(e.target.value)} className="mt-1 w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1 font-mono" />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const res = solveGoalSeek(
                      activeSheet,
                      gsTargetCell,
                      Number(gsTargetVal) || 0,
                      gsChangeCell,
                      body.sheets,
                      body.named_ranges,
                    );
                    if (res.success) {
                      commitBodyWithHistory({
                        ...body,
                        sheets: body.sheets.map((s, i) => (i === activeSheetIndex ? res.sheet : s)),
                      });
                      addToast("success", `Goal Seek converged: ${gsChangeCell} = ${Math.round(res.value * 1e4) / 1e4}`);
                    } else {
                      addToast("warning", "Goal Seek could not converge for those cells.");
                    }
                    setActiveModal(null);
                  }}
                  className="w-full rounded bg-[var(--accent-primary)] py-1.5 font-medium text-white"
                >
                  Run Goal Seek
                </button>
              </div>
            )}

            {activeModal === "analyze" && analyzeSummary && (
              <dl className="grid grid-cols-2 gap-y-2">
                <dt className="text-[var(--text-muted)]">Numeric Cells</dt>
                <dd className="tabular-nums text-right font-semibold">{analyzeSummary.count}</dd>
                <dt className="text-[var(--text-muted)]">Sum</dt>
                <dd className="tabular-nums text-right font-semibold">{Math.round(analyzeSummary.sum * 100) / 100}</dd>
                <dt className="text-[var(--text-muted)]">Mean (Average)</dt>
                <dd className="tabular-nums text-right font-semibold">{Math.round(analyzeSummary.mean * 100) / 100}</dd>
                <dt className="text-[var(--text-muted)]">Median</dt>
                <dd className="tabular-nums text-right font-semibold">{Math.round(analyzeSummary.median * 100) / 100}</dd>
                <dt className="text-[var(--text-muted)]">Min / Max</dt>
                <dd className="tabular-nums text-right font-semibold">{analyzeSummary.min} / {analyzeSummary.max}</dd>
                <dt className="text-[var(--text-muted)]">Std. Deviation</dt>
                <dd className="tabular-nums text-right font-semibold">{Math.round(analyzeSummary.stdev * 100) / 100}</dd>
              </dl>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default SpreadsheetEditor;
