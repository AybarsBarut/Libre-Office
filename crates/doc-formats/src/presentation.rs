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
            background_color: parse_slide_bg(&slide_xml).or_else(|| Some("#FFFFFF".to_string())),
            notes,
            transition: None,
            layout_name: None,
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
            transition: None,
            layout_name: None,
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

        match &el.element {
            SlideElementKind::TextBox { paragraphs } => {
                let paras_xml = serialize_ppt_paras(paragraphs);
                shapes_xml.push_str(&format!(
                    r#"<p:sp><p:nvSpPr><p:cNvPr id="{}" name="TextBox{}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>{paras_xml}</p:txBody></p:sp>"#,
                    idx + 2,
                    idx + 1
                ));
            }
            SlideElementKind::Shape {
                shape_type,
                fill_color,
                stroke_color,
                stroke_width_pt,
                paragraphs,
                ..
            } => {
                let prst = map_shape_to_ooxml(shape_type);
                let fill_xml = fill_color
                    .as_deref()
                    .map(|c| format!("<a:solidFill><a:srgbClr val=\"{}\"/></a:solidFill>", html_escape(c.trim_start_matches('#'))))
                    .unwrap_or_default();
                let ln_w = (stroke_width_pt.unwrap_or(1.5) * EMU_PER_PT).round() as i64;
                let ln_xml = stroke_color
                    .as_deref()
                    .map(|c| format!("<a:ln w=\"{ln_w}\"><a:solidFill><a:srgbClr val=\"{}\"/></a:solidFill></a:ln>", html_escape(c.trim_start_matches('#'))))
                    .unwrap_or_default();
                let paras_xml = serialize_ppt_paras(paragraphs);
                shapes_xml.push_str(&format!(
                    r#"<p:sp><p:nvSpPr><p:cNvPr id="{}" name="Shape{}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="{prst}"><a:avLst/></a:prstGeom>{fill_xml}{ln_xml}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>{paras_xml}</p:txBody></p:sp>"#,
                    idx + 2,
                    idx + 1
                ));
            }
            _ => {}
        }
    }

    let bg_xml = slide
        .background_color
        .as_deref()
        .map(|c| {
            let hex = c.trim_start_matches('#');
            if hex.len() == 6 && hex.bytes().all(|b| b.is_ascii_hexdigit()) {
                format!("<p:bg><p:bgPr><a:solidFill><a:srgbClr val=\"{hex}\"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>")
            } else {
                String::new()
            }
        })
        .unwrap_or_default();

    format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld>
    {bg_xml}
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      {shapes_xml}
    </p:spTree>
  </p:cSld>
</p:sld>"#
    )
}

fn serialize_ppt_paras(paragraphs: &[ParagraphBlock]) -> String {
    let mut paras_xml = String::new();
    for p in paragraphs {
        paras_xml.push_str("<a:p>");
        for r in &p.runs {
            let b = if r.style.bold { " b=\"1\"" } else { "" };
            let it = if r.style.italic { " i=\"1\"" } else { "" };
            let ul = if r.style.underline { " u=\"sng\"" } else { "" };
            let st = if r.style.strike { " strike=\"sngStrike\"" } else { "" };
            let sz = r.style.font_size_pt.map(|s| format!(" sz=\"{}\"", (s * 100.0).round() as i64)).unwrap_or_default();
            let fill = r.style.color.as_deref().map(|c| {
                format!("<a:solidFill><a:srgbClr val=\"{}\"/></a:solidFill>", html_escape(c.trim_start_matches('#')))
            }).unwrap_or_default();
            let font = r.style.font_family.as_deref().map(|f| {
                format!("<a:latin typeface=\"{}\"/>", html_escape(f))
            }).unwrap_or_default();
            paras_xml.push_str(&format!(
                "<a:r><a:rPr{b}{it}{ul}{st}{sz}>{fill}{font}</a:rPr><a:t>{}</a:t></a:r>",
                html_escape(&r.text)
            ));
        }
        paras_xml.push_str("</a:p>");
    }
    paras_xml
}

