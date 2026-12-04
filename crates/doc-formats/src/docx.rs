use std::collections::HashMap;
use std::io::{Cursor, Read, Write};

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use core_model::{
    CanonicalDocument, DocumentBody, DocumentKind, DocumentMetadata, FormatId, LineSpacing,
    ListInfo, ListKind, MarginsMm, PageOrientation, PageSetup, ParagraphBlock, PreservationMode,
    ProtectionState, SecurityReport, TableBlock, TableCellBlock, TableRowBlock, TextAlign,
    TextDirection, TextRun, TextRunStyle, VersionProfile, WordBlock, WordBody,
};
use quick_xml::events::Event;
use quick_xml::{Reader, Writer};
use roxmltree::Document as XmlDoc;
use uuid::Uuid;
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

use crate::text_markup::{detect_dir, html_escape};

/// Reads `.docx`, `.docm`, `.dotx` with full style, spacing, alignment, RTL/LTR, table, header/footer, and version detection.
pub fn read_docx(
    bytes: &[u8],
    format: FormatId,
    title: String,
    source_path: Option<String>,
    security: SecurityReport,
    protection: ProtectionState,
) -> Result<CanonicalDocument, String> {
    let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|e| format!("Invalid OOXML package: {e}"))?;

    let doc_xml = read_zip_string(&mut archive, "word/document.xml")
        .ok_or_else(|| "Missing word/document.xml in DOCX archive".to_string())?;
    let settings_xml = read_zip_string(&mut archive, "word/settings.xml").unwrap_or_default();
    let core_xml = read_zip_string(&mut archive, "docProps/core.xml").unwrap_or_default();
    let rels_xml = read_zip_string(&mut archive, "word/_rels/document.xml.rels").unwrap_or_default();

    let detected_version = detect_docx_version(&doc_xml, &settings_xml);
    let metadata = parse_core_metadata(&core_xml);
    let rels_map = parse_rels(&rels_xml);

    // Preload embedded images (media/) as data URIs for inline display.
    let mut media_cache: HashMap<String, String> = HashMap::new();
    for (rid, target) in &rels_map {
        let zip_path = if target.starts_with("word/") {
            target.clone()
        } else {
            format!("word/{}", target.trim_start_matches('/'))
        };
        if let Some(img_bytes) = read_zip_bytes(&mut archive, &zip_path) {
            let mime = guess_image_mime(&zip_path);
            media_cache.insert(rid.clone(), format!("data:{mime};base64,{}", B64.encode(&img_bytes)));
        }
    }

    let mut headers = Vec::new();
    let mut footers = Vec::new();
    let entry_names: Vec<String> = (0..archive.len())
        .filter_map(|i| archive.by_index(i).ok().map(|f| f.name().to_string()))
        .collect();
    for name in entry_names {
        if name.starts_with("word/header") && name.ends_with(".xml") {
            if let Some(hxml) = read_zip_string(&mut archive, &name) {
                let txt = extract_plain_xml_text(&hxml);
                if !txt.trim().is_empty() {
                    headers.push(txt);
                }
            }
        } else if name.starts_with("word/footer") && name.ends_with(".xml") {
            if let Some(fxml) = read_zip_string(&mut archive, &name) {
                let txt = extract_plain_xml_text(&fxml);
                if !txt.trim().is_empty() {
                    footers.push(txt);
                }
            }
        }
    }

    let parsed = XmlDoc::parse(&doc_xml).map_err(|e| format!("Failed to parse word/document.xml: {e}"))?;
    let root = parsed.root_element();
    let body_node = root
        .children()
        .find(|n| n.is_element() && n.tag_name().name() == "body")
        .ok_or_else(|| "Missing w:body in document.xml".to_string())?;

    let mut blocks = Vec::new();
    let mut page_setup = PageSetup::default();
    let mut p_idx = 0usize;
    let mut tbl_idx = 0usize;

    for child in body_node.children().filter(|n| n.is_element()) {
        match child.tag_name().name() {
            "p" => {
                let origin = format!("p[{p_idx}]");
                p_idx += 1;
                let has_page_break = child.descendants().any(|d| {
                    d.is_element()
                        && d.tag_name().name() == "br"
                        && attr_any(&d, "type").as_deref() == Some("page")
                });
                let para = parse_paragraph(child, Some(origin), &rels_map, &media_cache);
                blocks.push(WordBlock::Paragraph(para));
                if has_page_break {
                    blocks.push(WordBlock::PageBreak);
                }
            }
            "tbl" => {
                let tbl_origin = format!("tbl[{tbl_idx}]");
                tbl_idx += 1;
                let mut rows = Vec::new();
                for (r_idx, tr) in child.children().filter(|n| n.is_element() && n.tag_name().name() == "tr").enumerate() {
                    let mut cells = Vec::new();
                    for (c_idx, tc) in tr.children().filter(|n| n.is_element() && n.tag_name().name() == "tc").enumerate() {
                        let mut cell_paras = Vec::new();
                        for (cp_idx, p) in tc.children().filter(|n| n.is_element() && n.tag_name().name() == "p").enumerate() {
                            let origin = format!("{tbl_origin}/tr[{r_idx}]/tc[{c_idx}]/p[{cp_idx}]");
                            cell_paras.push(parse_paragraph(p, Some(origin), &rels_map, &media_cache));
                        }
                        if cell_paras.is_empty() {
                            cell_paras.push(ParagraphBlock {
                                origin_path: Some(format!("{tbl_origin}/tr[{r_idx}]/tc[{c_idx}]/p[0]")),
                                dirty: false,
                                style_id: None,
                                heading_level: None,
                                alignment: None,
                                direction: TextDirection::Auto,
                                line_spacing: LineSpacing::default(),
                                space_before_pt: None,
                                space_after_pt: None,
                                indent_left_pt: None,
                                indent_right_pt: None,
                                indent_first_line_pt: None,
                                list_info: None,
                                runs: vec![TextRun::plain("")],
                            });
                        }
                        cells.push(TableCellBlock {
                            origin_path: Some(format!("{tbl_origin}/tr[{r_idx}]/tc[{c_idx}]")),
                            col_span: 1,
                            row_span: 1,
                            width_pt: None,
                            background: None,
                            paragraphs: cell_paras,
                        });
                    }
                    rows.push(TableRowBlock { cells });
                }
                blocks.push(WordBlock::Table(TableBlock {
                    origin_path: Some(tbl_origin),
                    dirty: false,
                    rows,
                }));
            }
            "sectPr" => {
                page_setup = parse_sect_pr(child);
            }
            _ => {}
        }
    }

    Ok(CanonicalDocument {
        id: Uuid::new_v4().to_string(),
        source_path,
        title,
        kind: DocumentKind::Word,
        format,
        detected_version,
        encoding: "UTF-8".to_string(),
        metadata,
        protection,
        security,
        preservation_mode: PreservationMode::SurgicalPatch,
        body: DocumentBody::Word(WordBody {
            page_setup,
            headers,
            footers,
            blocks,
        }),
    })
}

