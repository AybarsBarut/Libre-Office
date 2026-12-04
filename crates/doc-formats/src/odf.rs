use std::collections::HashMap;
use std::io::{Cursor, Read, Write};

use core_model::{
    CanonicalDocument, DocumentBody, DocumentKind, DocumentMetadata, FormatId, LineSpacing,
    MarginsMm, PageOrientation, PageSetup, ParagraphBlock, PresentationBody, PreservationMode,
    ProtectionState, SecurityReport, Slide, SlideElement, SlideElementKind,
    TextRun, VersionProfile, WordBlock, WordBody,
};
use quick_xml::events::Event;
use quick_xml::{Reader, Writer};
use roxmltree::Document as XmlDoc;
use uuid::Uuid;
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

use crate::docx::read_zip_string;
use crate::text_markup::{detect_dir, html_escape};

/// Reads ODF Text (`.odt`), Presentation (`.odp`), or Drawing (`.odg`) documents.
pub fn read_odf_word_or_pres(
    bytes: &[u8],
    format: FormatId,
    title: String,
    source_path: Option<String>,
    security: SecurityReport,
    protection: ProtectionState,
) -> Result<CanonicalDocument, String> {
    let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|e| format!("Invalid ODF archive: {e}"))?;
    let content_xml = read_zip_string(&mut archive, "content.xml")
        .ok_or_else(|| "Missing content.xml in ODF package".to_string())?;
    let meta_xml = read_zip_string(&mut archive, "meta.xml").unwrap_or_default();

    let version = detect_odf_version(&content_xml);
    let metadata = parse_odf_meta(&meta_xml);
    let parsed = XmlDoc::parse(&content_xml).map_err(|e| format!("Failed to parse ODF content.xml: {e}"))?;

    if matches!(format, FormatId::Odp | FormatId::Odg) {
        let mut slides = Vec::new();
        for (s_idx, page) in parsed
            .descendants()
            .filter(|n| n.is_element() && n.tag_name().name() == "page")
            .enumerate()
        {
            let slide_title = page
                .attributes()
                .find(|a| a.name() == "name")
                .map(|a| a.value().to_string())
                .unwrap_or_else(|| format!("{} {}", if format == FormatId::Odg { "Page" } else { "Slide" }, s_idx + 1));
            let mut elements = Vec::new();
            for node in page.children().filter(|n| n.is_element()) {
                let tag = node.tag_name().name();
                let x_pt = parse_odf_len_pt(node.attribute("x")).unwrap_or(60.0);
                let y_pt = parse_odf_len_pt(node.attribute("y")).unwrap_or(60.0 + elements.len() as f64 * 80.0);
                let w_pt = parse_odf_len_pt(node.attribute("width")).unwrap_or(240.0);
                let h_pt = parse_odf_len_pt(node.attribute("height")).unwrap_or(90.0);

                let mut paras = Vec::new();
                for p in node.descendants().filter(|n| n.is_element() && (n.tag_name().name() == "p" || n.tag_name().name() == "h")) {
                    let text: String = p.descendants().filter(|d| d.is_text()).filter_map(|d| d.text()).collect();
                    if !text.trim().is_empty() {
                        paras.push(ParagraphBlock {
                            origin_path: None,
                            dirty: false,
                            style_id: None,
                            heading_level: if p.tag_name().name() == "h" { Some(1) } else { None },
                            alignment: None,
                            direction: detect_dir(&text),
                            line_spacing: LineSpacing::default(),
                            space_before_pt: None,
                            space_after_pt: None,
                            indent_left_pt: None,
                            indent_right_pt: None,
                            indent_first_line_pt: None,
                            list_info: None,
                            runs: vec![TextRun::plain(text)],
                        });
                    }
                }

                match tag {
                    "frame" => {
                        if !paras.is_empty() {
                            elements.push(SlideElement {
                                id: Uuid::new_v4().to_string(),
                                origin_path: None,
                                dirty: false,
                                x_pt,
                                y_pt,
                                w_pt: if w_pt > 10.0 { w_pt } else { 820.0 },
                                h_pt: if h_pt > 10.0 { h_pt } else { 80.0 },
                                rotation_deg: 0.0,
                                opacity: None,
                                z_index: elements.len() as i32,
                                link_url: None,
                                animation: None,
                                element: SlideElementKind::TextBox { paragraphs: paras },
                            });
                        }
                    }
                    "rect" | "ellipse" | "circle" | "custom-shape" | "line" | "connector" => {
                        let shape_type = match tag {
                            "ellipse" | "circle" => "ellipse",
                            "line" => "line",
                            "connector" => "connector_elbow",
                            _ => node
                                .descendants()
                                .find(|n| n.is_element() && n.tag_name().name() == "enhanced-geometry")
                                .and_then(|g| g.attributes().find(|a| a.name() == "type").map(|a| a.value()))
                                .unwrap_or("rect"),
                        };
                        let x1 = parse_odf_len_pt(node.attribute("x1"));
                        let y1 = parse_odf_len_pt(node.attribute("y1"));
                        let x2 = parse_odf_len_pt(node.attribute("x2"));
                        let y2 = parse_odf_len_pt(node.attribute("y2"));
                        let (sx, sy, sw, sh) = if let (Some(ax1), Some(ay1), Some(ax2), Some(ay2)) = (x1, y1, x2, y2) {
                            (ax1.min(ax2), ay1.min(ay2), (ax2 - ax1).abs().max(24.0), (ay2 - ay1).abs().max(24.0))
                        } else {
                            (x_pt, y_pt, w_pt.max(24.0), h_pt.max(24.0))
                        };
                        elements.push(SlideElement {
                            id: Uuid::new_v4().to_string(),
                            origin_path: None,
                            dirty: false,
                            x_pt: sx,
                            y_pt: sy,
                            w_pt: sw,
                            h_pt: sh,
                            rotation_deg: 0.0,
                            opacity: None,
                            z_index: elements.len() as i32,
                            link_url: None,
                            animation: None,
                            element: SlideElementKind::Shape {
                                shape_type: shape_type.to_string(),
                                fill_color: node.attributes().find(|a| a.name() == "fill-color").map(|a| a.value().to_string()),
                                stroke_color: node.attributes().find(|a| a.name() == "stroke-color").map(|a| a.value().to_string()),
                                stroke_width_pt: None,
                                stroke_dash: None,
                                paragraphs: paras,
                            },
                        });
                    }
                    _ => {}
                }
            }
            slides.push(Slide {
                index: s_idx,
                origin_path: Some(format!("page[{s_idx}]")),
                dirty: false,
                title: slide_title,
                background_color: Some("#FFFFFF".to_string()),
                notes: String::new(),
                transition: None,
                layout_name: None,
                elements,
            });
        }
        return Ok(CanonicalDocument {
            id: Uuid::new_v4().to_string(),
            source_path,
            title,
            kind: DocumentKind::Presentation,
            format,
            detected_version: version,
            encoding: "UTF-8".to_string(),
            metadata,
            protection,
            security,
            preservation_mode: PreservationMode::SurgicalPatch,
            body: DocumentBody::Presentation(PresentationBody {
                width_pt: if format == FormatId::Odg { 842.0 } else { 960.0 },
                height_pt: if format == FormatId::Odg { 595.0 } else { 540.0 },
                slides,
            }),
        });
    }

    // ODT Word reading
    let text_body = parsed
        .descendants()
        .find(|n| n.is_element() && n.tag_name().name() == "text")
        .ok_or_else(|| "Missing office:text in ODT content.xml".to_string())?;

    let mut blocks = Vec::new();
    let mut p_idx = 0usize;
    for child in text_body.children().filter(|n| n.is_element()) {
        match child.tag_name().name() {
            "p" | "h" => {
                let origin = format!("odf_p[{p_idx}]");
                p_idx += 1;
                let heading_level = if child.tag_name().name() == "h" {
                    child
                        .attributes()
                        .find(|a| a.name() == "outline-level")
                        .and_then(|a| a.value().parse::<u8>().ok())
                        .or(Some(1))
                } else {
                    None
                };
                let text: String = child.descendants().filter(|d| d.is_text()).filter_map(|d| d.text()).collect();
                blocks.push(WordBlock::Paragraph(ParagraphBlock {
                    origin_path: Some(origin),
                    dirty: false,
                    style_id: heading_level.map(|h| format!("Heading{h}")),
                    heading_level,
                    alignment: None,
                    direction: detect_dir(&text),
                    line_spacing: LineSpacing::default(),
                    space_before_pt: None,
                    space_after_pt: Some(6.0),
                    indent_left_pt: None,
                    indent_right_pt: None,
                    indent_first_line_pt: None,
                    list_info: None,
                    runs: vec![TextRun::plain(text)],
                }));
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
        detected_version: version,
        encoding: "UTF-8".to_string(),
        metadata,
        protection,
        security,
        preservation_mode: PreservationMode::SurgicalPatch,
        body: DocumentBody::Word(WordBody {
            page_setup: PageSetup {
                width_mm: 210.0,
                height_mm: 297.0,
                orientation: PageOrientation::Portrait,
                margins_mm: MarginsMm::default(),
                columns: 1,
                page_color: None,
                watermark_text: None,
            },
            headers: Vec::new(),
            footers: Vec::new(),
            blocks,
        }),
    })
}

