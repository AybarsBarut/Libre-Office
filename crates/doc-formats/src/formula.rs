use std::collections::{HashMap, HashSet};

use core_model::{CellValue, Sheet};

/// Evaluates spreadsheet formulas in-place across a Sheet (supporting arithmetic, ranges, and standard Excel functions).
pub fn evaluate_sheet_formulas(sheet: &mut Sheet) {
    let mut map: HashMap<(u32, u32), (CellValue, Option<String>)> = HashMap::new();
    for cell in &sheet.cells {
        map.insert((cell.row, cell.col), (cell.value.clone(), cell.formula.clone()));
    }

    let coords: Vec<(u32, u32)> = sheet.cells.iter().filter(|c| c.formula.is_some()).map(|c| (c.row, c.col)).collect();
    let mut resolved: HashMap<(u32, u32), CellValue> = HashMap::new();
    for (r, c) in coords {
        let mut visiting = HashSet::new();
        let val = eval_cell(r, c, &map, &mut resolved, &mut visiting);
        resolved.insert((r, c), val);
    }

    for cell in &mut sheet.cells {
        if let Some(val) = resolved.get(&(cell.row, cell.col)) {
            cell.value = val.clone();
            cell.display = val.to_display_string();
        }
    }
}

fn eval_cell(
    row: u32,
    col: u32,
    map: &HashMap<(u32, u32), (CellValue, Option<String>)>,
    cache: &mut HashMap<(u32, u32), CellValue>,
    visiting: &mut HashSet<(u32, u32)>,
) -> CellValue {
    if let Some(v) = cache.get(&(row, col)) {
        return v.clone();
    }
    if !visiting.insert((row, col)) {
        return CellValue::Error { value: "#REF!".to_string() };
    }
    let res = match map.get(&(row, col)) {
        Some((_, Some(formula))) => eval_formula(formula, map, cache, visiting),
        Some((v, None)) => v.clone(),
        None => CellValue::Empty,
    };
    visiting.remove(&(row, col));
    cache.insert((row, col), res.clone());
    res
}

pub fn eval_formula(
    formula: &str,
    map: &HashMap<(u32, u32), (CellValue, Option<String>)>,
    cache: &mut HashMap<(u32, u32), CellValue>,
    visiting: &mut HashSet<(u32, u32)>,
) -> CellValue {
    let expr = formula.trim().trim_start_matches('=').trim();
    if expr.is_empty() {
        return CellValue::Empty;
    }

    // Function call e.g. SUM(A1:A5) or IF(A1>10, "Yes", "No")
    // Only treat as a single top-level call if the matching ')' of the first '(' is at the very end.
    if let Some(open_idx) = expr.find('(') {
        if expr.ends_with(')') && is_single_wrapped_call(expr, open_idx) {
            let fn_name = expr[..open_idx].trim().to_ascii_uppercase();
            if fn_name.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '_') && !fn_name.is_empty() {
                let inner = &expr[open_idx + 1..expr.len() - 1];
                let args = split_args(inner);
                return eval_function(&fn_name, &args, map, cache, visiting);
            }
        }
    }

    eval_arith(expr, map, cache, visiting)
}

fn is_single_wrapped_call(expr: &str, open_idx: usize) -> bool {
    let mut depth = 0usize;
    let mut in_quotes = false;
    for (idx, ch) in expr.char_indices() {
        if ch == '"' {
            in_quotes = !in_quotes;
        } else if !in_quotes {
            if ch == '(' {
                depth += 1;
            } else if ch == ')' {
                depth = depth.saturating_sub(1);
                if depth == 0 && idx >= open_idx {
                    return idx == expr.len() - 1;
                }
            }
        }
    }
    false
}

