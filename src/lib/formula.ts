import type {
  CellData,
  CellStyle,
  CellValue,
  ConditionalRule,
  Sheet,
} from "../types/document";

export interface FormulaCatalogItem {
  name: string;
  category: "Lookup" | "Conditional" | "Logical" | "Financial" | "Math & Stats" | "Text" | "Date";
  syntax: string;
  description: string;
}

export const FORMULA_CATALOG: FormulaCatalogItem[] = [
  { name: "SUM", category: "Math & Stats", syntax: "SUM(A1:A10)", description: "Adds all numeric values in range." },
  { name: "AVERAGE", category: "Math & Stats", syntax: "AVERAGE(A1:A10)", description: "Arithmetic mean of numeric cells." },
  { name: "MEDIAN", category: "Math & Stats", syntax: "MEDIAN(A1:A10)", description: "Middle value of sorted numbers." },
  { name: "MODE", category: "Math & Stats", syntax: "MODE(A1:A10)", description: "Most frequently occurring number." },
  { name: "STDEV", category: "Math & Stats", syntax: "STDEV(A1:A10)", description: "Sample standard deviation." },
  { name: "VAR", category: "Math & Stats", syntax: "VAR(A1:A10)", description: "Sample variance." },
  { name: "PERCENTILE", category: "Math & Stats", syntax: "PERCENTILE(A1:A10, 0.75)", description: "k-th percentile (0..1)." },
  { name: "QUARTILE", category: "Math & Stats", syntax: "QUARTILE(A1:A10, 1)", description: "Quartile of a data set (0..4)." },
  { name: "RANK", category: "Math & Stats", syntax: "RANK(A1, A1:A10, 0)", description: "Rank of a number in a range." },
  { name: "SUMPRODUCT", category: "Math & Stats", syntax: "SUMPRODUCT(A1:A5, B1:B5)", description: "Sum of products across ranges." },
  { name: "VLOOKUP", category: "Lookup", syntax: "VLOOKUP(E1, A1:C10, 2, FALSE)", description: "Vertical lookup in first column." },
  { name: "HLOOKUP", category: "Lookup", syntax: "HLOOKUP(E1, A1:E3, 2, FALSE)", description: "Horizontal lookup in top row." },
  { name: "XLOOKUP", category: "Lookup", syntax: "XLOOKUP(E1, A1:A10, C1:C10, \"N/A\")", description: "Flexible lookup with fallback." },
  { name: "INDEX", category: "Lookup", syntax: "INDEX(A1:C10, 2, 3)", description: "Returns cell at row/col offset." },
  { name: "MATCH", category: "Lookup", syntax: "MATCH(\"Key\", A1:A10, 0)", description: "1-based position of item in range." },
  { name: "CHOOSE", category: "Lookup", syntax: "CHOOSE(2, \"A\", \"B\", \"C\")", description: "Selects value by 1-based index." },
  { name: "SUMIF", category: "Conditional", syntax: "SUMIF(A1:A10, \">100\", B1:B10)", description: "Conditional sum matching criteria." },
  { name: "SUMIFS", category: "Conditional", syntax: "SUMIFS(C1:C10, A1:A10, \"TR\", B1:B10, \">0\")", description: "Multi-criteria conditional sum." },
  { name: "COUNTIF", category: "Conditional", syntax: "COUNTIF(A1:A10, \">=50\")", description: "Count cells matching criteria." },
  { name: "COUNTIFS", category: "Conditional", syntax: "COUNTIFS(A1:A10, \"TR\", B1:B10, \">10\")", description: "Multi-criteria conditional count." },
  { name: "AVERAGEIF", category: "Conditional", syntax: "AVERAGEIF(A1:A10, \"TR\", B1:B10)", description: "Conditional average." },
  { name: "AVERAGEIFS", category: "Conditional", syntax: "AVERAGEIFS(C1:C10, A1:A10, \"TR\")", description: "Multi-criteria conditional average." },
  { name: "MINIFS", category: "Conditional", syntax: "MINIFS(C1:C10, A1:A10, \"TR\")", description: "Minimum matching criteria." },
  { name: "MAXIFS", category: "Conditional", syntax: "MAXIFS(C1:C10, A1:A10, \"TR\")", description: "Maximum matching criteria." },
  { name: "SUBTOTAL", category: "Conditional", syntax: "SUBTOTAL(9, A1:A10)", description: "Dynamic subtotal (9=SUM, 1=AVG, 2=COUNT)." },
  { name: "IF", category: "Logical", syntax: "IF(A1>10, \"High\", \"Low\")", description: "Conditional branch." },
  { name: "IFS", category: "Logical", syntax: "IFS(A1>=90, \"A\", A1>=80, \"B\", TRUE, \"C\")", description: "Multi-condition branch." },
  { name: "SWITCH", category: "Logical", syntax: "SWITCH(A1, 1, \"One\", 2, \"Two\", \"Other\")", description: "Matches value against cases." },
  { name: "IFERROR", category: "Logical", syntax: "IFERROR(A1/B1, 0)", description: "Fallback when formula errors." },
  { name: "AND", category: "Logical", syntax: "AND(A1>0, B1<10)", description: "TRUE if all arguments are TRUE." },
  { name: "OR", category: "Logical", syntax: "OR(A1>0, B1>0)", description: "TRUE if any argument is TRUE." },
  { name: "PMT", category: "Financial", syntax: "PMT(0.05/12, 36, 100000)", description: "Periodic loan payment." },
  { name: "FV", category: "Financial", syntax: "FV(0.05/12, 12, -500, -1000)", description: "Future value of investment." },
  { name: "PV", category: "Financial", syntax: "PV(0.06, 5, -1000)", description: "Present value of annuity." },
  { name: "NPV", category: "Financial", syntax: "NPV(0.1, B2:B6)", description: "Net present value of cash flows." },
  { name: "IRR", category: "Financial", syntax: "IRR(B1:B6)", description: "Internal rate of return." },
  { name: "SLN", category: "Financial", syntax: "SLN(10000, 1000, 5)", description: "Straight-line depreciation per period." },
  { name: "CONCAT", category: "Text", syntax: "CONCAT(A1, \" \", B1)", description: "Joins text strings." },
  { name: "TEXTJOIN", category: "Text", syntax: "TEXTJOIN(\", \", TRUE, A1:A5)", description: "Joins range with delimiter." },
  { name: "PROPER", category: "Text", syntax: "PROPER(A1)", description: "Capitalizes each word." },
  { name: "SUBSTITUTE", category: "Text", syntax: "SUBSTITUTE(A1, \"old\", \"new\")", description: "Replaces substring occurrences." },
  { name: "TODAY", category: "Date", syntax: "TODAY()", description: "Current date (YYYY-MM-DD)." },
  { name: "EOMONTH", category: "Date", syntax: "EOMONTH(TODAY(), 1)", description: "End of month offset." },
  { name: "NETWORKDAYS", category: "Date", syntax: "NETWORKDAYS(\"2026-01-01\", \"2026-01-31\")", description: "Working days between two dates." },
  { name: "SPARKLINE", category: "Math & Stats", syntax: "SPARKLINE(A1:F1, \"line\")", description: "Renders inline mini chart in cell." },
];