fn map_shape_to_ooxml(shape_type: &str) -> &'static str {
    match shape_type {
        "round_rect" | "roundRect" => "roundRect",
        "ellipse" | "circle" => "ellipse",
        "triangle" => "triangle",
        "diamond" => "diamond",
        "pentagon" => "pentagon",
        "hexagon" => "hexagon",
        "star" | "star5" => "star5",
        "right_arrow" | "rightArrow" => "rightArrow",
        "left_arrow" | "leftArrow" => "leftArrow",
        "up_arrow" | "upArrow" => "upArrow",
        "down_arrow" | "downArrow" => "downArrow",
        "line" => "line",
        "cloud" => "cloud",
        "callout" | "wedgeRoundRectCallout" => "wedgeRoundRectCallout",
        _ => "rect",
    }
}

fn parse_slide_bg(slide_xml: &str) -> Option<String> {
    let doc = XmlDoc::parse(slide_xml).ok()?;
    let bg = doc.descendants().find(|n| n.is_element() && n.tag_name().name() == "bg")?;
    let clr = bg.descendants().find(|n| n.is_element() && n.tag_name().name() == "srgbClr")?;
    clr.attribute("val").map(|v| format!("#{}", v.trim_start_matches('#')))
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
                                style.underline = matches!(rpr.attribute("u"), Some(v) if v != "none");
                                style.strike = matches!(rpr.attribute("strike"), Some(v) if v != "noStrike");
                                if let Some(sz) = rpr.attribute("sz").and_then(|v| v.parse::<f64>().ok()) {
                                    style.font_size_pt = Some(sz / 100.0);
                                }
                                if let Some(clr) = rpr.descendants().find(|n| n.is_element() && n.tag_name().name() == "srgbClr") {
                                    if let Some(v) = clr.attribute("val") {
                                        style.color = Some(format!("#{}", v.trim_start_matches('#')));
                                    }
                                }
                                if let Some(lat) = rpr.children().find(|n| n.is_element() && n.tag_name().name() == "latin") {
                                    if let Some(tf) = lat.attribute("typeface") {
                                        style.font_family = Some(tf.to_string());
                                    }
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
                let is_tx_box = node
                    .descendants()
                    .find(|n| n.is_element() && n.tag_name().name() == "cNvSpPr")
                    .and_then(|n| n.attribute("txBox"))
                    == Some("1");
                let prst = node
                    .descendants()
                    .find(|n| n.is_element() && n.tag_name().name() == "prstGeom")
                    .and_then(|n| n.attribute("prst"))
                    .map(|s| s.to_string());
                let fill_color = node
                    .children()
                    .find(|n| n.is_element() && n.tag_name().name() == "spPr")
                    .and_then(|sppr| sppr.children().find(|c| c.is_element() && c.tag_name().name() == "solidFill"))
                    .and_then(|sf| sf.descendants().find(|c| c.is_element() && c.tag_name().name() == "srgbClr"))
                    .and_then(|clr| clr.attribute("val"))
                    .map(|v| format!("#{}", v.trim_start_matches('#')));
                let stroke_color = node
                    .children()
                    .find(|n| n.is_element() && n.tag_name().name() == "spPr")
                    .and_then(|sppr| sppr.children().find(|c| c.is_element() && c.tag_name().name() == "ln"))
                    .and_then(|ln| ln.descendants().find(|c| c.is_element() && c.tag_name().name() == "srgbClr"))
                    .and_then(|clr| clr.attribute("val"))
                    .map(|v| format!("#{}", v.trim_start_matches('#')));

                if !paragraphs.is_empty() || (!is_tx_box && prst.is_some()) {
                    let elem = if !is_tx_box && (fill_color.is_some() || stroke_color.is_some() || matches!(prst.as_deref(), Some(p) if p != "rect")) {
                        SlideElementKind::Shape {
                            shape_type: prst.unwrap_or_else(|| "rect".to_string()),
                            fill_color,
                            stroke_color,
                            stroke_width_pt: None,
                            stroke_dash: None,
                            paragraphs,
                        }
                    } else {
                        SlideElementKind::TextBox { paragraphs }
                    };
                    elements.push(SlideElement {
                        id: Uuid::new_v4().to_string(),
                        origin_path: None,
                        dirty: false,
                        x_pt,
                        y_pt,
                        w_pt,
                        h_pt,
                        rotation_deg: 0.0,
                        opacity: None,
                        z_index: elements.len() as i32,
                        link_url: None,
                        animation: None,
                        element: elem,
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
                                rotation_deg: 0.0,
                                opacity: None,
                                z_index: elements.len() as i32,
                                link_url: None,
                                animation: None,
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

/// Reads an `.svg` vector drawing file into a CanonicalDocument Presentation/Draw canvas.
pub fn read_svg(
    bytes: &[u8],
    title: String,
    source_path: Option<String>,
    security: SecurityReport,
    protection: ProtectionState,
) -> Result<CanonicalDocument, String> {
    let raw = String::from_utf8_lossy(bytes);
    let doc = XmlDoc::parse(&raw).map_err(|e| format!("Invalid SVG XML: {e}"))?;
    let root = doc.root_element();

    let (width_pt, height_pt) = root
        .attribute("viewBox")
        .and_then(|vb| {
            let nums: Vec<f64> = vb.split(|c: char| c == ',' || c.is_whitespace()).filter_map(|s| s.parse().ok()).collect();
            if nums.len() == 4 { Some((nums[2].max(100.0), nums[3].max(100.0))) } else { None }
        })
        .unwrap_or((842.0, 595.0));

    let mut elements = Vec::new();
    for node in root.descendants().filter(|n| n.is_element()) {
        let tag = node.tag_name().name();
        let fill_color = node.attribute("fill").filter(|f| *f != "none").map(|s| s.to_string());
        let stroke_color = node.attribute("stroke").filter(|f| *f != "none").map(|s| s.to_string());
        match tag {
            "rect" => {
                let x = node.attribute("x").and_then(|v| v.parse::<f64>().ok()).unwrap_or(40.0);
                let y = node.attribute("y").and_then(|v| v.parse::<f64>().ok()).unwrap_or(40.0);
                let w = node.attribute("width").and_then(|v| v.parse::<f64>().ok()).unwrap_or(140.0);
                let h = node.attribute("height").and_then(|v| v.parse::<f64>().ok()).unwrap_or(80.0);
                let rx = node.attribute("rx").and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0);
                elements.push(SlideElement {
                    id: Uuid::new_v4().to_string(),
                    origin_path: None,
                    dirty: false,
                    x_pt: x,
                    y_pt: y,
                    w_pt: w,
                    h_pt: h,
                    rotation_deg: 0.0,
                    opacity: None,
                    z_index: elements.len() as i32,
                    link_url: None,
                    animation: None,
                    element: SlideElementKind::Shape {
                        shape_type: if rx > 0.0 { "round_rect".to_string() } else { "rect".to_string() },
                        fill_color,
                        stroke_color,
                        stroke_width_pt: node.attribute("stroke-width").and_then(|v| v.parse::<f64>().ok()),
                        stroke_dash: None,
                        paragraphs: vec![],
                    },
                });
            }
            "ellipse" | "circle" => {
                let cx = node.attribute("cx").and_then(|v| v.parse::<f64>().ok()).unwrap_or(120.0);
                let cy = node.attribute("cy").and_then(|v| v.parse::<f64>().ok()).unwrap_or(120.0);
                let rx = node.attribute("rx").or_else(|| node.attribute("r")).and_then(|v| v.parse::<f64>().ok()).unwrap_or(60.0);
                let ry = node.attribute("ry").or_else(|| node.attribute("r")).and_then(|v| v.parse::<f64>().ok()).unwrap_or(rx);
                elements.push(SlideElement {
                    id: Uuid::new_v4().to_string(),
                    origin_path: None,
                    dirty: false,
                    x_pt: (cx - rx).max(0.0),
                    y_pt: (cy - ry).max(0.0),
                    w_pt: rx * 2.0,
                    h_pt: ry * 2.0,
                    rotation_deg: 0.0,
                    opacity: None,
                    z_index: elements.len() as i32,
                    link_url: None,
                    animation: None,
                    element: SlideElementKind::Shape {
                        shape_type: "ellipse".to_string(),
                        fill_color,
                        stroke_color,
                        stroke_width_pt: node.attribute("stroke-width").and_then(|v| v.parse::<f64>().ok()),
                        stroke_dash: None,
                        paragraphs: vec![],
                    },
                });
            }
            "line" => {
                let x1 = node.attribute("x1").and_then(|v| v.parse::<f64>().ok()).unwrap_or(40.0);
                let y1 = node.attribute("y1").and_then(|v| v.parse::<f64>().ok()).unwrap_or(40.0);
                let x2 = node.attribute("x2").and_then(|v| v.parse::<f64>().ok()).unwrap_or(200.0);
                let y2 = node.attribute("y2").and_then(|v| v.parse::<f64>().ok()).unwrap_or(40.0);
                elements.push(SlideElement {
                    id: Uuid::new_v4().to_string(),
                    origin_path: None,
                    dirty: false,
                    x_pt: x1.min(x2),
                    y_pt: y1.min(y2),
                    w_pt: (x2 - x1).abs().max(24.0),
                    h_pt: (y2 - y1).abs().max(24.0),
                    rotation_deg: 0.0,
                    opacity: None,
                    z_index: elements.len() as i32,
                    link_url: None,
                    animation: None,
                    element: SlideElementKind::Shape {
                        shape_type: "line".to_string(),
                        fill_color: None,
                        stroke_color: stroke_color.or(Some("#1d1d1f".to_string())),
                        stroke_width_pt: node.attribute("stroke-width").and_then(|v| v.parse::<f64>().ok()),
                        stroke_dash: None,
                        paragraphs: vec![],
                    },
                });
            }
            "text" => {
                let x = node.attribute("x").and_then(|v| v.parse::<f64>().ok()).unwrap_or(60.0);
                let y = node.attribute("y").and_then(|v| v.parse::<f64>().ok()).unwrap_or(60.0);
                let txt = node.text().unwrap_or("").trim().to_string();
                if !txt.is_empty() {
                    let fsz = node.attribute("font-size").and_then(|v| v.trim_end_matches("px").trim_end_matches("pt").parse::<f64>().ok()).unwrap_or(16.0);
                    elements.push(SlideElement {
                        id: Uuid::new_v4().to_string(),
                        origin_path: None,
                        dirty: false,
                        x_pt: x,
                        y_pt: (y - fsz).max(0.0),
                        w_pt: 280.0,
                        h_pt: 44.0,
                        rotation_deg: 0.0,
                        opacity: None,
                        z_index: elements.len() as i32,
                        link_url: None,
                        animation: None,
                        element: SlideElementKind::TextBox {
                            paragraphs: vec![ParagraphBlock {
                                origin_path: None,
                                dirty: false,
                                style_id: None,
                                heading_level: None,
                                alignment: None,
                                direction: detect_dir(&txt),
                                line_spacing: LineSpacing::default(),
                                space_before_pt: None,
                                space_after_pt: None,
                                indent_left_pt: None,
                                indent_right_pt: None,
                                indent_first_line_pt: None,
                                list_info: None,
                                runs: vec![TextRun {
                                    text: txt,
                                    style: TextRunStyle {
                                        font_size_pt: Some(fsz),
                                        color: fill_color,
                                        ..Default::default()
                                    },
                                    image_data_uri: None,
                                    image_width_pt: None,
                                    image_height_pt: None,
                                }],
                            }],
                        },
                    });
                }
            }
            _ => {}
        }
    }

    Ok(CanonicalDocument {
        id: Uuid::new_v4().to_string(),
        source_path,
        title,
        kind: DocumentKind::Presentation,
        format: FormatId::Svg,
        detected_version: VersionProfile::Svg1_1,
        encoding: "UTF-8".to_string(),
        metadata: DocumentMetadata::default(),
        protection,
        security,
        preservation_mode: PreservationMode::FullRewrite,
        body: DocumentBody::Presentation(PresentationBody {
            width_pt,
            height_pt,
            slides: vec![Slide {
                index: 0,
                origin_path: None,
                dirty: false,
                title: "Vector Drawing".to_string(),
                background_color: Some("#FFFFFF".to_string()),
                notes: String::new(),
                transition: None,
                layout_name: None,
                elements,
            }],
        }),
    })
}

/// Serializes the active slide of a PresentationBody into a clean standalone SVG 1.1 vector document.
pub fn write_svg(pres: &PresentationBody) -> Vec<u8> {
    let w = if pres.width_pt > 0.0 { pres.width_pt } else { 842.0 };
    let h = if pres.height_pt > 0.0 { pres.height_pt } else { 595.0 };
    let mut inner = String::new();

    if let Some(slide) = pres.slides.first() {
        if let Some(bg) = &slide.background_color {
            inner.push_str(&format!("<rect x=\"0\" y=\"0\" width=\"{w}\" height=\"{h}\" fill=\"{}\"/>", html_escape(bg)));
        }
        for el in &slide.elements {
            let x = el.x_pt;
            let y = el.y_pt;
            let ew = el.w_pt;
            let eh = el.h_pt;
            match &el.element {
                SlideElementKind::Shape {
                    shape_type,
                    fill_color,
                    stroke_color,
                    stroke_width_pt,
                    paragraphs,
                    ..
                } => {
                    let fill = html_escape(fill_color.as_deref().unwrap_or("none"));
                    let stroke = html_escape(stroke_color.as_deref().unwrap_or("#1d1d1f"));
                    let sw = stroke_width_pt.unwrap_or(1.5);
                    if shape_type == "ellipse" || shape_type == "circle" {
                        inner.push_str(&format!(
                            "<ellipse cx=\"{:.1}\" cy=\"{:.1}\" rx=\"{:.1}\" ry=\"{:.1}\" fill=\"{fill}\" stroke=\"{stroke}\" stroke-width=\"{sw}\"/>",
                            x + ew / 2.0,
                            y + eh / 2.0,
                            ew / 2.0,
                            eh / 2.0
                        ));
                    } else if shape_type == "line" {
                        inner.push_str(&format!(
                            "<line x1=\"{x:.1}\" y1=\"{:.1}\" x2=\"{:.1}\" y2=\"{:.1}\" stroke=\"{stroke}\" stroke-width=\"{sw}\"/>",
                            y + eh / 2.0,
                            x + ew,
                            y + eh / 2.0
                        ));
                    } else {
                        let rx = if shape_type == "round_rect" || shape_type == "roundRect" { " rx=\"10\"" } else { "" };
                        inner.push_str(&format!(
                            "<rect x=\"{x:.1}\" y=\"{y:.1}\" width=\"{ew:.1}\" height=\"{eh:.1}\"{rx} fill=\"{fill}\" stroke=\"{stroke}\" stroke-width=\"{sw}\"/>"
                        ));
                    }
                    let txt: String = paragraphs.iter().map(|p| p.plain_text()).collect::<Vec<_>>().join(" ");
                    if !txt.trim().is_empty() {
                        inner.push_str(&format!(
                            "<text x=\"{:.1}\" y=\"{:.1}\" font-size=\"14\" fill=\"#1d1d1f\">{}</text>",
                            x + 10.0,
                            y + eh / 2.0 + 5.0,
                            html_escape(&txt)
                        ));
                    }
                }
                SlideElementKind::TextBox { paragraphs } => {
                    let txt: String = paragraphs.iter().map(|p| p.plain_text()).collect::<Vec<_>>().join(" ");
                    let fsz = paragraphs.first().and_then(|p| p.runs.first()).and_then(|r| r.style.font_size_pt).unwrap_or(16.0);
                    let col = paragraphs.first().and_then(|p| p.runs.first()).and_then(|r| r.style.color.as_deref()).unwrap_or("#1d1d1f");
                    inner.push_str(&format!(
                        "<text x=\"{x:.1}\" y=\"{:.1}\" font-size=\"{fsz}\" fill=\"{}\">{}</text>",
                        y + fsz + 4.0,
                        html_escape(col),
                        html_escape(&txt)
                    ));
                }
                SlideElementKind::Image { data_uri, .. } => {
                    inner.push_str(&format!(
                        "<image x=\"{x:.1}\" y=\"{y:.1}\" width=\"{ew:.1}\" height=\"{eh:.1}\" href=\"{}\"/>",
                        html_escape(data_uri)
                    ));
                }
                _ => {}
            }
        }
    }

    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {w} {h}\" width=\"{w}\" height=\"{h}\">\n{inner}\n</svg>\n"
    )
    .into_bytes()
}
