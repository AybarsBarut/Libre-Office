import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlertTriangle,
  Bold,
  Italic,
  Plus,
  Sigma,
  Table2,
  Unlock,
} from "lucide-react";
import type {
  CanonicalDocument,
  CellData,
  CellStyle,
  CellValue,
  Sheet,
  SpreadsheetBody,
  TextAlign,
} from "../../types/document";
import { useWorkspaceStore } from "../../store/workspace";
import { cellDisplay, colToLetters, evaluateSheetClient } from "../../lib/formula";
import { t } from "../../i18n";

interface SpreadsheetEditorProps {
  doc: CanonicalDocument;
}

interface CellCoord {
  row: number;
  col: number;
}

const MIN_ROWS = 30;
const MIN_COLS = 14;
const DEFAULT_COL_WIDTH_PX = 108;
const DEFAULT_ROW_HEIGHT_PX = 28;

function cellKey(row: number, col: number): string {
  return `${row}:${col}`;
}

function defaultCellStyle(): CellStyle {
  return {
    bold: false,
    italic: false,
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
  };
}

export const SpreadsheetEditor: React.FC<SpreadsheetEditorProps> = ({ doc }) => {
  const language = useWorkspaceStore((s) => s.language);
  const updateActiveBody = useWorkspaceStore((s) => s.updateActiveBody);
  const unlockActive = useWorkspaceStore((s) => s.unlockActive);

  const [activeCell, setActiveCell] = useState<CellCoord>({ row: 0, col: 0 });
  const [editingCell, setEditingCell] = useState<CellCoord | null>(null);
  const [draftValue, setDraftValue] = useState<string>("");
  const [fxFocused, setFxFocused] = useState<boolean>(false);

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

  const cellMap = useMemo(() => {
    const map = new Map<string, CellData>();
    if (!activeSheet) return map;
    for (const cell of activeSheet.cells) {
      map.set(cellKey(cell.row, cell.col), cell);
    }
    return map;
  }, [activeSheet]);

  const { rowCount, colCount } = useMemo(() => {
    if (!activeSheet) {
      return { rowCount: MIN_ROWS, colCount: MIN_COLS };
    }
    let maxRow = -1;
    let maxCol = -1;
    for (const c of activeSheet.cells) {
      if (c.row > maxRow) maxRow = c.row;
      if (c.col > maxCol) maxCol = c.col;
    }
    return {
      rowCount: Math.max(MIN_ROWS, maxRow + 1),
      colCount: Math.max(MIN_COLS, maxCol + 1),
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
  }, [doc.id, activeSheetIndex]);

  useEffect(() => {
    if (editingCell && inlineInputRef.current && !fxFocused) {
      inlineInputRef.current.focus();
    }
  }, [editingCell, fxFocused]);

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

      const evaluatedSheet = evaluateSheetClient({
        ...activeSheet,
        cells: nextCells,
      });

      const nextSheets = body.sheets.map((sheet, i) =>
        i === activeSheetIndex ? evaluatedSheet : sheet,
      );

      updateActiveBody({ ...body, sheets: nextSheets }, true);
    },
    [body, activeSheet, activeSheetIndex, isLocked, updateActiveBody],
  );

  const startInlineEdit = useCallback(
    (row: number, col: number, initialText?: string) => {
      if (isLocked) return;
      const existing = cellMap.get(cellKey(row, col));
      const initial =
        initialText !== undefined ? initialText : cellRawInput(existing);
      suppressBlurRef.current = false;
      setActiveCell({ row, col });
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
    (dRow: number, dCol: number) => {
      setActiveCell((prev) => ({
        row: Math.max(0, Math.min(rowCount - 1, prev.row + dRow)),
        col: Math.max(0, Math.min(colCount - 1, prev.col + dCol)),
      }));
    },
    [rowCount, colCount],
  );

  const updateActiveCellStyle = useCallback(
    (patch: Partial<CellStyle>) => {
      if (!body || !activeSheet || isLocked) return;
      const nextCells = [...activeSheet.cells];
      const idx = nextCells.findIndex(
        (c) => c.row === activeCell.row && c.col === activeCell.col,
      );
      const base =
        idx >= 0
          ? nextCells[idx]
          : createEmptyCell(activeCell.row, activeCell.col);

      const updated: CellData = {
        ...base,
        style: { ...base.style, ...patch },
        dirty: true,
      };

      if (idx >= 0) {
        nextCells[idx] = updated;
      } else {
        nextCells.push(updated);
      }

      const nextSheets = body.sheets.map((sheet, i) =>
        i === activeSheetIndex ? { ...sheet, cells: nextCells } : sheet,
      );
      updateActiveBody({ ...body, sheets: nextSheets }, true);
    },
    [body, activeSheet, activeSheetIndex, activeCell, isLocked, updateActiveBody],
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
      if (editingCell) {
        commitActiveEdit();
      }
      setEditingCell(null);
      setFxFocused(false);
      setActiveCell({ row: 0, col: 0 });
      updateActiveBody({ ...body, active_sheet_index: index }, false);
    },
    [body, activeSheetIndex, editingCell, commitActiveEdit, updateActiveBody],
  );

  const handleAddSheet = useCallback(() => {
    if (!body || isDocReadOnly) return;
    if (editingCell) {
      commitActiveEdit();
    }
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
    updateActiveBody(
      { ...body, sheets: nextSheets, active_sheet_index: nextSheets.length - 1 },
      true,
    );
  }, [body, isDocReadOnly, editingCell, commitActiveEdit, updateActiveBody]);

  const handleGridKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (editingCell) return;

      if (e.key === "ArrowUp") {
        e.preventDefault();
        moveSelection(-1, 0);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        moveSelection(1, 0);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        moveSelection(0, -1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        moveSelection(0, 1);
      } else if (e.key === "Tab") {
        e.preventDefault();
        moveSelection(0, e.shiftKey ? -1 : 1);
      } else if (e.key === "Enter" || e.key === "F2") {
        e.preventDefault();
        startInlineEdit(activeCell.row, activeCell.col);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        if (!isLocked) {
          commitCellValue(activeCell.row, activeCell.col, "");
        }
      } else if (
        e.key.length === 1 &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !isLocked
      ) {
        e.preventDefault();
        startInlineEdit(activeCell.row, activeCell.col, e.key);
      }
    },
    [
      editingCell,
      moveSelection,
      startInlineEdit,
      activeCell,
      isLocked,
      commitCellValue,
    ],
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
    if (editingCell) {
      commitActiveEdit();
    }
  }, [editingCell, commitActiveEdit]);

  const handleFxKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        e.preventDefault();
        suppressBlurRef.current = true;
        if (editingCell) {
          commitActiveEdit();
        } else {
          commitCellValue(activeCell.row, activeCell.col, draftValue);
        }
        setFxFocused(false);
        moveSelection(e.shiftKey ? -1 : 1, 0);
        gridContainerRef.current?.focus();
      } else if (e.key === "Tab") {
        e.preventDefault();
        suppressBlurRef.current = true;
        if (editingCell) {
          commitActiveEdit();
        } else {
          commitCellValue(activeCell.row, activeCell.col, draftValue);
        }
        setFxFocused(false);
        moveSelection(0, e.shiftKey ? -1 : 1);
        gridContainerRef.current?.focus();
      } else if (e.key === "Escape") {
        e.preventDefault();
        cancelActiveEdit();
      }
    },
    [
      editingCell,
      commitActiveEdit,
      commitCellValue,
      activeCell,
      draftValue,
      moveSelection,
      cancelActiveEdit,
    ],
  );

  if (!body) return null;

  const isBold = Boolean(activeCellData?.style.bold);
  const isItalic = Boolean(activeCellData?.style.italic);
  const activeAlign: TextAlign | null = activeCellData?.style.align ?? null;

  return (
    <div
      className="flex h-full w-full flex-col overflow-hidden select-none"
      style={{
        backgroundColor: "var(--bg-canvas)",
        color: "var(--text-primary)",
      }}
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
            onClick={() => {
              void unlockActive();
            }}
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

      {/* Top Formula & Quick Formatting Bar */}
      <div
        className="flex flex-wrap items-center gap-2 border-b px-3 py-1.5"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        {/* Active Cell Coordinate */}
        <div
          className="tabular-nums flex h-7 min-w-[58px] items-center justify-center rounded-md border px-2 font-mono text-xs font-semibold"
          style={{
            backgroundColor: "var(--bg-muted)",
            borderColor: "var(--border-subtle)",
            color: "var(--text-primary)",
          }}
          aria-label="Active cell coordinate"
        >
          {activeCoordLabel}
        </div>

        {/* Quick Format Controls */}
        <div
          className="flex items-center gap-0.5 rounded-md border p-0.5"
          style={{
            backgroundColor: "var(--bg-canvas)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <button
            type="button"
            disabled={isLocked}
            onClick={() => updateActiveCellStyle({ bold: !isBold })}
            title="Bold"
            aria-label="Bold"
            aria-pressed={isBold}
            className="inline-flex h-6 w-6 items-center justify-center rounded transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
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
            onClick={() => updateActiveCellStyle({ italic: !isItalic })}
            title="Italic"
            aria-label="Italic"
            aria-pressed={isItalic}
            className="inline-flex h-6 w-6 items-center justify-center rounded transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              backgroundColor: isItalic ? "var(--bg-active)" : "transparent",
              color: isItalic ? "var(--accent-primary)" : "var(--text-secondary)",
            }}
          >
            <Italic className="h-3.5 w-3.5" />
          </button>

          <div
            className="mx-0.5 h-4 w-px"
            style={{ backgroundColor: "var(--border-subtle)" }}
          />

          <button
            type="button"
            disabled={isLocked}
            onClick={() => updateActiveCellStyle({ align: "left" })}
            title="Align Left"
            aria-label="Align Left"
            aria-pressed={activeAlign === "left"}
            className="inline-flex h-6 w-6 items-center justify-center rounded transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              backgroundColor:
                activeAlign === "left" ? "var(--bg-active)" : "transparent",
              color:
                activeAlign === "left"
                  ? "var(--accent-primary)"
                  : "var(--text-secondary)",
            }}
          >
            <AlignLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={isLocked}
            onClick={() => updateActiveCellStyle({ align: "center" })}
            title="Align Center"
            aria-label="Align Center"
            aria-pressed={activeAlign === "center"}
            className="inline-flex h-6 w-6 items-center justify-center rounded transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              backgroundColor:
                activeAlign === "center" ? "var(--bg-active)" : "transparent",
              color:
                activeAlign === "center"
                  ? "var(--accent-primary)"
                  : "var(--text-secondary)",
            }}
          >
            <AlignCenter className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={isLocked}
            onClick={() => updateActiveCellStyle({ align: "right" })}
            title="Align Right"
            aria-label="Align Right"
            aria-pressed={activeAlign === "right"}
            className="inline-flex h-6 w-6 items-center justify-center rounded transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              backgroundColor:
                activeAlign === "right" ? "var(--bg-active)" : "transparent",
              color:
                activeAlign === "right"
                  ? "var(--accent-primary)"
                  : "var(--text-secondary)",
            }}
          >
            <AlignRight className="h-3.5 w-3.5" />
          </button>

          <div
            className="mx-0.5 h-4 w-px"
            style={{ backgroundColor: "var(--border-subtle)" }}
          />

          <button
            type="button"
            disabled={isLocked}
            onClick={handleQuickSum}
            title="Insert =SUM(...)"
            aria-label="Insert SUM formula"
            className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-80"
            style={{
              color: "var(--text-secondary)",
            }}
          >
            <Sigma className="h-3.5 w-3.5" />
            <span className="font-mono">SUM</span>
          </button>
        </div>

        {/* Formula Input Box */}
        <div
          className="flex min-w-[200px] flex-1 items-center rounded-md border px-2 py-0.5"
          style={{
            backgroundColor: "var(--bg-canvas)",
            borderColor: fxFocused
              ? "var(--accent-primary)"
              : "var(--border-subtle)",
          }}
        >
          <span
            className="mr-2 font-serif text-xs font-semibold italic select-none"
            style={{ color: "var(--text-muted)" }}
          >
            fx
          </span>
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

      {/* Scrollable Grid */}
      <div
        ref={gridContainerRef}
        tabIndex={0}
        onKeyDown={handleGridKeyDown}
        className="relative flex-1 overflow-auto outline-none"
        style={{ backgroundColor: "var(--bg-surface)" }}
      >
        {activeSheet ? (
          <table
            className="border-collapse table-fixed"
            style={{ minWidth: "max-content" }}
          >
            <thead>
              <tr>
                {/* Top-Left Corner */}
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
                  const isColActive = activeCell.col === colIdx;
                  return (
                    <th
                      key={colIdx}
                      className="sticky top-0 z-20 h-7 border-r border-b px-2 text-center text-xs font-semibold"
                      style={{
                        width: `${colW}px`,
                        minWidth: `${colW}px`,
                        maxWidth: `${colW}px`,
                        backgroundColor: isColActive
                          ? "var(--bg-active)"
                          : "var(--bg-muted)",
                        borderColor: "var(--border-subtle)",
                        color: isColActive
                          ? "var(--accent-primary)"
                          : "var(--text-secondary)",
                      }}
                    >
                      {colToLetters(colIdx)}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: rowCount }, (_, rowIdx) => {
                const rowH = rowHeightsMap.get(rowIdx) ?? DEFAULT_ROW_HEIGHT_PX;
                const isRowActive = activeCell.row === rowIdx;
                return (
                  <tr key={rowIdx} style={{ height: `${rowH}px` }}>
                    {/* Sticky Row Header */}
                    <th
                      className="tabular-nums sticky left-0 z-10 w-12 border-r border-b px-1.5 text-center text-[11px] font-medium"
                      style={{
                        backgroundColor: isRowActive
                          ? "var(--bg-active)"
                          : "var(--bg-muted)",
                        borderColor: "var(--border-subtle)",
                        color: isRowActive
                          ? "var(--accent-primary)"
                          : "var(--text-secondary)",
                      }}
                    >
                      {rowIdx + 1}
                    </th>
                    {Array.from({ length: colCount }, (__, colIdx) => {
                      const cell = cellMap.get(cellKey(rowIdx, colIdx));
                      const isSelected =
                        activeCell.row === rowIdx && activeCell.col === colIdx;
                      const isEditing =
                        editingCell !== null &&
                        editingCell.row === rowIdx &&
                        editingCell.col === colIdx;

                      const isNumeric = cell?.value.kind === "number";
                      const isError = cell?.value.kind === "error";
                      const resolvedAlign: TextAlign =
                        cell?.style.align ?? (isNumeric ? "right" : "left");

                      const bgColor =
                        cell?.style.background_color ??
                        (isSelected ? "var(--bg-active)" : "var(--bg-surface)");

                      const textColor = isError
                        ? "var(--status-danger)"
                        : (cell?.style.text_color ?? "var(--text-primary)");

                      return (
                        <td
                          key={colIdx}
                          onClick={() => {
                            if (
                              editingCell &&
                              (editingCell.row !== rowIdx ||
                                editingCell.col !== colIdx)
                            ) {
                              commitActiveEdit();
                            }
                            setActiveCell({ row: rowIdx, col: colIdx });
                            setFxFocused(false);
                            gridContainerRef.current?.focus();
                          }}
                          onDoubleClick={() => {
                            startInlineEdit(rowIdx, colIdx);
                          }}
                          className="relative border-r border-b px-2 py-0.5 text-xs overflow-hidden whitespace-nowrap text-ellipsis cursor-cell"
                          style={{
                            height: `${rowH}px`,
                            backgroundColor: bgColor,
                            borderColor: "var(--border-subtle)",
                            color: textColor,
                            fontWeight: cell?.style.bold ? 700 : 400,
                            fontStyle: cell?.style.italic ? "italic" : "normal",
                            textAlign: resolvedAlign,
                            fontFamily:
                              cell?.style.font_family ?? "var(--font-sans)",
                            fontSize: cell?.style.font_size_pt
                              ? `${cell.style.font_size_pt}pt`
                              : undefined,
                            boxShadow: isSelected
                              ? "inset 0 0 0 2px var(--accent-primary)"
                              : undefined,
                          }}
                        >
                          {isEditing && !fxFocused ? (
                            <input
                              ref={inlineInputRef}
                              type="text"
                              value={draftValue}
                              onChange={(e) => setDraftValue(e.target.value)}
                              onKeyDown={handleInlineKeyDown}
                              onBlur={handleInlineBlur}
                              className="absolute inset-0 h-full w-full px-2 text-xs outline-none"
                              style={{
                                backgroundColor: "var(--bg-surface)",
                                color: "var(--text-primary)",
                                fontWeight: cell?.style.bold ? 700 : 400,
                                fontStyle: cell?.style.italic ? "italic" : "normal",
                                textAlign: resolvedAlign,
                              }}
                            />
                          ) : (
                            <span
                              className={
                                isNumeric ? "tabular-nums" : undefined
                              }
                            >
                              {cell?.display ?? ""}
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
        ) : (
          <div
            className="flex h-full items-center justify-center text-sm"
            style={{ color: "var(--text-muted)" }}
          >
            No sheets available in workbook.
          </div>
        )}
      </div>

      {/* Bottom Sheet Tab Switcher */}
      <div
        className="flex items-center gap-1 overflow-x-auto border-t px-2 py-1.5"
        style={{
          backgroundColor: "var(--bg-canvas)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div
          className="flex items-center gap-1 pr-1"
          style={{ color: "var(--text-muted)" }}
        >
          <Table2 className="h-3.5 w-3.5" />
        </div>

        {sheets.map((sheet, idx) => {
          const isActive = idx === activeSheetIndex;
          return (
            <button
              key={`${sheet.name}-${idx}`}
              type="button"
              onClick={() => handleSelectSheet(idx)}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: isActive
                  ? "var(--bg-surface)"
                  : "transparent",
                color: isActive
                  ? "var(--accent-primary)"
                  : "var(--text-secondary)",
                border: isActive
                  ? "1px solid var(--border-strong)"
                  : "1px solid transparent",
              }}
            >
              <span>{sheet.name}</span>
              {sheet.protected && (
                <span
                  className="text-[10px] font-semibold"
                  style={{ color: "var(--status-warning)" }}
                >
                  (Protected)
                </span>
              )}
            </button>
          );
        })}

        <button
          type="button"
          disabled={isDocReadOnly}
          onClick={handleAddSheet}
          title="Add Sheet"
          className="ml-1 inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-80 whitespace-nowrap"
          style={{
            backgroundColor: "var(--bg-muted)",
            color: "var(--text-primary)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add Sheet</span>
        </button>
      </div>
    </div>
  );
};

export default SpreadsheetEditor;