export function colToLetters(col: number): string {
  let s = "";
  let c = col + 1;
  while (c > 0) {
    const rem = (c - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    c = Math.floor((c - 1) / 26);
  }
  return s;
}

export function parseCellRef(ref: string): [number, number] | null {
  const clean = ref.trim().replace(/\$/g, "").toUpperCase();
  const match = /^([A-Z]+)([1-9][0-9]*)$/.exec(clean);
  if (!match) return null;
  let col = 0;
  for (let i = 0; i < match[1].length; i++) {
    col = col * 26 + (match[1].charCodeAt(i) - 64);
  }
  const row = parseInt(match[2], 10);
  return [row - 1, col - 1];
}

export function parseRangeRef(
  expr: string,
): { sheetName?: string; start: [number, number]; end: [number, number] } | null {
  const trimmed = expr.trim();
  let sheetName: string | undefined;
  let body = trimmed;
  const bangIdx = trimmed.lastIndexOf("!");
  if (bangIdx > 0) {
    sheetName = trimmed.slice(0, bangIdx).trim().replace(/^'+|'+$/g, "");
    body = trimmed.slice(bangIdx + 1).trim();
  }
  const parts = body.split(":");
  if (parts.length === 1) {
    const single = parseCellRef(parts[0]);
    if (!single) return null;
    return { sheetName, start: single, end: single };
  }
  if (parts.length !== 2) return null;
  const a = parseCellRef(parts[0]);
  const b = parseCellRef(parts[1]);
  if (!a || !b) return null;
  return {
    sheetName,
    start: [Math.min(a[0], b[0]), Math.min(a[1], b[1])],
    end: [Math.max(a[0], b[0]), Math.max(a[1], b[1])],
  };
}

export function cellDisplay(val: CellValue): string {
  switch (val.kind) {
    case "empty":
      return "";
    case "text":
      return val.value;
    case "number":
      return Number.isInteger(val.value)
        ? String(val.value)
        : String(Math.round(val.value * 1e10) / 1e10);
    case "bool":
      return val.value ? "TRUE" : "FALSE";
    case "error":
      return val.value;
    default:
      return "";
  }
}

export function formatCellDisplay(cell: CellData): string {
  if (cell.value.kind === "text" && cell.value.value.startsWith("__SPARKLINE__:")) {
    return "";
  }
  if (cell.value.kind !== "number") {
    return cell.display;
  }
  const n = cell.value.value;
  const nf = cell.style.number_format;
  const dec = typeof cell.style.decimals === "number" ? cell.style.decimals : 2;
  switch (nf) {
    case "number":
      return n.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
    case "currency_try":
      return `TRY ${n.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
    case "currency_usd":
      return `$${n.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
    case "currency_eur":
      return `€${n.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
    case "accounting":
      return n < 0
        ? `($${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })})`
        : `$${n.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
    case "percent":
      return `${(n * 100).toFixed(typeof cell.style.decimals === "number" ? cell.style.decimals : 1)}%`;
    case "scientific":
      return n.toExponential(dec);
    case "date": {
      const d = excelSerialToDate(n);
      return d ? d.toISOString().slice(0, 10) : cell.display;
    }
    default:
      if (typeof cell.style.decimals === "number") {
        return n.toFixed(cell.style.decimals);
      }
      return cell.display;
  }
}

const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);

function dateToExcelSerial(d: Date): number {
  const utc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.round((utc - EXCEL_EPOCH_MS) / 86_400_000);
}

function excelSerialToDate(serial: number): Date | null {
  if (!Number.isFinite(serial) || serial < 0 || serial > 2958465) return null;
  return new Date(EXCEL_EPOCH_MS + Math.round(serial) * 86_400_000);
}

function parseDateFlexible(val: CellValue): Date | null {
  if (val.kind === "number") return excelSerialToDate(val.value);
  if (val.kind === "text") {
    const parsed = Date.parse(val.value.trim());
    if (!Number.isNaN(parsed)) return new Date(parsed);
  }
  return null;
}

