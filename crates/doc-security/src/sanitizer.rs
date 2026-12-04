use std::io::{Cursor, Write};

use core_model::{FormatId, ThreatCategory};
use lopdf::{Document as LopdfDoc, Object};
use regex::Regex;
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

use crate::guards::{is_unsafe_zip_path, read_zip_entry_bounded, validate_zip_archive, MAX_SINGLE_ENTRY_BYTES};
use crate::scanners::has_dangerous_uri;

/// Produces a sanitized copy of a document while preserving static layout and content.
pub fn sanitize_bytes(bytes: &[u8], format: FormatId) -> Result<(Vec<u8>, Vec<String>), String> {
    match format {
        FormatId::Pdf => sanitize_pdf(bytes),
        FormatId::Docx
        | FormatId::Docm
        | FormatId::Dotx
        | FormatId::Xlsx
        | FormatId::Xlsm
        | FormatId::Pptx
        | FormatId::Pptm => sanitize_ooxml(bytes),
        FormatId::Odt | FormatId::Ods | FormatId::Odp | FormatId::Odg => sanitize_odf(bytes),
        FormatId::Rtf => sanitize_rtf(bytes),
        FormatId::Html => sanitize_html(bytes),
        FormatId::Svg => sanitize_svg(bytes),
        _ => Ok((bytes.to_vec(), Vec::new())),
    }
}

/// Strips active PDF dictionaries (/JS, /JavaScript, /OpenAction, /AA, /Launch, /GoToR, /GoToE, /SubmitForm, /ImportData, /RichMedia, /EmbeddedFile, /XFA, unsafe /URI).
pub fn sanitize_pdf(bytes: &[u8]) -> Result<(Vec<u8>, Vec<String>), String> {
    let mut doc = LopdfDoc::load_mem(bytes).map_err(|e| format!("Failed to parse PDF for sanitization: {e}"))?;
    let mut actions = Vec::new();
    let dangerous_keys: &[&[u8]] = &[
        b"JS",
        b"JavaScript",
        b"OpenAction",
        b"AA",
        b"Launch",
        b"GoToR",
        b"GoToE",
        b"SubmitForm",
        b"ImportData",
        b"RichMedia",
        b"EmbeddedFile",
        b"EF",
        b"XFA",
    ];

    let mut stripped_count = 0usize;
    let obj_ids: Vec<(u32, u16)> = doc.objects.keys().copied().collect();
    for id in obj_ids {
        if let Some(obj) = doc.objects.get_mut(&id) {
            stripped_count += strip_pdf_object(obj, dangerous_keys);
        }
    }

    if stripped_count > 0 {
        actions.push(format!("Removed {stripped_count} active PDF action/script/attachment dictionary entries"));
    }

    let mut out = Vec::new();
    doc.save_to(&mut out).map_err(|e| format!("Failed to save sanitized PDF: {e}"))?;
    Ok((out, actions))
}

fn strip_pdf_object(obj: &mut Object, dangerous_keys: &[&[u8]]) -> usize {
    let mut removed = 0usize;
    match obj {
        Object::Dictionary(dict) => {
            for k in dangerous_keys {
                if dict.has(k) {
                    dict.remove(k);
                    removed += 1;
                }
            }
            if let Ok(Object::Name(s_name)) = dict.get(b"S") {
                if matches!(
                    s_name.as_slice(),
                    b"JavaScript" | b"Launch" | b"GoToR" | b"GoToE" | b"SubmitForm" | b"ImportData"
                ) {
                    dict.remove(b"S");
                    dict.remove(b"F");
                    dict.remove(b"D");
                    dict.remove(b"URI");
                    removed += 1;
                }
            }
            if let Ok(raw_uri) = dict.get(b"URI").and_then(|u| u.as_str()) {
                let uri = String::from_utf8_lossy(raw_uri);
                if has_dangerous_uri(&uri) {
                    dict.remove(b"URI");
                    removed += 1;
                }
            }
            let keys: Vec<Vec<u8>> = dict.iter().map(|(k, _)| k.clone()).collect();
            for k in keys {
                if let Ok(child) = dict.get_mut(&k) {
                    removed += strip_pdf_object(child, dangerous_keys);
                }
            }
        }
        Object::Array(arr) => {
            for item in arr.iter_mut() {
                removed += strip_pdf_object(item, dangerous_keys);
            }
        }
        Object::Stream(stream) => {
            let mut inner = Object::Dictionary(std::mem::take(&mut stream.dict));
            removed += strip_pdf_object(&mut inner, dangerous_keys);
            if let Object::Dictionary(d) = inner {
                stream.dict = d;
            }
        }
        _ => {}
    }
    removed
}