/// Surgically patches an existing `.odt` file by updating only modified (`dirty`) paragraphs in `content.xml`.
pub fn patch_odt(original_bytes: &[u8], word: &WordBody) -> Result<Vec<u8>, String> {
    let mut archive = ZipArchive::new(Cursor::new(original_bytes)).map_err(|e| e.to_string())?;
    let orig_content = read_zip_string(&mut archive, "content.xml")
        .ok_or_else(|| "Missing content.xml".to_string())?;

    let mut dirty_map: HashMap<String, &ParagraphBlock> = HashMap::new();
    let mut new_blocks = Vec::new();
    for b in &word.blocks {
        if let WordBlock::Paragraph(p) = b {
            if let Some(o) = &p.origin_path {
                if p.dirty {
                    dirty_map.insert(o.clone(), p);
                }
            } else {
                new_blocks.push(p);
            }
        }
    }

    let patched_xml = patch_odt_content_xml(&orig_content, &dirty_map, &new_blocks)?;

    let mut out = Cursor::new(Vec::new());
    let mut writer = ZipWriter::new(&mut out);

    // ODF requires `mimetype` stored uncompressed first.
    if let Ok(mut mime) = archive.by_name("mimetype") {
        let mut buf = Vec::new();
        mime.read_to_end(&mut buf).map_err(|e| e.to_string())?;
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
        writer.start_file("mimetype", opts).map_err(|e| e.to_string())?;
        writer.write_all(&buf).map_err(|e| e.to_string())?;
    }

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().to_string();
        if name == "mimetype" {
            continue;
        }
        let mut data = Vec::new();
        entry.read_to_end(&mut data).map_err(|e| e.to_string())?;
        if name == "content.xml" {
            data = patched_xml.as_bytes().to_vec();
        }
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        writer.start_file(&name, opts).map_err(|e| e.to_string())?;
        writer.write_all(&data).map_err(|e| e.to_string())?;
    }
    writer.finish().map_err(|e| e.to_string())?;
    Ok(out.into_inner())
}