export function evaluateSheetClient(
  sheet: Sheet,
  allSheets?: Sheet[],
  namedRanges?: Record<string, string>,
): Sheet {
  const sheetsList = allSheets && allSheets.length > 0 ? allSheets : [sheet];
  const sheetMapByName = new Map<string, Map<string, CellData>>();
  for (const sh of sheetsList) {
    const m = new Map<string, CellData>();
    for (const c of sh.cells) m.set(`${c.row}:${c.col}`, c);
    sheetMapByName.set(sh.name.toLowerCase(), m);
  }
  const activeMap = new Map<string, CellData>();
  for (const c of sheet.cells) activeMap.set(`${c.row}:${c.col}`, c);
  sheetMapByName.set(sheet.name.toLowerCase(), activeMap);

  const cache = new Map<string, CellValue>();
  const visiting = new Set<string>();

  const toNum = (v: CellValue): number | null => {
    if (v.kind === "number") return v.value;
    if (v.kind === "bool") return v.value ? 1 : 0;
    if (v.kind === "text" && v.value.trim() !== "" && !Number.isNaN(Number(v.value))) {
      return Number(v.value);
    }
    return null;
  };

  const toBool = (v: CellValue): boolean => {
    if (v.kind === "bool") return v.value;
    if (v.kind === "number") return v.value !== 0;
    if (v.kind === "text") return v.value.trim().toUpperCase() === "TRUE";
    return false;
  };

  const resolveNamed = (ident: string): string => {
    if (!namedRanges) return ident;
    const hit = Object.entries(namedRanges).find(([k]) => k.toLowerCase() === ident.trim().toLowerCase());
    return hit ? hit[1] : ident;
  };

  const getCellVal = (targetSheetName: string | undefined, r: number, c: number): CellValue => {
    const sName = (targetSheetName ?? sheet.name).toLowerCase();
    const cacheKey = `${sName}!${r}:${c}`;
    if (cache.has(cacheKey)) return cache.get(cacheKey)!;
    if (visiting.has(cacheKey)) return { kind: "error", value: "#REF!" };
    visiting.add(cacheKey);
    const map = sheetMapByName.get(sName);
    const cell = map?.get(`${r}:${c}`);
    let val: CellValue = cell ? cell.value : { kind: "empty" };
    if (cell?.formula) {
      val = evalFormulaStr(cell.formula, targetSheetName ?? sheet.name);
    }
    visiting.delete(cacheKey);
    cache.set(cacheKey, val);
    return val;
  };

  const resolveRangeMatrix = (expr: string, curSheet: string): CellValue[][] | null => {
    const resolved = resolveNamed(expr);
    const parsed = parseRangeRef(resolved);
    if (!parsed) return null;
    const sName = parsed.sheetName ?? curSheet;
    const rows: CellValue[][] = [];
    for (let r = parsed.start[0]; r <= parsed.end[0]; r++) {
      const rowVals: CellValue[] = [];
      for (let c = parsed.start[1]; c <= parsed.end[1]; c++) {
        rowVals.push(getCellVal(sName, r, c));
      }
      rows.push(rowVals);
    }
    return rows;
  };

  const collectArgsVals = (args: string[], curSheet: string): CellValue[] => {
    const out: CellValue[] = [];
    for (const a of args) {
      const resolved = resolveNamed(a);
      if (resolved.includes(":")) {
        const mat = resolveRangeMatrix(resolved, curSheet);
        if (mat) {
          for (const row of mat) out.push(...row);
          continue;
        }
      }
      out.push(evalExpr(resolved, curSheet));
    }
    return out;
  };

  const collectArgsNums = (args: string[], curSheet: string): number[] => {
    const nums: number[] = [];
    for (const v of collectArgsVals(args, curSheet)) {
      if (v.kind === "empty") continue;
      const n = toNum(v);
      if (n !== null && Number.isFinite(n)) nums.push(n);
    }
    return nums;
  };

  const splitArgs = (inner: string): string[] => {
    const out: string[] = [];
    let cur = "";
    let depth = 0;
    let inQuotes = false;
    for (const ch of inner) {
      if (ch === '"') {
        inQuotes = !inQuotes;
        cur += ch;
      } else if (!inQuotes) {
        if (ch === "(") depth++;
        else if (ch === ")") depth = Math.max(0, depth - 1);
        if ((ch === "," || ch === ";") && depth === 0) {
          out.push(cur.trim());
          cur = "";
          continue;
        }
        cur += ch;
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  };

  const matchesCriteria = (val: CellValue, rawCrit: string): boolean => {
    const crit = rawCrit.trim();
    for (const op of ["<=", ">=", "<>", "!=", "=", "<", ">"]) {
      if (crit.startsWith(op)) {
        const rhs = crit.slice(op.length).trim();
        const a = toNum(val);
        const b = rhs !== "" && !Number.isNaN(Number(rhs)) ? Number(rhs) : null;
        if (a !== null && b !== null) {
          if (op === "=") return Math.abs(a - b) < 1e-10;
          if (op === "<>" || op === "!=") return Math.abs(a - b) >= 1e-10;
          if (op === "<") return a < b;
          if (op === ">") return a > b;
          if (op === "<=") return a <= b;
          if (op === ">=") return a >= b;
        }
        const sa = cellDisplay(val).toLowerCase();
        const sb = rhs.toLowerCase();
        if (op === "=") return sa === sb;
        if (op === "<>" || op === "!=") return sa !== sb;
        return false;
      }
    }
    if (crit.includes("*") || crit.includes("?")) {
      const escaped = crit.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
      return new RegExp(`^${escaped}$`, "i").test(cellDisplay(val));
    }
    const a = toNum(val);
    const b = crit !== "" && !Number.isNaN(Number(crit)) ? Number(crit) : null;
    if (a !== null && b !== null) return Math.abs(a - b) < 1e-10;
    return cellDisplay(val).toLowerCase() === crit.toLowerCase();
  };

  // Recursive descent expression parser with Excel precedence
  const evalExpr = (rawExpr: string, curSheet: string): CellValue => {
    const t = rawExpr.trim();
    if (!t) return { kind: "empty" };
    return parseCompare(t, curSheet);
  };

  const findTopOp = (expr: string, ops: string[]): { idx: number; op: string } | null => {
    let depth = 0;
    let inQuotes = false;
    for (let i = expr.length - 1; i >= 0; i--) {
      const ch = expr[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (!inQuotes) {
        if (ch === ")") depth++;
        else if (ch === "(") depth = Math.max(0, depth - 1);
        else if (depth === 0) {
          for (const op of ops) {
            if (op.length === 2 && i >= 1 && expr.slice(i - 1, i + 1) === op) {
              return { idx: i - 1, op };
            }
            if (op.length === 1 && ch === op && i > 0) {
              const prev = expr[i - 1];
              if ((op === "+" || op === "-") && "+-*/^&=<>(,".includes(prev)) {
                continue;
              }
              if ((op === "=" || op === "<" || op === ">") && "<>".includes(prev)) {
                continue;
              }
              return { idx: i, op };
            }
          }
        }
      }
    }
    return null;
  };

  const parseCompare = (expr: string, curSheet: string): CellValue => {
    const hit = findTopOp(expr, ["<=", ">=", "<>", "!=", "=", "<", ">"]);
    if (!hit) return parseConcat(expr, curSheet);
    const lhs = parseConcat(expr.slice(0, hit.idx), curSheet);
    const rhs = parseConcat(expr.slice(hit.idx + hit.op.length), curSheet);
    if (lhs.kind === "error") return lhs;
    if (rhs.kind === "error") return rhs;
    const a = toNum(lhs);
    const b = toNum(rhs);
    if (a !== null && b !== null) {
      if (hit.op === "=") return { kind: "bool", value: Math.abs(a - b) < 1e-10 };
      if (hit.op === "<>" || hit.op === "!=") return { kind: "bool", value: Math.abs(a - b) >= 1e-10 };
      if (hit.op === "<") return { kind: "bool", value: a < b };
      if (hit.op === ">") return { kind: "bool", value: a > b };
      if (hit.op === "<=") return { kind: "bool", value: a <= b };
      if (hit.op === ">=") return { kind: "bool", value: a >= b };
    }
    const sa = cellDisplay(lhs).toLowerCase();
    const sb = cellDisplay(rhs).toLowerCase();
    if (hit.op === "=") return { kind: "bool", value: sa === sb };
    if (hit.op === "<>" || hit.op === "!=") return { kind: "bool", value: sa !== sb };
    return { kind: "bool", value: hit.op === "<" ? sa < sb : hit.op === ">" ? sa > sb : hit.op === "<=" ? sa <= sb : sa >= sb };
  };

  const parseConcat = (expr: string, curSheet: string): CellValue => {
    const hit = findTopOp(expr, ["&"]);
    if (!hit) return parseAddSub(expr, curSheet);
    const lhs = parseConcat(expr.slice(0, hit.idx), curSheet);
    const rhs = parseAddSub(expr.slice(hit.idx + 1), curSheet);
    if (lhs.kind === "error") return lhs;
    if (rhs.kind === "error") return rhs;
    return { kind: "text", value: `${cellDisplay(lhs)}${cellDisplay(rhs)}` };
  };

  const parseAddSub = (expr: string, curSheet: string): CellValue => {
    const hit = findTopOp(expr, ["+", "-"]);
    if (!hit) return parseMulDiv(expr, curSheet);
    const lhs = parseAddSub(expr.slice(0, hit.idx), curSheet);
    const rhs = parseMulDiv(expr.slice(hit.idx + 1), curSheet);
    if (lhs.kind === "error") return lhs;
    if (rhs.kind === "error") return rhs;
    const a = toNum(lhs);
    const b = toNum(rhs);
    if (a === null || b === null) return { kind: "error", value: "#VALUE!" };
    return { kind: "number", value: hit.op === "+" ? a + b : a - b };
  };

  const parseMulDiv = (expr: string, curSheet: string): CellValue => {
    const hit = findTopOp(expr, ["*", "/"]);
    if (!hit) return parsePow(expr, curSheet);
    const lhs = parseMulDiv(expr.slice(0, hit.idx), curSheet);
    const rhs = parsePow(expr.slice(hit.idx + 1), curSheet);
    if (lhs.kind === "error") return lhs;
    if (rhs.kind === "error") return rhs;
    const a = toNum(lhs);
    const b = toNum(rhs);
    if (a === null || b === null) return { kind: "error", value: "#VALUE!" };
    if (hit.op === "/") {
      return Math.abs(b) < 1e-12 ? { kind: "error", value: "#DIV/0!" } : { kind: "number", value: a / b };
    }
    return { kind: "number", value: a * b };
  };

  const parsePow = (expr: string, curSheet: string): CellValue => {
    const hit = findTopOp(expr, ["^"]);
    if (!hit) return parsePrimary(expr, curSheet);
    const lhs = parsePow(expr.slice(0, hit.idx), curSheet);
    const rhs = parsePrimary(expr.slice(hit.idx + 1), curSheet);
    if (lhs.kind === "error") return lhs;
    if (rhs.kind === "error") return rhs;
    const a = toNum(lhs);
    const b = toNum(rhs);
    if (a === null || b === null) return { kind: "error", value: "#VALUE!" };
    return { kind: "number", value: Math.pow(a, b) };
  };

  const isSingleWrappedCall = (expr: string, openIdx: number): boolean => {
    let depth = 0;
    let inQuotes = false;
    for (let i = 0; i < expr.length; i++) {
      const ch = expr[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (!inQuotes) {
        if (ch === "(") depth++;
        else if (ch === ")") {
          depth = Math.max(0, depth - 1);
          if (depth === 0 && i >= openIdx) return i === expr.length - 1;
        }
      }
    }
    return false;
  };

  const parsePrimary = (raw: string, curSheet: string): CellValue => {
    const t = raw.trim();
    if (!t) return { kind: "empty" };
    if (t.startsWith("+")) return parsePrimary(t.slice(1), curSheet);
    if (t.startsWith("-")) {
      const inner = parsePrimary(t.slice(1), curSheet);
      const n = toNum(inner);
      return n === null ? { kind: "error", value: "#VALUE!" } : { kind: "number", value: -n };
    }
    if (t.endsWith("%") && !t.startsWith('"')) {
      const inner = parsePrimary(t.slice(0, -1), curSheet);
      const n = toNum(inner);
      return n === null ? { kind: "error", value: "#VALUE!" } : { kind: "number", value: n / 100 };
    }
    if (t.startsWith('"') && t.endsWith('"') && t.length >= 2) {
      return { kind: "text", value: t.slice(1, -1) };
    }
    if (t.toUpperCase() === "TRUE") return { kind: "bool", value: true };
    if (t.toUpperCase() === "FALSE") return { kind: "bool", value: false };
    if (/^\d+(\.\d+)?$/.test(t)) return { kind: "number", value: Number(t) };

    if (t.startsWith("(") && t.endsWith(")") && isSingleWrappedCall(t, 0)) {
      return evalExpr(t.slice(1, -1), curSheet);
    }

    const openIdx = t.indexOf("(");
    if (openIdx > 0 && t.endsWith(")") && isSingleWrappedCall(t, openIdx)) {
      const fn = t.slice(0, openIdx).trim().toUpperCase();
      if (/^[A-Z0-9_.]+$/.test(fn)) {
        const args = splitArgs(t.slice(openIdx + 1, -1));
        return evalFunction(fn, args, curSheet);
      }
    }

    const resolved = resolveNamed(t);
    if (resolved !== t) {
      const parsedNamed = parseRangeRef(resolved);
      if (parsedNamed && parsedNamed.start[0] === parsedNamed.end[0] && parsedNamed.start[1] === parsedNamed.end[1]) {
        return getCellVal(parsedNamed.sheetName ?? curSheet, parsedNamed.start[0], parsedNamed.start[1]);
      }
    }

    const bang = resolved.lastIndexOf("!");
    if (bang > 0) {
      const sName = resolved.slice(0, bang).trim().replace(/^'+|'+$/g, "");
      const ref = parseCellRef(resolved.slice(bang + 1));
      if (ref) return getCellVal(sName, ref[0], ref[1]);
    }

    const ref = parseCellRef(resolved);
    if (ref) return getCellVal(curSheet, ref[0], ref[1]);

    return { kind: "text", value: t };
  };

  const evalFunction = (fn: string, args: string[], curSheet: string): CellValue => {
    const argNum = (idx: number, def?: number): number | null => {
      if (idx >= args.length) return def ?? null;
      return toNum(evalExpr(args[idx], curSheet));
    };
    const argStr = (idx: number): string => {
      if (idx >= args.length) return "";
      return cellDisplay(evalExpr(args[idx], curSheet));
    };

    switch (fn) {
      case "SUM":
        return { kind: "number", value: collectArgsNums(args, curSheet).reduce((s, n) => s + n, 0) };
      case "AVERAGE":
      case "AVG": {
        const nums = collectArgsNums(args, curSheet);
        return nums.length === 0
          ? { kind: "error", value: "#DIV/0!" }
          : { kind: "number", value: nums.reduce((s, n) => s + n, 0) / nums.length };
      }
      case "MIN": {
        const nums = collectArgsNums(args, curSheet);
        return { kind: "number", value: nums.length ? Math.min(...nums) : 0 };
      }
      case "MAX": {
        const nums = collectArgsNums(args, curSheet);
        return { kind: "number", value: nums.length ? Math.max(...nums) : 0 };
      }
      case "COUNT":
        return { kind: "number", value: collectArgsNums(args, curSheet).length };
      case "COUNTA":
        return { kind: "number", value: collectArgsVals(args, curSheet).filter((v) => v.kind !== "empty").length };
      case "MEDIAN": {
        const nums = collectArgsNums(args, curSheet).sort((a, b) => a - b);
        if (!nums.length) return { kind: "error", value: "#NUM!" };
        const m = Math.floor(nums.length / 2);
        return { kind: "number", value: nums.length % 2 === 1 ? nums[m] : (nums[m - 1] + nums[m]) / 2 };
      }
      case "MODE": {
        const nums = collectArgsNums(args, curSheet);
        if (!nums.length) return { kind: "error", value: "#N/A" };
        const counts = new Map<number, number>();
        let best = nums[0];
        let bestCnt = 0;
        for (const n of nums) {
          const c = (counts.get(n) ?? 0) + 1;
          counts.set(n, c);
          if (c > bestCnt) {
            bestCnt = c;
            best = n;
          }
        }
        return bestCnt > 1 ? { kind: "number", value: best } : { kind: "error", value: "#N/A" };
      }
      case "STDEV":
      case "STDEV.S":
      case "STDEVP":
      case "STDEV.P":
      case "VAR":
      case "VAR.S":
      case "VARP": {
        const nums = collectArgsNums(args, curSheet);
        const isPop = fn.endsWith("P");
        if (nums.length < (isPop ? 1 : 2)) return { kind: "error", value: "#DIV/0!" };
        const mean = nums.reduce((s, n) => s + n, 0) / nums.length;
        const denom = isPop ? nums.length : nums.length - 1;
        const variance = nums.reduce((s, n) => s + (n - mean) ** 2, 0) / denom;
        return { kind: "number", value: fn.startsWith("VAR") ? variance : Math.sqrt(variance) };
      }
      case "PERCENTILE":
      case "QUARTILE": {
        const mat = args[0] ? resolveRangeMatrix(args[0], curSheet) : null;
        const nums = (mat ? mat.flat().map(toNum).filter((x): x is number => x !== null) : collectArgsNums([args[0] ?? ""], curSheet)).sort((a, b) => a - b);
        if (!nums.length) return { kind: "error", value: "#NUM!" };
        let k = argNum(1, 0.5) ?? 0.5;
        if (fn === "QUARTILE") k = k / 4;
        if (k < 0 || k > 1) return { kind: "error", value: "#NUM!" };
        const pos = k * (nums.length - 1);
        const lo = Math.floor(pos);
        const hi = Math.ceil(pos);
        const val = lo === hi ? nums[lo] : nums[lo] + (nums[hi] - nums[lo]) * (pos - lo);
        return { kind: "number", value: val };
      }
      case "RANK": {
        const target = argNum(0);
        const nums = collectArgsNums([args[1] ?? ""], curSheet);
        const order = argNum(2, 0) ?? 0;
        if (target === null || !nums.length) return { kind: "error", value: "#N/A" };
        const sorted = [...nums].sort((a, b) => (order === 0 ? b - a : a - b));
        const idx = sorted.findIndex((x) => Math.abs(x - target) < 1e-10);
        return idx === -1 ? { kind: "error", value: "#N/A" } : { kind: "number", value: idx + 1 };
      }
      case "SUMPRODUCT": {
        const matrices = args.map((a) => resolveRangeMatrix(a, curSheet)?.flat() ?? []);
        if (!matrices.length || !matrices[0].length) return { kind: "error", value: "#VALUE!" };
        let total = 0;
        for (let i = 0; i < matrices[0].length; i++) {
          let prod = 1;
          for (const m of matrices) {
            prod *= toNum(m[i] ?? { kind: "number", value: 0 }) ?? 0;
          }
          total += prod;
        }
        return { kind: "number", value: total };
      }
      case "SUBTOTAL": {
        const code = argNum(0, 9) ?? 9;
        const rest = args.slice(1);
        if (code === 1 || code === 101) return evalFunction("AVERAGE", rest, curSheet);
        if (code === 2 || code === 102) return evalFunction("COUNT", rest, curSheet);
        if (code === 3 || code === 103) return evalFunction("COUNTA", rest, curSheet);
        if (code === 4 || code === 104) return evalFunction("MAX", rest, curSheet);
        if (code === 5 || code === 105) return evalFunction("MIN", rest, curSheet);
        return evalFunction("SUM", rest, curSheet);
      }
      case "ABS": {
        const n = argNum(0);
        return n === null ? { kind: "error", value: "#VALUE!" } : { kind: "number", value: Math.abs(n) };
      }
      case "ROUND":
      case "ROUNDUP":
      case "ROUNDDOWN":
      case "TRUNC": {
        const n = argNum(0);
        const d = argNum(1, 0) ?? 0;
        if (n === null) return { kind: "error", value: "#VALUE!" };
        const f = Math.pow(10, d);
        const val =
          fn === "ROUND"
            ? Math.round(n * f) / f
            : fn === "ROUNDUP"
              ? (n >= 0 ? Math.ceil(n * f) : Math.floor(n * f)) / f
              : Math.trunc(n * f) / f;
        return { kind: "number", value: val };
      }
      case "CEILING": {
        const n = argNum(0);
        const s = argNum(1, 1) ?? 1;
        if (n === null || s === 0) return { kind: "error", value: "#VALUE!" };
        return { kind: "number", value: Math.ceil(n / s) * s };
      }
      case "FLOOR": {
        const n = argNum(0);
        const s = argNum(1, 1) ?? 1;
        if (n === null || s === 0) return { kind: "error", value: "#VALUE!" };
        return { kind: "number", value: Math.floor(n / s) * s };
      }
      case "INT": {
        const n = argNum(0);
        return n === null ? { kind: "error", value: "#VALUE!" } : { kind: "number", value: Math.floor(n) };
      }
      case "MOD": {
        const a = argNum(0);
        const b = argNum(1);
        if (a === null || b === null) return { kind: "error", value: "#VALUE!" };
        return b === 0 ? { kind: "error", value: "#DIV/0!" } : { kind: "number", value: ((a % b) + b) % b };
      }
      case "POWER": {
        const a = argNum(0);
        const b = argNum(1);
        return a === null || b === null ? { kind: "error", value: "#VALUE!" } : { kind: "number", value: Math.pow(a, b) };
      }
      case "SQRT": {
        const n = argNum(0);
        if (n === null) return { kind: "error", value: "#VALUE!" };
        return n < 0 ? { kind: "error", value: "#NUM!" } : { kind: "number", value: Math.sqrt(n) };
      }
      case "EXP": {
        const n = argNum(0);
        return n === null ? { kind: "error", value: "#VALUE!" } : { kind: "number", value: Math.exp(n) };
      }
      case "LN": {
        const n = argNum(0);
        return n === null || n <= 0 ? { kind: "error", value: "#NUM!" } : { kind: "number", value: Math.log(n) };
      }
      case "LOG": {
        const n = argNum(0);
        const base = argNum(1, 10) ?? 10;
        return n === null || n <= 0 || base <= 0 || base === 1
          ? { kind: "error", value: "#NUM!" }
          : { kind: "number", value: Math.log(n) / Math.log(base) };
      }
      case "LOG10": {
        const n = argNum(0);
        return n === null || n <= 0 ? { kind: "error", value: "#NUM!" } : { kind: "number", value: Math.log10(n) };
      }
      case "PI":
        return { kind: "number", value: Math.PI };
      case "SIN": {
        const n = argNum(0);
        return n === null ? { kind: "error", value: "#VALUE!" } : { kind: "number", value: Math.sin(n) };
      }
      case "COS": {
        const n = argNum(0);
        return n === null ? { kind: "error", value: "#VALUE!" } : { kind: "number", value: Math.cos(n) };
      }
      case "TAN": {
        const n = argNum(0);
        return n === null ? { kind: "error", value: "#VALUE!" } : { kind: "number", value: Math.tan(n) };
      }
      case "RAND":
        return { kind: "number", value: Math.random() };
      case "RANDBETWEEN": {
        const lo = Math.ceil(argNum(0, 0) ?? 0);
        const hi = Math.floor(argNum(1, 100) ?? 100);
        return { kind: "number", value: Math.floor(Math.random() * (hi - lo + 1)) + lo };
      }
      case "IF": {
        if (args.length < 2) return { kind: "error", value: "#VALUE!" };
        const ok = toBool(evalExpr(args[0], curSheet));
        return evalExpr(ok ? args[1] : (args[2] ?? "FALSE"), curSheet);
      }
      case "IFS": {
        for (let i = 0; i + 1 < args.length; i += 2) {
          if (toBool(evalExpr(args[i], curSheet))) return evalExpr(args[i + 1], curSheet);
        }
        return { kind: "error", value: "#N/A" };
      }
      case "SWITCH": {
        if (args.length < 3) return { kind: "error", value: "#VALUE!" };
        const target = cellDisplay(evalExpr(args[0], curSheet)).toLowerCase();
        for (let i = 1; i + 1 < args.length; i += 2) {
          if (cellDisplay(evalExpr(args[i], curSheet)).toLowerCase() === target) {
            return evalExpr(args[i + 1], curSheet);
          }
        }
        return args.length % 2 === 0 ? evalExpr(args[args.length - 1], curSheet) : { kind: "error", value: "#N/A" };
      }
      case "AND":
        return { kind: "bool", value: args.every((a) => toBool(evalExpr(a, curSheet))) };
      case "OR":
        return { kind: "bool", value: args.some((a) => toBool(evalExpr(a, curSheet))) };
      case "XOR": {
        const trues = args.filter((a) => toBool(evalExpr(a, curSheet))).length;
        return { kind: "bool", value: trues % 2 === 1 };
      }
      case "NOT":
        return { kind: "bool", value: !toBool(evalExpr(args[0] ?? "FALSE", curSheet)) };
      case "IFERROR": {
        const v = evalExpr(args[0] ?? "", curSheet);
        return v.kind === "error" ? evalExpr(args[1] ?? '""', curSheet) : v;
      }
      case "IFNA": {
        const v = evalExpr(args[0] ?? "", curSheet);
        return v.kind === "error" && v.value === "#N/A" ? evalExpr(args[1] ?? '""', curSheet) : v;
      }
      case "ISBLANK":
        return { kind: "bool", value: evalExpr(args[0] ?? "", curSheet).kind === "empty" };
      case "ISNUMBER":
        return { kind: "bool", value: evalExpr(args[0] ?? "", curSheet).kind === "number" };
      case "ISTEXT":
        return { kind: "bool", value: evalExpr(args[0] ?? "", curSheet).kind === "text" };
      case "ISERROR":
        return { kind: "bool", value: evalExpr(args[0] ?? "", curSheet).kind === "error" };
      case "SUMIF":
      case "COUNTIF":
      case "AVERAGEIF": {
        if (args.length < 2) return { kind: "error", value: "#VALUE!" };
        const critMat = resolveRangeMatrix(args[0], curSheet);
        if (!critMat) return { kind: "error", value: "#VALUE!" };
        const crit = argStr(1);
        const sumMat = args[2] ? resolveRangeMatrix(args[2], curSheet) ?? critMat : critMat;
        let sum = 0;
        let cnt = 0;
        for (let r = 0; r < critMat.length; r++) {
          for (let c = 0; c < critMat[r].length; c++) {
            if (matchesCriteria(critMat[r][c], crit)) {
              cnt++;
              const n = toNum(sumMat[r]?.[c] ?? { kind: "empty" });
              if (n !== null) sum += n;
            }
          }
        }
        if (fn === "COUNTIF") return { kind: "number", value: cnt };
        if (fn === "AVERAGEIF") return cnt === 0 ? { kind: "error", value: "#DIV/0!" } : { kind: "number", value: sum / cnt };
        return { kind: "number", value: sum };
      }
      case "SUMIFS":
      case "COUNTIFS":
      case "AVERAGEIFS":
      case "MINIFS":
      case "MAXIFS": {
        const isCount = fn === "COUNTIFS";
        const targetMat = isCount ? resolveRangeMatrix(args[0] ?? "", curSheet) : resolveRangeMatrix(args[0] ?? "", curSheet);
        if (!targetMat) return { kind: "error", value: "#VALUE!" };
        const pairStart = isCount ? 0 : 1;
        const pairs: { mat: CellValue[][]; crit: string }[] = [];
        for (let i = pairStart; i + 1 < args.length; i += 2) {
          const mat = resolveRangeMatrix(args[i], curSheet);
          if (!mat) return { kind: "error", value: "#VALUE!" };
          pairs.push({ mat, crit: argStr(i + 1) });
        }
        const vals: number[] = [];
        let cnt = 0;
        for (let r = 0; r < targetMat.length; r++) {
          for (let c = 0; c < targetMat[r].length; c++) {
            if (pairs.every((p) => matchesCriteria(p.mat[r]?.[c] ?? { kind: "empty" }, p.crit))) {
              cnt++;
              const n = toNum(targetMat[r][c]);
              if (n !== null) vals.push(n);
            }
          }
        }
        if (isCount) return { kind: "number", value: cnt };
        if (fn === "AVERAGEIFS") return vals.length ? { kind: "number", value: vals.reduce((s, n) => s + n, 0) / vals.length } : { kind: "error", value: "#DIV/0!" };
        if (fn === "MINIFS") return { kind: "number", value: vals.length ? Math.min(...vals) : 0 };
        if (fn === "MAXIFS") return { kind: "number", value: vals.length ? Math.max(...vals) : 0 };
        return { kind: "number", value: vals.reduce((s, n) => s + n, 0) };
      }
      case "VLOOKUP": {
        const key = evalExpr(args[0] ?? "", curSheet);
        const mat = resolveRangeMatrix(args[1] ?? "", curSheet);
        const colIdx = Math.trunc(argNum(2, 1) ?? 1);
        const approx = args[3] ? toBool(evalExpr(args[3], curSheet)) : true;
        if (!mat || colIdx < 1 || colIdx > (mat[0]?.length ?? 0)) return { kind: "error", value: "#REF!" };
        const keyStr = cellDisplay(key).toLowerCase();
        const keyNum = toNum(key);
        let approxRow = -1;
        for (let r = 0; r < mat.length; r++) {
          const cell = mat[r][0];
          if (cellDisplay(cell).toLowerCase() === keyStr) return mat[r][colIdx - 1];
          const cn = toNum(cell);
          if (approx && keyNum !== null && cn !== null && cn <= keyNum) approxRow = r;
        }
        return approx && approxRow >= 0 ? mat[approxRow][colIdx - 1] : { kind: "error", value: "#N/A" };
      }
      case "HLOOKUP": {
        const key = cellDisplay(evalExpr(args[0] ?? "", curSheet)).toLowerCase();
        const mat = resolveRangeMatrix(args[1] ?? "", curSheet);
        const rowIdx = Math.trunc(argNum(2, 1) ?? 1);
        if (!mat || rowIdx < 1 || rowIdx > mat.length) return { kind: "error", value: "#REF!" };
        for (let c = 0; c < (mat[0]?.length ?? 0); c++) {
          if (cellDisplay(mat[0][c]).toLowerCase() === key) return mat[rowIdx - 1][c];
        }
        return { kind: "error", value: "#N/A" };
      }
      case "XLOOKUP": {
        const key = cellDisplay(evalExpr(args[0] ?? "", curSheet)).toLowerCase();
        const lookMat = resolveRangeMatrix(args[1] ?? "", curSheet);
        const retMat = resolveRangeMatrix(args[2] ?? "", curSheet);
        if (!lookMat || !retMat) return { kind: "error", value: "#VALUE!" };
        for (let r = 0; r < lookMat.length; r++) {
          for (let c = 0; c < lookMat[r].length; c++) {
            if (cellDisplay(lookMat[r][c]).toLowerCase() === key) {
              return retMat[r]?.[c] ?? retMat[r]?.[0] ?? retMat[0]?.[c] ?? { kind: "error", value: "#N/A" };
            }
          }
        }
        return args[3] ? evalExpr(args[3], curSheet) : { kind: "error", value: "#N/A" };
      }
      case "INDEX": {
        const mat = resolveRangeMatrix(args[0] ?? "", curSheet);
        const r1 = Math.trunc(argNum(1, 1) ?? 1);
        const c1 = Math.trunc(argNum(2, 1) ?? 1);
        if (!mat || r1 < 1 || r1 > mat.length || c1 < 1 || c1 > (mat[0]?.length ?? 0)) {
          return { kind: "error", value: "#REF!" };
        }
        return mat[r1 - 1][c1 - 1];
      }
      case "MATCH": {
        const key = cellDisplay(evalExpr(args[0] ?? "", curSheet)).toLowerCase();
        const mat = resolveRangeMatrix(args[1] ?? "", curSheet);
        if (!mat) return { kind: "error", value: "#N/A" };
        let pos = 0;
        for (const row of mat) {
          for (const cell of row) {
            pos++;
            if (cellDisplay(cell).toLowerCase() === key) return { kind: "number", value: pos };
          }
        }
        return { kind: "error", value: "#N/A" };
      }
      case "CHOOSE": {
        const idx = Math.trunc(argNum(0, 1) ?? 1);
        if (idx < 1 || idx >= args.length) return { kind: "error", value: "#VALUE!" };
        return evalExpr(args[idx], curSheet);
      }
      case "ROW":
      case "COLUMN": {
        if (!args[0]) return { kind: "number", value: 1 };
        const parsed = parseRangeRef(args[0]);
        if (!parsed) return { kind: "error", value: "#REF!" };
        return { kind: "number", value: fn === "ROW" ? parsed.start[0] + 1 : parsed.start[1] + 1 };
      }
      case "ROWS":
      case "COLUMNS": {
        const parsed = parseRangeRef(args[0] ?? "");
        if (!parsed) return { kind: "error", value: "#VALUE!" };
        return {
          kind: "number",
          value: fn === "ROWS" ? parsed.end[0] - parsed.start[0] + 1 : parsed.end[1] - parsed.start[1] + 1,
        };
      }
      case "PMT": {
        const rate = argNum(0, 0) ?? 0;
        const nper = argNum(1, 1) ?? 1;
        const pv = argNum(2, 0) ?? 0;
        const fv = argNum(3, 0) ?? 0;
        if (nper === 0) return { kind: "error", value: "#DIV/0!" };
        if (rate === 0) return { kind: "number", value: -(pv + fv) / nper };
        const p = Math.pow(1 + rate, nper);
        return { kind: "number", value: -(pv * p + fv) * (rate / (p - 1)) };
      }
      case "FV": {
        const rate = argNum(0, 0) ?? 0;
        const nper = argNum(1, 1) ?? 1;
        const pmt = argNum(2, 0) ?? 0;
        const pv = argNum(3, 0) ?? 0;
        if (rate === 0) return { kind: "number", value: -(pv + pmt * nper) };
        const p = Math.pow(1 + rate, nper);
        return { kind: "number", value: -pv * p - pmt * ((p - 1) / rate) };
      }
      case "PV": {
        const rate = argNum(0, 0) ?? 0;
        const nper = argNum(1, 1) ?? 1;
        const pmt = argNum(2, 0) ?? 0;
        const fv = argNum(3, 0) ?? 0;
        if (rate === 0) return { kind: "number", value: -(fv + pmt * nper) };
        const p = Math.pow(1 + rate, nper);
        return { kind: "number", value: -(fv + pmt * ((p - 1) / rate)) / p };
      }
      case "NPV": {
        const rate = argNum(0, 0) ?? 0;
        const flows = collectArgsNums(args.slice(1), curSheet);
        const val = flows.reduce((acc, cf, i) => acc + cf / Math.pow(1 + rate, i + 1), 0);
        return { kind: "number", value: val };
      }
      case "IRR": {
        const flows = collectArgsNums(args, curSheet);
        if (flows.length < 2) return { kind: "error", value: "#NUM!" };
        let r = 0.1;
        for (let iter = 0; iter < 50; iter++) {
          let npv = 0;
          let dnpv = 0;
          for (let t = 0; t < flows.length; t++) {
            const denom = Math.pow(1 + r, t);
            npv += flows[t] / denom;
            if (t > 0) dnpv -= (t * flows[t]) / Math.pow(1 + r, t + 1);
          }
          if (Math.abs(npv) < 1e-7) return { kind: "number", value: r };
          if (Math.abs(dnpv) < 1e-12) break;
          r -= npv / dnpv;
        }
        return Number.isFinite(r) ? { kind: "number", value: r } : { kind: "error", value: "#NUM!" };
      }
      case "RATE": {
        const nper = argNum(0, 12) ?? 12;
        const pmt = argNum(1, 0) ?? 0;
        const pv = argNum(2, 0) ?? 0;
        let r = 0.05;
        for (let iter = 0; iter < 40; iter++) {
          const f = pv + pmt * ((1 - Math.pow(1 + r, -nper)) / r);
          const df = pmt * ((nper * Math.pow(1 + r, -nper - 1) * r - (1 - Math.pow(1 + r, -nper))) / (r * r));
          if (Math.abs(f) < 1e-7) return { kind: "number", value: r };
          if (Math.abs(df) < 1e-12) break;
          r -= f / df;
        }
        return { kind: "number", value: r };
      }
      case "SLN": {
        const cost = argNum(0, 0) ?? 0;
        const salvage = argNum(1, 0) ?? 0;
        const life = argNum(2, 1) ?? 1;
        return life === 0 ? { kind: "error", value: "#DIV/0!" } : { kind: "number", value: (cost - salvage) / life };
      }
      case "CONCAT":
      case "CONCATENATE":
        return { kind: "text", value: collectArgsVals(args, curSheet).map(cellDisplay).join("") };
      case "TEXTJOIN": {
        const delim = argStr(0);
        const ignoreEmpty = args[1] ? toBool(evalExpr(args[1], curSheet)) : true;
        const parts = collectArgsVals(args.slice(2), curSheet)
          .map(cellDisplay)
          .filter((s) => !ignoreEmpty || s !== "");
        return { kind: "text", value: parts.join(delim) };
      }
      case "LEFT": {
        const s = argStr(0);
        const n = Math.max(0, Math.trunc(argNum(1, 1) ?? 1));
        return { kind: "text", value: s.slice(0, n) };
      }
      case "RIGHT": {
        const s = argStr(0);
        const n = Math.max(0, Math.trunc(argNum(1, 1) ?? 1));
        return { kind: "text", value: n === 0 ? "" : s.slice(-n) };
      }
      case "MID": {
        const s = argStr(0);
        const start1 = Math.max(1, Math.trunc(argNum(1, 1) ?? 1));
        const len = Math.max(0, Math.trunc(argNum(2, 0) ?? 0));
        return { kind: "text", value: s.slice(start1 - 1, start1 - 1 + len) };
      }
      case "LEN":
        return { kind: "number", value: argStr(0).length };
      case "FIND":
      case "SEARCH": {
        const needle = argStr(0);
        const hay = argStr(1);
        const start1 = Math.max(1, Math.trunc(argNum(2, 1) ?? 1));
        const pos =
          fn === "FIND"
            ? hay.indexOf(needle, start1 - 1)
            : hay.toLowerCase().indexOf(needle.toLowerCase(), start1 - 1);
        return pos === -1 ? { kind: "error", value: "#VALUE!" } : { kind: "number", value: pos + 1 };
      }
      case "SUBSTITUTE": {
        const s = argStr(0);
        const oldStr = argStr(1);
        const newStr = argStr(2);
        return { kind: "text", value: oldStr ? s.split(oldStr).join(newStr) : s };
      }
      case "REPLACE": {
        const s = argStr(0);
        const start1 = Math.max(1, Math.trunc(argNum(1, 1) ?? 1));
        const count = Math.max(0, Math.trunc(argNum(2, 0) ?? 0));
        const rep = argStr(3);
        return { kind: "text", value: s.slice(0, start1 - 1) + rep + s.slice(start1 - 1 + count) };
      }
      case "UPPER":
        return { kind: "text", value: argStr(0).toUpperCase() };
      case "LOWER":
        return { kind: "text", value: argStr(0).toLowerCase() };
      case "PROPER":
        return { kind: "text", value: argStr(0).toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) };
      case "TRIM":
        return { kind: "text", value: argStr(0).trim().replace(/\s+/g, " ") };
      case "REPT":
        return { kind: "text", value: argStr(0).repeat(Math.max(0, Math.min(200, Math.trunc(argNum(1, 1) ?? 1)))) };
      case "VALUE": {
        const n = Number(argStr(0).trim());
        return Number.isNaN(n) ? { kind: "error", value: "#VALUE!" } : { kind: "number", value: n };
      }
      case "TEXT": {
        const v = evalExpr(args[0] ?? "", curSheet);
        const fmt = argStr(1);
        const n = toNum(v);
        if (n !== null && fmt.includes("%")) return { kind: "text", value: `${(n * 100).toFixed(1)}%` };
        if (n !== null && fmt.includes("0.00")) return { kind: "text", value: n.toFixed(2) };
        return { kind: "text", value: cellDisplay(v) };
      }
      case "EXACT":
        return { kind: "bool", value: argStr(0) === argStr(1) };
      case "TODAY":
        return { kind: "text", value: new Date().toISOString().slice(0, 10) };
      case "NOW":
        return { kind: "text", value: new Date().toISOString().slice(0, 16).replace("T", " ") };
      case "DATE": {
        const y = Math.trunc(argNum(0, 2026) ?? 2026);
        const m = Math.trunc(argNum(1, 1) ?? 1);
        const d = Math.trunc(argNum(2, 1) ?? 1);
        return { kind: "number", value: dateToExcelSerial(new Date(Date.UTC(y, m - 1, d))) };
      }
      case "YEAR":
      case "MONTH":
      case "DAY":
      case "WEEKDAY": {
        const d = parseDateFlexible(evalExpr(args[0] ?? "", curSheet));
        if (!d) return { kind: "error", value: "#VALUE!" };
        if (fn === "YEAR") return { kind: "number", value: d.getUTCFullYear() };
        if (fn === "MONTH") return { kind: "number", value: d.getUTCMonth() + 1 };
        if (fn === "DAY") return { kind: "number", value: d.getUTCDate() };
        return { kind: "number", value: d.getUTCDay() + 1 };
      }
      case "DAYS": {
        const d1 = parseDateFlexible(evalExpr(args[0] ?? "", curSheet));
        const d2 = parseDateFlexible(evalExpr(args[1] ?? "", curSheet));
        if (!d1 || !d2) return { kind: "error", value: "#VALUE!" };
        return { kind: "number", value: Math.round((d1.getTime() - d2.getTime()) / 86_400_000) };
      }
      case "EDATE":
      case "EOMONTH": {
        const d = parseDateFlexible(evalExpr(args[0] ?? "", curSheet));
        const months = Math.trunc(argNum(1, 0) ?? 0);
        if (!d) return { kind: "error", value: "#VALUE!" };
        const res = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months + (fn === "EOMONTH" ? 1 : 0), fn === "EOMONTH" ? 0 : d.getUTCDate()));
        return { kind: "text", value: res.toISOString().slice(0, 10) };
      }
      case "NETWORKDAYS": {
        const d1 = parseDateFlexible(evalExpr(args[0] ?? "", curSheet));
        const d2 = parseDateFlexible(evalExpr(args[1] ?? "", curSheet));
        if (!d1 || !d2) return { kind: "error", value: "#VALUE!" };
        let cur = new Date(Math.min(d1.getTime(), d2.getTime()));
        const end = new Date(Math.max(d1.getTime(), d2.getTime()));
        let count = 0;
        while (cur <= end) {
          const day = cur.getUTCDay();
          if (day !== 0 && day !== 6) count++;
          cur = new Date(cur.getTime() + 86_400_000);
        }
        return { kind: "number", value: d1 <= d2 ? count : -count };
      }
      case "SPARKLINE": {
        const nums = collectArgsNums([args[0] ?? ""], curSheet);
        const kind = argStr(1) || "line";
        return { kind: "text", value: `__SPARKLINE__:${kind}:${nums.join(",")}` };
      }
      default:
        return { kind: "error", value: "#NAME?" };
    }
  };

  const evalFormulaStr = (formula: string, curSheet: string): CellValue => {
    const expr = formula.trim().replace(/^=/, "").trim();
    if (!expr) return { kind: "empty" };
    return evalExpr(expr, curSheet);
  };

  const nextCells = sheet.cells.map((c) => {
    if (!c.formula) return c;
    const val = getCellVal(sheet.name, c.row, c.col);
    return { ...c, value: val, display: cellDisplay(val) };
  });

  return { ...sheet, cells: nextCells };
}

export function evaluateWorkbookClient(
  sheets: Sheet[],
  namedRanges?: Record<string, string>,
): Sheet[] {
  return sheets.map((s) => evaluateSheetClient(s, sheets, namedRanges));
}

export function evaluateConditionalRule(
  rule: ConditionalRule,
  cell: CellData | undefined,
  row: number,
  col: number,
  allCellsInRule: CellData[],
): { bg?: string; fg?: string; dataBarPct?: number } | null {
  const parsed = parseRangeRef(rule.range);
  if (!parsed) return null;
  if (
    row < parsed.start[0] ||
    row > parsed.end[0] ||
    col < parsed.start[1] ||
    col > parsed.end[1]
  ) {
    return null;
  }

  const numVal = cell?.value.kind === "number" ? cell.value.value : null;
  const textVal = cell?.display ?? "";

  if (rule.rule_type === "data_bar" && numVal !== null) {
    const nums = allCellsInRule
      .map((c) => (c.value.kind === "number" ? c.value.value : null))
      .filter((x): x is number => x !== null);
    const min = Math.min(0, ...nums);
    const max = Math.max(1, ...nums);
    const pct = Math.max(0, Math.min(100, ((numVal - min) / (max - min || 1)) * 100));
    return { dataBarPct: pct, bg: rule.fill_color || "#3b82f6" };
  }

  if (rule.rule_type === "color_scale" && numVal !== null) {
    const nums = allCellsInRule
      .map((c) => (c.value.kind === "number" ? c.value.value : null))
      .filter((x): x is number => x !== null);
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    const ratio = max === min ? 0.5 : (numVal - min) / (max - min);
    const bg = ratio > 0.66 ? "#bbf7d0" : ratio > 0.33 ? "#fef08a" : "#fecaca";
    return { bg, fg: "#1d1d1f" };
  }

  const v1 = Number(rule.value1);
  const v2 = Number(rule.value2 ?? "");
  let matched = false;

  if (rule.operator === "gt" && numVal !== null) matched = numVal > v1;
  else if (rule.operator === "lt" && numVal !== null) matched = numVal < v1;
  else if (rule.operator === "eq") {
    matched = numVal !== null && !Number.isNaN(v1) ? numVal === v1 : textVal.toLowerCase() === rule.value1.toLowerCase();
  } else if (rule.operator === "between" && numVal !== null) {
    matched = numVal >= Math.min(v1, v2) && numVal <= Math.max(v1, v2);
  } else if (rule.operator === "contains") {
    matched = textVal.toLowerCase().includes(rule.value1.toLowerCase());
  } else if (rule.operator === "duplicate") {
    const cnt = allCellsInRule.filter((c) => c.display !== "" && c.display === textVal).length;
    matched = cnt > 1;
  }

  if (!matched) return null;
  return {
    bg: rule.fill_color || "#fef08a",
    fg: rule.text_color || "#92400e",
  };
}

export function solveGoalSeek(
  sheet: Sheet,
  targetCellRef: string,
  targetValue: number,
  changingCellRef: string,
  allSheets?: Sheet[],
  namedRanges?: Record<string, string>,
): { success: boolean; value: number; sheet: Sheet } {
  const target = parseCellRef(targetCellRef);
  const changing = parseCellRef(changingCellRef);
  if (!target || !changing) return { success: false, value: 0, sheet };

  const evalAt = (x: number): number | null => {
    const cells = sheet.cells.filter((c) => !(c.row === changing[0] && c.col === changing[1]));
    cells.push({
      row: changing[0],
      col: changing[1],
      value: { kind: "number", value: x },
      formula: null,
      display: String(x),
      style: { bold: false, italic: false },
      dirty: true,
    });
    const evaluated = evaluateSheetClient({ ...sheet, cells }, allSheets, namedRanges);
    const outCell = evaluated.cells.find((c) => c.row === target[0] && c.col === target[1]);
    return outCell?.value.kind === "number" ? outCell.value.value : null;
  };

  let x0 = 0;
  const curCell = sheet.cells.find((c) => c.row === changing[0] && c.col === changing[1]);
  if (curCell?.value.kind === "number") x0 = curCell.value.value;
  let x1 = x0 === 0 ? 1 : x0 * 1.1;

  for (let i = 0; i < 60; i++) {
    const f0 = evalAt(x0);
    const f1 = evalAt(x1);
    if (f0 === null || f1 === null) break;
    const err1 = f1 - targetValue;
    if (Math.abs(err1) < 1e-6) {
      const cells = sheet.cells.filter((c) => !(c.row === changing[0] && c.col === changing[1]));
      const existing = curCell ?? {
        row: changing[0],
        col: changing[1],
        value: { kind: "number", value: x1 },
        formula: null,
        display: String(x1),
        style: { bold: false, italic: false },
        dirty: true,
      };
      cells.push({ ...existing, value: { kind: "number", value: x1 }, formula: null, display: String(Math.round(x1 * 1e6) / 1e6), dirty: true });
      return { success: true, value: x1, sheet: evaluateSheetClient({ ...sheet, cells }, allSheets, namedRanges) };
    }
    const denom = f1 - f0;
    if (Math.abs(denom) < 1e-12) break;
    const x2 = x1 - err1 * ((x1 - x0) / denom);
    if (!Number.isFinite(x2)) break;
    x0 = x1;
    x1 = x2;
  }
  return { success: false, value: x1, sheet };
}

export function buildPivotSheet(
  sourceSheet: Sheet,
  sourceRangeStr: string,
  rowColOffset: number,
  valColOffset: number,
  agg: "SUM" | "AVERAGE" | "COUNT" | "MIN" | "MAX",
  pivotName: string,
): Sheet {
  const parsed = parseRangeRef(sourceRangeStr);
  const startR = parsed ? parsed.start[0] : 0;
  const startC = parsed ? parsed.start[1] : 0;
  const endR = parsed ? parsed.end[0] : Math.max(0, ...sourceSheet.cells.map((c) => c.row));
  const endC = parsed ? parsed.end[1] : Math.max(0, ...sourceSheet.cells.map((c) => c.col));

  const cellMap = new Map<string, CellData>();
  for (const c of sourceSheet.cells) cellMap.set(`${c.row}:${c.col}`, c);

  const rowHeader = cellMap.get(`${startR}:${startC + rowColOffset}`)?.display || "Category";
  const valHeader = cellMap.get(`${startR}:${Math.min(endC, startC + valColOffset)}`)?.display || "Value";

  const groups = new Map<string, number[]>();
  for (let r = startR + 1; r <= endR; r++) {
    const key = cellMap.get(`${r}:${startC + rowColOffset}`)?.display?.trim() || "(Blank)";
    const valCell = cellMap.get(`${r}:${Math.min(endC, startC + valColOffset)}`);
    const num = valCell?.value.kind === "number" ? valCell.value.value : Number(valCell?.display ?? NaN);
    if (!groups.has(key)) groups.set(key, []);
    if (!Number.isNaN(num)) groups.get(key)!.push(num);
  }

  const hdrStyle: CellStyle = { bold: true, italic: false, background_color: "#1e40af", text_color: "#ffffff" };
  const bodyStyle: CellStyle = { bold: false, italic: false };
  const cells: CellData[] = [
    { row: 0, col: 0, value: { kind: "text", value: rowHeader }, formula: null, display: rowHeader, style: hdrStyle, dirty: true },
    { row: 0, col: 1, value: { kind: "text", value: `${agg}(${valHeader})` }, formula: null, display: `${agg}(${valHeader})`, style: hdrStyle, dirty: true },
  ];

  let outRow = 1;
  let grandTotal = 0;
  for (const [k, nums] of groups.entries()) {
    let val = 0;
    if (agg === "COUNT") val = nums.length;
    else if (agg === "AVERAGE") val = nums.length ? nums.reduce((s, n) => s + n, 0) / nums.length : 0;
    else if (agg === "MIN") val = nums.length ? Math.min(...nums) : 0;
    else if (agg === "MAX") val = nums.length ? Math.max(...nums) : 0;
    else val = nums.reduce((s, n) => s + n, 0);
    grandTotal += val;
    cells.push({ row: outRow, col: 0, value: { kind: "text", value: k }, formula: null, display: k, style: bodyStyle, dirty: true });
    cells.push({ row: outRow, col: 1, value: { kind: "number", value: val }, formula: null, display: cellDisplay({ kind: "number", value: val }), style: bodyStyle, dirty: true });
    outRow++;
  }

  const totalStyle: CellStyle = { bold: true, italic: false, background_color: "#f1f5f9", border: "top_bottom" };
  cells.push({ row: outRow, col: 0, value: { kind: "text", value: "Grand Total" }, formula: null, display: "Grand Total", style: totalStyle, dirty: true });
  cells.push({ row: outRow, col: 1, value: { kind: "number", value: grandTotal }, formula: null, display: cellDisplay({ kind: "number", value: grandTotal }), style: totalStyle, dirty: true });

  return {
    name: pivotName,
    frozen_rows: 1,
    frozen_cols: 0,
    col_widths: [[0, 160], [1, 140]],
    row_heights: [],
    merged_ranges: [],
    protected: false,
    cells,
  };
}

export function collectFormulaPrecedents(formula?: string | null): [number, number][] {
  if (!formula) return [];
  const coords: [number, number][] = [];
  const rangeRe = /(\$?[A-Z]+\$?[1-9][0-9]*:\$?[A-Z]+\$?[1-9][0-9]*)|(\$?[A-Z]+\$?[1-9][0-9]*)/gi;
  for (const m of formula.matchAll(rangeRe)) {
    const token = m[0];
    const parsed = parseRangeRef(token);
    if (!parsed) continue;
    for (let r = parsed.start[0]; r <= parsed.end[0]; r++) {
      for (let c = parsed.start[1]; c <= parsed.end[1]; c++) {
        coords.push([r, c]);
      }
    }
  }
  return coords;
}

export function collectFormulaDependents(sheet: Sheet, targetRow: number, targetCol: number): [number, number][] {
  const deps: [number, number][] = [];
  for (const cell of sheet.cells) {
    if (!cell.formula) continue;
    const precs = collectFormulaPrecedents(cell.formula);
    if (precs.some(([r, c]) => r === targetRow && c === targetCol)) {
      deps.push([cell.row, cell.col]);
    }
  }
  return deps;
}