fn eval_function(
    name: &str,
    args: &[String],
    map: &HashMap<(u32, u32), (CellValue, Option<String>)>,
    cache: &mut HashMap<(u32, u32), CellValue>,
    visiting: &mut HashSet<(u32, u32)>,
) -> CellValue {
    match name {
        "SUM" => {
            let nums = collect_numbers(args, map, cache, visiting);
            CellValue::Number { value: nums.iter().sum() }
        }
        "AVERAGE" | "AVG" => {
            let nums = collect_numbers(args, map, cache, visiting);
            if nums.is_empty() {
                CellValue::Error { value: "#DIV/0!".to_string() }
            } else {
                CellValue::Number { value: nums.iter().sum::<f64>() / nums.len() as f64 }
            }
        }
        "MIN" => {
            let nums = collect_numbers(args, map, cache, visiting);
            CellValue::Number { value: nums.into_iter().reduce(f64::min).unwrap_or(0.0) }
        }
        "MAX" => {
            let nums = collect_numbers(args, map, cache, visiting);
            CellValue::Number { value: nums.into_iter().reduce(f64::max).unwrap_or(0.0) }
        }
        "COUNT" => {
            let nums = collect_numbers(args, map, cache, visiting);
            CellValue::Number { value: nums.len() as f64 }
        }
        "COUNTA" => {
            let vals = collect_values(args, map, cache, visiting);
            let cnt = vals.into_iter().filter(|v| !matches!(v, CellValue::Empty)).count();
            CellValue::Number { value: cnt as f64 }
        }
        "ABS" => {
            let v = args.first().map(|a| eval_arith(a, map, cache, visiting)).unwrap_or(CellValue::Empty);
            match as_number(&v) {
                Some(n) => CellValue::Number { value: n.abs() },
                None => CellValue::Error { value: "#VALUE!".to_string() },
            }
        }
        "ROUND" => {
            let n = args.first().and_then(|a| as_number(&eval_arith(a, map, cache, visiting)));
            let digits = args.get(1).and_then(|a| as_number(&eval_arith(a, map, cache, visiting))).unwrap_or(0.0);
            match n {
                Some(v) => {
                    let factor = 10f64.powi(digits as i32);
                    CellValue::Number { value: (v * factor).round() / factor }
                }
                None => CellValue::Error { value: "#VALUE!".to_string() },
            }
        }
        "IF" => {
            if args.len() < 2 {
                return CellValue::Error { value: "#VALUE!".to_string() };
            }
            let cond = eval_condition(&args[0], map, cache, visiting);
            if cond {
                eval_expr_any(&args[1], map, cache, visiting)
            } else if args.len() >= 3 {
                eval_expr_any(&args[2], map, cache, visiting)
            } else {
                CellValue::Bool { value: false }
            }
        }
        "CONCAT" | "CONCATENATE" => {
            let vals = collect_values(args, map, cache, visiting);
            let mut out = String::new();
            for v in vals {
                out.push_str(&v.to_display_string());
            }
            CellValue::Text { value: out }
        }
        "LEN" => {
            let v = args.first().map(|a| eval_expr_any(a, map, cache, visiting)).unwrap_or(CellValue::Empty);
            CellValue::Number { value: v.to_display_string().chars().count() as f64 }
        }
        "UPPER" => {
            let v = args.first().map(|a| eval_expr_any(a, map, cache, visiting)).unwrap_or(CellValue::Empty);
            CellValue::Text { value: v.to_display_string().to_uppercase() }
        }
        "LOWER" => {
            let v = args.first().map(|a| eval_expr_any(a, map, cache, visiting)).unwrap_or(CellValue::Empty);
            CellValue::Text { value: v.to_display_string().to_lowercase() }
        }
        "TRIM" => {
            let v = args.first().map(|a| eval_expr_any(a, map, cache, visiting)).unwrap_or(CellValue::Empty);
            CellValue::Text { value: v.to_display_string().trim().to_string() }
        }
        "LEFT" => {
            let s = args.first().map(|a| eval_expr_any(a, map, cache, visiting).to_display_string()).unwrap_or_default();
            let n = args.get(1).and_then(|a| as_number(&eval_arith(a, map, cache, visiting))).unwrap_or(1.0) as usize;
            CellValue::Text { value: s.chars().take(n).collect() }
        }
        "RIGHT" => {
            let s = args.first().map(|a| eval_expr_any(a, map, cache, visiting).to_display_string()).unwrap_or_default();
            let n = args.get(1).and_then(|a| as_number(&eval_arith(a, map, cache, visiting))).unwrap_or(1.0) as usize;
            let chars: Vec<char> = s.chars().collect();
            let start = chars.len().saturating_sub(n);
            CellValue::Text { value: chars[start..].iter().collect() }
        }
        "MID" => {
            let s = args.first().map(|a| eval_expr_any(a, map, cache, visiting).to_display_string()).unwrap_or_default();
            let start_1 = args.get(1).and_then(|a| as_number(&eval_arith(a, map, cache, visiting))).unwrap_or(1.0).max(1.0) as usize;
            let len = args.get(2).and_then(|a| as_number(&eval_arith(a, map, cache, visiting))).unwrap_or(0.0).max(0.0) as usize;
            CellValue::Text { value: s.chars().skip(start_1 - 1).take(len).collect() }
        }
        "PROPER" => {
            let s = args.first().map(|a| eval_expr_any(a, map, cache, visiting).to_display_string()).unwrap_or_default();
            let mut out = String::new();
            let mut new_word = true;
            for ch in s.chars() {
                if ch.is_alphanumeric() {
                    if new_word {
                        out.extend(ch.to_uppercase());
                        new_word = false;
                    } else {
                        out.extend(ch.to_lowercase());
                    }
                } else {
                    out.push(ch);
                    new_word = true;
                }
            }
            CellValue::Text { value: out }
        }
        "SUBSTITUTE" => {
            let s = args.first().map(|a| eval_expr_any(a, map, cache, visiting).to_display_string()).unwrap_or_default();
            let old = args.get(1).map(|a| eval_expr_any(a, map, cache, visiting).to_display_string()).unwrap_or_default();
            let new = args.get(2).map(|a| eval_expr_any(a, map, cache, visiting).to_display_string()).unwrap_or_default();
            CellValue::Text { value: if old.is_empty() { s } else { s.replace(&old, &new) } }
        }
        "TEXTJOIN" => {
            let delim = args.first().map(|a| eval_expr_any(a, map, cache, visiting).to_display_string()).unwrap_or_default();
            let ignore_empty = args.get(1).map(|a| eval_condition(a, map, cache, visiting)).unwrap_or(true);
            let vals = if args.len() > 2 { collect_values(&args[2..], map, cache, visiting) } else { Vec::new() };
            let parts: Vec<String> = vals
                .into_iter()
                .map(|v| v.to_display_string())
                .filter(|s| !ignore_empty || !s.is_empty())
                .collect();
            CellValue::Text { value: parts.join(&delim) }
        }
        "POWER" => {
            let base = args.first().and_then(|a| as_number(&eval_expr_any(a, map, cache, visiting)));
            let exp = args.get(1).and_then(|a| as_number(&eval_expr_any(a, map, cache, visiting)));
            match (base, exp) {
                (Some(b), Some(e)) => CellValue::Number { value: b.powf(e) },
                _ => CellValue::Error { value: "#VALUE!".to_string() },
            }
        }
        "SQRT" => {
            let n = args.first().and_then(|a| as_number(&eval_expr_any(a, map, cache, visiting)));
            match n {
                Some(v) if v >= 0.0 => CellValue::Number { value: v.sqrt() },
                Some(_) => CellValue::Error { value: "#NUM!".to_string() },
                None => CellValue::Error { value: "#VALUE!".to_string() },
            }
        }
        "MOD" => {
            let a = args.first().and_then(|x| as_number(&eval_expr_any(x, map, cache, visiting)));
            let b = args.get(1).and_then(|x| as_number(&eval_expr_any(x, map, cache, visiting)));
            match (a, b) {
                (Some(_), Some(d)) if d.abs() < 1e-12 => CellValue::Error { value: "#DIV/0!".to_string() },
                (Some(x), Some(y)) => CellValue::Number { value: ((x % y) + y) % y },
                _ => CellValue::Error { value: "#VALUE!".to_string() },
            }
        }
        "CEILING" => {
            let n = args.first().and_then(|a| as_number(&eval_expr_any(a, map, cache, visiting)));
            let sig = args.get(1).and_then(|a| as_number(&eval_expr_any(a, map, cache, visiting))).unwrap_or(1.0);
            match n {
                Some(v) if sig.abs() > 1e-12 => CellValue::Number { value: (v / sig).ceil() * sig },
                _ => CellValue::Error { value: "#VALUE!".to_string() },
            }
        }
        "FLOOR" => {
            let n = args.first().and_then(|a| as_number(&eval_expr_any(a, map, cache, visiting)));
            let sig = args.get(1).and_then(|a| as_number(&eval_expr_any(a, map, cache, visiting))).unwrap_or(1.0);
            match n {
                Some(v) if sig.abs() > 1e-12 => CellValue::Number { value: (v / sig).floor() * sig },
                _ => CellValue::Error { value: "#VALUE!".to_string() },
            }
        }
        "AND" => {
            let ok = args.iter().all(|a| eval_condition(a, map, cache, visiting));
            CellValue::Bool { value: ok }
        }
        "OR" => {
            let ok = args.iter().any(|a| eval_condition(a, map, cache, visiting));
            CellValue::Bool { value: ok }
        }
        "NOT" => {
            let ok = args.first().map(|a| eval_condition(a, map, cache, visiting)).unwrap_or(false);
            CellValue::Bool { value: !ok }
        }
        "IFERROR" => {
            let v = args.first().map(|a| eval_expr_any(a, map, cache, visiting)).unwrap_or(CellValue::Empty);
            if matches!(v, CellValue::Error { .. }) {
                args.get(1).map(|a| eval_expr_any(a, map, cache, visiting)).unwrap_or(CellValue::Empty)
            } else {
                v
            }
        }
        "IFS" => {
            for pair in args.chunks(2) {
                if pair.len() == 2 && eval_condition(&pair[0], map, cache, visiting) {
                    return eval_expr_any(&pair[1], map, cache, visiting);
                }
            }
            CellValue::Error { value: "#N/A".to_string() }
        }
        "MEDIAN" => {
            let mut nums = collect_numbers(args, map, cache, visiting);
            if nums.is_empty() {
                return CellValue::Error { value: "#NUM!".to_string() };
            }
            nums.sort_by(|a, b| a.total_cmp(b));
            let mid = nums.len() / 2;
            let val = if nums.len() % 2 == 1 { nums[mid] } else { (nums[mid - 1] + nums[mid]) / 2.0 };
            CellValue::Number { value: val }
        }
        "STDEV" | "STDEV.S" => {
            let nums = collect_numbers(args, map, cache, visiting);
            if nums.len() < 2 {
                return CellValue::Error { value: "#DIV/0!".to_string() };
            }
            let mean = nums.iter().sum::<f64>() / nums.len() as f64;
            let var = nums.iter().map(|x| (x - mean).powi(2)).sum::<f64>() / (nums.len() - 1) as f64;
            CellValue::Number { value: var.sqrt() }
        }
        "PMT" => {
            let rate = args.first().and_then(|a| as_number(&eval_expr_any(a, map, cache, visiting))).unwrap_or(0.0);
            let nper = args.get(1).and_then(|a| as_number(&eval_expr_any(a, map, cache, visiting))).unwrap_or(1.0);
            let pv = args.get(2).and_then(|a| as_number(&eval_expr_any(a, map, cache, visiting))).unwrap_or(0.0);
            if nper.abs() < 1e-12 {
                CellValue::Error { value: "#DIV/0!".to_string() }
            } else if rate.abs() < 1e-12 {
                CellValue::Number { value: -pv / nper }
            } else {
                let p = (1.0 + rate).powf(nper);
                CellValue::Number { value: -(pv * rate * p) / (p - 1.0) }
            }
        }
        "NPV" => {
            let rate = args.first().and_then(|a| as_number(&eval_expr_any(a, map, cache, visiting))).unwrap_or(0.0);
            let flows = if args.len() > 1 { collect_numbers(&args[1..], map, cache, visiting) } else { Vec::new() };
            let npv = flows
                .iter()
                .enumerate()
                .map(|(i, cf)| cf / (1.0 + rate).powi((i + 1) as i32))
                .sum();
            CellValue::Number { value: npv }
        }
        "SUMIF" | "COUNTIF" | "AVERAGEIF" => {
            if args.len() < 2 {
                return CellValue::Error { value: "#VALUE!".to_string() };
            }
            let Some((c_start, c_end)) = parse_range(&args[0]) else {
                return CellValue::Error { value: "#VALUE!".to_string() };
            };
            let crit = eval_expr_any(&args[1], map, cache, visiting).to_display_string();
            let s_range = args.get(2).and_then(|s| parse_range(s)).unwrap_or((c_start, c_end));
            let mut sum = 0.0;
            let mut cnt = 0usize;
            for dr in 0..=(c_end.0 - c_start.0) {
                for dc in 0..=(c_end.1 - c_start.1) {
                    let v = eval_cell(c_start.0 + dr, c_start.1 + dc, map, cache, visiting);
                    if matches_criteria(&v, &crit) {
                        cnt += 1;
                        let target = eval_cell(s_range.0.0 + dr, s_range.0.1 + dc, map, cache, visiting);
                        if let Some(n) = as_number(&target) {
                            sum += n;
                        }
                    }
                }
            }
            match name {
                "COUNTIF" => CellValue::Number { value: cnt as f64 },
                "AVERAGEIF" => if cnt == 0 { CellValue::Error { value: "#DIV/0!".to_string() } } else { CellValue::Number { value: sum / cnt as f64 } },
                _ => CellValue::Number { value: sum },
            }
        }
        "VLOOKUP" => {
            if args.len() < 3 {
                return CellValue::Error { value: "#VALUE!".to_string() };
            }
            let key = eval_expr_any(&args[0], map, cache, visiting).to_display_string();
            let Some((start, end)) = parse_range(&args[1]) else {
                return CellValue::Error { value: "#VALUE!".to_string() };
            };
            let col_idx = args.get(2).and_then(|a| as_number(&eval_expr_any(a, map, cache, visiting))).unwrap_or(1.0) as u32;
            let target_col = start.1 + col_idx.saturating_sub(1);
            if col_idx == 0 || target_col > end.1 {
                return CellValue::Error { value: "#REF!".to_string() };
            }
            for r in start.0..=end.0 {
                let candidate = eval_cell(r, start.1, map, cache, visiting).to_display_string();
                if candidate.eq_ignore_ascii_case(&key) {
                    return eval_cell(r, target_col, map, cache, visiting);
                }
            }
            CellValue::Error { value: "#N/A".to_string() }
        }
        "XLOOKUP" => {
            if args.len() < 3 {
                return CellValue::Error { value: "#VALUE!".to_string() };
            }
            let key = eval_expr_any(&args[0], map, cache, visiting).to_display_string();
            let Some((l_start, l_end)) = parse_range(&args[1]) else {
                return CellValue::Error { value: "#VALUE!".to_string() };
            };
            let Some((r_start, _r_end)) = parse_range(&args[2]) else {
                return CellValue::Error { value: "#VALUE!".to_string() };
            };
            let rows = l_end.0 - l_start.0 + 1;
            let cols = l_end.1 - l_start.1 + 1;
            for dr in 0..rows {
                for dc in 0..cols {
                    let candidate = eval_cell(l_start.0 + dr, l_start.1 + dc, map, cache, visiting).to_display_string();
                    if candidate.eq_ignore_ascii_case(&key) {
                        return eval_cell(r_start.0 + dr, r_start.1 + dc, map, cache, visiting);
                    }
                }
            }
            args.get(3).map(|a| eval_expr_any(a, map, cache, visiting)).unwrap_or_else(|| CellValue::Error { value: "#N/A".to_string() })
        }
        "INDEX" => {
            if args.len() < 2 {
                return CellValue::Error { value: "#VALUE!".to_string() };
            }
            let Some((start, end)) = parse_range(&args[0]) else {
                return CellValue::Error { value: "#VALUE!".to_string() };
            };
            let row_1 = args.get(1).and_then(|a| as_number(&eval_expr_any(a, map, cache, visiting))).unwrap_or(1.0) as u32;
            let col_1 = args.get(2).and_then(|a| as_number(&eval_expr_any(a, map, cache, visiting))).unwrap_or(1.0) as u32;
            let r = start.0 + row_1.saturating_sub(1);
            let c = start.1 + col_1.saturating_sub(1);
            if r > end.0 || c > end.1 {
                CellValue::Error { value: "#REF!".to_string() }
            } else {
                eval_cell(r, c, map, cache, visiting)
            }
        }
        "MATCH" => {
            if args.len() < 2 {
                return CellValue::Error { value: "#VALUE!".to_string() };
            }
            let key = eval_expr_any(&args[0], map, cache, visiting).to_display_string();
            let Some((start, end)) = parse_range(&args[1]) else {
                return CellValue::Error { value: "#VALUE!".to_string() };
            };
            let mut pos = 0usize;
            for r in start.0..=end.0 {
                for c in start.1..=end.1 {
                    pos += 1;
                    if eval_cell(r, c, map, cache, visiting).to_display_string().eq_ignore_ascii_case(&key) {
                        return CellValue::Number { value: pos as f64 };
                    }
                }
            }
            CellValue::Error { value: "#N/A".to_string() }
        }
        _ => CellValue::Error { value: "#NAME?".to_string() },
    }
}