fn patch_odt_content_xml(
    orig: &str,
    dirty_map: &HashMap<String, &ParagraphBlock>,
    new_blocks: &[&ParagraphBlock],
) -> Result<String, String> {
    let mut reader = Reader::from_str(orig);
    reader.config_mut().trim_text(false);
    let mut writer = Writer::new(Vec::new());
    let mut buf = Vec::new();
    let mut in_text = false;
    let mut depth = 0usize;
    let mut p_idx = 0usize;
    let mut skipping_depth: Option<usize> = None;

    loop {
        let ev = reader.read_event_into(&mut buf).map_err(|e| e.to_string())?;
        match ev {
            Event::Eof => break,
            Event::Start(ref e) => {
                let local = String::from_utf8_lossy(e.local_name().as_ref()).to_string();
                if local == "text" && !in_text {
                    in_text = true;
                    depth = 0;
                    writer.write_event(ev.into_owned()).map_err(|e| e.to_string())?;
                    buf.clear();
                    continue;
                }
                if in_text {
                    depth += 1;
                    if skipping_depth.is_some() {
                        buf.clear();
                        continue;
                    }
                    if depth == 1 && (local == "p" || local == "h") {
                        let origin = format!("odf_p[{p_idx}]");
                        p_idx += 1;
                        if let Some(para) = dirty_map.get(&origin) {
                            skipping_depth = Some(depth);
                            let tag = if para.heading_level.is_some() { "text:h" } else { "text:p" };
                            let xml = format!("<{tag}>{}</{tag}>", html_escape(&para.plain_text()));
                            writer.get_mut().extend_from_slice(xml.as_bytes());
                            buf.clear();
                            continue;
                        }
                    }
                }
                writer.write_event(ev.into_owned()).map_err(|e| e.to_string())?;
            }
            Event::End(ref e) => {
                let local = String::from_utf8_lossy(e.local_name().as_ref()).to_string();
                if in_text {
                    if let Some(sd) = skipping_depth {
                        if depth == sd {
                            skipping_depth = None;
                        }
                        depth = depth.saturating_sub(1);
                        buf.clear();
                        continue;
                    }
                    if depth == 0 && local == "text" {
                        for p in new_blocks {
                            let tag = if p.heading_level.is_some() { "text:h" } else { "text:p" };
                            let xml = format!("<{tag}>{}</{tag}>", html_escape(&p.plain_text()));
                            writer.get_mut().extend_from_slice(xml.as_bytes());
                        }
                        in_text = false;
                    } else {
                        depth = depth.saturating_sub(1);
                    }
                }
                writer.write_event(ev.into_owned()).map_err(|e| e.to_string())?;
            }
            other => {
                if skipping_depth.is_none() {
                    writer.write_event(other.into_owned()).map_err(|e| e.to_string())?;
                }
            }
        }
        buf.clear();
    }
    String::from_utf8(writer.into_inner()).map_err(|e| e.to_string())
}

