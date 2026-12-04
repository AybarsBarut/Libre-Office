use std::fs;
use std::io::{Cursor, Read, Write};
use std::path::Path;

use core_model::{FormatId, ProtectionDetail, ProtectionState};
use lopdf::{Document as LopdfDoc, Object};
use regex::Regex;
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

/// Detects OS-level and format-level read-only / edit restrictions.
pub fn inspect_protection(bytes: &[u8], format: FormatId, path: Option<&Path>) -> ProtectionState {
    let os_read_only = path
        .and_then(|p| fs::metadata(p).ok())
        .map(|m| m.permissions().readonly())
        .unwrap_or(false);

    let mut format_protections = Vec::new();

    match format {
        FormatId::Docx | FormatId::Docm | FormatId::Dotx => {
            if let Ok(mut archive) = ZipArchive::new(Cursor::new(bytes)) {
                if let Ok(mut f) = archive.by_name("word/settings.xml") {
                    let mut xml = String::new();
                    let _ = f.read_to_string(&mut xml);
                    if xml.contains("documentProtection") {
                        format_protections.push(ProtectionDetail {
                            kind: "word_document_protection".to_string(),
                            location: "word/settings.xml".to_string(),
                            removable_without_password: true,
                            requires_user_password: false,
                            description: "OOXML w:documentProtection restricts editing or tracks read-only enforcement.".to_string(),
                        });
                    }
                    if xml.contains("writeProtection") {
                        format_protections.push(ProtectionDetail {
                            kind: "word_write_protection".to_string(),
                            location: "word/settings.xml".to_string(),
                            removable_without_password: true,
                            requires_user_password: false,
                            description: "OOXML w:writeProtection recommends read-only opening.".to_string(),
                        });
                    }
                    if xml.contains("readOnlyRecommended") {
                        format_protections.push(ProtectionDetail {
                            kind: "word_readonly_recommended".to_string(),
                            location: "word/settings.xml".to_string(),
                            removable_without_password: true,
                            requires_user_password: false,
                            description: "OOXML w:readOnlyRecommended flag is enabled.".to_string(),
                        });
                    }
                }
            }
        }
        FormatId::Xlsx | FormatId::Xlsm => {
            if let Ok(mut archive) = ZipArchive::new(Cursor::new(bytes)) {
                for i in 0..archive.len() {
                    if let Ok(mut f) = archive.by_index(i) {
                        let name = f.name().to_string();
                        if name.starts_with("xl/worksheets/sheet") && name.ends_with(".xml") {
                            let mut xml = String::new();
                            let _ = f.read_to_string(&mut xml);
                            if xml.contains("<sheetProtection") {
                                format_protections.push(ProtectionDetail {
                                    kind: "excel_sheet_protection".to_string(),
                                    location: name,
                                    removable_without_password: true,
                                    requires_user_password: false,
                                    description: "Worksheet edit lock (sheetProtection) is active.".to_string(),
                                });
                            }
                        } else if name == "xl/workbook.xml" {
                            let mut xml = String::new();
                            let _ = f.read_to_string(&mut xml);
                            if xml.contains("<workbookProtection") || xml.contains("<fileSharing") {
                                format_protections.push(ProtectionDetail {
                                    kind: "excel_workbook_protection".to_string(),
                                    location: name,
                                    removable_without_password: true,
                                    requires_user_password: false,
                                    description: "Workbook structure or read-only sharing protection is active.".to_string(),
                                });
                            }
                        }
                    }
                }
            }
        }
        FormatId::Pptx | FormatId::Pptm => {
            if let Ok(mut archive) = ZipArchive::new(Cursor::new(bytes)) {
                if let Ok(mut f) = archive.by_name("ppt/presentation.xml") {
                    let mut xml = String::new();
                    let _ = f.read_to_string(&mut xml);
                    if xml.contains("modifyVerifier") {
                        format_protections.push(ProtectionDetail {
                            kind: "powerpoint_modify_verifier".to_string(),
                            location: "ppt/presentation.xml".to_string(),
                            removable_without_password: true,
                            requires_user_password: false,
                            description: "PowerPoint p:modifyVerifier read-only lock is active.".to_string(),
                        });
                    }
                }
            }
        }
        FormatId::Odt | FormatId::Ods | FormatId::Odp | FormatId::Odg => {
            if let Ok(mut archive) = ZipArchive::new(Cursor::new(bytes)) {
                if let Ok(mut f) = archive.by_name("settings.xml") {
                    let mut xml = String::new();
                    let _ = f.read_to_string(&mut xml);
                    if xml.contains("LoadReadonly") && xml.contains(">true<") {
                        format_protections.push(ProtectionDetail {
                            kind: "odf_load_readonly".to_string(),
                            location: "settings.xml".to_string(),
                            removable_without_password: true,
                            requires_user_password: false,
                            description: "ODF LoadReadonly setting opens the document read-only.".to_string(),
                        });
                    }
                }
                if let Ok(mut f) = archive.by_name("content.xml") {
                    let mut xml = String::new();
                    let _ = f.read_to_string(&mut xml);
                    if xml.contains("text:protected=\"true\"") || xml.contains("table:protected=\"true\"") {
                        format_protections.push(ProtectionDetail {
                            kind: "odf_section_or_table_protected".to_string(),
                            location: "content.xml".to_string(),
                            removable_without_password: true,
                            requires_user_password: false,
                            description: "ODF section or table protection attribute is enabled.".to_string(),
                        });
                    }
                }
            }
        }
        FormatId::Pdf => {
            if let Ok(doc) = LopdfDoc::load_mem(bytes) {
                let is_encrypted = doc.trailer.get(b"Encrypt").is_ok();
                if is_encrypted {
                    let needs_user_pw = doc.is_encrypted();
                    format_protections.push(ProtectionDetail {
                        kind: "pdf_permissions_or_encryption".to_string(),
                        location: "trailer/Encrypt".to_string(),
                        removable_without_password: true,
                        requires_user_password: needs_user_pw,
                        description: "PDF owner permission flags (/P) or encryption dictionary detected.".to_string(),
                    });
                }
            }
        }
        _ => {}
    }

    let is_read_only = os_read_only || !format_protections.is_empty();
    ProtectionState {
        is_read_only,
        os_read_only,
        format_protections,
        unlocked_by_user: false,
    }
}

