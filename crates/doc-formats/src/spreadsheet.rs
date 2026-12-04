use std::collections::{BTreeMap, HashMap};
use std::io::{Cursor, Read, Write};

use calamine::{open_workbook_auto_from_rs, Data, Reader as CalamineReader};
use core_model::{
    CanonicalDocument, CellData, CellStyle, CellValue, DocumentBody, DocumentKind,
    DocumentMetadata, FormatId, MergedRange, PreservationMode, ProtectionState, SecurityReport,
    Sheet, SpreadsheetBody, VersionProfile,
};
use regex::Regex;
use roxmltree::Document as XmlDoc;
use rust_xlsxwriter::{Format, Workbook};
use uuid::Uuid;
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

use crate::formula::{col_to_letters, evaluate_sheet_formulas, parse_cell_ref};
use crate::odf::build_odf_zip;
use crate::text_markup::{decode_text_auto, html_escape};

/// Reads `.xlsx`, `.xlsm`, `.xls`, `.xlsb`, `.ods`, `.csv`, and `.tsv` into CanonicalDocument.
pub fn read_spreadsheet(
    bytes: &[u8],
    format: FormatId,
    title: String,
    source_path: Option<String>,
    security: SecurityReport,
    protection: ProtectionState,
) -> Result<CanonicalDocument, String> {
    if matches!(format, FormatId::Csv | FormatId::Tsv) {
        return read_delimited(bytes, format, title, source_path, security, protection);
    }

    // Read OOXML supplementary XML info (frozen panes, sheet protection, col widths) when ZIP-based.
    let mut sheet_protected_flags: HashMap<usize, bool> = HashMap::new();
    let mut frozen_map: HashMap<usize, (u32, u32)> = HashMap::new();
    let mut detected_version = VersionProfile::default_for_format(format);
    if matches!(format, FormatId::Xlsx | FormatId::Xlsm) {
        if let Ok(mut archive) = ZipArchive::new(Cursor::new(bytes)) {
            for i in 0..archive.len() {
                if let Ok(mut entry) = archive.by_index(i) {
                    let name = entry.name().to_string();
                    if let Some(num_str) = name
                        .strip_prefix("xl/worksheets/sheet")
                        .and_then(|s| s.strip_suffix(".xml"))
                    {
                        if let Ok(idx1) = num_str.parse::<usize>() {
                            let idx0 = idx1.saturating_sub(1);
                            let mut xml = String::new();
                            let _ = entry.read_to_string(&mut xml);
                            sheet_protected_flags.insert(idx0, xml.contains("<sheetProtection"));
                            if let Some((fr, fc)) = parse_frozen_panes(&xml) {
                                frozen_map.insert(idx0, (fr, fc));
                            }
                        }
                    } else if name == "xl/workbook.xml" {
                        let mut xml = String::new();
                        let _ = entry.read_to_string(&mut xml);
                        if xml.contains("purl.oclc.org/ooxml") {
                            detected_version = VersionProfile::OoxmlStrict;
                        }
                    }
                }
            }
        }
    }

    let cursor = Cursor::new(bytes.to_vec());
    let mut wb = open_workbook_auto_from_rs(cursor).map_err(|e| format!("Failed to open spreadsheet: {e}"))?;
    let sheet_names = wb.sheet_names().to_vec();
    let mut sheets = Vec::new();

    for (s_idx, name) in sheet_names.iter().enumerate() {
        let mut cells = Vec::new();
        let formulas = wb.worksheet_formula(name).ok();
        let range = wb.worksheet_range(name).map_err(|e| format!("Sheet '{name}' read error: {e}"))?;

        let (start_r, start_c) = range.start().unwrap_or((0, 0));
        for (r_rel, row) in range.rows().enumerate() {
            let r = start_r + r_rel as u32;
            for (c_rel, val) in row.iter().enumerate() {
                let c = start_c + c_rel as u32;
                let cell_val = calamine_to_value(val);
                let formula = formulas
                    .as_ref()
                    .and_then(|f| f.get_value((r, c)))
                    .filter(|s| !s.is_empty())
                    .map(|s| if s.starts_with('=') { s.clone() } else { format!("={s}") });

                if !matches!(cell_val, CellValue::Empty) || formula.is_some() {
                    let display = cell_val.to_display_string();
                    cells.push(CellData {
                        row: r,
                        col: c,
                        value: cell_val,
                        formula,
                        display,
                        style: CellStyle::default(),
                        dirty: false,
                        comment: None,
                        link_url: None,
                    });
                }
            }
        }

        let (frozen_rows, frozen_cols) = frozen_map.get(&s_idx).copied().unwrap_or((0, 0));
        let mut sheet = Sheet {
            name: name.clone(),
            frozen_rows,
            frozen_cols,
            col_widths: Vec::new(),
            row_heights: Vec::new(),
            merged_ranges: Vec::new(),
            protected: *sheet_protected_flags.get(&s_idx).unwrap_or(&false),
            cells,
            conditional_rules: Vec::new(),
            charts: Vec::new(),
            validations: Vec::new(),
            auto_filter_range: None,
        };
        evaluate_sheet_formulas(&mut sheet);
        sheets.push(sheet);
    }

    if sheets.is_empty() {
        sheets.push(Sheet {
            name: "Sheet1".to_string(),
            frozen_rows: 0,
            frozen_cols: 0,
            col_widths: Vec::new(),
            row_heights: Vec::new(),
            merged_ranges: Vec::new(),
            protected: false,
            cells: Vec::new(),
            conditional_rules: Vec::new(),
            charts: Vec::new(),
            validations: Vec::new(),
            auto_filter_range: None,
        });
    }

    let preservation_mode = if matches!(format, FormatId::Xlsx | FormatId::Xlsm) {
        PreservationMode::SurgicalPatch
    } else {
        PreservationMode::FullRewrite
    };

    Ok(CanonicalDocument {
        id: Uuid::new_v4().to_string(),
        source_path,
        title,
        kind: DocumentKind::Spreadsheet,
        format,
        detected_version,
        encoding: "UTF-8".to_string(),
        metadata: DocumentMetadata::default(),
        protection,
        security,
        preservation_mode,
        body: DocumentBody::Spreadsheet(SpreadsheetBody {
            sheets,
            active_sheet_index: 0,
            named_ranges: BTreeMap::new(),
        }),
    })
}

