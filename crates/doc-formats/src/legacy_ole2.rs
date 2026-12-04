use std::io::{Cursor, Read};

use core_model::{
    CanonicalDocument, DocumentBody, DocumentKind, DocumentMetadata, FormatId, LineSpacing,
    PageSetup, ParagraphBlock, PresentationBody, PreservationMode, ProtectionState, SecurityReport,
    Slide, SlideElement, SlideElementKind, TextRun, VersionProfile, WordBlock,
    WordBody,
};
use encoding_rs::{UTF_16LE, WINDOWS_1252};
use uuid::Uuid;

use crate::text_markup::detect_dir;

/// Reads Word 97-2003 binary `.doc` files via OLE2 Compound File Binary (`cfb`) FIB + Piece Table (`Pcdt`) parsing.
pub fn read_legacy_doc(
    bytes: &[u8],
    title: String,
    source_path: Option<String>,
    security: SecurityReport,
    protection: ProtectionState,
) -> Result<CanonicalDocument, String> {
    let mut comp = cfb::CompoundFile::open(Cursor::new(bytes))
        .map_err(|e| format!("Invalid OLE2 .doc container: {e}"))?;

    let mut word_doc = Vec::new();
    comp.open_stream("/WordDocument")
        .or_else(|_| comp.open_stream("WordDocument"))
        .map_err(|e| format!("Missing WordDocument stream in .doc: {e}"))?
        .read_to_end(&mut word_doc)
        .map_err(|e| e.to_string())?;

    if word_doc.len() < 512 {
        return Err("Corrupt .doc WordDocument stream (< 512 bytes)".to_string());
    }

    // Check FIB flags: bit 9 of FibBase.flags (offset 0x0A) chooses 1Table vs 0Table.
    let flags = u16::from_le_bytes([word_doc[0x0A], word_doc[0x0B]]);
    let table_name = if (flags & 0x0200) != 0 { "/1Table" } else { "/0Table" };
    let mut table_stream = Vec::new();
    if let Ok(mut ts) = comp.open_stream(table_name).or_else(|_| comp.open_stream(&table_name[1..])) {
        let _ = ts.read_to_end(&mut table_stream);
    }

    let extracted = extract_doc_text_via_clx(&word_doc, &table_stream)
        .unwrap_or_else(|| fallback_extract_doc_text(&word_doc));

    let blocks: Vec<WordBlock> = extracted
        .split(['\r', '\n'])
        .map(|s| s.trim_matches('\x07').trim_matches('\u{0000}'))
        .filter(|s| !s.is_empty())
        .map(|line| {
            WordBlock::Paragraph(ParagraphBlock {
                origin_path: None,
                dirty: false,
                style_id: None,
                heading_level: None,
                alignment: None,
                direction: detect_dir(line),
                line_spacing: LineSpacing::default(),
                space_before_pt: None,
                space_after_pt: Some(6.0),
                indent_left_pt: None,
                indent_right_pt: None,
                indent_first_line_pt: None,
                list_info: None,
                runs: vec![TextRun::plain(line)],
            })
        })
        .collect();

    Ok(CanonicalDocument {
        id: Uuid::new_v4().to_string(),
        source_path,
        title,
        kind: DocumentKind::Word,
        format: FormatId::Doc,
        detected_version: VersionProfile::Word97_2003,
        encoding: "OLE2-FIB".to_string(),
        metadata: DocumentMetadata::default(),
        protection,
        security,
        preservation_mode: PreservationMode::FullRewrite,
        body: DocumentBody::Word(WordBody {
            page_setup: PageSetup::default(),
            headers: Vec::new(),
            footers: Vec::new(),
            blocks,
        }),
    })
}

