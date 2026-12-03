use std::collections::HashMap;
use std::io::{Cursor, Read, Write};

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use core_model::{
    CanonicalDocument, DocumentBody, DocumentKind, DocumentMetadata, FormatId, LineSpacing,
    ParagraphBlock, PresentationBody, PreservationMode, ProtectionState, SecurityReport, Slide,
    SlideElement, SlideElementKind, TextRun, TextRunStyle, VersionProfile,
};
use roxmltree::Document as XmlDoc;
use uuid::Uuid;
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

use crate::docx::{read_zip_bytes, read_zip_string};
use crate::text_markup::{detect_dir, html_escape};

const EMU_PER_PT: f64 = 12_700.0;

/// Reads `.pptx` / `.pptm` presentations with exact slide sizes, text boxes, shapes, images, and speaker notes.
pub fn read_pptx(
    bytes: &[u8],
    format: FormatId,
    title: String,
    source_path: Option<String>,
    security: SecurityReport,
    protection: ProtectionState,
) -> Result<CanonicalDocument, String> {
    let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|e| format!("Invalid PPTX archive: {e}"))?;
    let pres_xml = read_zip_string(&mut archive, "ppt/presentation.xml")
        .ok_or_else(|| "Missing ppt/presentation.xml".to_string())?;

    let detected_version = if pres_xml.contains("purl.oclc.org/ooxml") {
        VersionProfile::OoxmlStrict
    } else {
        VersionProfile::PowerPoint2013_365
    };

    let (width_pt, height_pt) = parse_slide_size(&pres_xml).unwrap_or((960.0, 540.0));

    let mut slide_names: Vec<String> = (0..archive.len())
        .filter_map(|i| archive.by_index(i).ok().map(|f| f.name().to_string()))
        .filter(|n| n.starts_with("ppt/slides/slide") && n.ends_with(".xml"))
        .collect();
    slide_names.sort_by_key(|n| extract_trailing_num(n));

    let mut slides = Vec::new();
    for (idx, slide_path) in slide_names.iter().enumerate() {
        let Some(slide_xml) = read_zip_string(&mut archive, slide_path) else { continue };
        let rels_path = slide_path.replace("ppt/slides/", "ppt/slides/_rels/") + ".rels";
        let rels_xml = read_zip_string(&mut archive, &rels_path).unwrap_or_default();
        let rels = parse_slide_rels(&rels_xml);

        let mut notes = String::new();
        for target in rels.values() {
            if target.contains("notesSlide") {
                let norm = normalize_ppt_rel(target);
                if let Some(nxml) = read_zip_string(&mut archive, &norm) {
                    notes = extract_notes_text(&nxml);
                }
            }
        }

        let elements = parse_slide_elements(&slide_xml, &rels, &mut archive);
        let slide_title = elements
            .iter()
            .find_map(|e| match &e.element {
                SlideElementKind::TextBox { paragraphs } | SlideElementKind::Shape { paragraphs, .. } => {
                    paragraphs.first().map(|p| p.plain_text()).filter(|s| !s.trim().is_empty())
                }
                _ => None,
            })
            .unwrap_or_else(|| format!("Slide {}", idx + 1));

        slides.push(Slide {
            index: idx,
            origin_path: Some(slide_path.clone()),
            dirty: false,
            title: slide_title,
            background_color: Some("#FFFFFF".to_string()),
            notes,
            elements,
        });
    }

    Ok(CanonicalDocument {
        id: Uuid::new_v4().to_string(),
        source_path,
        title,
        kind: DocumentKind::Presentation,
        format,
        detected_version,
        encoding: "UTF-8".to_string(),
        metadata: DocumentMetadata::default(),
        protection,
        security,
        preservation_mode: PreservationMode::SurgicalPatch,
        body: DocumentBody::Presentation(PresentationBody {
            width_pt,
            height_pt,
            slides,
        }),
    })
}

