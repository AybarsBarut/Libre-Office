use std::collections::{BTreeMap, BTreeSet};
use std::io::Write;
use std::path::Path;

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use core_model::{
    CanonicalDocument, DocumentBody, DocumentKind, DocumentMetadata, FormatId, PdfAnnotation,
    PdfBody, PdfOutlineItem, PdfPageInfo, PreservationMode, ProtectionState, SecurityReport,
    SlideElementKind, VersionProfile, WordBlock,
};
use flate2::{write::ZlibEncoder, Compression};
use lopdf::{dictionary, Document as LopdfDoc, Object, Stream};
use ttf_parser::Face;
use uuid::Uuid;

/// Reads a PDF file via `lopdf`, extracting version, pages, text, annotations, outlines, and a base64 copy for hardened PDF.js rendering.
pub fn read_pdf(
    bytes: &[u8],
    title: String,
    source_path: Option<String>,
    security: SecurityReport,
    protection: ProtectionState,
) -> Result<CanonicalDocument, String> {
    let doc = LopdfDoc::load_mem(bytes).map_err(|e| format!("Failed to parse PDF: {e}"))?;
    let ver_str = doc.version.clone();
    let detected_version = match ver_str.as_str() {
        "1.4" => VersionProfile::Pdf1_4,
        "2.0" => VersionProfile::Pdf2_0,
        _ => VersionProfile::Pdf1_7,
    };

    let page_map = doc.get_pages();
    let mut pages = Vec::new();
    let mut annotations = Vec::new();

    for (page_num, page_id) in &page_map {
        let text_content = doc.extract_text(&[*page_num]).unwrap_or_default();
        let (width_pt, height_pt, rotation) = extract_page_metrics(&doc, *page_id);
        pages.push(PdfPageInfo {
            page_number: *page_num,
            width_pt,
            height_pt,
            rotation,
            text_content,
        });

        // Read existing annotations on page
        if let Ok(Object::Dictionary(pdict)) = doc.get_object(*page_id) {
            if let Ok(annots) = pdict.get(b"Annots").and_then(|o| match o {
                Object::Array(a) => Ok(a.clone()),
                Object::Reference(r) => doc.get_object(*r).and_then(|ro| ro.as_array().cloned()),
                _ => Err(lopdf::Error::Type),
            }) {
                for a_obj in annots {
                    let adict = match a_obj {
                        Object::Reference(r) => doc.get_object(r).and_then(|o| o.as_dict()).ok(),
                        Object::Dictionary(ref d) => Some(d),
                        _ => None,
                    };
                    if let Some(d) = adict {
                        let subtype = d.get(b"Subtype").and_then(|o| o.as_name()).map(|n| String::from_utf8_lossy(n).to_string()).unwrap_or_else(|_| "Text".to_string());
                        let contents = d.get(b"Contents").and_then(|o| o.as_str()).map(|s| String::from_utf8_lossy(s).to_string()).unwrap_or_default();
                        let alt_text = d.get(b"TU").and_then(|o| o.as_str()).ok().map(|s| String::from_utf8_lossy(s).to_string());
                        let link_url = d.get(b"A").ok().and_then(|ao| match ao {
                            Object::Dictionary(ad) => Some(ad),
                            Object::Reference(r) => doc.get_object(*r).and_then(|ro| ro.as_dict()).ok(),
                            _ => None,
                        }).and_then(|ad| ad.get(b"URI").ok()).and_then(|u| u.as_str().ok()).map(|s| String::from_utf8_lossy(s).to_string());
                        let rect = d.get(b"Rect").and_then(|o| o.as_array()).ok().map(|a| parse_rect(a)).unwrap_or((50.0, 50.0, 120.0, 24.0));
                        if !contents.is_empty() || link_url.is_some() || matches!(subtype.as_str(), "Highlight" | "Text" | "FreeText" | "Stamp" | "Link") {
                            let stamp_label = if subtype == "Stamp" && !contents.is_empty() { Some(contents.clone()) } else { None };
                            annotations.push(PdfAnnotation {
                                id: Uuid::new_v4().to_string(),
                                page_number: *page_num,
                                kind: subtype,
                                x_pt: rect.0,
                                y_pt: rect.1,
                                w_pt: rect.2,
                                h_pt: rect.3,
                                content: contents,
                                color: "#FDE047".to_string(),
                                author: None,
                                font_size_pt: None,
                                stroke_color: None,
                                link_url,
                                alt_text,
                                stamp_label,
                                points: Vec::new(),
                            });
                        }
                    }
                }
            }
        }
    }

    let outlines = extract_pdf_outlines(&doc);
    let can_extract_text = pages.iter().any(|p| !p.text_content.trim().is_empty());
    // Never pass active/embedded PDF dictionaries to the viewer even for Low/Medium findings.
    let render_bytes = if !security.findings.is_empty() {
        doc_security::sanitize_bytes(bytes, FormatId::Pdf)
            .map(|(clean, _)| clean)
            .unwrap_or_else(|_| bytes.to_vec())
    } else {
        bytes.to_vec()
    };

    Ok(CanonicalDocument {
        id: Uuid::new_v4().to_string(),
        source_path,
        title,
        kind: DocumentKind::Pdf,
        format: FormatId::Pdf,
        detected_version,
        encoding: "PDF".to_string(),
        metadata: DocumentMetadata::default(),
        protection,
        security,
        preservation_mode: PreservationMode::SurgicalPatch,
        body: DocumentBody::Pdf(PdfBody {
            pdf_version: ver_str,
            page_count: pages.len() as u32,
            pages,
            annotations,
            outlines,
            sanitized_pdf_base64: Some(B64.encode(&render_bytes)),
            can_extract_text,
            encrypted_restrictions: Vec::new(),
            deleted_pages: Vec::new(),
        }),
    })
}