/// Creates a brand-new `.odt` file targeting ODF 1.1 / 1.2 / 1.3.
pub fn create_odt(title: &str, word: &WordBody, version: VersionProfile) -> Result<Vec<u8>, String> {
    let odf_ver = match version {
        VersionProfile::Odf1_1 => "1.1",
        VersionProfile::Odf1_2 => "1.2",
        _ => "1.3",
    };
    let mut body = String::new();
    for b in &word.blocks {
        match b {
            WordBlock::Paragraph(p) => {
                if let Some(h) = p.heading_level {
                    body.push_str(&format!(
                        "<text:h text:outline-level=\"{}\">{}</text:h>",
                        h.clamp(1, 6),
                        html_escape(&p.plain_text())
                    ));
                } else {
                    body.push_str(&format!("<text:p>{}</text:p>", html_escape(&p.plain_text())));
                }
            }
            WordBlock::Table(t) => {
                body.push_str("<table:table>");
                for row in &t.rows {
                    body.push_str("<table:table-row>");
                    for cell in &row.cells {
                        let txt: String = cell.paragraphs.iter().map(|p| html_escape(&p.plain_text())).collect::<Vec<_>>().join(" ");
                        body.push_str(&format!("<table:table-cell><text:p>{txt}</text:p></table:table-cell>"));
                    }
                    body.push_str("</table:table-row>");
                }
                body.push_str("</table:table>");
            }
            _ => {}
        }
    }

    let content_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" office:version="{odf_ver}">
  <office:body><office:text>{body}</office:text></office:body>
</office:document-content>"#
    );
    let meta_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" office:version="{odf_ver}">
  <office:meta><dc:title>{}</dc:title></office:meta>