/// Parses MS-DOC FibRgFcLcb97 `fcClx` / `lcbClx` -> Pcdt -> PlcPcd piece descriptors.
fn extract_doc_text_via_clx(word_doc: &[u8], table_stream: &[u8]) -> Option<String> {
    if word_doc.len() < 0x1AE || table_stream.is_empty() {
        return None;
    }
    let fc_clx = u32::from_le_bytes(word_doc[0x01A2..0x01A6].try_into().ok()?) as usize;
    let lcb_clx = u32::from_le_bytes(word_doc[0x01A6..0x01AA].try_into().ok()?) as usize;
    if fc_clx.checked_add(lcb_clx)? > table_stream.len() || lcb_clx < 5 {
        return None;
    }
    let clx = &table_stream[fc_clx..fc_clx + lcb_clx];
    let mut pos = 0usize;
    while pos < clx.len() {
        let clxt = clx[pos];
        pos += 1;
        if clxt == 0x01 {
            if pos + 2 > clx.len() {
                return None;
            }
            let cb = u16::from_le_bytes([clx[pos], clx[pos + 1]]) as usize;
            pos += 2 + cb;
        } else if clxt == 0x02 {
            if pos + 4 > clx.len() {
                return None;
            }
            let lcb = u32::from_le_bytes(clx[pos..pos + 4].try_into().ok()?) as usize;
            pos += 4;
            if pos + lcb > clx.len() || lcb < 4 {
                return None;
            }
            let pcd_block = &clx[pos..pos + lcb];
            // PlcPcd has (n + 1) * 4-byte CPs followed by n * 8-byte PCDs -> lcb = 4*(n+1) + 8*n = 12*n + 4
            let n = (lcb - 4) / 12;
            let mut result = String::new();
            for i in 0..n {
                let cp_start = u32::from_le_bytes(pcd_block[i * 4..i * 4 + 4].try_into().ok()?) as usize;
                let cp_end = u32::from_le_bytes(pcd_block[(i + 1) * 4..(i + 1) * 4 + 4].try_into().ok()?) as usize;
                let char_count = cp_end.saturating_sub(cp_start);
                let pcd_off = (n + 1) * 4 + i * 8;
                let fc_raw = u32::from_le_bytes(pcd_block[pcd_off + 2..pcd_off + 6].try_into().ok()?);
                let is_compressed = (fc_raw & 0x4000_0000) != 0;
                let fc_val = (fc_raw & 0x3FFF_FFFF) as usize;
                if is_compressed {
                    let byte_off = fc_val / 2;
                    let end = byte_off.saturating_add(char_count).min(word_doc.len());
                    if byte_off < word_doc.len() {
                        let (s, _, _) = WINDOWS_1252.decode(&word_doc[byte_off..end]);
                        result.push_str(&s);
                    }
                } else {
                    let byte_off = fc_val;
                    let end = byte_off.saturating_add(char_count * 2).min(word_doc.len());
                    if byte_off < word_doc.len() {
                        let (s, _, _) = UTF_16LE.decode(&word_doc[byte_off..end]);
                        result.push_str(&s);
                    }
                }
            }
            if !result.trim().is_empty() {
                return Some(result);
            }
            return None;
        } else {
            break;
        }
    }
    None
}

fn fallback_extract_doc_text(word_doc: &[u8]) -> String {
    let start = 2048.min(word_doc.len());
    let mut out = String::new();
    for chunk in word_doc[start..].chunks_exact(2) {
        let code = u16::from_le_bytes([chunk[0], chunk[1]]);
        if code == 0x000D || code == 0x000A {
            out.push('\n');
        } else if (0x0020..=0x0500).contains(&code) {
            if let Some(ch) = char::from_u32(code as u32) {
                out.push(ch);
            }
        }
    }
    out
}

/// Reads PowerPoint 97-2003 binary `.ppt` files via OLE2 `PowerPoint Document` record walking.
pub fn read_legacy_ppt(
    bytes: &[u8],
    title: String,
    source_path: Option<String>,
    security: SecurityReport,
    protection: ProtectionState,
) -> Result<CanonicalDocument, String> {
    let mut comp = cfb::CompoundFile::open(Cursor::new(bytes))
        .map_err(|e| format!("Invalid OLE2 .ppt container: {e}"))?;

    let mut ppt_stream = Vec::new();
    comp.open_stream("/PowerPoint Document")
        .or_else(|_| comp.open_stream("PowerPoint Document"))
        .map_err(|e| format!("Missing PowerPoint Document stream: {e}"))?
        .read_to_end(&mut ppt_stream)
        .map_err(|e| e.to_string())?;

    let mut slides = Vec::new();
    let mut current_texts: Vec<String> = Vec::new();
    walk_ppt_records(&ppt_stream, &mut slides, &mut current_texts);
    if !current_texts.is_empty() {
        slides.push(build_ppt_slide(slides.len(), std::mem::take(&mut current_texts)));
    }
    if slides.is_empty() {
        slides.push(build_ppt_slide(0, vec![title.clone()]));
    }

    Ok(CanonicalDocument {
        id: Uuid::new_v4().to_string(),
        source_path,
        title,
        kind: DocumentKind::Presentation,
        format: FormatId::Ppt,
        detected_version: VersionProfile::PowerPoint97_2003,
        encoding: "OLE2-PPT".to_string(),
        metadata: DocumentMetadata::default(),
        protection,
        security,
        preservation_mode: PreservationMode::FullRewrite,
        body: DocumentBody::Presentation(PresentationBody {
            width_pt: 960.0,
            height_pt: 540.0,
            slides,
        }),
    })
}