/// Saves annotations (notes, highlights, free-text, shapes, stamps, redactions, safe links) and page rotations back into an existing PDF cleanly via `lopdf`.
pub fn save_pdf_with_annotations(original_bytes: &[u8], pdf_body: &PdfBody) -> Result<Vec<u8>, String> {
    let mut doc = LopdfDoc::load_mem(original_bytes).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let page_map = doc.get_pages();

    // Update page rotations when edited
    for pinfo in &pdf_body.pages {
        if let Some(&page_id) = page_map.get(&pinfo.page_number) {
            if let Ok(Object::Dictionary(page_dict)) = doc.get_object_mut(page_id) {
                page_dict.set("Rotate", Object::Integer(pinfo.rotation as i64));
            }
        }
    }

    for ann in &pdf_body.annotations {
        if let Some(&page_id) = page_map.get(&ann.page_number) {
            let subtype = match ann.kind.to_ascii_lowercase().as_str() {
                "highlight" => "Highlight",
                "underline" => "Underline",
                "strikeout" => "StrikeOut",
                "freetext" => "FreeText",
                "rect" | "square" => "Square",
                "ellipse" | "circle" => "Circle",
                "line" | "arrow" => "Line",
                "ink" => "Ink",
                "stamp" => "Stamp",
                "redact" => "Redact",
                "link" => "Link",
                _ => "Text",
            };
            let (r, g, b) = parse_hex_rgb_f32(&ann.color);
            let mut annot_dict = dictionary! {
                "Type" => "Annot",
                "Subtype" => subtype,
                "Rect" => vec![
                    Object::Real(ann.x_pt as f32),
                    Object::Real(ann.y_pt as f32),
                    Object::Real((ann.x_pt + ann.w_pt) as f32),
                    Object::Real((ann.y_pt + ann.h_pt) as f32),
                ],
                "Contents" => Object::string_literal(ann.content.as_str()),
                "C" => vec![Object::Real(r), Object::Real(g), Object::Real(b)],
            };
            if subtype == "FreeText" {
                let fsz = ann.font_size_pt.unwrap_or(12.0);
                annot_dict.set("DA", Object::string_literal(format!("/Helv {fsz} Tf 0 0 0 rg")));
            }
            if subtype == "Link" {
                if let Some(url) = &ann.link_url {
                    let lower = url.trim().to_ascii_lowercase();
                    if lower.starts_with("https://") || lower.starts_with("http://") || lower.starts_with("mailto:") {
                        annot_dict.set("A", dictionary! {
                            "Type" => "Action",
                            "S" => "URI",
                            "URI" => Object::string_literal(url.trim()),
                        });
                    }
                }
            }
            if let Some(alt) = &ann.alt_text {
                if !alt.trim().is_empty() {
                    annot_dict.set("TU", Object::string_literal(alt.trim()));
                }
            }
            let annot_id = doc.add_object(annot_dict);
            if let Ok(Object::Dictionary(page_dict)) = doc.get_object_mut(page_id) {
                let mut arr = page_dict
                    .get(b"Annots")
                    .and_then(|o| o.as_array().cloned())
                    .unwrap_or_default();
                arr.push(Object::Reference(annot_id));
                page_dict.set("Annots", Object::Array(arr));
            }
        }
    }

    let mut out = Vec::new();
    doc.save_to(&mut out).map_err(|e| format!("Failed to save annotated PDF: {e}"))?;
    Ok(out)
}