fn read_delimited(
    bytes: &[u8],
    format: FormatId,
    title: String,
    source_path: Option<String>,
    security: SecurityReport,
    protection: ProtectionState,
) -> Result<CanonicalDocument, String> {
    let (text, enc) = decode_text_auto(bytes);
    let delimiter = if format == FormatId::Tsv {
        b'\t'
    } else {
        sniff_csv_delimiter(&text)
    };

    let mut rdr = csv::ReaderBuilder::new()
        .has_headers(false)
        .delimiter(delimiter)
        .flexible(true)
        .from_reader(text.as_bytes());

    let mut cells = Vec::new();
    for (r_idx, rec) in rdr.records().enumerate() {
        let record = rec.map_err(|e| format!("CSV parse error at row {}: {e}", r_idx + 1))?;
        for (c_idx, field) in record.iter().enumerate() {
            if field.is_empty() {
                continue;
            }
            let val = if let Ok(n) = field.trim().parse::<f64>() {
                CellValue::Number { value: n }
            } else if field.eq_ignore_ascii_case("true") {
                CellValue::Bool { value: true }
            } else if field.eq_ignore_ascii_case("false") {
                CellValue::Bool { value: false }
            } else {
                CellValue::Text { value: field.to_string() }
            };
            cells.push(CellData {
                row: r_idx as u32,
                col: c_idx as u32,
                display: val.to_display_string(),
                value: val,
                formula: None,
                style: CellStyle::default(),
                dirty: false,
                comment: None,
                link_url: None,
            });
        }
    }

    Ok(CanonicalDocument {
        id: Uuid::new_v4().to_string(),
        source_path,
        title,
        kind: DocumentKind::Spreadsheet,
        format,
        detected_version: VersionProfile::default_for_format(format),
        encoding: enc.to_string(),
        metadata: DocumentMetadata::default(),
        protection,
        security,
        preservation_mode: PreservationMode::FullRewrite,
        body: DocumentBody::Spreadsheet(SpreadsheetBody {
            sheets: vec![Sheet {
                name: "Data".to_string(),
                frozen_rows: 0,
                frozen_cols: 0,
                col_widths: Vec::new(),
                row_heights: Vec::new(),
                merged_ranges: Vec::new(),
                protected: false,
                cells,
                conditional_rules: Vec::new(),
                charts: Vec::new(),
                validations: Vec::new(),
                auto_filter_range: None,
            }],
            active_sheet_index: 0,
            named_ranges: BTreeMap::new(),
        }),
    })
}

