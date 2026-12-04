use core_model::{FormatId, ThreatCategory, ThreatFinding, ThreatSeverity};
use uuid::Uuid;

#[derive(Debug, Clone)]
pub struct MagicAnalysis {
    pub detected_mime: String,
    pub is_zip: bool,
    pub is_pdf: bool,
    pub is_ole2: bool,
    pub is_rtf: bool,
    pub is_html: bool,
    pub is_executable_or_script: bool,
    pub extension_mismatch: bool,
}

/// Inspects file header magic bytes to detect disguised executables, polyglots, and extension mismatches.
pub fn sniff_magic(bytes: &[u8], expected_format: Option<FormatId>) -> (MagicAnalysis, Vec<ThreatFinding>) {
    let mut findings = Vec::new();
    let trimmed = skip_leading_ws(bytes);

    let is_pe = bytes.starts_with(b"MZ");
    let is_elf = bytes.starts_with(b"\x7fELF");
    let is_macho = bytes.starts_with(b"\xCF\xFA\xED\xFE") || bytes.starts_with(b"\xFE\xED\xFA\xCF");
    let is_shebang = trimmed.starts_with(b"#!");
    let is_zip = bytes.starts_with(b"PK\x03\x04") || bytes.starts_with(b"PK\x05\x06");
    let is_pdf = bytes.windows(5).take(1024).any(|w| w == b"%PDF-");
    let is_ole2 = bytes.starts_with(b"\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1");
    let is_rtf = trimmed.starts_with(b"{\\rtf");
    let lower_head = String::from_utf8_lossy(&trimmed[..trimmed.len().min(512)]).to_ascii_lowercase();
    let is_html = lower_head.contains("<!doctype html") || lower_head.contains("<html") || lower_head.contains("<script");
    let is_svg = lower_head.contains("<svg");

    let is_executable_or_script = is_pe || is_elf || is_macho || is_shebang;

    let detected_mime = if is_pe {
        "application/vnd.microsoft.portable-executable"
    } else if is_elf || is_macho {
        "application/x-executable"
    } else if is_pdf {
        "application/pdf"
    } else if is_zip {
        "application/zip"
    } else if is_ole2 {
        "application/x-ole-storage"
    } else if is_rtf {
        "application/rtf"
    } else if is_svg && !is_html {
        "image/svg+xml"
    } else if is_html {
        "text/html"
    } else {
        "text/plain"
    }
    .to_string();

    if is_executable_or_script {
        findings.push(ThreatFinding {
            id: Uuid::new_v4().to_string(),
            code: "SEC-MAGIC-EXEC".to_string(),
            severity: ThreatSeverity::Critical,
            category: ThreatCategory::EmbeddedExecutable,
            location: "file_header[0..8]".to_string(),
            description: format!("Native executable or script header detected ({}) instead of an office document.", detected_mime),
            attack_vector: "Disguised binary execution / extension spoofing".to_string(),
            remediation: "File quarantined immediately. Do not execute or trust this payload.".to_string(),
        });
    }

    // Detect polyglot files (e.g., ZIP/PE disguised as PDF or PDF appended after another header).
    if is_pdf && !bytes.starts_with(b"%PDF-") && (is_zip || is_ole2 || is_pe) {
        findings.push(ThreatFinding {
            id: Uuid::new_v4().to_string(),
            code: "SEC-POLYGLOT-PDF".to_string(),
            severity: ThreatSeverity::High,
            category: ThreatCategory::PolyglotOrDisguisedMime,
            location: "file_header".to_string(),
            description: "Polyglot header detected: %PDF- signature appears after non-PDF container bytes.".to_string(),
            attack_vector: "Multi-parser polyglot confusion attack".to_string(),
            remediation: "Quarantine file and rebuild into a canonical single-format Safe Copy.".to_string(),
        });
    }

    let extension_mismatch = match expected_format {
        Some(FormatId::Pdf) => !is_pdf && !bytes.is_empty(),
        Some(FormatId::Docx | FormatId::Docm | FormatId::Dotx | FormatId::Odt | FormatId::Xlsx | FormatId::Xlsm | FormatId::Ods | FormatId::Pptx | FormatId::Pptm | FormatId::Odp | FormatId::Odg | FormatId::Epub) => !is_zip && !bytes.is_empty(),
        Some(FormatId::Svg) => !is_svg && !bytes.is_empty(),
        Some(FormatId::Doc | FormatId::Xls | FormatId::Ppt) => !is_ole2 && !bytes.is_empty(),
        Some(FormatId::Rtf) => !is_rtf && !bytes.is_empty(),
        _ => false,
    };

    if extension_mismatch && !is_executable_or_script {
        findings.push(ThreatFinding {
            id: Uuid::new_v4().to_string(),
            code: "SEC-EXT-MISMATCH".to_string(),
            severity: ThreatSeverity::Medium,
            category: ThreatCategory::PolyglotOrDisguisedMime,
            location: "file_header".to_string(),
            description: format!(
                "File extension ({}) does not match detected container signature ({}).",
                expected_format.map(|f| f.extension()).unwrap_or("unknown"),
                detected_mime
            ),
            attack_vector: "MIME confusion / extension spoofing".to_string(),
            remediation: "Verify origin before trusting format interpretation.".to_string(),
        });
    }

    (
        MagicAnalysis {
            detected_mime,
            is_zip,
            is_pdf,
            is_ole2,
            is_rtf,
            is_html,
            is_executable_or_script,
            extension_mismatch,
        },
        findings,
    )
}

fn skip_leading_ws(bytes: &[u8]) -> &[u8] {
    let mut i = 0;
    if bytes.starts_with(b"\xEF\xBB\xBF") {
        i = 3;
    }
    while i < bytes.len() && bytes[i].is_ascii_whitespace() {
        i += 1;
    }
    &bytes[i..]
}
