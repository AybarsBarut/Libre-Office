use core_model::{
    CanonicalDocument, DocumentBody, DocumentKind, DocumentMetadata, FormatId, LineSpacing,
    PageSetup, ParagraphBlock, PreservationMode, ProtectionState, SecurityReport, TextAlign,
    TextDirection, TextRun, TextRunStyle, VersionProfile, WordBlock, WordBody,
};
use encoding_rs::{Encoding, WINDOWS_1251, WINDOWS_1252, WINDOWS_1253, WINDOWS_1254, WINDOWS_1256};
use uuid::Uuid;

use crate::text_markup::detect_dir;

#[derive(Clone, Default)]
struct RtfState {
    bold: bool,
    italic: bool,
    underline: bool,
    strike: bool,
    font_size_pt: Option<f64>,
    rtl: bool,
    uc_skip: usize,
    skip_dest: bool,
}

/// Reads RTF 1.x documents with codepage decoding (`\ansicpgN`), `\uN` Unicode escapes, and formatting styles.
pub fn read_rtf(
    bytes: &[u8],
    title: String,
    source_path: Option<String>,
    security: SecurityReport,
    protection: ProtectionState,
) -> CanonicalDocument {
    let raw = String::from_utf8_lossy(bytes);
    let mut enc: &'static Encoding = WINDOWS_1252;
    if let Some(pos) = raw.find("\\ansicpg") {
        let digits: String = raw[pos + 8..].chars().take_while(|c| c.is_ascii_digit()).collect();
        enc = match digits.as_str() {
            "1254" => WINDOWS_1254,
            "1251" => WINDOWS_1251,
            "1253" => WINDOWS_1253,
            "1256" => WINDOWS_1256,
            "65001" => encoding_rs::UTF_8,
            _ => WINDOWS_1252,
        };
    }

    let mut stack: Vec<RtfState> = vec![RtfState {
        uc_skip: 1,
        ..Default::default()
    }];
    let mut blocks: Vec<WordBlock> = Vec::new();
    let mut cur_runs: Vec<TextRun> = Vec::new();
    let mut cur_text = String::new();
    let mut cur_align: Option<TextAlign> = None;
    let mut cur_rtl = false;

    let chars: Vec<char> = raw.chars().collect();
    let mut i = 0usize;

    let flush_run = |text: &mut String, st: &RtfState, runs: &mut Vec<TextRun>| {
        if !text.is_empty() {
            runs.push(TextRun {
                text: std::mem::take(text),
                style: TextRunStyle {
                    bold: st.bold,
                    italic: st.italic,
                    underline: st.underline,
                    strike: st.strike,
                    font_size_pt: st.font_size_pt,
                    rtl: st.rtl,
                    ..Default::default()
                },
                image_data_uri: None,
                image_width_pt: None,
                image_height_pt: None,
            });
        }
    };

    let flush_para = |runs: &mut Vec<TextRun>,
                      blocks: &mut Vec<WordBlock>,
                      align: &mut Option<TextAlign>,
                      rtl: &mut bool| {
        let joined: String = runs.iter().map(|r| r.text.as_str()).collect();
        let dir = if *rtl { TextDirection::Rtl } else { detect_dir(&joined) };
        blocks.push(WordBlock::Paragraph(ParagraphBlock {
            origin_path: None,
            dirty: false,
            style_id: None,
            heading_level: None,
            alignment: *align,
            direction: dir,
            line_spacing: LineSpacing::default(),
            space_before_pt: None,
            space_after_pt: Some(6.0),
            indent_left_pt: None,
            indent_right_pt: None,
            indent_first_line_pt: None,
            list_info: None,
            runs: std::mem::take(runs),
        }));
        *align = None;
        *rtl = false;
    };

    while i < chars.len() {
        let ch = chars[i];
        match ch {
            '{' => {
                let st = stack.last().cloned().unwrap_or_default();
                flush_run(&mut cur_text, &st, &mut cur_runs);
                stack.push(st);
                i += 1;
            }
            '}' => {
                if let Some(st) = stack.last() {
                    flush_run(&mut cur_text, st, &mut cur_runs);
                }
                if stack.len() > 1 {
                    stack.pop();
                }
                i += 1;
            }
            '\\' => {
                i += 1;
                if i >= chars.len() {
                    break;
                }
                let next = chars[i];
                if next == '*' {
                    if let Some(top) = stack.last_mut() {
                        top.skip_dest = true;
                    }
                    i += 1;
                } else if next == '\'' && i + 2 < chars.len() {
                    let hex_s: String = [chars[i + 1], chars[i + 2]].iter().collect();
                    if let Ok(b) = u8::from_str_radix(&hex_s, 16) {
                        if !stack.last().map(|s| s.skip_dest).unwrap_or(false) {
                            let byte_arr = [b];
                            let (decoded, _, _) = enc.decode(&byte_arr);
                            cur_text.push_str(&decoded);
                        }
                    }
                    i += 3;
                } else if !next.is_ascii_alphabetic() {
                    if matches!(next, '\\' | '{' | '}') && !stack.last().map(|s| s.skip_dest).unwrap_or(false) {
                        cur_text.push(next);
                    } else if next == '~' {
                        cur_text.push('\u{00A0}');
                    }
                    i += 1;
                } else {
                    let start = i;
                    while i < chars.len() && chars[i].is_ascii_alphabetic() {
                        i += 1;
                    }
                    let word: String = chars[start..i].iter().collect();
                    let mut param: Option<i32> = None;
                    if i < chars.len() && (chars[i] == '-' || chars[i].is_ascii_digit()) {
                        let pstart = i;
                        if chars[i] == '-' {
                            i += 1;
                        }
                        while i < chars.len() && chars[i].is_ascii_digit() {
                            i += 1;
                        }
                        param = chars[pstart..i].iter().collect::<String>().parse::<i32>().ok();
                    }
                    if i < chars.len() && chars[i] == ' ' {
                        i += 1;
                    }

                    let skip = stack.last().map(|s| s.skip_dest).unwrap_or(false);
                    if matches!(
                        word.as_str(),
                        "fonttbl" | "colortbl" | "stylesheet" | "info" | "pict" | "object" | "objdata" | "fldinst"
                    ) {
                        if let Some(top) = stack.last_mut() {
                            top.skip_dest = true;
                        }
                        continue;
                    }
                    if skip {
                        continue;
                    }

                    let st_snapshot = stack.last().cloned().unwrap_or_default();
                    match word.as_str() {
                        "b" => {
                            flush_run(&mut cur_text, &st_snapshot, &mut cur_runs);
                            if let Some(top) = stack.last_mut() {
                                top.bold = param != Some(0);
                            }
                        }
                        "i" => {
                            flush_run(&mut cur_text, &st_snapshot, &mut cur_runs);
                            if let Some(top) = stack.last_mut() {
                                top.italic = param != Some(0);
                            }
                        }
                        "ul" => {
                            flush_run(&mut cur_text, &st_snapshot, &mut cur_runs);
                            if let Some(top) = stack.last_mut() {
                                top.underline = param != Some(0);
                            }
                        }
                        "ulnone" => {
                            flush_run(&mut cur_text, &st_snapshot, &mut cur_runs);
                            if let Some(top) = stack.last_mut() {
                                top.underline = false;
                            }
                        }
                        "strike" => {
                            flush_run(&mut cur_text, &st_snapshot, &mut cur_runs);
                            if let Some(top) = stack.last_mut() {
                                top.strike = param != Some(0);
                            }
                        }
                        "fs" => {
                            flush_run(&mut cur_text, &st_snapshot, &mut cur_runs);
                            if let (Some(top), Some(hp)) = (stack.last_mut(), param) {
                                top.font_size_pt = Some(hp as f64 / 2.0);
                            }
                        }
                        "qc" => cur_align = Some(TextAlign::Center),
                        "qr" => cur_align = Some(TextAlign::Right),
                        "qj" => cur_align = Some(TextAlign::Justify),
                        "ql" => cur_align = Some(TextAlign::Left),
                        "rtlpar" => cur_rtl = true,
                        "rtlch" => {
                            if let Some(top) = stack.last_mut() {
                                top.rtl = true;
                            }
                        }
                        "ltrch" => {
                            if let Some(top) = stack.last_mut() {
                                top.rtl = false;
                            }
                        }
                        "uc" => {
                            if let (Some(top), Some(n)) = (stack.last_mut(), param) {
                                top.uc_skip = n.max(0) as usize;
                            }
                        }
                        "u" => {
                            if let Some(code) = param {
                                let u16_val = if code < 0 { (code + 65536) as u32 } else { code as u32 };
                                if let Some(c) = char::from_u32(u16_val) {
                                    cur_text.push(c);
                                }
                                let skip_n = stack.last().map(|s| s.uc_skip).unwrap_or(1);
                                for _ in 0..skip_n {
                                    if i < chars.len() && chars[i] != '{' && chars[i] != '}' {
                                        if chars[i] == '\\' && i + 3 < chars.len() && chars[i + 1] == '\'' {
                                            i += 4;
                                        } else {
                                            i += 1;
                                        }
                                    }
                                }
                            }
                        }
                        "par" => {
                            flush_run(&mut cur_text, &st_snapshot, &mut cur_runs);
                            flush_para(&mut cur_runs, &mut blocks, &mut cur_align, &mut cur_rtl);
                        }
                        "line" => cur_text.push('\n'),
                        "tab" => cur_text.push('\t'),
                        _ => {}
                    }
                }
            }
            '\r' | '\n' => i += 1,
            other => {
                if !stack.last().map(|s| s.skip_dest).unwrap_or(false) {
                    cur_text.push(other);
                }
                i += 1;
            }
        }
    }

    if let Some(st) = stack.last() {
        flush_run(&mut cur_text, st, &mut cur_runs);
    }
    if !cur_runs.is_empty() {
        flush_para(&mut cur_runs, &mut blocks, &mut cur_align, &mut cur_rtl);
    }

    CanonicalDocument {
        id: Uuid::new_v4().to_string(),
        source_path,
        title,
        kind: DocumentKind::Word,
        format: FormatId::Rtf,
        detected_version: VersionProfile::Rtf1_9,
        encoding: enc.name().to_string(),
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
    }
}