fn parse_paragraph(
    node: roxmltree::Node<'_, '_>,
    origin_path: Option<String>,
    rels_map: &HashMap<String, String>,
    media_cache: &HashMap<String, String>,
) -> ParagraphBlock {
    let mut style_id = None;
    let mut heading_level = None;
    let mut alignment = None;
    let mut direction = TextDirection::Auto;
    let mut line_spacing = LineSpacing::default();
    let mut space_before_pt = None;
    let mut space_after_pt = None;
    let mut indent_left_pt = None;
    let mut indent_right_pt = None;
    let mut indent_first_line_pt = None;
    let mut list_info = None;

    if let Some(ppr) = node.children().find(|n| n.is_element() && n.tag_name().name() == "pPr") {
        for prop in ppr.children().filter(|n| n.is_element()) {
            match prop.tag_name().name() {
                "pStyle" => {
                    if let Some(val) = attr_any(&prop, "val") {
                        heading_level = heading_from_style(&val);
                        style_id = Some(val);
                    }
                }
                "jc" => {
                    alignment = match attr_any(&prop, "val").as_deref() {
                        Some("center") => Some(TextAlign::Center),
                        Some("right") | Some("end") => Some(TextAlign::Right),
                        Some("both") | Some("distribute") => Some(TextAlign::Justify),
                        Some("left") | Some("start") => Some(TextAlign::Left),
                        _ => None,
                    };
                }
                "bidi" => {
                    let val = attr_any(&prop, "val");
                    if val.as_deref() != Some("0") && val.as_deref() != Some("false") {
                        direction = TextDirection::Rtl;
                    }
                }
                "spacing" => {
                    if let Some(before) = attr_any(&prop, "before").and_then(|v| v.parse::<f64>().ok()) {
                        space_before_pt = Some(before / 20.0);
                    }
                    if let Some(after) = attr_any(&prop, "after").and_then(|v| v.parse::<f64>().ok()) {
                        space_after_pt = Some(after / 20.0);
                    }
                    if let Some(line) = attr_any(&prop, "line").and_then(|v| v.parse::<f64>().ok()) {
                        let rule = attr_any(&prop, "lineRule");
                        if matches!(rule.as_deref(), Some("exact") | Some("atLeast")) {
                            line_spacing.exact_pt = Some(line / 20.0);
                        } else {
                            line_spacing.line_multiple = Some((line / 240.0 * 100.0).round() / 100.0);
                        }
                    }
                }
                "ind" => {
                    if let Some(v) = attr_any(&prop, "left").or_else(|| attr_any(&prop, "start")).and_then(|v| v.parse::<f64>().ok()) {
                        indent_left_pt = Some(v / 20.0);
                    }
                    if let Some(v) = attr_any(&prop, "right").or_else(|| attr_any(&prop, "end")).and_then(|v| v.parse::<f64>().ok()) {
                        indent_right_pt = Some(v / 20.0);
                    }
                    if let Some(v) = attr_any(&prop, "firstLine").and_then(|v| v.parse::<f64>().ok()) {
                        indent_first_line_pt = Some(v / 20.0);
                    }
                }
                "numPr" => {
                    let ilvl = prop
                        .children()
                        .find(|n| n.is_element() && n.tag_name().name() == "ilvl")
                        .and_then(|n| attr_any(&n, "val"))
                        .and_then(|v| v.parse::<u8>().ok())
                        .unwrap_or(0);
                    let num_id = prop
                        .children()
                        .find(|n| n.is_element() && n.tag_name().name() == "numId")
                        .and_then(|n| attr_any(&n, "val"));
                    list_info = Some(ListInfo {
                        kind: ListKind::Bullet,
                        level: ilvl,
                        num_id,
                    });
                }
                _ => {}
            }
        }
    }

    let mut runs = Vec::new();
    for child in node.children().filter(|n| n.is_element()) {
        match child.tag_name().name() {
            "r" => {
                if let Some(run) = parse_run(child, None, media_cache) {
                    runs.push(run);
                }
            }
            "hyperlink" => {
                let link_url = attr_any(&child, "id").and_then(|rid| rels_map.get(&rid).cloned());
                for r in child.children().filter(|n| n.is_element() && n.tag_name().name() == "r") {
                    if let Some(run) = parse_run(r, link_url.clone(), media_cache) {
                        runs.push(run);
                    }
                }
            }
            _ => {}
        }
    }

    if direction == TextDirection::Auto {
        let joined: String = runs.iter().map(|r| r.text.as_str()).collect();
        direction = detect_dir(&joined);
    }

    ParagraphBlock {
        origin_path,
        dirty: false,
        style_id,
        heading_level,
        alignment,
        direction,
        line_spacing,
        space_before_pt,
        space_after_pt,
        indent_left_pt,
        indent_right_pt,
        indent_first_line_pt,
        list_info,
        runs,
    }
}