fn assert_zip_not_bomb(bytes: &[u8]) -> Result<(), String> {
    let findings = validate_zip_archive(bytes)?;
    if let Some(bomb) = findings.iter().find(|f| matches!(f.category, ThreatCategory::ArchiveBomb)) {
        return Err(format!("Refusing to decompress archive bomb: {}", bomb.description));
    }
    Ok(())
}

/// Repacks an OOXML ZIP archive without macros, ActiveX, embedded binary packages, external template/frame rels, DDE/INCLUDE fields, or XXE.
pub fn sanitize_ooxml(bytes: &[u8]) -> Result<(Vec<u8>, Vec<String>), String> {
    assert_zip_not_bomb(bytes)?;
    let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|e| format!("Invalid OOXML archive: {e}"))?;
    let mut out = Cursor::new(Vec::new());
    let mut writer = ZipWriter::new(&mut out);
    let mut actions = Vec::new();
    let mut cumulative: u64 = 0;

    let doctype_re = Regex::new(r"(?is)<!DOCTYPE[^>]*>").expect("valid regex");
    let entity_re = Regex::new(r"(?is)<!ENTITY[^>]*>").expect("valid regex");
    let dde_re = Regex::new(r"(?i)\b(DDEAUTO|DDE|INCLUDEPICTURE|INCLUDETEXT)\b[^<]*").expect("valid regex");
    let rel_elem_re = Regex::new(r#"(?is)<Relationship\b[^>]*?(?:/>|>\s*</Relationship>)"#).expect("valid regex");
    let target_re = Regex::new(r#"(?i)Target\s*=\s*["']([^"']+)["']"#).expect("valid regex");
    let macro_ct_re = Regex::new(r"(?i)application/vnd\.ms-word\.document\.macroEnabled\.main\+xml").expect("valid regex");
    let macro_xl_re = Regex::new(r"(?i)application/vnd\.ms-excel\.sheet\.macroEnabled\.main\+xml").expect("valid regex");
    let macro_pp_re = Regex::new(r"(?i)application/vnd\.ms-powerpoint\.presentation\.macroEnabled\.main\+xml").expect("valid regex");

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| format!("ZIP entry error: {e}"))?;
        let name = entry.name().to_string();
        let lower = name.to_ascii_lowercase();

        if is_unsafe_zip_path(&name) {
            actions.push(format!("Dropped path-traversal entry '{name}'"));
            continue;
        }
        if lower.ends_with("vbaproject.bin")
            || lower.ends_with("vbadata.xml")
            || lower.contains("activex/")
            || lower.contains("macrosheets/")
            || lower.contains("embeddings/")
        {
            actions.push(format!("Removed active/macro part '{name}'"));
            continue;
        }

        let mut data = read_zip_entry_bounded(&mut entry, MAX_SINGLE_ENTRY_BYTES, &mut cumulative)?;

        if lower.ends_with(".xml") || lower.ends_with(".rels") {
            let mut xml = String::from_utf8_lossy(&data).to_string();
            let before_len = xml.len();
            xml = doctype_re.replace_all(&xml, "").to_string();
            xml = entity_re.replace_all(&xml, "").to_string();
            if lower.ends_with(".xml") {
                let replaced = dde_re.replace_all(&xml, "[REMOVED_FIELD]").to_string();
                if replaced != xml {
                    actions.push(format!("Neutralized DDE/INCLUDE instruction in '{name}'"));
                }
                xml = replaced;
            }
            if lower.ends_with(".rels") {
                let cleaned = rel_elem_re
                    .replace_all(&xml, |caps: &regex::Captures| {
                        let m = caps.get(0).map(|x| x.as_str()).unwrap_or("");
                        let ml = m.to_ascii_lowercase();
                        let target = target_re
                            .captures(m)
                            .and_then(|c| c.get(1))
                            .map(|x| x.as_str())
                            .unwrap_or("");
                        let is_external = ml.contains("external");
                        let dangerous = has_dangerous_uri(target)
                            || (is_external
                                && (ml.contains("attachedtemplate")
                                    || ml.contains("oleobject")
                                    || ml.contains("frame")));
                        if dangerous {
                            actions.push(format!("Removed dangerous external relationship in '{name}'"));
                            String::new()
                        } else {
                            m.to_string()
                        }
                    })
                    .to_string();
                xml = cleaned;
            }
            if lower == "[content_types].xml" {
                xml = macro_ct_re
                    .replace_all(&xml, "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml")
                    .to_string();
                xml = macro_xl_re
                    .replace_all(&xml, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml")
                    .to_string();
                xml = macro_pp_re
                    .replace_all(&xml, "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml")
                    .to_string();
            }
            if xml.len() != before_len && !actions.iter().any(|a| a.contains(&name)) {
                actions.push(format!("Sanitized XML declarations in '{name}'"));
            }
            data = xml.into_bytes();
        }

        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        writer.start_file(&name, options).map_err(|e| format!("ZIP write error: {e}"))?;
        writer.write_all(&data).map_err(|e| format!("ZIP data error: {e}"))?;
    }

    writer.finish().map_err(|e| format!("ZIP finalize error: {e}"))?;
    Ok((out.into_inner(), actions))
}

