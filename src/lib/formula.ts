import type { CellData, CellValue, Sheet } from "../types/document";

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

export function cellDisplay(val: CellValue): string {
  switch (val.kind) {
    case "empty":
      return "";
    case "text":
      return val.value;
    case "number":
      return Number.isInteger(val.value) ? String(val.value) : String(val.value);
    case "bool":
      return val.value ? "TRUE" : "FALSE";
    case "error":
      return val.value;
  }
}

export function evaluateSheetClient(sheet: Sheet): Sheet {
  const cellMap = new Map<string, CellData>();
  for (const c of sheet.cells) {
    cellMap.set(`${c.row}:${c.col}`, c);
  }

  const cache = new Map<string, CellValue>();
  const visiting = new Set<string>();

  const getCellVal = (r: number, c: number): CellValue => {
    const key = `${r}:${c}`;
    if (cache.has(key)) return cache.get(key)!;
    if (visiting.has(key)) return { kind: "error", value: "#REF!" };
    visiting.add(key);
    const cell = cellMap.get(key);
    let val: CellValue = cell ? cell.value : { kind: "empty" };
    if (cell?.formula) {
      val = evalFormulaStr(cell.formula);
    }
    visiting.delete(key);
    cache.set(key, val);
    return val;
  };

  const toNum = (v: CellValue): number | null => {
    if (v.kind === "number") return v.value;
    if (v.kind === "bool") return v.value ? 1 : 0;
    if (v.kind === "text" && v.value.trim() !== "" && !Number.isNaN(Number(v.value))) {
      return Number(v.value);
    }
    return null;
  };

  const collectArgsNums = (args: string[]): number[] => {
    const nums: number[] = [];
    for (const a of args) {
      if (a.includes(":")) {
        const [p1, p2] = a.split(":");
        const c1 = parseCellRef(p1);
        const c2 = parseCellRef(p2);
        if (c1 && c2) {
          for (let r = Math.min(c1[0], c2[0]); r <= Math.max(c1[0], c2[0]); r++) {
            for (let c = Math.min(c1[1], c2[1]); c <= Math.max(c1[1], c2[1]); c++) {
              const n = toNum(getCellVal(r, c));
              if (n !== null) nums.push(n);
            }
          }
        }
      } else {
        const ref = parseCellRef(a);
        const v = ref ? getCellVal(ref[0], ref[1]) : evalScalar(a);
        const n = toNum(v);
        if (n !== null) nums.push(n);
      }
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

  const evalScalar = (expr: string): CellValue => {
    const t = expr.trim();
    if (!t) return { kind: "empty" };
    if (t.startsWith('"') && t.endsWith('"') && t.length >= 2) {
      return { kind: "text", value: t.slice(1, -1) };
    }
    if (/^-?\d+(\.\d+)?$/.test(t)) {
      return { kind: "number", value: Number(t) };
    }
    const ref = parseCellRef(t);
    if (ref) return getCellVal(ref[0], ref[1]);
    for (const op of ["+", "-", "*", "/"]) {
      const idx = t.lastIndexOf(op);
      if (idx > 0) {
        const a = toNum(evalScalar(t.slice(0, idx)));
        const b = toNum(evalScalar(t.slice(idx + 1)));
        if (a === null || b === null) return { kind: "error", value: "#VALUE!" };
        if (op === "+") return { kind: "number", value: a + b };
        if (op === "-") return { kind: "number", value: a - b };
        if (op === "*") return { kind: "number", value: a * b };
        if (b === 0) return { kind: "error", value: "#DIV/0!" };
        return { kind: "number", value: a / b };
      }
    }
    return { kind: "text", value: t };
  };

  const evalFormulaStr = (formula: string): CellValue => {
    const expr = formula.trim().replace(/^=/, "").trim();
    const open = expr.indexOf("(");
    if (open > 0 && expr.endsWith(")")) {
      const fn = expr.slice(0, open).trim().toUpperCase();
      const args = splitArgs(expr.slice(open + 1, -1));
      if (fn === "SUM") {
        return { kind: "number", value: collectArgsNums(args).reduce((s, n) => s + n, 0) };
      }
      if (fn === "AVERAGE" || fn === "AVG") {
        const nums = collectArgsNums(args);
        return nums.length === 0
          ? { kind: "error", value: "#DIV/0!" }
          : { kind: "number", value: nums.reduce((s, n) => s + n, 0) / nums.length };
      }
      if (fn === "MIN") {
        const nums = collectArgsNums(args);
        return { kind: "number", value: nums.length ? Math.min(...nums) : 0 };
      }
      if (fn === "MAX") {
        const nums = collectArgsNums(args);
        return { kind: "number", value: nums.length ? Math.max(...nums) : 0 };
      }
      if (fn === "COUNT") {
        return { kind: "number", value: collectArgsNums(args).length };
      }
      if (fn === "ABS") {
        const n = toNum(evalScalar(args[0] ?? ""));
        return n === null ? { kind: "error", value: "#VALUE!" } : { kind: "number", value: Math.abs(n) };
      }
      if (fn === "ROUND") {
        const n = toNum(evalScalar(args[0] ?? ""));
        const d = toNum(evalScalar(args[1] ?? "0")) ?? 0;
        if (n === null) return { kind: "error", value: "#VALUE!" };
        const f = Math.pow(10, d);
        return { kind: "number", value: Math.round(n * f) / f };
      }
      if (fn === "IF" && args.length >= 2) {
        const cond = args[0];
        let ok = false;
        for (const cmp of ["<=", ">=", "<>", "=", "<", ">"]) {
          const pos = cond.indexOf(cmp);
          if (pos > 0) {
            const lhs = toNum(evalScalar(cond.slice(0, pos))) ?? 0;
            const rhs = toNum(evalScalar(cond.slice(pos + cmp.length))) ?? 0;
            if (cmp === "=") ok = lhs === rhs;
            else if (cmp === "<>") ok = lhs !== rhs;
            else if (cmp === ">") ok = lhs > rhs;
            else if (cmp === "<") ok = lhs < rhs;
            else if (cmp === ">=") ok = lhs >= rhs;
            else if (cmp === "<=") ok = lhs <= rhs;
            break;
          }
        }
        return evalScalar(ok ? args[1] : (args[2] ?? "FALSE"));
      }
    }
    return evalScalar(expr);
  };

  const nextCells = sheet.cells.map((c) => {
    if (!c.formula) return c;
    const val = getCellVal(c.row, c.col);
    return { ...c, value: val, display: cellDisplay(val) };
  });

  return { ...sheet, cells: nextCells };
}