fn parse_run(
    node: roxmltree::Node<'_, '_>,
    link_url: Option<String>,
    media_cache: &HashMap<String, String>,
) -> Option<TextRun> {
    let mut style = TextRunStyle {
        link_url,
        ..Default::default()
    };

    if let Some(rpr) = node.children().find(|n| n.is_element() && n.tag_name().name() == "rPr") {
        for prop in rpr.children().filter(|n| n.is_element()) {
            match prop.tag_name().name() {
                "b" => style.bold = attr_any(&prop, "val").as_deref() != Some("0") && attr_any(&prop, "val").as_deref() != Some("false"),
                "i" => style.italic = attr_any(&prop, "val").as_deref() != Some("0") && attr_any(&prop, "val").as_deref() != Some("false"),
                "u" => style.underline = attr_any(&prop, "val").as_deref() != Some("none"),
                "strike" | "dstrike" => style.strike = attr_any(&prop, "val").as_deref() != Some("0"),
                "rtl" => style.rtl = attr_any(&prop, "val").as_deref() != Some("0"),
                "sz" => {
                    if let Some(hp) = attr_any(&prop, "val").and_then(|v| v.parse::<f64>().ok()) {
                        style.font_size_pt = Some(hp / 2.0);
                    }
                }
                "rFonts" => {
                    style.font_family = attr_any(&prop, "ascii")
                        .or_else(|| attr_any(&prop, "hAnsi"))
                        .or_else(|| attr_any(&prop, "cs"));
                }
                "color" => {
                    if let Some(c) = attr_any(&prop, "val") {
                        if c != "auto" {
                            style.color = Some(format!("#{c}"));
                        }
                    }
                }
                "highlight" => style.highlight = attr_any(&prop, "val"),
                "shd" => {
                    if style.highlight.is_none() {
                        if let Some(fill) = attr_any(&prop, "fill") {
                            if fill != "auto" && !fill.is_empty() {
                                style.highlight = Some(format!("#{fill}"));
                            }
                        }
                    }
                }
                "vertAlign" => match attr_any(&prop, "val").as_deref() {
                    Some("superscript") => style.superscript = true,
                    Some("subscript") => style.subscript = true,
                    _ => {}
                },
                "lang" => style.language = attr_any(&prop, "val"),
                _ => {}
            }
        }
    }

    // Check for inline drawing image blip reference.
    for desc in node.descendants().filter(|n| n.is_element()) {
        if desc.tag_name().name() == "blip" {
            if let Some(rid) = attr_any(&desc, "embed") {
                if let Some(data_uri) = media_cache.get(&rid) {
                    return Some(TextRun {
                        text: String::new(),
                        style,
                        image_data_uri: Some(data_uri.clone()),
                        image_width_pt: Some(240.0),
                        image_height_pt: None,
                    });
                }
            }
        }
    }

    let mut text = String::new();
    for ch in node.children().filter(|n| n.is_element()) {
        match ch.tag_name().name() {
            "t" => {
                if let Some(t) = ch.text() {
                    text.push_str(t);
                }
            }
            "tab" => text.push('\t'),
            "br" if attr_any(&ch, "type").as_deref() != Some("page") => text.push('\n'),
            _ => {}
        }
    }

    if text.is_empty() {
        None
    } else {
        Some(TextRun {
            text,
            style,
            image_data_uri: None,
            image_width_pt: None,
            image_height_pt: None,
        })
    }
}

fn parse_sect_pr(node: roxmltree::Node<'_, '_>) -> PageSetup {
    let mut setup = PageSetup::default();
    for child in node.children().filter(|n| n.is_element()) {
        match child.tag_name().name() {
            "pgSz" => {
                if let Some(w) = attr_any(&child, "w").and_then(|v| v.parse::<f64>().ok()) {
                    setup.width_mm = (w / 56.6929 * 10.0).round() / 10.0;
                }
                if let Some(h) = attr_any(&child, "h").and_then(|v| v.parse::<f64>().ok()) {
                    setup.height_mm = (h / 56.6929 * 10.0).round() / 10.0;
                }
                if attr_any(&child, "orient").as_deref() == Some("landscape") {
                    setup.orientation = PageOrientation::Landscape;
                }
            }
            "pgMar" => {
                setup.margins_mm = MarginsMm {
                    top: attr_any(&child, "top").and_then(|v| v.parse::<f64>().ok()).map(|t| t / 56.6929).unwrap_or(25.4),
                    bottom: attr_any(&child, "bottom").and_then(|v| v.parse::<f64>().ok()).map(|t| t / 56.6929).unwrap_or(25.4),
                    left: attr_any(&child, "left").and_then(|v| v.parse::<f64>().ok()).map(|t| t / 56.6929).unwrap_or(25.4),
                    right: attr_any(&child, "right").and_then(|v| v.parse::<f64>().ok()).map(|t| t / 56.6929).unwrap_or(25.4),
                };
            }
            "cols" => {
                if let Some(c) = attr_any(&child, "num").and_then(|v| v.parse::<u16>().ok()) {
                    setup.columns = c.max(1);
                }
            }
            _ => {}
        }
    }
    setup
}

