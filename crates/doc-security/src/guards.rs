use std::io::{Cursor, Read};

use core_model::{ThreatCategory, ThreatFinding, ThreatSeverity};
use uuid::Uuid;
use zip::ZipArchive;

/// Configurable safety bounds for ZIP-based containers (OOXML, ODF, EPUB).
pub const MAX_ARCHIVE_ENTRIES: usize = 10_000;
pub const MAX_UNCOMPRESSED_BYTES: u64 = 256 * 1024 * 1024;
pub const MAX_SINGLE_ENTRY_BYTES: u64 = 64 * 1024 * 1024;
pub const MAX_COMPRESSION_RATIO_WARN: f64 = 100.0;
pub const MAX_COMPRESSION_RATIO_BLOCK: f64 = 500.0;
pub const MAX_XML_DEPTH: usize = 256;

/// Reads a ZIP entry bounded by `max_bytes` actual decompressed bytes to defeat spoofed ZIP central-directory sizes.
pub fn read_zip_entry_bounded<R: std::io::Read>(
    entry: &mut zip::read::ZipFile<'_, R>,
    max_bytes: u64,
    cumulative: &mut u64,
) -> Result<Vec<u8>, String> {
    let mut buf = Vec::new();
    let take_limit = max_bytes.saturating_add(1);
    std::io::Read::by_ref(entry)
        .take(take_limit)
        .read_to_end(&mut buf)
        .map_err(|e| format!("Failed reading archive entry: {e}"))?;
    if buf.len() as u64 > max_bytes {
        return Err(format!("Archive entry exceeds {max_bytes}-byte safe decompression limit"));
    }
    *cumulative = cumulative.saturating_add(buf.len() as u64);
    if *cumulative > MAX_UNCOMPRESSED_BYTES {
        return Err(format!("Cumulative archive decompression exceeds {MAX_UNCOMPRESSED_BYTES} bytes"));
    }
    Ok(buf)
}

/// Checks ZIP central directory headers BEFORE decompressing any payload bytes.
pub fn validate_zip_archive(bytes: &[u8]) -> Result<Vec<ThreatFinding>, String> {
    let mut findings = Vec::new();
    let cursor = Cursor::new(bytes);
    let mut archive = ZipArchive::new(cursor).map_err(|e| format!("Invalid ZIP container: {e}"))?;

    if archive.len() > MAX_ARCHIVE_ENTRIES {
        findings.push(ThreatFinding {
            id: Uuid::new_v4().to_string(),
            code: "SEC-ZIP-ENTRY-LIMIT".to_string(),
            severity: ThreatSeverity::Critical,
            category: ThreatCategory::ArchiveBomb,
            location: "zip_central_directory".to_string(),
            description: format!("Archive entry count ({}) exceeds safe limit ({MAX_ARCHIVE_ENTRIES}).", archive.len()),
            attack_vector: "ZIP entry flood / resource exhaustion".to_string(),
            remediation: "Quarantine file; do not decompress.".to_string(),
        });
        return Ok(findings);
    }

    let mut total_uncompressed: u64 = 0;
    for i in 0..archive.len() {
        let entry = archive.by_index_raw(i).map_err(|e| format!("Corrupt ZIP entry #{i}: {e}"))?;
        let name = entry.name().to_string();
        let uncomp = entry.size();
        let comp = entry.compressed_size();

        total_uncompressed = total_uncompressed.saturating_add(uncomp);

        if is_unsafe_zip_path(&name) {
            findings.push(ThreatFinding {
                id: Uuid::new_v4().to_string(),
                code: "SEC-ZIP-SLIP".to_string(),
                severity: ThreatSeverity::Critical,
                category: ThreatCategory::PathTraversal,
                location: name.clone(),
                description: format!("Unsafe archive member path '{name}' attempts directory traversal."),
                attack_vector: "Zip Slip arbitrary path traversal".to_string(),
                remediation: "Quarantine file and strip traversal entries.".to_string(),
            });
        }

        if comp == 0 && uncomp > 0 && entry.compression() != zip::CompressionMethod::Stored {
            findings.push(ThreatFinding {
                id: Uuid::new_v4().to_string(),
                code: "SEC-ZIP-HEADER-SPOOF".to_string(),
                severity: ThreatSeverity::Critical,
                category: ThreatCategory::ArchiveBomb,
                location: name.clone(),
                description: format!("Tampered ZIP header in '{name}': compressed size reported as 0 for compressed entry."),
                attack_vector: "ZIP header spoofing / decompression bomb evasion".to_string(),
                remediation: "Quarantine file; decompression aborted.".to_string(),
            });
        } else if comp > 0 {
            let ratio = uncomp as f64 / comp as f64;
            if ratio > MAX_COMPRESSION_RATIO_BLOCK && uncomp > 1024 * 1024 {
                findings.push(ThreatFinding {
                    id: Uuid::new_v4().to_string(),
                    code: "SEC-ZIP-BOMB".to_string(),
                    severity: ThreatSeverity::Critical,
                    category: ThreatCategory::ArchiveBomb,
                    location: name.clone(),
                    description: format!(
                        "Decompression bomb suspected in '{name}': {uncomp} bytes from {comp} compressed bytes (ratio {ratio:.1}:1)."
                    ),
                    attack_vector: "ZIP decompression bomb (DoS / OOM)".to_string(),
                    remediation: "Quarantine file; decompression aborted.".to_string(),
                });
            } else if ratio > MAX_COMPRESSION_RATIO_WARN && uncomp > 4 * 1024 * 1024 {
                findings.push(ThreatFinding {
                    id: Uuid::new_v4().to_string(),
                    code: "SEC-ZIP-HIGH-RATIO".to_string(),
                    severity: ThreatSeverity::High,
                    category: ThreatCategory::ArchiveBomb,
                    location: name.clone(),
                    description: format!("High compression ratio ({ratio:.1}:1) in '{name}'."),
                    attack_vector: "Potential decompression bomb".to_string(),
                    remediation: "Inspect and repackage safely.".to_string(),
                });
            }
        }
    }

    if total_uncompressed > MAX_UNCOMPRESSED_BYTES {
        findings.push(ThreatFinding {
            id: Uuid::new_v4().to_string(),
            code: "SEC-ZIP-SIZE-BOMB".to_string(),
            severity: ThreatSeverity::Critical,
            category: ThreatCategory::ArchiveBomb,
            location: "zip_total_size".to_string(),
            description: format!("Total uncompressed size ({total_uncompressed} bytes) exceeds safe ceiling ({MAX_UNCOMPRESSED_BYTES} bytes)."),
            attack_vector: "Archive memory/disk exhaustion".to_string(),
            remediation: "Quarantine file; decompression blocked.".to_string(),
        });
    }

    Ok(findings)
}