</office:document-meta>"#,
        html_escape(title)
    );
    let manifest_xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">
  <manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>
</manifest:manifest>"#;

    build_odf_zip(
        "application/vnd.oasis.opendocument.text",
        &[
            ("content.xml", content_xml.as_bytes()),
            ("meta.xml", meta_xml.as_bytes()),
            ("META-INF/manifest.xml", manifest_xml.as_bytes()),
        ],
    )
}

/// Creates a brand-new `.odp` presentation archive.
pub fn create_odp(pres: &PresentationBody, version: VersionProfile) -> Result<Vec<u8>, String> {
    let odf_ver = match version {
        VersionProfile::Odf1_2 => "1.2",
        _ => "1.3",
    };
    let mut pages_xml = String::new();
    for slide in &pres.slides {
        pages_xml.push_str(&format!("<draw:page draw:name=\"{}\">", html_escape(&slide.title)));
        for el in &slide.elements {
            if let SlideElementKind::TextBox { paragraphs } | SlideElementKind::Shape { paragraphs, .. } = &el.element {
                pages_xml.push_str("<draw:frame><draw:text-box>");
                for p in paragraphs {
                    pages_xml.push_str(&format!("<text:p>{}</text:p>", html_escape(&p.plain_text())));
                }
                pages_xml.push_str("</draw:text-box></draw:frame>");
            }
        }
        pages_xml.push_str("</draw:page>");
    }

    let content_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="{odf_ver}">
  <office:body><office:presentation>{pages_xml}</office:presentation></office:body>
</office:document-content>"#
    );
    let manifest_xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">
  <manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.presentation"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
</manifest:manifest>"#;

    build_odf_zip(
        "application/vnd.oasis.opendocument.presentation",
        &[
            ("content.xml", content_xml.as_bytes()),
            ("META-INF/manifest.xml", manifest_xml.as_bytes()),
        ],
    )
}

/// Creates a brand-new `.odg` OpenDocument Drawing archive.
pub fn create_odg(pres: &PresentationBody, version: VersionProfile) -> Result<Vec<u8>, String> {
    let odf_ver = match version {
        VersionProfile::Odf1_2 => "1.2",
        _ => "1.3",
    };
    let mut pages_xml = String::new();
    for slide in &pres.slides {
        pages_xml.push_str(&format!("<draw:page draw:name=\"{}\">", html_escape(&slide.title)));
        for el in &slide.elements {
            let x_cm = el.x_pt * 0.0352778;
            let y_cm = el.y_pt * 0.0352778;
            let w_cm = el.w_pt * 0.0352778;
            let h_cm = el.h_pt * 0.0352778;
            match &el.element {
                SlideElementKind::TextBox { paragraphs } => {
                    pages_xml.push_str(&format!(
                        "<draw:frame svg:x=\"{x_cm:.2}cm\" svg:y=\"{y_cm:.2}cm\" svg:width=\"{w_cm:.2}cm\" svg:height=\"{h_cm:.2}cm\"><draw:text-box>"
                    ));
                    for p in paragraphs {
                        pages_xml.push_str(&format!("<text:p>{}</text:p>", html_escape(&p.plain_text())));
                    }
                    pages_xml.push_str("</draw:text-box></draw:frame>");
                }
                SlideElementKind::Shape { shape_type, fill_color, stroke_color, paragraphs, .. } => {
                    let fill_attr = fill_color.as_deref().map(|c| format!(" draw:fill-color=\"{}\"", html_escape(c))).unwrap_or_default();
                    let stroke_attr = stroke_color.as_deref().map(|c| format!(" svg:stroke-color=\"{}\"", html_escape(c))).unwrap_or_default();
                    let mut text_xml = String::new();
                    for p in paragraphs {
                        text_xml.push_str(&format!("<text:p>{}</text:p>", html_escape(&p.plain_text())));
                    }
                    pages_xml.push_str(&format!(
                        "<draw:custom-shape svg:x=\"{x_cm:.2}cm\" svg:y=\"{y_cm:.2}cm\" svg:width=\"{w_cm:.2}cm\" svg:height=\"{h_cm:.2}cm\"{fill_attr}{stroke_attr}>{text_xml}<draw:enhanced-geometry draw:type=\"{}\"/></draw:custom-shape>",
                        html_escape(shape_type)
                    ));
                }
                _ => {}
            }
        }
        pages_xml.push_str("</draw:page>");
    }

    let content_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="{odf_ver}">
  <office:body><office:drawing>{pages_xml}</office:drawing></office:body>
</office:document-content>"#
    );
    let manifest_xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">
  <manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.graphics"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