/// Surgically patches an existing `.docx` ZIP archive:
/// - Copies all untouched parts (`styles.xml`, `numbering.xml`, `theme/`, `media/`, `charts/`, `headers/footers`, `[Content_Types].xml`, `_rels/`) verbatim.
/// - In `word/document.xml`, keeps untouched paragraphs (`dirty == false`) and tables byte-for-byte with their original XML (`w:pPr`, `w:rPr`, `mc:AlternateContent`, etc.), replacing ONLY dirty paragraphs and appending newly inserted blocks before `w:sectPr`.
pub fn patch_docx(original_bytes: &[u8], word: &WordBody) -> Result<Vec<u8>, String> {
    let mut archive = ZipArchive::new(Cursor::new(original_bytes)).map_err(|e| format!("Invalid source DOCX: {e}"))?;
    let orig_doc_xml = read_zip_string(&mut archive, "word/document.xml")
        .ok_or_else(|| "Missing word/document.xml".to_string())?;

    let mut dirty_map: HashMap<String, &ParagraphBlock> = HashMap::new();
    let mut new_blocks: Vec<&WordBlock> = Vec::new();
    for block in &word.blocks {
        match block {
            WordBlock::Paragraph(p) => {
                if let Some(origin) = &p.origin_path {
                    if p.dirty {
                        dirty_map.insert(origin.clone(), p);
                    }
                } else {
                    new_blocks.push(block);
                }
            }
            WordBlock::Table(t) => {
                if t.origin_path.is_none() {
                    new_blocks.push(block);
                } else {
                    for row in &t.rows {
                        for cell in &row.cells {
                            for p in &cell.paragraphs {
                                if let Some(origin) = &p.origin_path {
                                    if p.dirty {
                                        dirty_map.insert(origin.clone(), p);
                                    }
                                }
                            }
                        }
                    }
                }
            }
            _ => {}
        }
    }

    let patched_doc_xml = patch_document_xml(&orig_doc_xml, &dirty_map, &new_blocks)?;

    let mut out = Cursor::new(Vec::new());
    let mut writer = ZipWriter::new(&mut out);
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().to_string();
        let mut data = Vec::new();
        entry.read_to_end(&mut data).map_err(|e| e.to_string())?;
        if name == "word/document.xml" {
            data = patched_doc_xml.as_bytes().to_vec();
        }
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        writer.start_file(&name, opts).map_err(|e| e.to_string())?;
        writer.write_all(&data).map_err(|e| e.to_string())?;
    }
    writer.finish().map_err(|e| e.to_string())?;
    Ok(out.into_inner())
}

fn patch_document_xml(
    orig_xml: &str,
    dirty_map: &HashMap<String, &ParagraphBlock>,
    new_blocks: &[&WordBlock],
) -> Result<String, String> {
    let mut reader = Reader::from_str(orig_xml);
    reader.config_mut().trim_text(false);
    let mut writer = Writer::new(Vec::new());
    let mut buf = Vec::new();

    let mut in_body = false;
    let mut body_depth: usize = 0;
    let mut p_idx: usize = 0;
    let mut tbl_idx: isize = -1;
    let mut tr_idx: isize = -1;
    let mut tc_idx: isize = -1;
    let mut cell_p_idx: usize = 0;
    let mut in_tbl = false;

    let mut skipping_p_depth: Option<usize> = None;
    let mut current_p_buf: Vec<Event<'static>> = Vec::new();
    let mut current_p_origin: Option<String> = None;
    let mut inserted_new = false;

    loop {
        let ev = reader.read_event_into(&mut buf).map_err(|e| format!("XML patch error: {e}"))?;
        match ev {
            Event::Eof => break,
            Event::Start(ref e) => {
                let name = String::from_utf8_lossy(e.local_name().as_ref()).to_string();
                if name == "body" && !in_body {
                    in_body = true;
                    body_depth = 0;
                    writer.write_event(ev.into_owned()).map_err(|e| e.to_string())?;
                    buf.clear();
                    continue;
                }

                if in_body {
                    body_depth += 1;
                    if let Some(target_depth) = skipping_p_depth {
                        if body_depth >= target_depth {
                            current_p_buf.push(ev.into_owned());
                            buf.clear();
                            continue;
                        }
                    }

                    if body_depth == 1 && name == "sectPr" && !inserted_new {
                        inserted_new = true;
                        for blk in new_blocks {
                            let xml_chunk = serialize_word_block_xml(blk);
                            writer.get_mut().extend_from_slice(xml_chunk.as_bytes());
                        }
                    }

                    if body_depth == 1 && name == "tbl" {
                        in_tbl = true;
                        tbl_idx += 1;
                        tr_idx = -1;
                    } else if in_tbl && body_depth == 2 && name == "tr" {
                        tr_idx += 1;
                        tc_idx = -1;
                    } else if in_tbl && body_depth == 3 && name == "tc" {
                        tc_idx += 1;
                        cell_p_idx = 0;
                    } else if name == "p" && ((body_depth == 1 && !in_tbl) || (in_tbl && body_depth == 4)) {
                        let origin = if in_tbl {
                            let o = format!("tbl[{tbl_idx}]/tr[{tr_idx}]/tc[{tc_idx}]/p[{cell_p_idx}]");
                            cell_p_idx += 1;
                            o
                        } else {
                            let o = format!("p[{p_idx}]");
                            p_idx += 1;
                            o
                        };
                        if dirty_map.contains_key(&origin) {
                            skipping_p_depth = Some(body_depth);
                            current_p_origin = Some(origin);
                            current_p_buf.clear();
                            current_p_buf.push(ev.into_owned());
                            buf.clear();
                            continue;
                        }
                    }
                }
                writer.write_event(ev.into_owned()).map_err(|e| e.to_string())?;
            }
            Event::End(ref e) => {
                let name = String::from_utf8_lossy(e.local_name().as_ref()).to_string();
                if in_body {
                    if let Some(target_depth) = skipping_p_depth {
                        current_p_buf.push(ev.into_owned());
                        if body_depth == target_depth && name == "p" {
                            if let Some(origin) = current_p_origin.take() {
                                if let Some(para) = dirty_map.get(&origin) {
                                    let patched = rewrite_captured_paragraph(&current_p_buf, para);
                                    writer.get_mut().extend_from_slice(patched.as_bytes());
                                }
                            }
                            skipping_p_depth = None;
                            current_p_buf.clear();
                        }
                        body_depth = body_depth.saturating_sub(1);
                        buf.clear();
                        continue;
                    }

                    if body_depth == 1 && name == "tbl" {
                        in_tbl = false;
                    }
                    if body_depth == 0 && name == "body" {
                        if !inserted_new {
                            inserted_new = true;
                            for blk in new_blocks {
                                let xml_chunk = serialize_word_block_xml(blk);
                                writer.get_mut().extend_from_slice(xml_chunk.as_bytes());
                            }
                        }
                        in_body = false;
                    } else {
                        body_depth = body_depth.saturating_sub(1);
                    }
                }
                writer.write_event(ev.into_owned()).map_err(|e| e.to_string())?;
            }
            other => {
                if skipping_p_depth.is_some() {
                    current_p_buf.push(other.into_owned());
                } else {
                    writer.write_event(other.into_owned()).map_err(|e| e.to_string())?;
                }
            }
        }
        buf.clear();
    }

    String::from_utf8(writer.into_inner()).map_err(|e| e.to_string())
}