fn matches_criteria(val: &CellValue, crit: &str) -> bool {
    let trimmed = crit.trim();
    for op in ["<=", ">=", "<>", "!=", "=", "<", ">"] {
        if let Some(rest) = trimmed.strip_prefix(op) {
            let rhs = rest.trim();
            if let (Some(a), Ok(b)) = (as_number(val), rhs.parse::<f64>()) {
                return match op {
                    "=" => (a - b).abs() < 1e-10,
                    "<>" | "!=" => (a - b).abs() >= 1e-10,
                    "<" => a < b,
                    ">" => a > b,
                    "<=" => a <= b,
                    ">=" => a >= b,
                    _ => false,
                };
            }
            let sa = val.to_display_string();
            return match op {
                "=" => sa.eq_ignore_ascii_case(rhs),
                "<>" | "!=" => !sa.eq_ignore_ascii_case(rhs),
                _ => false,
            };
        }
    }
    if let (Some(a), Ok(b)) = (as_number(val), trimmed.parse::<f64>()) {
        return (a - b).abs() < 1e-10;
    }
    val.to_display_string().eq_ignore_ascii_case(trimmed)
}

fn eval_expr_any(
    expr: &str,
    map: &HashMap<(u32, u32), (CellValue, Option<String>)>,
    cache: &mut HashMap<(u32, u32), CellValue>,
    visiting: &mut HashSet<(u32, u32)>,
) -> CellValue {
    let t = expr.trim();
    if (t.starts_with('"') && t.ends_with('"') && t.len() >= 2) || (t.starts_with('\'') && t.ends_with('\'') && t.len() >= 2) {
        return CellValue::Text { value: t[1..t.len() - 1].to_string() };
    }
    if t.eq_ignore_ascii_case("TRUE") {
        return CellValue::Bool { value: true };
    }
    if t.eq_ignore_ascii_case("FALSE") {
        return CellValue::Bool { value: false };
    }
    if let Some((r, c)) = parse_cell_ref(t) {
        return eval_cell(r, c, map, cache, visiting);
    }
    eval_formula(t, map, cache, visiting)
}

