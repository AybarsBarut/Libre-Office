use std::io::{Cursor, Read};

use core_model::{
    CanonicalDocument, DocumentBody, DocumentKind, DocumentMetadata, FormatId, ListInfo, ListKind,
    PageSetup, ParagraphBlock, PreservationMode, ProtectionState, SecurityReport, TextAlign,
    TextDirection, TextRun, TextRunStyle, VersionProfile, WordBlock, WordBody,
};
use encoding_rs::{UTF_16BE, UTF_16LE, UTF_8, WINDOWS_1252, WINDOWS_1254};
use pulldown_cmark::{Event, HeadingLevel, Parser, Tag, TagEnd};
use regex::Regex;
use uuid::Uuid;
use zip::ZipArchive;

/// Decodes arbitrary text bytes with BOM / UTF-8 / Windows-1254 / Windows-1252 detection.
pub fn decode_text_auto(bytes: &[u8]) -> (String, &'static str) {
    if bytes.starts_with(b"\xEF\xBB\xBF") {
        let (s, _, _) = UTF_8.decode(&bytes[3..]);
        return (s.into_owned(), "UTF-8-BOM");
    }
    if bytes.starts_with(b"\xFF\xFE") {
        let (s, _, _) = UTF_16LE.decode(&bytes[2..]);
        return (s.into_owned(), "UTF-16LE");
    }
    if bytes.starts_with(b"\xFE\xFF") {
        let (s, _, _) = UTF_16BE.decode(&bytes[2..]);
        return (s.into_owned(), "UTF-16BE");
    }
    if let Ok(s) = std::str::from_utf8(bytes) {
        return (s.to_string(), "UTF-8");
    }
    // Heuristic for Turkish Windows-1254 vs Western Windows-1252
    let has_tr = bytes.iter().any(|b| matches!(b, 0xD0 | 0xDE | 0xDD | 0xF0 | 0xFE | 0xFD));
    if has_tr {
        let (s, _, _) = WINDOWS_1254.decode(bytes);
        (s.into_owned(), "Windows-1254")
    } else {
        let (s, _, _) = WINDOWS_1252.decode(bytes);
        (s.into_owned(), "Windows-1252")
    }
}