fn parse_hex_rgb_f32(hex: &str) -> (f32, f32, f32) {
    let clean = hex.trim().trim_start_matches('#');
    if clean.len() == 6 {
        if let (Ok(r), Ok(g), Ok(b)) = (
            u8::from_str_radix(&clean[0..2], 16),
            u8::from_str_radix(&clean[2..4], 16),
            u8::from_str_radix(&clean[4..6], 16),
        ) {
            return (r as f32 / 255.0, g as f32 / 255.0, b as f32 / 255.0);
        }
    }
    (0.99, 0.88, 0.28)
}

/// Generates a multi-page Unicode-capable PDF (embedding a system TrueType font via CIDFontType2 + Identity-H + ToUnicode CMap).
pub fn write_pdf_from_document(doc_model: &CanonicalDocument, target_version: VersionProfile) -> Result<Vec<u8>, String> {
    let lines = collect_printable_lines(&doc_model.body);
    let pdf_ver = match target_version {
        VersionProfile::Pdf1_4 => "1.4",
        VersionProfile::Pdf2_0 => "2.0",
        _ => "1.7",
    };

    let ttf_bytes = find_unicode_ttf();
    let base_pdf = if let Some(font_data) = ttf_bytes {
        if let Ok(pdf) = build_unicode_cid_pdf(&lines, &font_data, pdf_ver) {
            pdf
        } else {
            build_fallback_helvetica_pdf(&lines, pdf_ver)?
        }
    } else {
        build_fallback_helvetica_pdf(&lines, pdf_ver)?
    };
    if let DocumentBody::Pdf(ref pdf_body) = doc_model.body {
        if !pdf_body.annotations.is_empty() || !pdf_body.deleted_pages.is_empty() {
            return save_pdf_with_annotations(&base_pdf, pdf_body);
        }
    }
    Ok(base_pdf)
}