</manifest:manifest>"#;

    build_odf_zip(
        "application/vnd.oasis.opendocument.graphics",
        &[
            ("content.xml", content_xml.as_bytes()),
            ("META-INF/manifest.xml", manifest_xml.as_bytes()),
        ],
    )
}

fn parse_odf_len_pt(raw: Option<&str>) -> Option<f64> {
    let s = raw?.trim();
    if let Some(v) = s.strip_suffix("cm").and_then(|n| n.parse::<f64>().ok()) {
        Some(v * 28.3465)
    } else if let Some(v) = s.strip_suffix("mm").and_then(|n| n.parse::<f64>().ok()) {
        Some(v * 2.83465)
    } else if let Some(v) = s.strip_suffix("in").and_then(|n| n.parse::<f64>().ok()) {
        Some(v * 72.0)
    } else if let Some(v) = s.strip_suffix("pt").and_then(|n| n.parse::<f64>().ok()) {
        Some(v)
    } else {
        s.parse::<f64>().ok()
    }
}

pub fn build_odf_zip(mime: &str, entries: &[(&str, &[u8])]) -> Result<Vec<u8>, String> {
    let mut cur = Cursor::new(Vec::new());
    let mut w = ZipWriter::new(&mut cur);
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    w.start_file("mimetype", stored).map_err(|e| e.to_string())?;
    w.write_all(mime.as_bytes()).map_err(|e| e.to_string())?;

    let defl = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    for (name, data) in entries {
        w.start_file(*name, defl).map_err(|e| e.to_string())?;
        w.write_all(data).map_err(|e| e.to_string())?;
    }
    w.finish().map_err(|e| e.to_string())?;
    Ok(cur.into_inner())
}

fn detect_odf_version(content_xml: &str) -> VersionProfile {
    if content_xml.contains("office:version=\"1.1\"") {
        VersionProfile::Odf1_1
    } else if content_xml.contains("office:version=\"1.2\"") {
        VersionProfile::Odf1_2
    } else {
        VersionProfile::Odf1_3
    }
}

fn parse_odf_meta(meta_xml: &str) -> DocumentMetadata {
    let mut meta = DocumentMetadata::default();
    let Ok(doc) = XmlDoc::parse(meta_xml) else { return meta };
    for n in doc.descendants().filter(|n| n.is_element()) {
        let t = n.text().map(|s| s.to_string());
        match n.tag_name().name() {
            "creator" | "initial-creator" => meta.author = t,
            "subject" => meta.subject = t,
            "keyword" => meta.keywords = t,
            "creation-date" => meta.created_at = t,
            "date" => meta.modified_at = t,
            "language" => meta.language = t,
            _ => {}
        }
    }
    meta
}