pub fn is_unsafe_zip_path(name: &str) -> bool {
    if name.contains('\0') || name.starts_with('/') || name.starts_with('\\') {
        return true;
    }
    if name.len() >= 2 && name.as_bytes()[1] == b':' {
        return true;
    }
    name.split(['/', '\\']).any(|seg| seg == "..")
}

/// Scans an XML slice for XXE declarations, Billion Laughs entity expansion, and excessive tag depth.
pub fn scan_xml_safety(xml_bytes: &[u8], location: &str) -> Vec<ThreatFinding> {
    let mut findings = Vec::new();
    let text = String::from_utf8_lossy(xml_bytes);
    let upper = text.to_ascii_uppercase();

    if upper.contains("<!DOCTYPE") || upper.contains("<!ENTITY") {
        findings.push(ThreatFinding {
            id: Uuid::new_v4().to_string(),
            code: "SEC-XML-XXE".to_string(),
            severity: ThreatSeverity::Critical,
            category: ThreatCategory::XxeEntityExpansion,
            location: location.to_string(),
            description: "XML DOCTYPE/ENTITY declaration detected (XXE or Billion Laughs vector).".to_string(),
            attack_vector: "XML External Entity injection / entity expansion DoS".to_string(),
            remediation: "Strip DOCTYPE/ENTITY declarations before XML processing.".to_string(),
        });
    }

    let mut reader = quick_xml::Reader::from_reader(xml_bytes);
    reader.config_mut().trim_text(false);
    let mut depth: usize = 0;
    let mut max_depth: usize = 0;
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(quick_xml::events::Event::Start(_)) => {
                depth += 1;
                max_depth = max_depth.max(depth);
                if max_depth > MAX_XML_DEPTH {
                    findings.push(ThreatFinding {
                        id: Uuid::new_v4().to_string(),
                        code: "SEC-XML-DEPTH".to_string(),
                        severity: ThreatSeverity::High,
                        category: ThreatCategory::MalformedStructure,
                        location: location.to_string(),
                        description: format!("XML nesting depth exceeded {MAX_XML_DEPTH} levels."),
                        attack_vector: "Deep XML recursion stack exhaustion".to_string(),
                        remediation: "Quarantine malformed XML document.".to_string(),
                    });
                    break;
                }
            }
            Ok(quick_xml::events::Event::End(_)) => {
                depth = depth.saturating_sub(1);
            }
            Ok(quick_xml::events::Event::Eof) => break,
            Err(_) => break,
            _ => {}
        }
        buf.clear();
    }

    findings
}