fn eval_condition(
    expr: &str,
    map: &HashMap<(u32, u32), (CellValue, Option<String>)>,
    cache: &mut HashMap<(u32, u32), CellValue>,
    visiting: &mut HashSet<(u32, u32)>,
) -> bool {
    for op in ["<=", ">=", "<>", "!=", "=", "<", ">"] {
        if let Some(pos) = expr.find(op) {
            let lhs = eval_expr_any(&expr[..pos], map, cache, visiting);
            let rhs = eval_expr_any(&expr[pos + op.len()..], map, cache, visiting);
            if let (Some(a), Some(b)) = (as_number(&lhs), as_number(&rhs)) {
                return match op {
                    "=" => (a - b).abs() < 1e-10,
                    "<>" | "!=" => (a - b).abs() >= 1e-10,
                    "<" => a < b,
                    ">" => a > b,
                    "<=" => a <= b,
                    ">=" => a >= b,
                    _ => false,
                };
            }
            let sa = lhs.to_display_string();
            let sb = rhs.to_display_string();
            return match op {
                "=" => sa == sb,
                "<>" | "!=" => sa != sb,
                _ => false,
            };
        }
    }
    matches!(eval_expr_any(expr, map, cache, visiting), CellValue::Bool { value: true })
}

fn eval_arith(
    expr: &str,
    map: &HashMap<(u32, u32), (CellValue, Option<String>)>,
    cache: &mut HashMap<(u32, u32), CellValue>,
    visiting: &mut HashSet<(u32, u32)>,
) -> CellValue {
    let t = expr.trim();
    if t.is_empty() {
        return CellValue::Empty;
    }
    if t.starts_with('"') && t.ends_with('"') && t.len() >= 2 {
        return CellValue::Text { value: t[1..t.len() - 1].to_string() };
    }
    if let Ok(num) = t.parse::<f64>() {
        return CellValue::Number { value: num };
    }
    if let Some((r, c)) = parse_cell_ref(t) {
        return eval_cell(r, c, map, cache, visiting);
    }

    // String concatenation &
    if let Some(idx) = find_top_level_op(t, &['&']) {
        let left = eval_expr_any(&t[..idx], map, cache, visiting);
        let right = eval_expr_any(&t[idx + 1..], map, cache, visiting);
        return CellValue::Text { value: format!("{}{}", left.to_display_string(), right.to_display_string()) };
    }

    // Simple recursive descent for +, -, *, /, ^
    if let Some(idx) = find_top_level_op(t, &['+', '-']) {
        let left = eval_arith(&t[..idx], map, cache, visiting);
        let right = eval_arith(&t[idx + 1..], map, cache, visiting);
        let op = t.as_bytes()[idx] as char;
        return match (as_number(&left), as_number(&right)) {
            (Some(a), Some(b)) => CellValue::Number {
                value: if op == '+' { a + b } else { a - b },
            },
            _ => CellValue::Error { value: "#VALUE!".to_string() },
        };
    }
    if let Some(idx) = find_top_level_op(t, &['*', '/']) {
        let left = eval_arith(&t[..idx], map, cache, visiting);
        let right = eval_arith(&t[idx + 1..], map, cache, visiting);
        let op = t.as_bytes()[idx] as char;
        return match (as_number(&left), as_number(&right)) {
            (Some(a), Some(b)) => {
                if op == '/' && b.abs() < 1e-12 {
                    CellValue::Error { value: "#DIV/0!".to_string() }
                } else {
                    CellValue::Number { value: if op == '*' { a * b } else { a / b } }
                }
            }
            _ => CellValue::Error { value: "#VALUE!".to_string() },
        };
    }
    if let Some(idx) = find_top_level_op(t, &['^']) {
        let left = eval_arith(&t[..idx], map, cache, visiting);
        let right = eval_arith(&t[idx + 1..], map, cache, visiting);
        return match (as_number(&left), as_number(&right)) {
            (Some(a), Some(b)) => CellValue::Number { value: a.powf(b) },
            _ => CellValue::Error { value: "#VALUE!".to_string() },
        };
    }
    if t.starts_with('(') && t.ends_with(')') {
        return eval_arith(&t[1..t.len() - 1], map, cache, visiting);
    }
    if let Some(open_idx) = t.find('(') {
        if t.ends_with(')') && is_single_wrapped_call(t, open_idx) {
            return eval_formula(t, map, cache, visiting);
        }
    }
    CellValue::Text { value: t.to_string() }
}