/// Preserves original `<w:pPr>` inside the captured `<w:p>` while updating runs cleanly.
fn rewrite_captured_paragraph(events: &[Event<'static>], para: &ParagraphBlock) -> String {
    // Extract original opening <w:p ...> and original <w:pPr>...</w:pPr> if present.
    let mut open_tag = "<w:p>".to_string();
    let mut ppr_xml = String::new();
    let mut capturing_ppr = false;
    let mut ppr_writer = Writer::new(Vec::new());

    for (idx, ev) in events.iter().enumerate() {
        if idx == 0 {
            if let Event::Start(s) = ev {
                let mut w = Writer::new(Vec::new());
                let _ = w.write_event(Event::Start(s.clone()));
                open_tag = String::from_utf8_lossy(&w.into_inner()).to_string();
            }
            continue;
        }
        match ev {
            Event::Start(s) if s.local_name().as_ref() == b"pPr" => {
                capturing_ppr = true;
                let _ = ppr_writer.write_event(ev.clone());
            }
            Event::End(e) if e.local_name().as_ref() == b"pPr" && capturing_ppr => {
                let _ = ppr_writer.write_event(ev.clone());
                ppr_xml = String::from_utf8_lossy(&ppr_writer.into_inner()).to_string();
                break;
            }
            _ if capturing_ppr => {
                let _ = ppr_writer.write_event(ev.clone());
            }
            _ => {}
        }
    }

    if ppr_xml.is_empty() {
        ppr_xml = serialize_ppr(para);
    }

    let mut out = String::new();
    out.push_str(&open_tag);
    out.push_str(&ppr_xml);
    for run in &para.runs {
        out.push_str(&serialize_run_xml(run));
    }
    out.push_str("</w:p>");
    out
}

/// Creates a brand-new `.docx` archive targeting the requested Word VersionProfile (2007 / 2010 / 2013-2019 / 2021-365 / OOXML Strict).
pub fn create_docx(title: &str, word: &WordBody, version: VersionProfile, language: Option<&str>) -> Result<Vec<u8>, String> {
    let mut out = Cursor::new(Vec::new());
    let mut writer = ZipWriter::new(&mut out);
    let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    let is_strict = version == VersionProfile::OoxmlStrict;
    let w_ns = if is_strict {
        "http://purl.oclc.org/ooxml/wordprocessingml/main"
    } else {
        "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    };
    let rel_ns = if is_strict {
        "http://purl.oclc.org/ooxml/officeDocument/2006/relationships"
    } else {
        "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    };

    let content_types = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Default Extension="jpeg" ContentType="image/jpeg"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>"#;

    let root_rels = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="{rel_ns}/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>"#
    );

    let mut next_rid = 3usize;
    let mut extra_rels = String::new();
    let mut media_files: Vec<(String, Vec<u8>)> = Vec::new();
    let mut img_counter = 1usize;

    let mut serialize_run_with_assets = |run: &TextRun| -> String {
        if let Some(uri) = &run.image_data_uri {
            if let Some((mime_part, b64_data)) = uri.split_once(";base64,") {
                if let Ok(raw_img) = B64.decode(b64_data.trim()) {
                    let ext = if mime_part.contains("jpeg") || mime_part.contains("jpg") { "jpg" } else { "png" };
                    let rid = format!("rId{next_rid}");
                    next_rid += 1;
                    let target = format!("media/image{img_counter}.{ext}");
                    let zip_path = format!("word/{target}");
                    let docpr_id = img_counter;
                    img_counter += 1;
                    extra_rels.push_str(&format!(
                        "<Relationship Id=\"{rid}\" Type=\"{rel_ns}/image\" Target=\"{target}\"/>"
                    ));
                    media_files.push((zip_path, raw_img));
                    let cx = (run.image_width_pt.unwrap_or(240.0) * 12_700.0).round() as i64;
                    let cy = (run.image_height_pt.unwrap_or(160.0) * 12_700.0).round() as i64;
                    return format!(
                        "<w:r><w:drawing><wp:inline xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\"><wp:extent cx=\"{cx}\" cy=\"{cy}\"/><wp:docPr id=\"{docpr_id}\" name=\"Image{docpr_id}\"/><a:graphic xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\"><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:pic xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:nvPicPr><pic:cNvPr id=\"{docpr_id}\" name=\"Image{docpr_id}\"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed=\"{rid}\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{cx}\" cy=\"{cy}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>"
                    );
                }
            }
        }
        if let Some(url) = &run.style.link_url {
            let trimmed = url.trim();
            let lower = trimmed.to_ascii_lowercase();
            if lower.starts_with("https://") || lower.starts_with("http://") || lower.starts_with("mailto:") || lower.starts_with('#') {
                let rid = format!("rId{next_rid}");
                next_rid += 1;
                extra_rels.push_str(&format!(
                    "<Relationship Id=\"{rid}\" Type=\"{rel_ns}/hyperlink\" Target=\"{}\" TargetMode=\"External\"/>",
                    html_escape(trimmed)
                ));
                return format!("<w:hyperlink r:id=\"{rid}\">{}</w:hyperlink>", serialize_run_xml(run));
            }
        }
        serialize_run_xml(run)
    };

    let mut body_xml = String::new();
    for block in &word.blocks {
        match block {
            WordBlock::Paragraph(p) => {
                body_xml.push_str("<w:p>");
                body_xml.push_str(&serialize_ppr(p));
                for run in &p.runs {
                    body_xml.push_str(&serialize_run_with_assets(run));
                }
                body_xml.push_str("</w:p>");
            }
            WordBlock::Table(t) => {
                body_xml.push_str("<w:tbl><w:tblPr><w:tblBorders><w:top w:val=\"single\" w:sz=\"4\"/><w:left w:val=\"single\" w:sz=\"4\"/><w:bottom w:val=\"single\" w:sz=\"4\"/><w:right w:val=\"single\" w:sz=\"4\"/><w:insideH w:val=\"single\" w:sz=\"4\"/><w:insideV w:val=\"single\" w:sz=\"4\"/></w:tblBorders></w:tblPr>");
                for row in &t.rows {
                    body_xml.push_str("<w:tr>");
                    for cell in &row.cells {
                        body_xml.push_str("<w:tc>");
                        for p in &cell.paragraphs {
                            body_xml.push_str("<w:p>");
                            body_xml.push_str(&serialize_ppr(p));
                            for r in &p.runs {
                                body_xml.push_str(&serialize_run_with_assets(r));
                            }
                            body_xml.push_str("</w:p>");
                        }
                        if cell.paragraphs.is_empty() {
                            body_xml.push_str("<w:p/>");
                        }
                        body_xml.push_str("</w:tc>");
                    }
                    body_xml.push_str("</w:tr>");
                }
                body_xml.push_str("</w:tbl>");
            }
            other => body_xml.push_str(&serialize_word_block_xml(other)),
        }
    }

    let doc_rels = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="{rel_ns}/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="{rel_ns}/settings" Target="settings.xml"/>
  {extra_rels}
</Relationships>"#
    );

    let compat_mode = version.word_compat_mode();
    let settings_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="{w_ns}">
  <w:defaultTabStop w:val="720"/>
  <w:compat>
    <w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="{compat_mode}"/>
  </w:compat>
</w:settings>"#
    );

    let lang = language.unwrap_or("en-US");
    let styles_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="{w_ns}">
  <w:docDefaults>
    <w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="{lang}"/></w:rPr></w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style>
</w:styles>"#
    );

    let core_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:title>{}</dc:title>
  <dc:language>{lang}</dc:language>