/// Surgically patches modified slides in an existing `.pptx` ZIP while preserving slide masters, themes, layouts, and media.
pub fn patch_pptx(original_bytes: &[u8], body: &PresentationBody) -> Result<Vec<u8>, String> {
    let mut archive = ZipArchive::new(Cursor::new(original_bytes)).map_err(|e| e.to_string())?;
    let mut dirty_slides: HashMap<String, &Slide> = HashMap::new();
    for slide in &body.slides {
        if slide.dirty {
            if let Some(origin) = &slide.origin_path {
                dirty_slides.insert(origin.clone(), slide);
            }
        }
    }
    if dirty_slides.is_empty() {
        return Ok(original_bytes.to_vec());
    }

    let mut out = Cursor::new(Vec::new());
    let mut writer = ZipWriter::new(&mut out);
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().to_string();
        let mut data = Vec::new();
        entry.read_to_end(&mut data).map_err(|e| e.to_string())?;
        if let Some(slide) = dirty_slides.get(&name) {
            data = serialize_slide_xml(slide).into_bytes();
        }
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        writer.start_file(&name, opts).map_err(|e| e.to_string())?;
        writer.write_all(&data).map_err(|e| e.to_string())?;
    }
    writer.finish().map_err(|e| e.to_string())?;
    Ok(out.into_inner())
}

/// Creates a brand-new `.pptx` presentation archive.
pub fn create_pptx(body: &PresentationBody, version: VersionProfile) -> Result<Vec<u8>, String> {
    let mut cur = Cursor::new(Vec::new());
    let mut w = ZipWriter::new(&mut cur);
    let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    let is_strict = version == VersionProfile::OoxmlStrict;
    let p_ns = if is_strict {
        "http://purl.oclc.org/ooxml/presentationml/main"
    } else {
        "http://schemas.openxmlformats.org/presentationml/2006/main"
    };
    let a_ns = if is_strict {
        "http://purl.oclc.org/ooxml/drawingml/main"
    } else {
        "http://schemas.openxmlformats.org/drawingml/2006/main"
    };
    let r_ns = if is_strict {
        "http://purl.oclc.org/ooxml/officeDocument/2006/relationships"
    } else {
        "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    };

    let slides = if body.slides.is_empty() {
        vec![Slide {
            index: 0,
            origin_path: None,
            dirty: false,
            title: "Presentation".to_string(),
            background_color: Some("#FFFFFF".to_string()),
            notes: String::new(),
            elements: vec![],
        }]
    } else {
        body.slides.clone()
    };

    let mut ct_overrides = String::new();
    let mut sld_id_lst = String::new();
    let mut pres_rels = String::new();

    for (idx, slide) in slides.iter().enumerate() {
        let num = idx + 1;
        let rid = format!("rId{num}");
        ct_overrides.push_str(&format!(
            "<Override PartName=\"/ppt/slides/slide{num}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.presentationml.slide+xml\"/>"
        ));
        sld_id_lst.push_str(&format!("<p:sldId id=\"{}\" r:id=\"{rid}\"/>", 256 + idx));
        pres_rels.push_str(&format!(
            "<Relationship Id=\"{rid}\" Type=\"{r_ns}/slide\" Target=\"slides/slide{num}.xml\"/>"
        ));

        let slide_xml = serialize_slide_xml(slide);
        w.start_file(format!("ppt/slides/slide{num}.xml"), opts).map_err(|e| e.to_string())?;
        w.write_all(slide_xml.as_bytes()).map_err(|e| e.to_string())?;
    }

    let content_types = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  {ct_overrides}
</Types>"#
    );

    let root_rels = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="{r_ns}/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>"#
    );

    let pres_rels_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  {pres_rels}
</Relationships>"#
    );

    let cx = (body.width_pt * EMU_PER_PT).round() as i64;
    let cy = (body.height_pt * EMU_PER_PT).round() as i64;
    let pres_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="{p_ns}" xmlns:a="{a_ns}" xmlns:r="{r_ns}">
  <p:sldIdLst>{sld_id_lst}</p:sldIdLst>
  <p:sldSz cx="{cx}" cy="{cy}"/>
</p:presentation>"#
    );

    for (path, data) in [
        ("[Content_Types].xml", content_types.as_bytes()),
        ("_rels/.rels", root_rels.as_bytes()),
        ("ppt/_rels/presentation.xml.rels", pres_rels_xml.as_bytes()),
        ("ppt/presentation.xml", pres_xml.as_bytes()),
    ] {
        w.start_file(path, opts).map_err(|e| e.to_string())?;
        w.write_all(data).map_err(|e| e.to_string())?;
    }

    w.finish().map_err(|e| e.to_string())?;
    Ok(cur.into_inner())
}