fn find_top_level_op(expr: &str, ops: &[char]) -> Option<usize> {
    let mut depth = 0usize;
    let mut in_quotes = false;
    let bytes = expr.as_bytes();
    for i in (0..bytes.len()).rev() {
        let ch = bytes[i] as char;
        if ch == '"' {
            in_quotes = !in_quotes;
        } else if !in_quotes {
            if ch == ')' {
                depth += 1;
            } else if ch == '(' {
                depth = depth.saturating_sub(1);
            } else if depth == 0 && ops.contains(&ch) && i > 0 {
                return Some(i);
            }
        }
    }
    None
}

fn split_args(inner: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut depth = 0usize;
    let mut in_quotes = false;
    for ch in inner.chars() {
        if ch == '"' {
            in_quotes = !in_quotes;
            cur.push(ch);
        } else if !in_quotes {
            if ch == '(' {
                depth += 1;
                cur.push(ch);
            } else if ch == ')' {
                depth = depth.saturating_sub(1);
                cur.push(ch);
            } else if (ch == ',' || ch == ';') && depth == 0 {
                out.push(cur.trim().to_string());
                cur.clear();
            } else {
                cur.push(ch);
            }
        } else {
            cur.push(ch);
        }
    }
    if !cur.trim().is_empty() {
        out.push(cur.trim().to_string());
    }
    out
}