</cp:coreProperties>"#,
        html_escape(title)
    );

    let w_twips = (word.page_setup.width_mm * 56.6929).round() as i64;
    let h_twips = (word.page_setup.height_mm * 56.6929).round() as i64;
    let m_top = (word.page_setup.margins_mm.top * 56.6929).round() as i64;
    let m_bot = (word.page_setup.margins_mm.bottom * 56.6929).round() as i64;
    let m_left = (word.page_setup.margins_mm.left * 56.6929).round() as i64;
    let m_right = (word.page_setup.margins_mm.right * 56.6929).round() as i64;
    let orient_attr = if word.page_setup.orientation == PageOrientation::Landscape {
        " w:orient=\"landscape\""
    } else {
        ""
    };
    let cols_xml = if word.page_setup.columns > 1 {
        format!("<w:cols w:num=\"{}\"/>", word.page_setup.columns.min(4))
    } else {
        String::new()
    };
    body_xml.push_str(&format!(
        "<w:sectPr><w:pgSz w:w=\"{w_twips}\" w:h=\"{h_twips}\"{orient_attr}/><w:pgMar w:top=\"{m_top}\" w:right=\"{m_right}\" w:bottom=\"{m_bot}\" w:left=\"{m_left}\"/>{cols_xml}</w:sectPr>"
    ));

    let extra_ns = if version == VersionProfile::Word2021_365 {
        " xmlns:w14=\"http://schemas.microsoft.com/office/word/2010/wordml\" xmlns:w15=\"http://schemas.microsoft.com/office/word/2012/wordml\" xmlns:w16cid=\"http://schemas.microsoft.com/office/word/2016/wordml/cid\""
    } else {
        ""
    };

    let document_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="{w_ns}" xmlns:r="{rel_ns}"{extra_ns}>
  <w:body>
    {body_xml}
  </w:body>