fn build_unicode_cid_pdf(lines: &[String], font_bytes: &[u8], pdf_ver: &str) -> Result<Vec<u8>, String> {
    let face = Face::parse(font_bytes, 0).map_err(|e| format!("TTF parse error: {e:?}"))?;
    let units_per_em = face.units_per_em() as f64;
    let scale = 1000.0 / units_per_em;

    // Collect every character used so we can map char -> GlyphID -> AdvanceWidth + ToUnicode CMap
    let mut used_chars: BTreeSet<char> = BTreeSet::new();
    for line in lines {
        for ch in line.chars() {
            used_chars.insert(ch);
        }
    }
    used_chars.insert(' ');

    let mut char_to_gid: BTreeMap<char, u16> = BTreeMap::new();
    let mut gid_widths: BTreeMap<u16, u16> = BTreeMap::new();
    let mut gid_to_char: BTreeMap<u16, char> = BTreeMap::new();

    for ch in used_chars {
        let gid = face.glyph_index(ch).map(|g| g.0).unwrap_or(0);
        char_to_gid.insert(ch, gid);
        gid_to_char.entry(gid).or_insert(ch);
        let adv = face.glyph_hor_advance(ttf_parser::GlyphId(gid)).unwrap_or(500);
        gid_widths.insert(gid, (adv as f64 * scale).round() as u16);
    }

    let mut doc = LopdfDoc::with_version(pdf_ver);
    let pages_id = doc.new_object_id();

    // Compress and embed full TrueType font stream
    let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
    enc.write_all(font_bytes).map_err(|e| e.to_string())?;
    let compressed_font = enc.finish().map_err(|e| e.to_string())?;

    let font_file_id = doc.add_object(Stream::new(
        dictionary! {
            "Filter" => "FlateDecode",
            "Length1" => font_bytes.len() as i64,
        },
        compressed_font,
    ));

    let bbox = face.global_bounding_box();
    let font_desc_id = doc.add_object(dictionary! {
        "Type" => "FontDescriptor",
        "FontName" => "LibreOfficeUnicode",
        "Flags" => 32,
        "FontBBox" => vec![
            ((bbox.x_min as f64 * scale).round() as i64).into(),
            ((bbox.y_min as f64 * scale).round() as i64).into(),
            ((bbox.x_max as f64 * scale).round() as i64).into(),
            ((bbox.y_max as f64 * scale).round() as i64).into(),
        ],
        "ItalicAngle" => 0,
        "Ascent" => (face.ascender() as f64 * scale).round() as i64,
        "Descent" => (face.descender() as f64 * scale).round() as i64,
        "CapHeight" => (face.capital_height().unwrap_or(700) as f64 * scale).round() as i64,
        "StemV" => 80,
        "FontFile2" => font_file_id,
    });

    // Build /W array: [gid [width] ...]
    let mut w_arr: Vec<Object> = Vec::new();
    for (gid, w) in &gid_widths {
        w_arr.push((*gid as i64).into());
        w_arr.push(Object::Array(vec![(*w as i64).into()]));
    }

    let cid_font_id = doc.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "CIDFontType2",
        "BaseFont" => "LibreOfficeUnicode",
        "CIDSystemInfo" => dictionary! {
            "Registry" => Object::string_literal("Adobe"),
            "Ordering" => Object::string_literal("Identity"),
            "Supplement" => 0,
        },
        "FontDescriptor" => font_desc_id,
        "DW" => 600,
        "W" => w_arr,
        "CIDToGIDMap" => "Identity",
    });

    // Build /ToUnicode CMap so PDF text extraction returns exact UTF-16BE characters
    let mut cmap = String::from(
        "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n",
    );
    let pairs: Vec<(u16, char)> = gid_to_char.into_iter().collect();
    for chunk in pairs.chunks(90) {
        cmap.push_str(&format!("{} beginbfchar\n", chunk.len()));
        for (gid, ch) in chunk {
            let mut u16_buf = [0u16; 2];
            let encoded = ch.encode_utf16(&mut u16_buf);
            let hex_u16: String = encoded.iter().map(|u| format!("{u:04X}")).collect();
            cmap.push_str(&format!("<{gid:04X}> <{hex_u16}>\n"));
        }
        cmap.push_str("endbfchar\n");
    }
    cmap.push_str("endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n");
    let tounicode_id = doc.add_object(Stream::new(dictionary! {}, cmap.into_bytes()));

    let type0_font_id = doc.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "Type0",
        "BaseFont" => "LibreOfficeUnicode",
        "Encoding" => "Identity-H",
        "DescendantFonts" => vec![cid_font_id.into()],
        "ToUnicode" => tounicode_id,
    });

    let wrapped = wrap_lines(lines, 82);
    let lines_per_page = 46usize;
    let mut page_ids = Vec::new();
    for chunk in wrapped.chunks(lines_per_page).chain(if wrapped.is_empty() { vec![&[][..]].into_iter() } else { vec![].into_iter() }) {
        let mut content = String::from("BT\n/F1 11 Tf\n54 756 Td\n14 TL\n");
        for line in chunk {
            let mut hex_gids = String::with_capacity(line.len() * 4);
            for ch in line.chars() {
                let gid = *char_to_gid.get(&ch).unwrap_or(&0);
                hex_gids.push_str(&format!("{gid:04X}"));
            }
            content.push_str(&format!("<{hex_gids}> Tj T*\n"));
        }
        content.push_str("ET\n");

        let content_id = doc.add_object(Stream::new(dictionary! {}, content.into_bytes()));
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()],
            "Resources" => dictionary! {
                "Font" => dictionary! { "F1" => type0_font_id },
            },
            "Contents" => content_id,
        });
        page_ids.push(page_id.into());
    }

    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Count" => page_ids.len() as i64,
            "Kids" => page_ids,
        }),
    );
    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    doc.trailer.set("Root", catalog_id);

    let mut out = Vec::new();
    doc.save_to(&mut out).map_err(|e| format!("PDF save error: {e}"))?;
    Ok(out)
}