fn collect_values(
    args: &[String],
    map: &HashMap<(u32, u32), (CellValue, Option<String>)>,
    cache: &mut HashMap<(u32, u32), CellValue>,
    visiting: &mut HashSet<(u32, u32)>,
) -> Vec<CellValue> {
    let mut out = Vec::new();
    for a in args {
        if let Some((start, end)) = parse_range(a) {
            for r in start.0..=end.0 {
                for c in start.1..=end.1 {
                    out.push(eval_cell(r, c, map, cache, visiting));
                }
            }
        } else {
            out.push(eval_expr_any(a, map, cache, visiting));
        }
    }
    out
}

fn collect_numbers(
    args: &[String],
    map: &HashMap<(u32, u32), (CellValue, Option<String>)>,
    cache: &mut HashMap<(u32, u32), CellValue>,
    visiting: &mut HashSet<(u32, u32)>,
) -> Vec<f64> {
    collect_values(args, map, cache, visiting)
        .into_iter()
        .filter_map(|v| as_number(&v))
        .collect()
}

fn as_number(v: &CellValue) -> Option<f64> {
    match v {
        CellValue::Number { value } => Some(*value),
        CellValue::Bool { value } => Some(if *value { 1.0 } else { 0.0 }),
        CellValue::Text { value } => value.trim().parse::<f64>().ok(),
        _ => None,
    }
}