/// Repacks ODF archive without Basic/, Scripts/, <office:scripts>, <script:event-listener>, unsafe xlink:href, or SVG <script>.
pub fn sanitize_odf(bytes: &[u8]) -> Result<(Vec<u8>, Vec<String>), String> {
    assert_zip_not_bomb(bytes)?;
    let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|e| format!("Invalid ODF archive: {e}"))?;
    let mut out = Cursor::new(Vec::new());
    let mut writer = ZipWriter::new(&mut out);
    let mut actions = Vec::new();
    let mut cumulative: u64 = 0;

    let scripts_node_re = Regex::new(r"(?is)<office:scripts\b[^>]*>.*?</office:scripts>|<office:scripts\b[^>]*/>").expect("valid regex");
    let event_listener_re = Regex::new(r"(?is)<script:event-listener\b[^>]*>.*?</script:event-listener>|<script:event-listener\b[^>]*/>").expect("valid regex");
    let svg_script_re = Regex::new(r"(?is)<\s*(?:svg:)?script\b[^>]*>.*?</\s*(?:svg:)?script>|<\s*(?:svg:)?script\b[^>]*/>").expect("valid regex");
    let doctype_re = Regex::new(r"(?is)<!DOCTYPE[^>]*>").expect("valid regex");
    let entity_re = Regex::new(r"(?is)<!ENTITY[^>]*>").expect("valid regex");
    let danger_href_re = Regex::new(r#"(?i)(javascript:|vbscript:|ms-msdt:|cmd:|powershell:)"#).expect("valid regex");

    if let Ok(mut mime_entry) = archive.by_name("mimetype") {
        let mime_bytes = read_zip_entry_bounded(&mut mime_entry, 4096, &mut cumulative)?;
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
        writer.start_file("mimetype", opts).map_err(|e| e.to_string())?;
        writer.write_all(&mime_bytes).map_err(|e| e.to_string())?;
    }

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().to_string();
        if name == "mimetype" {
            continue;
        }
        let lower = name.to_ascii_lowercase();
        if is_unsafe_zip_path(&name) || lower.starts_with("basic/") || lower.starts_with("scripts/") {
            actions.push(format!("Removed ODF script/unsafe entry '{name}'"));
            continue;
        }
        let mut data = read_zip_entry_bounded(&mut entry, MAX_SINGLE_ENTRY_BYTES, &mut cumulative)?;
        if lower.ends_with(".xml") {
            let mut xml = String::from_utf8_lossy(&data).to_string();
            let orig = xml.clone();
            xml = doctype_re.replace_all(&xml, "").to_string();
            xml = entity_re.replace_all(&xml, "").to_string();
            xml = scripts_node_re.replace_all(&xml, "").to_string();
            xml = event_listener_re.replace_all(&xml, "").to_string();
            xml = svg_script_re.replace_all(&xml, "").to_string();
            xml = danger_href_re.replace_all(&xml, "blocked:").to_string();
            if xml != orig {
                actions.push(format!("Stripped active script XML nodes from '{name}'"));
            }
            data = xml.into_bytes();
        }
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        writer.start_file(&name, opts).map_err(|e| e.to_string())?;
        writer.write_all(&data).map_err(|e| e.to_string())?;
    }

    writer.finish().map_err(|e| e.to_string())?;
    Ok((out.into_inner(), actions))
}

/// Strips RTF `\object` / `\objdata` / `\objautlink` groups (handling `\{`/`\}` escapes) and dangerous field instructions.
pub fn sanitize_rtf(bytes: &[u8]) -> Result<(Vec<u8>, Vec<String>), String> {
    let text = String::from_utf8_lossy(bytes).to_string();
    let mut actions = Vec::new();
    let out = strip_rtf_group(&text, "\\object", &mut actions);
    let out = strip_rtf_group(&out, "\\objdata", &mut actions);
    let out = strip_rtf_group(&out, "\\objautlink", &mut actions);
    let dde_re = Regex::new(r"(?i)(\bDDEAUTO\b|\bDDE\b|\bINCLUDEPICTURE\b|\bINCLUDETEXT\b|ms-msdt:)").expect("valid regex");
    let out = if dde_re.is_match(&out) {
        actions.push("Neutralized active field/protocol directive in RTF".to_string());
        dde_re.replace_all(&out, "BLOCKED_DIRECTIVE").to_string()
    } else {
        out
    };
    Ok((out.into_bytes(), actions))
}