</w:document>"#
    );

    for (path, content) in [
        ("[Content_Types].xml", content_types.as_bytes()),
        ("_rels/.rels", root_rels.as_bytes()),
        ("word/_rels/document.xml.rels", doc_rels.as_bytes()),
        ("word/settings.xml", settings_xml.as_bytes()),
        ("word/styles.xml", styles_xml.as_bytes()),
        ("docProps/core.xml", core_xml.as_bytes()),
        ("word/document.xml", document_xml.as_bytes()),
    ] {
        writer.start_file(path, opts).map_err(|e| e.to_string())?;
        writer.write_all(content).map_err(|e| e.to_string())?;
    }
    for (path, bytes) in media_files {
        writer.start_file(path, opts).map_err(|e| e.to_string())?;
        writer.write_all(&bytes).map_err(|e| e.to_string())?;
    }

    writer.finish().map_err(|e| e.to_string())?;
    Ok(out.into_inner())
}

fn serialize_word_block_xml(block: &WordBlock) -> String {
    match block {
        WordBlock::Paragraph(p) => {
            let mut s = String::from("<w:p>");
            s.push_str(&serialize_ppr(p));
            for run in &p.runs {
                s.push_str(&serialize_run_xml(run));
            }
            s.push_str("</w:p>");
            s
        }
        WordBlock::Table(t) => {
            let mut s = String::from("<w:tbl><w:tblPr><w:tblBorders><w:top w:val=\"single\" w:sz=\"4\"/><w:left w:val=\"single\" w:sz=\"4\"/><w:bottom w:val=\"single\" w:sz=\"4\"/><w:right w:val=\"single\" w:sz=\"4\"/><w:insideH w:val=\"single\" w:sz=\"4\"/><w:insideV w:val=\"single\" w:sz=\"4\"/></w:tblBorders></w:tblPr>");
            for row in &t.rows {
                s.push_str("<w:tr>");
                for cell in &row.cells {
                    s.push_str("<w:tc>");
                    for p in &cell.paragraphs {
                        s.push_str("<w:p>");
                        s.push_str(&serialize_ppr(p));
                        for r in &p.runs {
                            s.push_str(&serialize_run_xml(r));
                        }
                        s.push_str("</w:p>");
                    }
                    if cell.paragraphs.is_empty() {
                        s.push_str("<w:p/>");
                    }
                    s.push_str("</w:tc>");
                }
                s.push_str("</w:tr>");
            }
            s.push_str("</w:tbl>");
            s
        }
        WordBlock::PageBreak => "<w:p><w:r><w:br w:type=\"page\"/></w:r></w:p>".to_string(),
        WordBlock::HorizontalRule => "<w:p><w:pPr><w:pBdr><w:bottom w:val=\"single\" w:sz=\"6\"/></w:pBdr></w:pPr></w:p>".to_string(),
    }
}

fn serialize_ppr(p: &ParagraphBlock) -> String {
    let mut s = String::from("<w:pPr>");
    if let Some(h) = p.heading_level {
        s.push_str(&format!("<w:pStyle w:val=\"Heading{}\"/>", h.clamp(1, 6)));
    } else if let Some(sid) = &p.style_id {
        s.push_str(&format!("<w:pStyle w:val=\"{}\"/>", html_escape(sid)));
    }
    if p.direction == TextDirection::Rtl {
        s.push_str("<w:bidi/>");
    }
    if let Some(align) = p.alignment {
        let val = match align {
            TextAlign::Left => "left",
            TextAlign::Center => "center",
            TextAlign::Right => "right",
            TextAlign::Justify => "both",
        };
        s.push_str(&format!("<w:jc w:val=\"{val}\"/>"));
    }
    if p.space_before_pt.is_some() || p.space_after_pt.is_some() || p.line_spacing.line_multiple.is_some() {
        let mut attrs = String::new();
        if let Some(b) = p.space_before_pt {
            attrs.push_str(&format!(" w:before=\"{}\"", (b * 20.0).round() as i64));
        }
        if let Some(a) = p.space_after_pt {
            attrs.push_str(&format!(" w:after=\"{}\"", (a * 20.0).round() as i64));
        }
        if let Some(m) = p.line_spacing.line_multiple {
            attrs.push_str(&format!(" w:line=\"{}\" w:lineRule=\"auto\"", (m * 240.0).round() as i64));
        }
        s.push_str(&format!("<w:spacing{attrs}/>"));
    }
    if p.indent_left_pt.is_some() || p.indent_right_pt.is_some() || p.indent_first_line_pt.is_some() {
        let mut attrs = String::new();
        if let Some(l) = p.indent_left_pt {
            attrs.push_str(&format!(" w:left=\"{}\"", (l * 20.0).round() as i64));
        }
        if let Some(r) = p.indent_right_pt {
            attrs.push_str(&format!(" w:right=\"{}\"", (r * 20.0).round() as i64));
        }
        if let Some(fl) = p.indent_first_line_pt {
            attrs.push_str(&format!(" w:firstLine=\"{}\"", (fl * 20.0).round() as i64));
        }
        s.push_str(&format!("<w:ind{attrs}/>"));
    }
    s.push_str("</w:pPr>");
    s
}