/// Surgically patches modified cells in an `.xlsx` archive while keeping charts, conditional formatting, themes, and untouched sheets verbatim.
pub fn patch_xlsx(original_bytes: &[u8], body: &SpreadsheetBody) -> Result<Vec<u8>, String> {
    let mut archive = ZipArchive::new(Cursor::new(original_bytes)).map_err(|e| e.to_string())?;
    let mut sheet_patches: HashMap<String, Vec<&CellData>> = HashMap::new();
    for (idx, sheet) in body.sheets.iter().enumerate() {
        let dirty_cells: Vec<&CellData> = sheet.cells.iter().filter(|c| c.dirty).collect();
        if !dirty_cells.is_empty() {
            sheet_patches.insert(format!("xl/worksheets/sheet{}.xml", idx + 1), dirty_cells);
        }
    }

    if sheet_patches.is_empty() {
        return Ok(original_bytes.to_vec());
    }

    let mut out = Cursor::new(Vec::new());
    let mut writer = ZipWriter::new(&mut out);
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().to_string();
        let mut data = Vec::new();
        entry.read_to_end(&mut data).map_err(|e| e.to_string())?;

        if let Some(dirty_cells) = sheet_patches.get(&name) {
            let xml = String::from_utf8_lossy(&data).to_string();
            data = patch_xlsx_sheet_xml(&xml, dirty_cells).into_bytes();
        }
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        writer.start_file(&name, opts).map_err(|e| e.to_string())?;
        writer.write_all(&data).map_err(|e| e.to_string())?;
    }
    writer.finish().map_err(|e| e.to_string())?;
    Ok(out.into_inner())
}

