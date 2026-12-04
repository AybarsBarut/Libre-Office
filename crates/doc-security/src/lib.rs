//! Active threat scanning, ZIP/XXE bomb defense, Safe-Copy sanitization, and Quarantine Vault.

pub mod guards;
pub mod magic;
pub mod sanitizer;
pub mod scanners;
pub mod vault;

use std::fs;
use std::path::Path;

use core_model::{FormatId, RiskLevel, SecurityReport, ThreatFinding, ThreatSeverity};
use sha2::{Digest, Sha256};

pub use sanitizer::sanitize_bytes;
pub use vault::{should_quarantine, QuarantineVault};

/// Computes lowercase SHA-256 hex digest of bytes.
pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

/// Scans in-memory bytes for format-specific cyber threats, bombs, macros, scripts, and polyglots.
pub fn scan_bytes(bytes: &[u8], expected_format: Option<FormatId>) -> SecurityReport {
    let sha = sha256_hex(bytes);
    let (magic, mut findings) = magic::sniff_magic(bytes, expected_format);

    if magic.is_zip {
        match guards::validate_zip_archive(bytes) {
            Ok(zip_findings) => {
                let archive_bomb_blocked = zip_findings
                    .iter()
                    .any(|f| matches!(f.category, core_model::ThreatCategory::ArchiveBomb));
                findings.extend(zip_findings);
                if !archive_bomb_blocked {
                    match expected_format {
                        Some(FormatId::Odt | FormatId::Ods | FormatId::Odp | FormatId::Odg) => {
                            findings.extend(scanners::scan_odf(bytes));
                        }
                        Some(FormatId::Epub) => {
                            if let Ok(mut arch) = zip::ZipArchive::new(std::io::Cursor::new(bytes)) {
                                let mut cum = 0u64;
                                for i in 0..arch.len() {
                                    if let Ok(mut entry) = arch.by_index(i) {
                                        let lname = entry.name().to_ascii_lowercase();
                                        if lname.ends_with(".xhtml") || lname.ends_with(".html") || lname.ends_with(".htm") {
                                            if let Ok(b) = guards::read_zip_entry_bounded(&mut entry, guards::MAX_SINGLE_ENTRY_BYTES, &mut cum) {
                                                findings.extend(scanners::scan_html(&b));
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        _ => {
                            findings.extend(scanners::scan_ooxml(bytes));
                            findings.extend(scanners::scan_odf(bytes));
                        }
                    }
                }
            }
            Err(err) => {
                findings.push(ThreatFinding {
                    id: uuid::Uuid::new_v4().to_string(),
                    code: "SEC-ZIP-CORRUPT".to_string(),
                    severity: ThreatSeverity::High,
                    category: core_model::ThreatCategory::MalformedStructure,
                    location: "zip_archive".to_string(),
                    description: err,
                    attack_vector: "Malformed container structure".to_string(),
                    remediation: "Quarantine corrupted archive.".to_string(),
                });
            }
        }
    }

    if magic.is_pdf || matches!(expected_format, Some(FormatId::Pdf)) {
        findings.extend(scanners::scan_pdf(bytes));
    }
    if magic.is_ole2 {
        findings.extend(scanners::scan_ole2(bytes));
    }
    if magic.is_rtf || matches!(expected_format, Some(FormatId::Rtf)) {
        findings.extend(scanners::scan_rtf(bytes));
    }
    if magic.is_html || matches!(expected_format, Some(FormatId::Html)) {
        findings.extend(scanners::scan_html(bytes));
    }
    if matches!(expected_format, Some(FormatId::Svg)) {
        findings.extend(scanners::scan_svg(bytes));
    }

    let risk_level = compute_risk_level(&findings);
    let quarantined = should_quarantine(risk_level);

    let mut report = SecurityReport::clean(sha, magic.detected_mime);
    report.extension_mismatch = magic.extension_mismatch;
    report.risk_level = risk_level;
    report.quarantined = quarantined;
    report.findings = findings;
    report
}

/// Scans a file on disk and optionally isolates a copy in the Quarantine Vault when High/Critical threats appear.
pub fn scan_file_and_isolate(
    path: &Path,
    expected_format: Option<FormatId>,
    vault: Option<&QuarantineVault>,
) -> Result<(Vec<u8>, SecurityReport), String> {
    let bytes = fs::read(path).map_err(|e| format!("Failed to read file '{}': {e}", path.display()))?;
    let mut report = scan_bytes(&bytes, expected_format);
    if report.quarantined {
        if let Some(v) = vault {
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "unknown".to_string());
            let entry = v.isolate(&name, Some(&path.to_string_lossy()), &bytes, &report)?;
            report.quarantine_id = Some(entry.id);
        }
    }
    Ok((bytes, report))
}

/// Produces a Safe Copy on disk by stripping all active payloads and re-scanning the output.
pub fn sanitize_file_to(
    source_bytes: &[u8],
    format: FormatId,
    dest_path: &Path,
) -> Result<(Vec<u8>, SecurityReport), String> {
    let (clean_bytes, actions) = sanitize_bytes(source_bytes, format)?;
    if let Some(parent) = dest_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create destination folder: {e}"))?;
    }
    fs::write(dest_path, &clean_bytes).map_err(|e| format!("Failed to write safe copy: {e}"))?;
    let mut report = scan_bytes(&clean_bytes, Some(format));
    report.sanitization_applied = true;
    report.sanitization_actions = actions;
    Ok((clean_bytes, report))
}

fn compute_risk_level(findings: &[ThreatFinding]) -> RiskLevel {
    let mut max = RiskLevel::Safe;
    for f in findings {
        let lvl = match f.severity {
            ThreatSeverity::Info => RiskLevel::Safe,
            ThreatSeverity::Low => RiskLevel::Low,
            ThreatSeverity::Medium => RiskLevel::Medium,
            ThreatSeverity::High => RiskLevel::High,
            ThreatSeverity::Critical => RiskLevel::Critical,
        };
        if lvl > max {
            max = lvl;
        }
    }
    max
}