fn build_fallback_helvetica_pdf(lines: &[String], pdf_ver: &str) -> Result<Vec<u8>, String> {
    let mut doc = LopdfDoc::with_version(pdf_ver);
    let pages_id = doc.new_object_id();
    let font_id = doc.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "Type1",
        "BaseFont" => "Helvetica",
        "Encoding" => "WinAnsiEncoding",
    });

    let wrapped = wrap_lines(lines, 84);
    let mut page_ids = Vec::new();
    for chunk in wrapped.chunks(46) {
        let mut content = String::from("BT\n/F1 11 Tf\n54 756 Td\n14 TL\n");
        for line in chunk {
            let escaped = line
                .replace('\\', "\\\\")
                .replace('(', "\\(")
                .replace(')', "\\)");
            content.push_str(&format!("({escaped}) Tj T*\n"));
        }
        content.push_str("ET\n");
        let content_id = doc.add_object(Stream::new(dictionary! {}, content.into_bytes()));
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()],
            "Resources" => dictionary! { "Font" => dictionary! { "F1" => font_id } },
            "Contents" => content_id,
        });
        page_ids.push(page_id.into());
    }
    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Count" => page_ids.len() as i64,
            "Kids" => page_ids,
        }),
    );
    let catalog_id = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
    doc.trailer.set("Root", catalog_id);
    let mut out = Vec::new();
    doc.save_to(&mut out).map_err(|e| e.to_string())?;
    Ok(out)
}

fn find_unicode_ttf() -> Option<Vec<u8>> {
    let candidates = [
        r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\arial.ttf",
        r"C:\Windows\Fonts\tahoma.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/System/Library/Fonts/Supplemental/Arial.ttf",
    ];
    for p in candidates {
        if Path::new(p).exists() {
            if let Ok(bytes) = std::fs::read(p) {
                return Some(bytes);
            }
        }
    }
    None
}