fn serialize_slide_xml(slide: &Slide) -> String {
    let mut shapes_xml = String::new();
    for (idx, el) in slide.elements.iter().enumerate() {
        let x = (el.x_pt * EMU_PER_PT).round() as i64;
        let y = (el.y_pt * EMU_PER_PT).round() as i64;
        let cx = (el.w_pt * EMU_PER_PT).round() as i64;
        let cy = (el.h_pt * EMU_PER_PT).round() as i64;

        if let SlideElementKind::TextBox { paragraphs } | SlideElementKind::Shape { paragraphs, .. } = &el.element {
            let mut paras_xml = String::new();
            for p in paragraphs {
                paras_xml.push_str("<a:p>");
                for r in &p.runs {
                    let b = if r.style.bold { " b=\"1\"" } else { "" };
                    let it = if r.style.italic { " i=\"1\"" } else { "" };
                    let sz = r.style.font_size_pt.map(|s| format!(" sz=\"{}\"", (s * 100.0).round() as i64)).unwrap_or_default();
                    paras_xml.push_str(&format!(
                        "<a:r><a:rPr{b}{it}{sz}/><a:t>{}</a:t></a:r>",
                        html_escape(&r.text)
                    ));
                }
                paras_xml.push_str("</a:p>");
            }
            shapes_xml.push_str(&format!(
                r#"<p:sp><p:nvSpPr><p:cNvPr id="{}" name="Shape{}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>{paras_xml}</p:txBody></p:sp>"#,
                idx + 2,
                idx + 1
            ));
        }
    }

    format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      {shapes_xml}
    </p:spTree>
  </p:cSld>
</p:sld>"#
    )
}

fn parse_slide_elements(
    slide_xml: &str,
    rels: &HashMap<String, String>,
    archive: &mut ZipArchive<Cursor<&[u8]>>,
) -> Vec<SlideElement> {
    let mut elements = Vec::new();
    let Ok(doc) = XmlDoc::parse(slide_xml) else { return elements };

    for node in doc.descendants().filter(|n| n.is_element()) {
        match node.tag_name().name() {
            "sp" => {
                let (x_pt, y_pt, w_pt, h_pt) = extract_xfrm(node).unwrap_or((60.0, 60.0, 820.0, 120.0));
                let mut paragraphs = Vec::new();
                for p in node.descendants().filter(|n| n.is_element() && n.tag_name().name() == "p") {
                    let mut runs = Vec::new();
                    for r in p.children().filter(|n| n.is_element() && n.tag_name().name() == "r") {
                        let txt: String = r
                            .children()
                            .filter(|n| n.is_element() && n.tag_name().name() == "t")
                            .filter_map(|t| t.text())
                            .collect();
                        if !txt.is_empty() {
                            let mut style = TextRunStyle::default();
                            if let Some(rpr) = r.children().find(|n| n.is_element() && n.tag_name().name() == "rPr") {
                                style.bold = rpr.attribute("b") == Some("1");
                                style.italic = rpr.attribute("i") == Some("1");
                                if let Some(sz) = rpr.attribute("sz").and_then(|v| v.parse::<f64>().ok()) {
                                    style.font_size_pt = Some(sz / 100.0);
                                }
                            }
                            runs.push(TextRun {
                                text: txt,
                                style,
                                image_data_uri: None,
                                image_width_pt: None,
                                image_height_pt: None,
                            });
                        }
                    }
                    let full: String = runs.iter().map(|r| r.text.as_str()).collect();
                    if !full.is_empty() {
                        paragraphs.push(ParagraphBlock {
                            origin_path: None,
                            dirty: false,
                            style_id: None,
                            heading_level: None,
                            alignment: None,
                            direction: detect_dir(&full),
                            line_spacing: LineSpacing::default(),
                            space_before_pt: None,
                            space_after_pt: None,
                            indent_left_pt: None,
                            indent_right_pt: None,
                            indent_first_line_pt: None,
                            list_info: None,
                            runs,
                        });
                    }
                }
                if !paragraphs.is_empty() {
                    elements.push(SlideElement {
                        id: Uuid::new_v4().to_string(),
                        origin_path: None,
                        dirty: false,
                        x_pt,
                        y_pt,
                        w_pt,
                        h_pt,
                        element: SlideElementKind::TextBox { paragraphs },
                    });
                }
            }
            "pic" => {
                let (x_pt, y_pt, w_pt, h_pt) = extract_xfrm(node).unwrap_or((120.0, 120.0, 320.0, 220.0));
                if let Some(rid) = node
                    .descendants()
                    .find(|n| n.is_element() && n.tag_name().name() == "blip")
                    .and_then(|b| b.attributes().find(|a| a.name() == "embed").map(|a| a.value().to_string()))
                {
                    if let Some(target) = rels.get(&rid) {
                        let norm = normalize_ppt_rel(target);
                        if let Some(img_bytes) = read_zip_bytes(archive, &norm) {
                            let mime = if norm.ends_with(".png") { "image/png" } else { "image/jpeg" };
                            elements.push(SlideElement {
                                id: Uuid::new_v4().to_string(),
                                origin_path: None,
                                dirty: false,
                                x_pt,
                                y_pt,
                                w_pt,
                                h_pt,
                                element: SlideElementKind::Image {
                                    data_uri: format!("data:{mime};base64,{}", B64.encode(&img_bytes)),
                                    alt: Some(norm),
                                },
                            });
                        }
                    }
                }
            }
            _ => {}
        }
    }
    elements
}