pub fn read_plain_text(bytes: &[u8], title: String, source_path: Option<String>, security: SecurityReport, protection: ProtectionState) -> CanonicalDocument {
    let (text, enc) = decode_text_auto(bytes);
    let blocks = text
        .lines()
        .map(|line| {
            WordBlock::Paragraph(ParagraphBlock {
                origin_path: None,
                dirty: false,
                style_id: None,
                heading_level: None,
                alignment: None,
                direction: detect_dir(line),
                line_spacing: Default::default(),
                space_before_pt: None,
                space_after_pt: None,
                indent_left_pt: None,
                indent_right_pt: None,
                indent_first_line_pt: None,
                list_info: None,
                runs: vec![TextRun::plain(line)],
            })
        })
        .collect();

    CanonicalDocument {
        id: Uuid::new_v4().to_string(),
        source_path,
        title,
        kind: DocumentKind::PlainText,
        format: FormatId::Txt,
        detected_version: VersionProfile::Utf8Plain,
        encoding: enc.to_string(),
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

pub fn read_markdown(bytes: &[u8], title: String, source_path: Option<String>, security: SecurityReport, protection: ProtectionState) -> CanonicalDocument {
    let (md, enc) = decode_text_auto(bytes);
    let parser = Parser::new(&md);
    let mut blocks: Vec<WordBlock> = Vec::new();
    let mut current_runs: Vec<TextRun> = Vec::new();
    let mut current_heading: Option<u8> = None;
    let mut list_stack: Vec<bool> = Vec::new();
    let mut style = TextRunStyle::default();
    let mut in_paragraph = false;

    for ev in parser {
        match ev {
            Event::Start(Tag::Heading { level, .. }) => {
                in_paragraph = true;
                current_heading = Some(match level {
                    HeadingLevel::H1 => 1,
                    HeadingLevel::H2 => 2,
                    HeadingLevel::H3 => 3,
                    HeadingLevel::H4 => 4,
                    HeadingLevel::H5 => 5,
                    HeadingLevel::H6 => 6,
                });
            }
            Event::End(TagEnd::Heading(_)) => {
                let txt: String = current_runs.iter().map(|r| r.text.as_str()).collect();
                blocks.push(WordBlock::Paragraph(ParagraphBlock {
                    origin_path: None,
                    dirty: false,
                    style_id: current_heading.map(|h| format!("Heading{h}")),
                    heading_level: current_heading,
                    alignment: None,
                    direction: detect_dir(&txt),
                    line_spacing: Default::default(),
                    space_before_pt: Some(8.0),
                    space_after_pt: Some(4.0),
                    indent_left_pt: None,
                    indent_right_pt: None,
                    indent_first_line_pt: None,
                    list_info: None,
                    runs: std::mem::take(&mut current_runs),
                }));
                current_heading = None;
                in_paragraph = false;
            }
            Event::Start(Tag::Paragraph) | Event::Start(Tag::Item) => {
                in_paragraph = true;
            }
            Event::End(TagEnd::Paragraph) | Event::End(TagEnd::Item) => {
                if !current_runs.is_empty() || in_paragraph {
                    let txt: String = current_runs.iter().map(|r| r.text.as_str()).collect();
                    let list_info = list_stack.last().map(|ordered| ListInfo {
                        kind: if *ordered { ListKind::Numbered } else { ListKind::Bullet },
                        level: (list_stack.len().saturating_sub(1)) as u8,
                        num_id: None,
                    });
                    blocks.push(WordBlock::Paragraph(ParagraphBlock {
                        origin_path: None,
                        dirty: false,
                        style_id: None,
                        heading_level: None,
                        alignment: None,
                        direction: detect_dir(&txt),
                        line_spacing: Default::default(),
                        space_before_pt: None,
                        space_after_pt: Some(6.0),
                        indent_left_pt: None,
                        indent_right_pt: None,
                        indent_first_line_pt: None,
                        list_info,
                        runs: std::mem::take(&mut current_runs),
                    }));
                }
                in_paragraph = false;
            }
            Event::Start(Tag::List(ordered)) => list_stack.push(ordered.is_some()),
            Event::End(TagEnd::List(_)) => {
                list_stack.pop();
            }
            Event::Start(Tag::Strong) => style.bold = true,
            Event::End(TagEnd::Strong) => style.bold = false,
            Event::Start(Tag::Emphasis) => style.italic = true,
            Event::End(TagEnd::Emphasis) => style.italic = false,
            Event::Start(Tag::Link { dest_url, .. }) => style.link_url = Some(dest_url.to_string()),
            Event::End(TagEnd::Link) => style.link_url = None,
            Event::Text(t) | Event::Code(t) => {
                current_runs.push(TextRun {
                    text: t.to_string(),
                    style: style.clone(),
                    image_data_uri: None,
                    image_width_pt: None,
                    image_height_pt: None,
                });
            }
            Event::Rule => blocks.push(WordBlock::HorizontalRule),
            _ => {}
        }
    }

    if !current_runs.is_empty() {
        blocks.push(WordBlock::Paragraph(ParagraphBlock {
            origin_path: None,
            dirty: false,
            style_id: None,
            heading_level: None,
            alignment: None,
            direction: TextDirection::Auto,
            line_spacing: Default::default(),
            space_before_pt: None,
            space_after_pt: None,
            indent_left_pt: None,
            indent_right_pt: None,
            indent_first_line_pt: None,
            list_info: None,
            runs: current_runs,
        }));
    }

    CanonicalDocument {
        id: Uuid::new_v4().to_string(),
        source_path,
        title,
        kind: DocumentKind::Word,
        format: FormatId::Markdown,
        detected_version: VersionProfile::CommonMark,
        encoding: enc.to_string(),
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

pub fn read_html(bytes: &[u8], title: String, source_path: Option<String>, security: SecurityReport, protection: ProtectionState) -> CanonicalDocument {
    let (clean_bytes, _) = doc_security::sanitizer::sanitize_html(bytes).unwrap_or_else(|_| (bytes.to_vec(), Vec::new()));
    let (html, enc) = decode_text_auto(&clean_bytes);
    let block_re = Regex::new(r"(?is)<(h[1-6]|p|li|div|blockquote)[^>]*>(.*?)</(?:h[1-6]|p|li|div|blockquote)>").expect("regex");
    let tag_re = Regex::new(r"(?is)<[^>]+>").expect("regex");
    let mut blocks = Vec::new();

    for cap in block_re.captures_iter(&html) {
        let tag = cap.get(1).map(|m| m.as_str().to_ascii_lowercase()).unwrap_or_default();
        let inner = cap.get(2).map(|m| m.as_str()).unwrap_or("");
        let plain = html_unescape(&tag_re.replace_all(inner, ""));
        if plain.trim().is_empty() {
            continue;
        }
        let heading_level = if tag.starts_with('h') && tag.len() == 2 {
            tag[1..].parse::<u8>().ok()
        } else {
            None
        };
        blocks.push(WordBlock::Paragraph(ParagraphBlock {
            origin_path: None,
            dirty: false,
            style_id: heading_level.map(|h| format!("Heading{h}")),
            heading_level,
            alignment: None,
            direction: detect_dir(&plain),
            line_spacing: Default::default(),
            space_before_pt: None,
            space_after_pt: Some(6.0),
            indent_left_pt: None,
            indent_right_pt: None,
            indent_first_line_pt: None,
            list_info: if tag == "li" {
                Some(ListInfo { kind: ListKind::Bullet, level: 0, num_id: None })
            } else {
                None
            },
            runs: vec![TextRun::plain(plain)],
        }));
    }

    if blocks.is_empty() {
        let stripped = html_unescape(&tag_re.replace_all(&html, ""));
        for line in stripped.lines() {
            if !line.trim().is_empty() {
                blocks.push(WordBlock::Paragraph(ParagraphBlock {
                    origin_path: None,
                    dirty: false,
                    style_id: None,
                    heading_level: None,
                    alignment: None,
                    direction: detect_dir(line),
                    line_spacing: Default::default(),
                    space_before_pt: None,
                    space_after_pt: None,
                    indent_left_pt: None,
                    indent_right_pt: None,
                    indent_first_line_pt: None,
                    list_info: None,
                    runs: vec![TextRun::plain(line)],
                }));
            }
        }
    }

    CanonicalDocument {
        id: Uuid::new_v4().to_string(),
        source_path,
        title,
        kind: DocumentKind::Word,
        format: FormatId::Html,
        detected_version: VersionProfile::Html5,
        encoding: enc.to_string(),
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

pub fn read_epub(bytes: &[u8], title: String, source_path: Option<String>, security: SecurityReport, protection: ProtectionState) -> Result<CanonicalDocument, String> {
    let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|e| format!("Invalid EPUB ZIP: {e}"))?;
    let mut html_chunks = Vec::new();
    let mut names: Vec<String> = (0..archive.len())
        .filter_map(|i| archive.by_index(i).ok().map(|f| f.name().to_string()))
        .filter(|n| n.ends_with(".xhtml") || n.ends_with(".html") || n.ends_with(".htm"))
        .collect();
    names.sort();

    for name in names {
        if let Ok(mut entry) = archive.by_name(&name) {
            let mut s = String::new();
            let _ = entry.read_to_string(&mut s);
            html_chunks.push(s);
        }
    }

    let combined = html_chunks.join("\n");
    let mut doc = read_html(combined.as_bytes(), title, source_path, security, protection);
    doc.format = FormatId::Epub;
    Ok(doc)
}

pub fn write_plain_text(word: &WordBody) -> Vec<u8> {
    let mut lines = Vec::new();
    for block in &word.blocks {
        match block {
            WordBlock::Paragraph(p) => lines.push(p.plain_text()),
            WordBlock::Table(t) => {
                for row in &t.rows {
                    let row_str: Vec<String> = row
                        .cells
                        .iter()
                        .map(|c| c.paragraphs.iter().map(|p| p.plain_text()).collect::<Vec<_>>().join(" "))
                        .collect();
                    lines.push(row_str.join("\t"));
                }
            }
            WordBlock::PageBreak => lines.push("\n---\n".to_string()),
            WordBlock::HorizontalRule => lines.push("---".to_string()),
        }
    }
    lines.join("\n").into_bytes()
}

pub fn write_markdown(word: &WordBody) -> Vec<u8> {
    let mut out = Vec::new();
    for block in &word.blocks {
        match block {
            WordBlock::Paragraph(p) => {
                let mut line = String::new();
                if let Some(h) = p.heading_level {
                    line.push_str(&"#".repeat(h.clamp(1, 6) as usize));
                    line.push(' ');
                } else if let Some(li) = &p.list_info {
                    let indent = "  ".repeat(li.level as usize);
                    line.push_str(&indent);
                    line.push_str(match li.kind {
                        ListKind::Bullet => "- ",
                        ListKind::Numbered => "1. ",
                    });
                }
                for run in &p.runs {
                    let mut seg = run.text.clone();
                    if run.style.bold {
                        seg = format!("**{seg}**");
                    }
                    if run.style.italic {
                        seg = format!("*{seg}*");
                    }
                    if let Some(url) = &run.style.link_url {
                        seg = format!("[{seg}]({url})");
                    }
                    line.push_str(&seg);
                }
                out.push(line);
                out.push(String::new());
            }
            WordBlock::Table(t) => {
                for (r_idx, row) in t.rows.iter().enumerate() {
                    let cells: Vec<String> = row
                        .cells
                        .iter()
                        .map(|c| c.paragraphs.iter().map(|p| p.plain_text()).collect::<Vec<_>>().join(" "))
                        .collect();
                    out.push(format!("| {} |", cells.join(" | ")));
                    if r_idx == 0 {
                        let sep = vec!["---"; cells.len().max(1)];
                        out.push(format!("| {} |", sep.join(" | ")));
                    }
                }
                out.push(String::new());
            }
            WordBlock::HorizontalRule | WordBlock::PageBreak => {
                out.push("---".to_string());
                out.push(String::new());
            }
        }
    }
    out.join("\n").into_bytes()
}

pub fn write_html(title: &str, body: &DocumentBody) -> Vec<u8> {
    let mut html = format!(
        "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\"/>\n<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:;\"/>\n<title>{}</title>\n<style>body{{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:820px;margin:32px auto;line-height:1.55;color:#111}}table{{border-collapse:collapse;width:100%;margin:12px 0}}td,th{{border:1px solid #d1d5db;padding:6px 10px;text-align:left}}</style>\n</head>\n<body>\n",
        html_escape(title)
    );
    match body {
        DocumentBody::Word(w) => {
            for block in &w.blocks {
                match block {
                    WordBlock::Paragraph(p) => {
                        let dir = match p.direction {
                            TextDirection::Rtl => " dir=\"rtl\"",
                            TextDirection::Ltr => " dir=\"ltr\"",
                            TextDirection::Auto => " dir=\"auto\"",
                        };
                        let align = match p.alignment {
                            Some(TextAlign::Center) => " style=\"text-align:center\"",
                            Some(TextAlign::Right) => " style=\"text-align:right\"",
                            Some(TextAlign::Justify) => " style=\"text-align:justify\"",
                            _ => "",
                        };
                        let tag = p.heading_level.map(|h| format!("h{}", h.clamp(1, 6))).unwrap_or_else(|| "p".to_string());
                        html.push_str(&format!("<{tag}{dir}{align}>"));
                        for r in &p.runs {
                            let mut txt = html_escape(&r.text);
                            if r.style.bold { txt = format!("<strong>{txt}</strong>"); }
                            if r.style.italic { txt = format!("<em>{txt}</em>"); }
                            if r.style.underline { txt = format!("<u>{txt}</u>"); }
                            if r.style.strike { txt = format!("<s>{txt}</s>"); }
                            html.push_str(&txt);
                        }
                        html.push_str(&format!("</{tag}>\n"));
                    }
                    WordBlock::Table(t) => {
                        html.push_str("<table>\n");
                        for row in &t.rows {
                            html.push_str("<tr>");
                            for cell in &row.cells {
                                let txt: String = cell.paragraphs.iter().map(|p| html_escape(&p.plain_text())).collect::<Vec<_>>().join("<br/>");
                                html.push_str(&format!("<td>{txt}</td>"));
                            }
                            html.push_str("</tr>\n");
                        }
                        html.push_str("</table>\n");
                    }
                    WordBlock::HorizontalRule | WordBlock::PageBreak => html.push_str("<hr/>\n"),
                }
            }
        }
        DocumentBody::Spreadsheet(s) => {
            for sheet in &s.sheets {
                html.push_str(&format!("<h2>{}</h2>\n<table>\n", html_escape(&sheet.name)));
                let max_r = sheet.cells.iter().map(|c| c.row).max().unwrap_or(0);
                let max_c = sheet.cells.iter().map(|c| c.col).max().unwrap_or(0);
                for r in 0..=max_r {
                    html.push_str("<tr>");
                    for c in 0..=max_c {
                        let val = sheet
                            .cells
                            .iter()
                            .find(|x| x.row == r && x.col == c)
                            .map(|x| x.display.as_str())
                            .unwrap_or("");
                        html.push_str(&format!("<td>{}</td>", html_escape(val)));
                    }
                    html.push_str("</tr>\n");
                }
                html.push_str("</table>\n");
            }
        }
        DocumentBody::Presentation(p) => {
            for slide in &p.slides {
                html.push_str(&format!("<section><h2>Slide {}: {}</h2>", slide.index + 1, html_escape(&slide.title)));
                for el in &slide.elements {
                    match &el.element {
                        core_model::SlideElementKind::TextBox { paragraphs }
                        | core_model::SlideElementKind::Shape { paragraphs, .. } => {
                            for par in paragraphs {
                                html.push_str(&format!("<p>{}</p>", html_escape(&par.plain_text())));
                            }
                        }
                        _ => {}
                    }
                }
                html.push_str("</section><hr/>\n");
            }
        }
        DocumentBody::Pdf(pdf) => {
            for page in &pdf.pages {
                html.push_str(&format!("<article><h3>Page {}</h3><p>{}</p></article>\n", page.page_number, html_escape(&page.text_content)));
            }
        }
    }
    html.push_str("</body>\n</html>\n");
    html.into_bytes()
}

pub fn detect_dir(text: &str) -> TextDirection {
    for ch in text.chars() {
        let cp = ch as u32;
        if (0x0590..=0x08FF).contains(&cp) || (0xFB50..=0xFDFF).contains(&cp) || (0xFE70..=0xFEFF).contains(&cp) {
            return TextDirection::Rtl;
        }
        if ch.is_alphabetic() {
            return TextDirection::Ltr;
        }
    }
    TextDirection::Auto
}

pub fn html_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

pub fn html_unescape(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&nbsp;", " ")
}