fn walk_ppt_records(data: &[u8], slides: &mut Vec<Slide>, current_texts: &mut Vec<String>) {
    let mut pos = 0usize;
    while pos + 8 <= data.len() {
        let ver_inst = u16::from_le_bytes([data[pos], data[pos + 1]]);
        let rec_ver = ver_inst & 0x000F;
        let rec_type = u16::from_le_bytes([data[pos + 2], data[pos + 3]]);
        let rec_len = u32::from_le_bytes([data[pos + 4], data[pos + 5], data[pos + 6], data[pos + 7]]) as usize;
        pos += 8;
        let end = pos.saturating_add(rec_len).min(data.len());
        let payload = &data[pos..end];

        if rec_type == 0x03EE {
            // Slide container
            if !current_texts.is_empty() {
                slides.push(build_ppt_slide(slides.len(), std::mem::take(current_texts)));
            }
        } else if rec_type == 0x0FA0 {
            // TextCharsAtom (UTF-16LE)
            let (s, _, _) = UTF_16LE.decode(payload);
            let clean = s.trim_matches('\0').trim().to_string();
            if !clean.is_empty() {
                current_texts.push(clean);
            }
        } else if rec_type == 0x0FA8 {
            // TextBytesAtom (CP1252)
            let (s, _, _) = WINDOWS_1252.decode(payload);
            let clean = s.trim_matches('\0').trim().to_string();
            if !clean.is_empty() {
                current_texts.push(clean);
            }
        }

        if rec_ver == 0x0F {
            walk_ppt_records(payload, slides, current_texts);
        }
        pos = end;
    }
}

fn build_ppt_slide(index: usize, texts: Vec<String>) -> Slide {
    let title = texts.first().cloned().unwrap_or_else(|| format!("Slide {}", index + 1));
    let mut elements = Vec::new();
    for (i, t) in texts.into_iter().enumerate() {
        let paras: Vec<ParagraphBlock> = t
            .split(['\r', '\n'])
            .filter(|l| !l.trim().is_empty())
            .map(|l| ParagraphBlock {
                origin_path: None,
                dirty: false,
                style_id: None,
                heading_level: if i == 0 { Some(1) } else { None },
                alignment: None,
                direction: detect_dir(l),
                line_spacing: LineSpacing::default(),
                space_before_pt: None,
                space_after_pt: None,
                indent_left_pt: None,
                indent_right_pt: None,
                indent_first_line_pt: None,
                list_info: None,
                runs: vec![TextRun::plain(l)],
            })
            .collect();
        elements.push(SlideElement {
            id: Uuid::new_v4().to_string(),
            origin_path: None,
            dirty: false,
            x_pt: 60.0,
            y_pt: if i == 0 { 48.0 } else { 130.0 + (i as f64 - 1.0) * 90.0 },
            w_pt: 840.0,
            h_pt: 80.0,
            rotation_deg: 0.0,
            opacity: None,
            z_index: i as i32,
            link_url: None,
            animation: None,
            element: SlideElementKind::TextBox { paragraphs: paras },
        });
    }
    Slide {
        index,
        origin_path: None,
        dirty: false,
        title,
        background_color: Some("#FFFFFF".to_string()),
        notes: String::new(),
        transition: None,
        layout_name: None,
        elements,
    }
}