fn extract_xfrm(node: roxmltree::Node<'_, '_>) -> Option<(f64, f64, f64, f64)> {
    let xfrm = node.descendants().find(|n| n.is_element() && n.tag_name().name() == "xfrm")?;
    let off = xfrm.children().find(|n| n.is_element() && n.tag_name().name() == "off")?;
    let ext = xfrm.children().find(|n| n.is_element() && n.tag_name().name() == "ext")?;
    let x = off.attribute("x")?.parse::<f64>().ok()? / EMU_PER_PT;
    let y = off.attribute("y")?.parse::<f64>().ok()? / EMU_PER_PT;
    let w = ext.attribute("cx")?.parse::<f64>().ok()? / EMU_PER_PT;
    let h = ext.attribute("cy")?.parse::<f64>().ok()? / EMU_PER_PT;
    Some((x, y, w, h))
}

fn parse_slide_size(pres_xml: &str) -> Option<(f64, f64)> {
    let doc = XmlDoc::parse(pres_xml).ok()?;
    let sz = doc.descendants().find(|n| n.is_element() && n.tag_name().name() == "sldSz")?;
    let cx = sz.attribute("cx")?.parse::<f64>().ok()? / EMU_PER_PT;
    let cy = sz.attribute("cy")?.parse::<f64>().ok()? / EMU_PER_PT;
    Some((cx, cy))
}

fn parse_slide_rels(rels_xml: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Ok(doc) = XmlDoc::parse(rels_xml) else { return map };
    for n in doc.descendants().filter(|n| n.is_element() && n.tag_name().name() == "Relationship") {
        if let (Some(id), Some(t)) = (n.attribute("Id"), n.attribute("Target")) {
            map.insert(id.to_string(), t.to_string());
        }
    }
    map
}

fn normalize_ppt_rel(target: &str) -> String {
    if target.starts_with("../") {
        format!("ppt/{}", target.trim_start_matches("../"))
    } else if target.starts_with("ppt/") {
        target.to_string()
    } else {
        format!("ppt/slides/{}", target.trim_start_matches('/'))
    }
}

fn extract_notes_text(xml: &str) -> String {
    let Ok(doc) = XmlDoc::parse(xml) else { return String::new() };
    doc.descendants()
        .filter(|n| n.is_element() && n.tag_name().name() == "t")
        .filter_map(|t| t.text())
        .collect::<Vec<_>>()
        .join(" ")
}

fn extract_trailing_num(path: &str) -> usize {
    path.trim_end_matches(".xml")
        .chars()
        .rev()
        .take_while(|c| c.is_ascii_digit())
        .collect::<String>()
        .chars()
        .rev()
        .collect::<String>()
        .parse()
        .unwrap_or(0)
}