fn collect_printable_lines(body: &DocumentBody) -> Vec<String> {
    let mut lines = Vec::new();
    match body {
        DocumentBody::Word(w) => {
            for b in &w.blocks {
                match b {
                    WordBlock::Paragraph(p) => lines.push(p.plain_text()),
                    WordBlock::Table(t) => {
                        for row in &t.rows {
                            let row_text: Vec<String> = row
                                .cells
                                .iter()
                                .map(|c| c.paragraphs.iter().map(|p| p.plain_text()).collect::<Vec<_>>().join(" "))
                                .collect();
                            lines.push(row_text.join(" | "));
                        }
                    }
                    WordBlock::PageBreak | WordBlock::HorizontalRule => lines.push("---".to_string()),
                }
            }
        }
        DocumentBody::Spreadsheet(s) => {
            for sheet in &s.sheets {
                lines.push(format!("[{}]", sheet.name));
                let max_r = sheet.cells.iter().map(|c| c.row).max().unwrap_or(0);
                let max_c = sheet.cells.iter().map(|c| c.col).max().unwrap_or(0);
                for r in 0..=max_r {
                    let row_vals: Vec<String> = (0..=max_c)
                        .map(|c| {
                            sheet
                                .cells
                                .iter()
                                .find(|x| x.row == r && x.col == c)
                                .map(|x| x.display.clone())
                                .unwrap_or_default()
                        })
                        .collect();
                    if row_vals.iter().any(|v| !v.is_empty()) {
                        lines.push(row_vals.join("  |  "));
                    }
                }
            }
        }
        DocumentBody::Presentation(p) => {
            for slide in &p.slides {
                lines.push(format!("Slide {}: {}", slide.index + 1, slide.title));
                for el in &slide.elements {
                    if let SlideElementKind::TextBox { paragraphs } | SlideElementKind::Shape { paragraphs, .. } = &el.element {
                        for par in paragraphs {
                            lines.push(format!("  {}", par.plain_text()));
                        }
                    }
                }
                if !slide.notes.is_empty() {
                    lines.push(format!("  Notes: {}", slide.notes));
                }
                lines.push(String::new());
            }
        }
        DocumentBody::Pdf(pdf) => {
            for p in &pdf.pages {
                for l in p.text_content.lines() {
                    lines.push(l.to_string());
                }
            }
        }
    }
    if lines.is_empty() {
        lines.push(" ".to_string());
    }
    lines
}

fn wrap_lines(lines: &[String], max_chars: usize) -> Vec<String> {
    let mut out = Vec::new();
    for line in lines {
        if line.is_empty() {
            out.push(String::new());
            continue;
        }
        let mut current = String::new();
        for word in line.split_whitespace() {
            if current.chars().count() + word.chars().count() + 1 > max_chars && !current.is_empty() {
                out.push(std::mem::take(&mut current));
            }
            if !current.is_empty() {
                current.push(' ');
            }
            current.push_str(word);
        }
        if !current.is_empty() {
            out.push(current);
        }
    }
    out
}

fn extract_page_metrics(doc: &LopdfDoc, page_id: (u32, u16)) -> (f64, f64, i32) {
    let Ok(Object::Dictionary(dict)) = doc.get_object(page_id) else {
        return (595.0, 842.0, 0);
    };
    let rotation = dict.get(b"Rotate").and_then(|o| o.as_i64()).unwrap_or(0) as i32;
    let rect = dict
        .get(b"MediaBox")
        .and_then(|o| o.as_array())
        .ok()
        .map(|a| parse_rect(a))
        .unwrap_or((0.0, 0.0, 595.0, 842.0));
    ((rect.2 - rect.0).abs().max(100.0), (rect.3 - rect.1).abs().max(100.0), rotation)
}

fn parse_rect(arr: &[Object]) -> (f64, f64, f64, f64) {
    let num = |o: Option<&Object>| -> f64 {
        match o {
            Some(Object::Integer(i)) => *i as f64,
            Some(Object::Real(f)) => *f as f64,
            _ => 0.0,
        }
    };
    (num(arr.first()), num(arr.get(1)), num(arr.get(2)), num(arr.get(3)))
}

fn extract_pdf_outlines(doc: &LopdfDoc) -> Vec<PdfOutlineItem> {
    let mut items = Vec::new();
    let Ok(cat) = doc.catalog() else { return items };
    let Ok(Object::Reference(outlines_id)) = cat.get(b"Outlines") else { return items };
    let Ok(Object::Dictionary(outlines_dict)) = doc.get_object(*outlines_id) else { return items };
    let mut cur = outlines_dict.get(b"First").and_then(|o| o.as_reference()).ok();
    let mut guard = 0;
    while let Some(id) = cur {
        guard += 1;
        if guard > 256 {
            break;
        }
        if let Ok(Object::Dictionary(d)) = doc.get_object(id) {
            if let Ok(raw_t) = d.get(b"Title").and_then(|o| o.as_str()) {
                items.push(PdfOutlineItem {
                    title: String::from_utf8_lossy(raw_t).to_string(),
                    page_number: None,
                    level: 0,
                });
            }
            cur = d.get(b"Next").and_then(|o| o.as_reference()).ok();
        } else {
            break;
        }
    }
    items
}