pub fn parse_range(expr: &str) -> Option<((u32, u32), (u32, u32))> {
    let parts: Vec<&str> = expr.trim().split(':').collect();
    if parts.len() != 2 {
        return None;
    }
    let a = parse_cell_ref(parts[0])?;
    let b = parse_cell_ref(parts[1])?;
    Some(((a.0.min(b.0), a.1.min(b.1)), (a.0.max(b.0), a.1.max(b.1))))
}

/// Parses A1-style reference (with optional `$` anchors) into 0-based (row, col).
pub fn parse_cell_ref(s: &str) -> Option<(u32, u32)> {
    let clean = s.trim().replace('$', "");
    let mut col_str = String::new();
    let mut row_str = String::new();
    for ch in clean.chars() {
        if ch.is_ascii_alphabetic() && row_str.is_empty() {
            col_str.push(ch.to_ascii_uppercase());
        } else if ch.is_ascii_digit() {
            row_str.push(ch);
        } else {
            return None;
        }
    }
    if col_str.is_empty() || row_str.is_empty() {
        return None;
    }
    let mut col: u32 = 0;
    for ch in col_str.bytes() {
        col = col * 26 + ((ch - b'A') as u32 + 1);
    }
    let row: u32 = row_str.parse().ok()?;
    if row == 0 || col == 0 {
        return None;
    }
    Some((row - 1, col - 1))
}

pub fn col_to_letters(mut col: u32) -> String {
    let mut s = String::new();
    col += 1;
    while col > 0 {
        let rem = (col - 1) % 26;
        s.push((b'A' + rem as u8) as char);
        col = (col - 1) / 26;
    }
    s.chars().rev().collect()
}