/// Removes format-level edit/read-only protection locks cleanly and optionally clears OS read-only attribute.
pub fn unlock_bytes(bytes: &[u8], format: FormatId) -> Result<(Vec<u8>, Vec<String>), String> {
    let mut actions = Vec::new();

    match format {
        FormatId::Docx | FormatId::Docm | FormatId::Dotx => {
            let re1 = Regex::new(r"(?is)<w:documentProtection\b[^>]*/>").expect("regex");
            let re2 = Regex::new(r"(?is)<w:writeProtection\b[^>]*/>").expect("regex");
            let re3 = Regex::new(r"(?is)<w:readOnlyRecommended\b[^>]*/>").expect("regex");
            let out = rewrite_zip_entries(bytes, |name, data| {
                if name == "word/settings.xml" {
                    let mut s = String::from_utf8_lossy(data).to_string();
                    let before = s.clone();
                    s = re1.replace_all(&s, "").to_string();
                    s = re2.replace_all(&s, "").to_string();
                    s = re3.replace_all(&s, "").to_string();
                    if s != before {
                        actions.push("Removed Word w:documentProtection / w:writeProtection from word/settings.xml".to_string());
                    }
                    s.into_bytes()
                } else {
                    data.to_vec()
                }
            })?;
            Ok((out, actions))
        }
        FormatId::Xlsx | FormatId::Xlsm => {
            let re_sheet = Regex::new(r"(?is)<sheetProtection\b[^>]*/>").expect("regex");
            let re_wb = Regex::new(r"(?is)<(workbookProtection|fileSharing)\b[^>]*/>").expect("regex");
            let out = rewrite_zip_entries(bytes, |name, data| {
                if name.starts_with("xl/worksheets/sheet") && name.ends_with(".xml") {
                    let s = String::from_utf8_lossy(data).to_string();
                    let next = re_sheet.replace_all(&s, "").to_string();
                    if next != s {
                        actions.push(format!("Removed sheetProtection from {name}"));
                    }
                    next.into_bytes()
                } else if name == "xl/workbook.xml" {
                    let s = String::from_utf8_lossy(data).to_string();
                    let next = re_wb.replace_all(&s, "").to_string();
                    if next != s {
                        actions.push("Removed workbookProtection / fileSharing from xl/workbook.xml".to_string());
                    }
                    next.into_bytes()
                } else {
                    data.to_vec()
                }
            })?;
            Ok((out, actions))
        }
        FormatId::Pptx | FormatId::Pptm => {
            let re_ppt = Regex::new(r"(?is)<p:modifyVerifier\b[^>]*/>").expect("regex");
            let out = rewrite_zip_entries(bytes, |name, data| {
                if name == "ppt/presentation.xml" {
                    let s = String::from_utf8_lossy(data).to_string();
                    let next = re_ppt.replace_all(&s, "").to_string();
                    if next != s {
                        actions.push("Removed p:modifyVerifier from ppt/presentation.xml".to_string());
                    }
                    next.into_bytes()
                } else {
                    data.to_vec()
                }
            })?;
            Ok((out, actions))
        }
        FormatId::Odt | FormatId::Ods | FormatId::Odp | FormatId::Odg => {
            let re_ro = Regex::new(r#"(?is)(<config:config-item[^>]*config:name="LoadReadonly"[^>]*>)true(</config:config-item>)"#).expect("regex");
            let out = rewrite_zip_entries(bytes, |name, data| {
                if name == "settings.xml" {
                    let s = String::from_utf8_lossy(data).to_string();
                    let next = re_ro.replace_all(&s, "${1}false${2}").to_string();
                    if next != s {
                        actions.push("Cleared ODF LoadReadonly flag in settings.xml".to_string());
                    }
                    next.into_bytes()
                } else if name == "content.xml" {
                    let s = String::from_utf8_lossy(data).to_string();
                    let next = s
                        .replace("text:protected=\"true\"", "text:protected=\"false\"")
                        .replace("table:protected=\"true\"", "table:protected=\"false\"");
                    if next != s {
                        actions.push("Cleared ODF section/table protected attributes in content.xml".to_string());
                    }
                    next.into_bytes()
                } else {
                    data.to_vec()
                }
            })?;
            Ok((out, actions))
        }
        FormatId::Pdf => {
            let mut doc = LopdfDoc::load_mem(bytes).map_err(|e| format!("Cannot parse PDF for unlock: {e}"))?;
            if doc.is_encrypted() && doc.decrypt("").is_err() {
                let has_ou = doc
                    .trailer
                    .get(b"Encrypt")
                    .ok()
                    .and_then(|o| match o {
                        Object::Reference(r) => doc.get_object(*r).and_then(|ro| ro.as_dict()).ok(),
                        Object::Dictionary(d) => Some(d),
                        _ => None,
                    })
                    .map(|d| d.has(b"O") && d.has(b"U"))
                    .unwrap_or(false);
                if has_ou {
                    return Err("PDF requires a user open password that cannot be bypassed without authorization.".to_string());
                }
            }
            if doc.trailer.get(b"Encrypt").is_ok() {
                doc.trailer.remove(b"Encrypt");
                actions.push("Removed PDF owner permission / encryption restriction dictionary".to_string());
            }
            let obj_ids: Vec<(u32, u16)> = doc.objects.keys().copied().collect();
            for id in obj_ids {
                if let Some(Object::Dictionary(d)) = doc.objects.get_mut(&id) {
                    if d.get(b"Filter").and_then(|o| o.as_name()).ok() == Some(b"Standard") {
                        *d = lopdf::Dictionary::new();
                    }
                }
            }
            let mut out = Vec::new();
            doc.save_to(&mut out).map_err(|e| format!("Failed to save unlocked PDF: {e}"))?;
            Ok((out, actions))
        }
        _ => Ok((bytes.to_vec(), actions)),
    }
}

/// Clears OS read-only permission flag on a file path if set.
#[allow(clippy::permissions_set_readonly_false)]
pub fn clear_os_readonly(path: &Path) -> Result<bool, String> {
    let meta = fs::metadata(path).map_err(|e| e.to_string())?;
    let mut perms = meta.permissions();
    if perms.readonly() {
        perms.set_readonly(false);
        fs::set_permissions(path, perms).map_err(|e| e.to_string())?;
        return Ok(true);
    }
    Ok(false)
}

fn rewrite_zip_entries<F>(bytes: &[u8], mut transform: F) -> Result<Vec<u8>, String>
where
    F: FnMut(&str, &[u8]) -> Vec<u8>,
{
    let zip_findings = doc_security::guards::validate_zip_archive(bytes)?;
    if let Some(bomb) = zip_findings.iter().find(|f| matches!(f.category, core_model::ThreatCategory::ArchiveBomb)) {
        return Err(format!("Refusing to unpack archive bomb: {}", bomb.description));
    }

    let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|e| format!("Invalid ZIP archive: {e}"))?;
    let mut out = Cursor::new(Vec::new());
    let mut writer = ZipWriter::new(&mut out);
    let mut cumulative = 0u64;

    // Keep ODF mimetype uncompressed first if present.
    if let Ok(mut mime) = archive.by_name("mimetype") {
        let buf = doc_security::guards::read_zip_entry_bounded(&mut mime, 4096, &mut cumulative)?;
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
        let data = doc_security::guards::read_zip_entry_bounded(
            &mut entry,
            doc_security::guards::MAX_SINGLE_ENTRY_BYTES,
            &mut cumulative,
        )?;
        let transformed = transform(&name, &data);
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        writer.start_file(&name, opts).map_err(|e| e.to_string())?;
        writer.write_all(&transformed).map_err(|e| e.to_string())?;
    }

    writer.finish().map_err(|e| e.to_string())?;
    Ok(out.into_inner())
}