fn patch_xlsx_sheet_xml(xml: &str, dirty_cells: &[&CellData]) -> String {
    let mut patched = xml.to_string();
    for cell in dirty_cells {
        let coord = format!("{}{}", col_to_letters(cell.col), cell.row + 1);
        let new_cell_xml = serialize_xlsx_inline_cell(&coord, cell);
        let cell_re = Regex::new(&format!(r#"(?is)<c\b[^>]*\br="{coord}"[^>]*>.*?</c>|<c\b[^>]*\br="{coord}"[^>]*/>"#)).expect("regex");
        if cell_re.is_match(&patched) {
            patched = cell_re.replace(&patched, new_cell_xml.as_str()).to_string();
        } else {
            // Insert into matching row or append a new <row> inside <sheetData>
            let row_num = cell.row + 1;
            let row_close_re = Regex::new(&format!(r#"(?is)(<row\b[^>]*\br="{row_num}"[^>]*>.*?)(</row>)"#)).expect("regex");
            if row_close_re.is_match(&patched) {
                patched = row_close_re
                    .replace(&patched, format!("${{1}}{new_cell_xml}${{2}}"))
                    .to_string();
            } else if let Some(pos) = patched.rfind("</sheetData>") {
                let row_xml = format!("<row r=\"{row_num}\">{new_cell_xml}</row>");
                patched.insert_str(pos, &row_xml);
            }
        }
    }
    patched
}

fn serialize_xlsx_inline_cell(coord: &str, cell: &CellData) -> String {
    let formula_tag = cell
        .formula
        .as_ref()
        .map(|f| format!("<f>{}</f>", html_escape(f.trim_start_matches('='))))
        .unwrap_or_default();

    match &cell.value {
        CellValue::Number { value } => format!("<c r=\"{coord}\">{formula_tag}<v>{value}</v></c>"),
        CellValue::Bool { value } => format!("<c r=\"{coord}\" t=\"b\">{formula_tag}<v>{}</v></c>", if *value { 1 } else { 0 }),
        CellValue::Empty if formula_tag.is_empty() => format!("<c r=\"{coord}\"/>"),
        _ => format!(
            "<c r=\"{coord}\" t=\"inlineStr\">{formula_tag}<is><t>{}</t></is></c>",
            html_escape(&cell.display)
        ),
    }
}

/// Writes a fresh `.xlsx` workbook using `rust_xlsxwriter` with styles, widths, freezes, and merged ranges.
pub fn create_xlsx(body: &SpreadsheetBody) -> Result<Vec<u8>, String> {
    let mut wb = Workbook::new();
    for sheet in &body.sheets {
        let ws = wb.add_worksheet();
        ws.set_name(&sheet.name).map_err(|e| format!("Invalid sheet name: {e}"))?;
        if sheet.frozen_rows > 0 || sheet.frozen_cols > 0 {
            let _ = ws.set_freeze_panes(sheet.frozen_rows, sheet.frozen_cols as u16);
        }
        for (col_idx, px_w) in &sheet.col_widths {
            let _ = ws.set_column_width(*col_idx as u16, (*px_w / 7.5).max(4.0));
        }
        for (row_idx, px_h) in &sheet.row_heights {
            let _ = ws.set_row_height(*row_idx, (*px_h * 0.75).max(12.0));
        }
        for cell in &sheet.cells {
            let mut fmt = Format::new();
            if cell.style.bold {
                fmt = fmt.set_bold();
            }
            if cell.style.italic {
                fmt = fmt.set_italic();
            }
            if cell.style.underline {
                fmt = fmt.set_underline(rust_xlsxwriter::FormatUnderline::Single);
            }
            if cell.style.strike {
                fmt = fmt.set_font_strikethrough();
            }
            if cell.style.wrap_text {
                fmt = fmt.set_text_wrap();
            }
            if let Some(ff) = &cell.style.font_family {
                fmt = fmt.set_font_name(ff);
            }
            if let Some(fs) = cell.style.font_size_pt {
                fmt = fmt.set_font_size(fs);
            }
            if let Some(tc) = &cell.style.text_color {
                if let Ok(rgb) = u32::from_str_radix(tc.trim_start_matches('#'), 16) {
                    fmt = fmt.set_font_color(rgb);
                }
            }
            if let Some(bg) = &cell.style.background_color {
                if let Ok(rgb) = u32::from_str_radix(bg.trim_start_matches('#'), 16) {
                    fmt = fmt.set_background_color(rgb);
                }
            }
            if let Some(align) = cell.style.align {
                fmt = match align {
                    core_model::TextAlign::Left => fmt.set_align(rust_xlsxwriter::FormatAlign::Left),
                    core_model::TextAlign::Center => fmt.set_align(rust_xlsxwriter::FormatAlign::Center),
                    core_model::TextAlign::Right => fmt.set_align(rust_xlsxwriter::FormatAlign::Right),
                    core_model::TextAlign::Justify => fmt.set_align(rust_xlsxwriter::FormatAlign::Justify),
                };
            }
            if let Some(nf) = &cell.style.number_format {
                let num_fmt = match nf.as_str() {
                    "percent" => "0.00%",
                    "currency_try" => "#,##0.00 \"TRY\"",
                    "currency_usd" => "$#,##0.00",
                    "currency_eur" => "€#,##0.00",
                    "accounting" => "_($* #,##0.00_)",
                    "scientific" => "0.00E+00",
                    "number" => "#,##0.00",
                    "date" => "yyyy-mm-dd",
                    other => other,
                };
                if nf != "general" {
                    fmt = fmt.set_num_format(num_fmt);
                }
            }
            if let Some(border) = &cell.style.border {
                match border.as_str() {
                    "all" | "outside" => fmt = fmt.set_border(rust_xlsxwriter::FormatBorder::Thin),
                    "thick" => fmt = fmt.set_border(rust_xlsxwriter::FormatBorder::Medium),
                    "bottom" => fmt = fmt.set_border_bottom(rust_xlsxwriter::FormatBorder::Thin),
                    "top_bottom" => {
                        fmt = fmt
                            .set_border_top(rust_xlsxwriter::FormatBorder::Thin)
                            .set_border_bottom(rust_xlsxwriter::FormatBorder::Double);
                    }
                    _ => {}
                }
            }
            if let Some(formula) = &cell.formula {
                let f = if formula.starts_with('=') { formula.clone() } else { format!("={formula}") };
                ws.write_formula_with_format(cell.row, cell.col as u16, f.as_str(), &fmt)
                    .map_err(|e| e.to_string())?;
            } else {
                match &cell.value {
                    CellValue::Number { value } => {
                        ws.write_number_with_format(cell.row, cell.col as u16, *value, &fmt)
                            .map_err(|e| e.to_string())?;
                    }
                    CellValue::Bool { value } => {
                        ws.write_boolean_with_format(cell.row, cell.col as u16, *value, &fmt)
                            .map_err(|e| e.to_string())?;
                    }
                    CellValue::Empty => {}
                    _ => {
                        ws.write_string_with_format(cell.row, cell.col as u16, &cell.display, &fmt)
                            .map_err(|e| e.to_string())?;
                    }
                }
            }
            if let Some(comment) = &cell.comment {
                let _ = ws.insert_note(cell.row, cell.col as u16, &rust_xlsxwriter::Note::new(comment));
            }
        }
        for mr in &sheet.merged_ranges {
            let _ = ws.merge_range(
                mr.start_row,
                mr.start_col as u16,
                mr.end_row,
                mr.end_col as u16,
                "",
                &Format::new(),
            );
        }
    }
    wb.save_to_buffer().map_err(|e| format!("Failed to serialize XLSX: {e}"))
}

/// Writes an `.ods` OpenDocument Spreadsheet (ODF 1.2 / 1.3).
pub fn create_ods(body: &SpreadsheetBody, version: VersionProfile) -> Result<Vec<u8>, String> {
    let odf_ver = if version == VersionProfile::Odf1_2 { "1.2" } else { "1.3" };
    let mut tables_xml = String::new();
    for sheet in &body.sheets {
        tables_xml.push_str(&format!("<table:table table:name=\"{}\">", html_escape(&sheet.name)));
        let max_r = sheet.cells.iter().map(|c| c.row).max().unwrap_or(0);
        let max_c = sheet.cells.iter().map(|c| c.col).max().unwrap_or(0);
        let mut by_rc: BTreeMap<(u32, u32), &CellData> = BTreeMap::new();
        for c in &sheet.cells {
            by_rc.insert((c.row, c.col), c);
        }
        for r in 0..=max_r {
            tables_xml.push_str("<table:table-row>");
            for c in 0..=max_c {
                if let Some(cell) = by_rc.get(&(r, c)) {
                    match &cell.value {
                        CellValue::Number { value } => {
                            tables_xml.push_str(&format!(
                                "<table:table-cell office:value-type=\"float\" office:value=\"{value}\"><text:p>{}</text:p></table:table-cell>",
                                html_escape(&cell.display)
                            ));
                        }
                        _ => {
                            tables_xml.push_str(&format!(
                                "<table:table-cell office:value-type=\"string\"><text:p>{}</text:p></table:table-cell>",
                                html_escape(&cell.display)
                            ));
                        }
                    }
                } else {
                    tables_xml.push_str("<table:table-cell/>");
                }
            }
            tables_xml.push_str("</table:table-row>");
        }
        tables_xml.push_str("</table:table>");
    }

    let content_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="{odf_ver}">
  <office:body><office:spreadsheet>{tables_xml}</office:spreadsheet></office:body>
</office:document-content>"#
    );
    let manifest_xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">
  <manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
</manifest:manifest>"#;

    build_odf_zip(
        "application/vnd.oasis.opendocument.spreadsheet",
        &[
            ("content.xml", content_xml.as_bytes()),
            ("META-INF/manifest.xml", manifest_xml.as_bytes()),
        ],
    )
}

/// Writes RFC 4180 CSV or TSV bytes from active sheet.
pub fn write_delimited(body: &SpreadsheetBody, delimiter: u8) -> Result<Vec<u8>, String> {
    let sheet = body
        .sheets
        .get(body.active_sheet_index)
        .or_else(|| body.sheets.first())
        .ok_or_else(|| "No sheet to export".to_string())?;
    let max_r = sheet.cells.iter().map(|c| c.row).max().unwrap_or(0);
    let max_c = sheet.cells.iter().map(|c| c.col).max().unwrap_or(0);
    let mut map: HashMap<(u32, u32), &str> = HashMap::new();
    for c in &sheet.cells {
        map.insert((c.row, c.col), c.display.as_str());
    }

    let mut wtr = csv::WriterBuilder::new().delimiter(delimiter).from_writer(Vec::new());
    for r in 0..=max_r {
        let row: Vec<&str> = (0..=max_c).map(|c| *map.get(&(r, c)).unwrap_or(&"")).collect();
        wtr.write_record(&row).map_err(|e| e.to_string())?;
    }
    wtr.into_inner().map_err(|e| e.to_string())
}

fn calamine_to_value(d: &Data) -> CellValue {
    match d {
        Data::Empty => CellValue::Empty,
        Data::String(s) => CellValue::Text { value: s.clone() },
        Data::Float(f) => CellValue::Number { value: *f },
        Data::Int(i) => CellValue::Number { value: *i as f64 },
        Data::Bool(b) => CellValue::Bool { value: *b },
        Data::DateTime(dt) => CellValue::Text { value: format!("{dt}") },
        Data::DateTimeIso(s) | Data::DurationIso(s) => CellValue::Text { value: s.clone() },
        Data::Error(e) => CellValue::Error { value: format!("{e:?}") },
    }
}

fn parse_frozen_panes(xml: &str) -> Option<(u32, u32)> {
    let doc = XmlDoc::parse(xml).ok()?;
    let pane = doc.descendants().find(|n| n.is_element() && n.tag_name().name() == "pane")?;
    let state = pane.attribute("state")?;
    if state != "frozen" && state != "frozenSplit" {
        return None;
    }
    let cols = pane.attribute("xSplit").and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0) as u32;
    let rows = pane.attribute("ySplit").and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0) as u32;
    Some((rows, cols))
}

fn sniff_csv_delimiter(sample: &str) -> u8 {
    let first_line = sample.lines().next().unwrap_or("");
    let commas = first_line.matches(',').count();
    let semis = first_line.matches(';').count();
    let tabs = first_line.matches('\t').count();
    if tabs > commas && tabs > semis {
        b'\t'
    } else if semis > commas {
        b';'
    } else {
        b','
    }
}

#[allow(dead_code)]
fn _unused_helper() {
    let _ = parse_cell_ref("A1");
    let _ = MergedRange { start_row: 0, start_col: 0, end_row: 0, end_col: 0 };
}