fn serialize_run_xml(run: &TextRun) -> String {
    let mut s = String::from("<w:r>");
    let st = &run.style;
    if st.bold
        || st.italic
        || st.underline
        || st.strike
        || st.superscript
        || st.subscript
        || st.font_size_pt.is_some()
        || st.font_family.is_some()
        || st.color.is_some()
        || st.highlight.is_some()
        || st.rtl
        || st.link_url.is_some()
    {
        s.push_str("<w:rPr>");
        if let Some(f) = &st.font_family {
            let ef = html_escape(f);
            s.push_str(&format!("<w:rFonts w:ascii=\"{ef}\" w:hAnsi=\"{ef}\" w:cs=\"{ef}\"/>"));
        }
        if st.bold { s.push_str("<w:b/>"); }
        if st.italic { s.push_str("<w:i/>"); }
        if st.underline || st.link_url.is_some() { s.push_str("<w:u w:val=\"single\"/>"); }
        if st.strike { s.push_str("<w:strike/>"); }
        if st.superscript {
            s.push_str("<w:vertAlign w:val=\"superscript\"/>");
        } else if st.subscript {
            s.push_str("<w:vertAlign w:val=\"subscript\"/>");
        }
        if st.rtl { s.push_str("<w:rtl/>"); }
        if let Some(sz) = st.font_size_pt {
            s.push_str(&format!("<w:sz w:val=\"{}\"/>", (sz * 2.0).round() as i64));
        }
        if let Some(col) = &st.color {
            let c = col.trim_start_matches('#');
            s.push_str(&format!("<w:color w:val=\"{}\"/>", html_escape(c)));
        } else if st.link_url.is_some() {
            s.push_str("<w:color w:val=\"0071E3\"/>");
        }
        if let Some(hl) = &st.highlight {
            let h = hl.trim_start_matches('#');
            if h.len() == 6 && h.bytes().all(|b| b.is_ascii_hexdigit()) {
                s.push_str(&format!("<w:shd w:val=\"clear\" w:fill=\"{}\"/>", html_escape(h)));
            }
        }
        s.push_str("</w:rPr>");
    }
    s.push_str(&format!("<w:t xml:space=\"preserve\">{}</w:t></w:r>", html_escape(&run.text)));
    s
}

fn detect_docx_version(doc_xml: &str, settings_xml: &str) -> VersionProfile {
    if doc_xml.contains("purl.oclc.org/ooxml") {
        return VersionProfile::OoxmlStrict;
    }
    if settings_xml.contains("w:val=\"12\"") {
        return VersionProfile::Word2007;
    }
    if settings_xml.contains("w:val=\"14\"") {
        return VersionProfile::Word2010;
    }
    if doc_xml.contains("w16") {
        return VersionProfile::Word2021_365;
    }
    if settings_xml.contains("w:val=\"15\"") || doc_xml.contains("w14") || doc_xml.contains("w15") {
        return VersionProfile::Word2013_2019;
    }
    VersionProfile::Word2021_365
}

fn parse_core_metadata(core_xml: &str) -> DocumentMetadata {
    let mut meta = DocumentMetadata::default();
    let Ok(doc) = XmlDoc::parse(core_xml) else {
        return meta;
    };
    for node in doc.descendants().filter(|n| n.is_element()) {
        let text = node.text().map(|t| t.to_string());
        match node.tag_name().name() {
            "creator" => meta.author = text,
            "subject" => meta.subject = text,
            "keywords" => meta.keywords = text,
            "created" => meta.created_at = text,
            "modified" => meta.modified_at = text,
            "language" => meta.language = text,
            _ => {}
        }
    }
    meta
}

fn parse_rels(rels_xml: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Ok(doc) = XmlDoc::parse(rels_xml) else {
        return map;
    };
    for node in doc.descendants().filter(|n| n.is_element() && n.tag_name().name() == "Relationship") {
        if let (Some(id), Some(target)) = (node.attribute("Id"), node.attribute("Target")) {
            map.insert(id.to_string(), target.to_string());
        }
    }
    map
}

fn heading_from_style(style: &str) -> Option<u8> {
    let lower = style.to_ascii_lowercase();
    for level in 1u8..=6 {
        if lower == format!("heading{level}") || lower == format!("heading {level}") || lower == format!("baslik{level}") {
            return Some(level);
        }
    }
    None
}

fn attr_any(node: &roxmltree::Node<'_, '_>, local: &str) -> Option<String> {
    node.attributes()
        .find(|a| a.name() == local)
        .map(|a| a.value().to_string())
}

fn extract_plain_xml_text(xml: &str) -> String {
    let Ok(doc) = XmlDoc::parse(xml) else { return String::new() };
    let mut out = String::new();
    for node in doc.descendants().filter(|n| n.is_element() && n.tag_name().name() == "t") {
        if let Some(t) = node.text() {
            out.push_str(t);
        }
    }
    out
}

pub fn read_zip_string(archive: &mut ZipArchive<Cursor<&[u8]>>, name: &str) -> Option<String> {
    let mut entry = archive.by_name(name).ok()?;
    let mut s = String::new();
    entry.read_to_string(&mut s).ok()?;
    Some(s)
}

pub fn read_zip_bytes(archive: &mut ZipArchive<Cursor<&[u8]>>, name: &str) -> Option<Vec<u8>> {
    let mut entry = archive.by_name(name).ok()?;
    let mut b = Vec::new();
    entry.read_to_end(&mut b).ok()?;
    Some(b)
}

fn guess_image_mime(path: &str) -> &'static str {
    let lower = path.to_ascii_lowercase();
    if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg"
    } else if lower.ends_with(".gif") {
        "image/gif"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else {
        "application/octet-stream"
    }
}