/// Writes an RTF 1.9 document with full `\uN?` Unicode escaping for every script.
pub fn write_rtf(word: &WordBody) -> Vec<u8> {
    let mut out = String::from("{\\rtf1\\ansi\\ansicpg65001\\deff0{\\fonttbl{\\f0 Segoe UI;}}\\uc1\n");
    for block in &word.blocks {
        match block {
            WordBlock::Paragraph(p) => {
                out.push_str("\\pard");
                if p.direction == TextDirection::Rtl {
                    out.push_str("\\rtlpar");
                }
                match p.alignment {
                    Some(TextAlign::Center) => out.push_str("\\qc"),
                    Some(TextAlign::Right) => out.push_str("\\qr"),
                    Some(TextAlign::Justify) => out.push_str("\\qj"),
                    _ => out.push_str("\\ql"),
                }
                out.push(' ');
                for run in &p.runs {
                    if run.style.bold { out.push_str("\\b "); }
                    if run.style.italic { out.push_str("\\i "); }
                    if run.style.underline { out.push_str("\\ul "); }
                    if run.style.strike { out.push_str("\\strike "); }
                    if let Some(sz) = run.style.font_size_pt {
                        out.push_str(&format!("\\fs{} ", (sz * 2.0).round() as i32));
                    }
                    for ch in run.text.chars() {
                        match ch {
                            '\\' => out.push_str("\\\\"),
                            '{' => out.push_str("\\{"),
                            '}' => out.push_str("\\}"),
                            '\n' => out.push_str("\\line "),
                            '\t' => out.push_str("\\tab "),
                            c if (c as u32) < 128 => out.push(c),
                            c => {
                                let code = c as u32;
                                if code <= 32767 {
                                    out.push_str(&format!("\\u{code}?"));
                                } else if code <= 65535 {
                                    out.push_str(&format!("\\u{}?", code as i32 - 65536));
                                } else {
                                    out.push('?');
                                }
                            }
                        }
                    }
                    if run.style.bold { out.push_str("\\b0 "); }
                    if run.style.italic { out.push_str("\\i0 "); }
                    if run.style.underline { out.push_str("\\ulnone "); }
                    if run.style.strike { out.push_str("\\strike0 "); }
                }
                out.push_str("\\par\n");
            }
            WordBlock::Table(t) => {
                for row in &t.rows {
                    let line: Vec<String> = row
                        .cells
                        .iter()
                        .map(|c| c.paragraphs.iter().map(|p| p.plain_text()).collect::<Vec<_>>().join(" "))
                        .collect();
                    out.push_str(&format!("\\pard {}\\par\n", rtf_escape_str(&line.join(" | "))));
                }
            }
            WordBlock::PageBreak => out.push_str("\\page\n"),
            WordBlock::HorizontalRule => out.push_str("\\pard ---\\par\n"),
        }
    }
    out.push('}');
    out.into_bytes()
}

fn rtf_escape_str(s: &str) -> String {
    let mut out = String::new();
    for ch in s.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '{' => out.push_str("\\{"),
            '}' => out.push_str("\\}"),
            c if (c as u32) < 128 => out.push(c),
            c => {
                let code = c as u32;
                if code <= 32767 {
                    out.push_str(&format!("\\u{code}?"));
                } else if code <= 65535 {
                    out.push_str(&format!("\\u{}?", code as i32 - 65536));
                }
            }
        }
    }
    out
}