fn strip_rtf_group(src: &str, keyword: &str, actions: &mut Vec<String>) -> String {
    let mut result = String::with_capacity(src.len());
    let chars: Vec<char> = src.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let is_escaped_prev = i > 0 && chars[i - 1] == '\\';
        if chars[i] == '{' && !is_escaped_prev {
            let look_end = chars.len().min(i + 128);
            let slice: String = chars[i..look_end].iter().collect();
            let normalized = slice
                .trim_start_matches('{')
                .trim_start()
                .trim_start_matches("\\*")
                .trim_start()
                .to_ascii_lowercase();
            if normalized.starts_with(keyword) {
                let mut depth = 0usize;
                while i < chars.len() {
                    if chars[i] == '\\' && i + 1 < chars.len() {
                        i += 2;
                        continue;
                    }
                    if chars[i] == '{' {
                        depth += 1;
                    } else if chars[i] == '}' {
                        depth = depth.saturating_sub(1);
                        if depth == 0 {
                            i += 1;
                            break;
                        }
                    }
                    i += 1;
                }
                actions.push(format!("Removed RTF {keyword} group"));
                continue;
            }
        }
        result.push(chars[i]);
        i += 1;
    }
    result
}

/// Fixed-point HTML sanitizer removing scripts, frames, SVG scripts, slash-separated event handlers, srcdoc, and script URIs.
pub fn sanitize_html(bytes: &[u8]) -> Result<(Vec<u8>, Vec<String>), String> {
    let mut html = String::from_utf8_lossy(bytes).to_string();
    let mut actions = Vec::new();

    let patterns = [
        (r"(?is)<\s*script\b[^>]*>.*?<\s*/\s*script\s*>", "Removed <script> block"),
        (r"(?is)<\s*script\b[^>]*>", "Removed unclosed <script> tag"),
        (r"(?is)<\s*(iframe|object|embed|applet|svg)\b[^>]*>.*?<\s*/\s*(iframe|object|embed|applet|svg)\s*>", "Removed embedded/SVG active element"),
        (r"(?is)<\s*(iframe|object|embed|applet|svg)\b[^>]*>", "Removed embedded/SVG opening tag"),
        (r#"(?is)([\s/]+)(on[a-z]+|srcdoc)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)"#, "Removed inline event handler / srcdoc"),
        (r"(?i)(javascript\s*:|vbscript\s*:|data\s*:\s*text/html)", "Neutralized script URI scheme"),
    ];

    for _pass in 0..4 {
        let before = html.clone();
        for (pat, label) in patterns {
            let re = Regex::new(pat).expect("valid regex");
            let next = re.replace_all(&html, "").to_string();
            if next != html {
                if !actions.iter().any(|a| a == label) {
                    actions.push(label.to_string());
                }
                html = next;
            }
        }
        if html == before {
            break;
        }
    }

    Ok((html.into_bytes(), actions))
}

/// Sanitizes SVG vector graphics by stripping scripts, foreignObject, DOM event handlers, and script URIs while preserving vector shapes.
pub fn sanitize_svg(bytes: &[u8]) -> Result<(Vec<u8>, Vec<String>), String> {
    let mut svg = String::from_utf8_lossy(bytes).to_string();
    let mut actions = Vec::new();

    let patterns = [
        (r"(?is)<\s*script\b[^>]*>.*?<\s*/\s*script\s*>", "Removed SVG <script> block"),
        (r"(?is)<\s*script\b[^>]*>", "Removed unclosed SVG <script> tag"),
        (r"(?is)<\s*foreignobject\b[^>]*>.*?<\s*/\s*foreignobject\s*>", "Removed SVG <foreignObject> block"),
        (r"(?is)<\s*(iframe|object|embed|applet)\b[^>]*>.*?<\s*/\s*(iframe|object|embed|applet)\s*>", "Removed embedded active element"),
        (r#"(?is)([\s/]+)(on[a-z]+|srcdoc)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)"#, "Removed SVG inline event handler"),
        (r"(?i)(javascript\s*:|vbscript\s*:|data\s*:\s*text/html)", "Neutralized SVG script URI scheme"),
    ];

    for _pass in 0..4 {
        let before = svg.clone();
        for (pat, label) in patterns {
            let re = Regex::new(pat).expect("valid regex");
            let next = re.replace_all(&svg, "").to_string();
            if next != svg {
                if !actions.iter().any(|a| a == label) {
                    actions.push(label.to_string());
                }
                svg = next;
            }
        }
        if svg == before {
            break;
        }
    }

    Ok((svg.into_bytes(), actions))
}
