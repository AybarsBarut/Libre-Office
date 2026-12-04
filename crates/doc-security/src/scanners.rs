use std::collections::HashSet;
use std::io::{Cursor, Read};

use core_model::{ThreatCategory, ThreatFinding, ThreatSeverity};
use lopdf::{Document as LopdfDoc, Object};
use regex::Regex;
use uuid::Uuid;
use zip::ZipArchive;

use crate::guards::scan_xml_safety;

pub const DANGEROUS_URI_SCHEMES: &[&str] = &[
    "cmd:",
    "ms-msdt:",
    "powershell:",
    "javascript:",
    "vbscript:",
    "file://",
    "\\\\",
    "mhtml:",
    "search-ms:",
];

pub fn has_dangerous_uri(uri: &str) -> bool {
    let lower = uri.trim().to_ascii_lowercase();
    DANGEROUS_URI_SCHEMES.iter().any(|s| lower.starts_with(s))
}

fn ext_rel_rel_or_uri(line: &str, target: &str, ext_rel_re: &Regex) -> bool {
    ext_rel_re.is_match(line) || target.contains("://") || target.starts_with("\\\\") || has_dangerous_uri(target)
}

/// Decodes PDF `#XX` hex escapes in Name tokens (e.g. `/J#53` -> `/JS`, `/Open#41ction` -> `/OpenAction`)
/// so obfuscated PDF dictionary keys cannot evade raw-byte signature scanning.
fn decode_pdf_name_hex_escapes(raw: &str) -> String {
    let re = Regex::new(r"#([0-9A-Fa-f]{2})").expect("valid regex");
    re.replace_all(raw, |caps: &regex::Captures| {
        if let Some(hex_s) = caps.get(1).map(|m| m.as_str()) {
            if let Ok(b) = u8::from_str_radix(hex_s, 16) {
                if b.is_ascii_graphic() {
                    return (b as char).to_string();
                }
            }
        }
        caps.get(0).map(|m| m.as_str()).unwrap_or("").to_string()
    })
    .to_string()
}

/// Deep PDF scanner using panic-guarded `lopdf` object-graph inspection and hex-normalized raw byte token scanning.
pub fn scan_pdf(bytes: &[u8]) -> Vec<ThreatFinding> {
    let mut findings = Vec::new();
    let mut seen_keys: HashSet<String> = HashSet::new();

    let parse_res = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| LopdfDoc::load_mem(bytes)));
    match parse_res {
        Ok(Ok(doc)) => {
            let page_count = doc.get_pages().len();
            if page_count > 10_000 {
                findings.push(ThreatFinding {
                    id: Uuid::new_v4().to_string(),
                    code: "SEC-PDF-PAGE-BOMB".to_string(),
                    severity: ThreatSeverity::High,
                    category: ThreatCategory::ArchiveBomb,
                    location: "pdf_pages".to_string(),
                    description: format!("Excessive PDF page count ({page_count}) exceeds safety bound (10,000)."),
                    attack_vector: "PDF resource exhaustion".to_string(),
                    remediation: "Quarantine file before rendering.".to_string(),
                });
            }

            for (obj_id, obj) in &doc.objects {
                inspect_pdf_object(*obj_id, obj, &mut findings, &mut seen_keys);
            }
        }
        Err(_) => {
            findings.push(ThreatFinding {
                id: Uuid::new_v4().to_string(),
                code: "SEC-PDF-MALFORMED-PARSER".to_string(),
                severity: ThreatSeverity::High,
                category: ThreatCategory::MalformedStructure,
                location: "pdf_parser".to_string(),
                description: "Crafted PDF caused structural parser fault; quarantined under strict isolation.".to_string(),
                attack_vector: "Malformed PDF parser exploit / DoS".to_string(),
                remediation: "Do not open raw file; inspect inside sandbox only.".to_string(),
            });
        }
        Ok(Err(_)) => {}
    }

    // Fallback raw-byte scan (with PDF #XX Name hex-unescaping) catches obfuscated or malformed objects.
    let raw_lossy = String::from_utf8_lossy(bytes);
    let raw = decode_pdf_name_hex_escapes(&raw_lossy);
    let raw_checks: &[(&str, &str, ThreatSeverity, ThreatCategory, &str)] = &[
        ("/JavaScript", "SEC-PDF-JS", ThreatSeverity::Critical, ThreatCategory::ActiveScript, "Embedded PDF JavaScript action"),
        ("/JS", "SEC-PDF-JS-SHORT", ThreatSeverity::Critical, ThreatCategory::ActiveScript, "Embedded PDF /JS script payload"),
        ("/Launch", "SEC-PDF-LAUNCH", ThreatSeverity::Critical, ThreatCategory::CommandLaunch, "PDF /Launch external process execution action"),
        ("/OpenAction", "SEC-PDF-OPENACTION", ThreatSeverity::High, ThreatCategory::ActiveScript, "PDF automatic /OpenAction trigger on document open"),
        ("/AA", "SEC-PDF-AA", ThreatSeverity::High, ThreatCategory::ActiveScript, "PDF Additional-Actions (/AA) event trigger"),
        ("/XFA", "SEC-PDF-XFA", ThreatSeverity::High, ThreatCategory::ActiveScript, "Legacy XML Forms Architecture (/XFA) dynamic form"),
        ("/RichMedia", "SEC-PDF-RICHMEDIA", ThreatSeverity::High, ThreatCategory::EmbeddedExecutable, "Embedded Flash/RichMedia container"),
        ("/SubmitForm", "SEC-PDF-SUBMITFORM", ThreatSeverity::High, ThreatCategory::ExternalTemplateOrFetch, "PDF form submission action"),
        ("/ImportData", "SEC-PDF-IMPORTDATA", ThreatSeverity::High, ThreatCategory::ExternalTemplateOrFetch, "PDF external data import action"),
        ("/EmbeddedFile", "SEC-PDF-EMBEDDEDFILE", ThreatSeverity::Medium, ThreatCategory::EmbeddedExecutable, "Embedded file attachment inside PDF"),
        ("/GoToR", "SEC-PDF-GOTOR", ThreatSeverity::Medium, ThreatCategory::ExternalTemplateOrFetch, "Remote Go-To external document action"),
        ("/GoToE", "SEC-PDF-GOTOE", ThreatSeverity::Medium, ThreatCategory::EmbeddedExecutable, "Embedded Go-To action"),
    ];

    for (token, code, sev, cat, desc) in raw_checks {
        let token_re = Regex::new(&format!(r"{}\b", regex::escape(token))).expect("valid regex");
        if token_re.is_match(&raw) && !seen_keys.contains(*code) {
            seen_keys.insert((*code).to_string());
            findings.push(ThreatFinding {
                id: Uuid::new_v4().to_string(),
                code: (*code).to_string(),
                severity: *sev,
                category: *cat,
                location: "raw_pdf_stream".to_string(),
                description: (*desc).to_string(),
                attack_vector: format!("Malicious PDF dictionary key {token}"),
                remediation: "Quarantine or generate a Safe Copy stripping active PDF actions.".to_string(),
            });
        }
    }

    findings
}

fn inspect_pdf_object(
    obj_id: (u32, u16),
    obj: &Object,
    findings: &mut Vec<ThreatFinding>,
    seen_keys: &mut HashSet<String>,
) {
    match obj {
        Object::Dictionary(dict) => {
            for (k, v) in dict.iter() {
                let key = String::from_utf8_lossy(k);
                let loc = format!("obj {} {}", obj_id.0, obj_id.1);
                match key.as_ref() {
                    "JavaScript" | "JS" => push_unique(
                        findings,
                        seen_keys,
                        "SEC-PDF-JS",
                        ThreatSeverity::Critical,
                        ThreatCategory::ActiveScript,
                        &loc,
                        "Embedded PDF JavaScript payload detected.",
                        "Arbitrary JS execution inside PDF viewer",
                    ),
                    "Launch" => push_unique(
                        findings,
                        seen_keys,
                        "SEC-PDF-LAUNCH",
                        ThreatSeverity::Critical,
                        ThreatCategory::CommandLaunch,
                        &loc,
                        "PDF /Launch action attempts to execute external commands.",
                        "OS command execution via PDF Launch dictionary",
                    ),
                    "OpenAction" => push_unique(
                        findings,
                        seen_keys,
                        "SEC-PDF-OPENACTION",
                        ThreatSeverity::High,
                        ThreatCategory::ActiveScript,
                        &loc,
                        "PDF /OpenAction triggers automatically when opened.",
                        "Zero-click action execution on document open",
                    ),
                    "AA" => push_unique(
                        findings,
                        seen_keys,
                        "SEC-PDF-AA",
                        ThreatSeverity::High,
                        ThreatCategory::ActiveScript,
                        &loc,
                        "PDF Additional-Actions (/AA) dictionary detected.",
                        "Event-triggered PDF action execution",
                    ),
                    "XFA" => push_unique(
                        findings,
                        seen_keys,
                        "SEC-PDF-XFA",
                        ThreatSeverity::High,
                        ThreatCategory::ActiveScript,
                        &loc,
                        "Dynamic XFA form payload detected.",
                        "XFA scripting / parser exploit surface",
                    ),
                    "RichMedia" => push_unique(
                        findings,
                        seen_keys,
                        "SEC-PDF-RICHMEDIA",
                        ThreatSeverity::High,
                        ThreatCategory::EmbeddedExecutable,
                        &loc,
                        "PDF /RichMedia active media object detected.",
                        "Embedded active media exploit vector",
                    ),
                    "SubmitForm" | "ImportData" => push_unique(
                        findings,
                        seen_keys,
                        "SEC-PDF-SUBMITFORM",
                        ThreatSeverity::High,
                        ThreatCategory::ExternalTemplateOrFetch,
                        &loc,
                        "PDF external network form/data action detected.",
                        "Unauthorized data exfiltration or SSRF",
                    ),
                    "EmbeddedFile" | "EF" => push_unique(
                        findings,
                        seen_keys,
                        "SEC-PDF-EMBEDDEDFILE",
                        ThreatSeverity::Medium,
                        ThreatCategory::EmbeddedExecutable,
                        &loc,
                        "PDF contains embedded file attachment.",
                        "Hidden payload delivery inside PDF",
                    ),
                    "GoToR" | "GoToE" => push_unique(
                        findings,
                        seen_keys,
                        "SEC-PDF-GOTOR",
                        ThreatSeverity::Medium,
                        ThreatCategory::ExternalTemplateOrFetch,
                        &loc,
                        "PDF remote/embedded navigation action detected.",
                        "External file or UNC NTLM leak trigger",
                    ),
                    "URI" => {
                        if let Ok(raw_uri) = v.as_str() {
                            let uri = String::from_utf8_lossy(raw_uri);
                            if has_dangerous_uri(&uri) {
                                push_unique(
                                    findings,
                                    seen_keys,
                                    "SEC-PDF-DANGEROUS-URI",
                                    ThreatSeverity::Critical,
                                    ThreatCategory::CommandLaunch,
                                    &loc,
                                    &format!("Dangerous URI scheme in PDF: {}", uri),
                                    "Protocol handler / UNC NTLM credential theft / command execution",
                                );
                            }
                        }
                    }
                    _ => {}
                }
                inspect_pdf_object(obj_id, v, findings, seen_keys);
            }
        }
        Object::Array(arr) => {
            for item in arr {
                inspect_pdf_object(obj_id, item, findings, seen_keys);
            }
        }
        Object::Stream(stream) => {
            for (k, v) in stream.dict.iter() {
                let key = String::from_utf8_lossy(k);
                if key == "JavaScript" || key == "JS" || key == "EmbeddedFile" {
                    let loc = format!("stream {} {}", obj_id.0, obj_id.1);
                    push_unique(
                        findings,
                        seen_keys,
                        "SEC-PDF-JS",
                        ThreatSeverity::Critical,
                        ThreatCategory::ActiveScript,
                        &loc,
                        "Active PDF stream payload detected.",
                        "Embedded PDF active payload",
                    );
                }
                inspect_pdf_object(obj_id, v, findings, seen_keys);
            }
        }
        _ => {}
    }
}

#[allow(clippy::too_many_arguments)]
fn push_unique(
    findings: &mut Vec<ThreatFinding>,
    seen: &mut HashSet<String>,
    code: &str,
    severity: ThreatSeverity,
    category: ThreatCategory,
    location: &str,
    description: &str,
    attack_vector: &str,
) {
    let dedup_key = format!("{code}::{location}");
    if !seen.insert(dedup_key) {
        return;
    }
    seen.insert(code.to_string());
    findings.push(ThreatFinding {
        id: Uuid::new_v4().to_string(),
        code: code.to_string(),
        severity,
        category,
        location: location.to_string(),
        description: description.to_string(),
        attack_vector: attack_vector.to_string(),
        remediation: "Quarantine file or open a Safe Copy with active payloads stripped.".to_string(),
    });
}

/// Scans OOXML containers (.docx/.docm/.xlsx/.xlsm/.pptx/.pptm) for macros, DDE, external templates, XXE, and ActiveX.
pub fn scan_ooxml(bytes: &[u8]) -> Vec<ThreatFinding> {
    let mut findings = Vec::new();
    let Ok(mut archive) = ZipArchive::new(Cursor::new(bytes)) else {
        return findings;
    };

    let dde_re = Regex::new(r"(?i)\b(DDEAUTO|DDE|INCLUDEPICTURE|INCLUDETEXT)\b").expect("valid regex");
    let ext_rel_re = Regex::new(r#"(?i)TargetMode\s*=\s*["']External["']"#).expect("valid regex");
    let target_re = Regex::new(r#"(?i)Target\s*=\s*["']([^"']+)["']"#).expect("valid regex");
    let rel_type_re = Regex::new(r#"(?i)Type\s*=\s*["']([^"']+)["']"#).expect("valid regex");

    for i in 0..archive.len() {
        let Ok(mut file) = archive.by_index(i) else { continue };
        let name = file.name().to_string();
        let lower_name = name.to_ascii_lowercase();

        if lower_name.ends_with("vbaproject.bin") || lower_name.ends_with("vbadata.xml") {
            findings.push(ThreatFinding {
                id: Uuid::new_v4().to_string(),
                code: "SEC-OOXML-VBA".to_string(),
                severity: ThreatSeverity::Critical,
                category: ThreatCategory::MacroPayload,
                location: name.clone(),
                description: "VBA macro project binary detected inside OOXML package.".to_string(),
                attack_vector: "Arbitrary VBA macro execution".to_string(),
                remediation: "Macros are blocked. Use Safe Copy to strip vbaProject.bin cleanly.".to_string(),
            });
            continue;
        }

        if lower_name.contains("activex/") {
            findings.push(ThreatFinding {
                id: Uuid::new_v4().to_string(),
                code: "SEC-OOXML-ACTIVEX".to_string(),
                severity: ThreatSeverity::Critical,
                category: ThreatCategory::EmbeddedExecutable,
                location: name.clone(),
                description: "Embedded ActiveX control detected inside OOXML package.".to_string(),
                attack_vector: "COM/ActiveX native code execution".to_string(),
                remediation: "Strip ActiveX control directory via Safe Copy.".to_string(),
            });
            continue;
        }

        if lower_name.contains("macrosheets/") {
            findings.push(ThreatFinding {
                id: Uuid::new_v4().to_string(),
                code: "SEC-OOXML-XLM".to_string(),
                severity: ThreatSeverity::Critical,
                category: ThreatCategory::MacroPayload,
                location: name.clone(),
                description: "Excel 4.0 XLM macrosheet detected.".to_string(),
                attack_vector: "Legacy XLM 4.0 macro execution".to_string(),
                remediation: "Strip macrosheets directory via Safe Copy.".to_string(),
            });
            continue;
        }

        if lower_name.contains("embeddings/") {
            let mut buf = Vec::new();
            let _ = file.by_ref().take(65536).read_to_end(&mut buf);
            let is_exec = buf.starts_with(b"MZ") || buf.starts_with(b"\x7fELF") || buf.windows(4).any(|w| w == b"cmd." || w == b".exe");
            findings.push(ThreatFinding {
                id: Uuid::new_v4().to_string(),
                code: "SEC-OOXML-EMBED".to_string(),
                severity: if is_exec { ThreatSeverity::Critical } else { ThreatSeverity::High },
                category: ThreatCategory::EmbeddedExecutable,
                location: name.clone(),
                description: "Embedded OLE/binary package object inside OOXML archive.".to_string(),
                attack_vector: "Embedded OLE/PE payload drop".to_string(),
                remediation: "Remove embedded binary packages via Safe Copy.".to_string(),
            });
            continue;
        }

        if lower_name.ends_with(".xml") || lower_name.ends_with(".rels") {
            let mut xml_bytes = Vec::new();
            let _ = file.by_ref().take(8 * 1024 * 1024).read_to_end(&mut xml_bytes);
            findings.extend(scan_xml_safety(&xml_bytes, &name));
            let text = String::from_utf8_lossy(&xml_bytes);

            if lower_name.ends_with(".xml") && dde_re.is_match(&text) {
                findings.push(ThreatFinding {
                    id: Uuid::new_v4().to_string(),
                    code: "SEC-OOXML-DDE".to_string(),
                    severity: ThreatSeverity::Critical,
                    category: ThreatCategory::DdeFieldInjection,
                    location: name.clone(),
                    description: "DDE/DDEAUTO or external INCLUDE field instruction detected.".to_string(),
                    attack_vector: "Dynamic Data Exchange command injection".to_string(),
                    remediation: "Strip field instruction payloads via Safe Copy.".to_string(),
                });
            }

            if lower_name.ends_with(".rels") {
                for line in text.split('<') {
                    if line.to_ascii_lowercase().starts_with("relationship") {
                        let target = target_re.captures(line).and_then(|c| c.get(1)).map(|m| m.as_str()).unwrap_or("");
                        let rel_type = rel_type_re.captures(line).and_then(|c| c.get(1)).map(|m| m.as_str()).unwrap_or("");
                        let is_external = ext_rel_rel_or_uri(line, target, &ext_rel_re);
                        let is_follina_or_template = (is_external
                            && (rel_type.to_ascii_lowercase().contains("attachedtemplate")
                                || rel_type.to_ascii_lowercase().contains("oleobject")
                                || rel_type.to_ascii_lowercase().contains("frame")))
                            || has_dangerous_uri(target);
                        if is_follina_or_template {
                            findings.push(ThreatFinding {
                                id: Uuid::new_v4().to_string(),
                                code: "SEC-OOXML-EXT-TEMPLATE".to_string(),
                                severity: ThreatSeverity::Critical,
                                category: ThreatCategory::ExternalTemplateOrFetch,
                                location: name.clone(),
                                description: format!("Dangerous external relationship target '{target}' detected (remote template / Follina vector)."),
                                attack_vector: "Remote template injection / CVE-2017-0199 / Follina ms-msdt".to_string(),
                                remediation: "Strip external template and OLE relationship entries via Safe Copy.".to_string(),
                            });
                        } else if target.starts_with("http://") || target.starts_with("https://") {
                            findings.push(ThreatFinding {
                                id: Uuid::new_v4().to_string(),
                                code: "SEC-OOXML-EXT-LINK".to_string(),
                                severity: ThreatSeverity::Low,
                                category: ThreatCategory::ExternalTemplateOrFetch,
                                location: name.clone(),
                                description: format!("External link '{target}' blocked from automatic network fetch."),
                                attack_vector: "Tracking pixel / external network beacon".to_string(),
                                remediation: "External network fetches remain blocked by Libre-Office.".to_string(),
                            });
                        }
                    }
                }
            }
        }
    }

    findings
}

/// Scans legacy OLE2 (.doc, .xls, .ppt) compound binary files.
pub fn scan_ole2(bytes: &[u8]) -> Vec<ThreatFinding> {
    let mut findings = Vec::new();
    let Ok(mut comp) = cfb::CompoundFile::open(Cursor::new(bytes)) else {
        return findings;
    };

    let entries: Vec<(String, bool, u64)> = comp
        .walk()
        .map(|e| (e.path().to_string_lossy().to_string(), e.is_stream(), e.len()))
        .collect();

    for (path, is_stream, len) in entries {
        let lower = path.to_ascii_lowercase();
        if lower.contains("vba") || lower.contains("macros") || lower.contains("_vba_project") {
            findings.push(ThreatFinding {
                id: Uuid::new_v4().to_string(),
                code: "SEC-OLE2-VBA".to_string(),
                severity: ThreatSeverity::Critical,
                category: ThreatCategory::MacroPayload,
                location: path.clone(),
                description: format!("Legacy OLE2 VBA macro storage detected at '{path}'."),
                attack_vector: "OLE2 VBA macro execution".to_string(),
                remediation: "Quarantine binary file and export text/layout cleanly to .docx or .pdf.".to_string(),
            });
        }
        if lower.contains("ole10native") || lower.contains("objectpool") {
            findings.push(ThreatFinding {
                id: Uuid::new_v4().to_string(),
                code: "SEC-OLE2-OBJECT".to_string(),
                severity: ThreatSeverity::High,
                category: ThreatCategory::EmbeddedExecutable,
                location: path.clone(),
                description: format!("Embedded OLE10Native / ObjectPool stream detected at '{path}'."),
                attack_vector: "Embedded OLE package drop or Equation Editor exploit".to_string(),
                remediation: "Quarantine and convert text/layout without embedded OLE streams.".to_string(),
            });
        }
        if is_stream && len > 0 && len < 4 * 1024 * 1024 {
            if let Ok(mut s) = comp.open_stream(&path) {
                let mut buf = Vec::new();
                if s.read_to_end(&mut buf).is_ok() {
                    if buf.windows(3).any(|w| w == b"DDE") && buf.windows(4).any(|w| w == b"cmd " || w == b".exe") {
                        findings.push(ThreatFinding {
                            id: Uuid::new_v4().to_string(),
                            code: "SEC-OLE2-DDE".to_string(),
                            severity: ThreatSeverity::High,
                            category: ThreatCategory::DdeFieldInjection,
                            location: path.clone(),
                            description: "Potential DDE command payload inside OLE2 stream.".to_string(),
                            attack_vector: "DDE command execution".to_string(),
                            remediation: "Open via Safe Copy conversion.".to_string(),
                        });
                    }
                    // Equation.3 CLSID: 02 CE 02 00 00 00 00 00 C0 00 00 00 00 00 00 46
                    let eq_clsid: [u8; 16] = [0x02, 0xCE, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46];
                    if buf.windows(16).any(|w| w == eq_clsid) {
                        findings.push(ThreatFinding {
                            id: Uuid::new_v4().to_string(),
                            code: "SEC-OLE2-EQ3".to_string(),
                            severity: ThreatSeverity::Critical,
                            category: ThreatCategory::EmbeddedExecutable,
                            location: path.clone(),
                            description: "Equation Editor 3.0 CLSID detected (CVE-2017-11882 / CVE-2018-0802 target).".to_string(),
                            attack_vector: "Legacy Equation Editor stack overflow".to_string(),
                            remediation: "Quarantine immediately; Equation Editor objects are never executed.".to_string(),
                        });
                    }
                }
            }
        }
    }

    findings
}

/// Scans ODF containers (.odt, .ods, .odp) for scripts, event listeners, and unsafe links.
pub fn scan_odf(bytes: &[u8]) -> Vec<ThreatFinding> {
    let mut findings = Vec::new();
    let Ok(mut archive) = ZipArchive::new(Cursor::new(bytes)) else {
        return findings;
    };

    for i in 0..archive.len() {
        let Ok(mut file) = archive.by_index(i) else { continue };
        let name = file.name().to_string();
        let lower = name.to_ascii_lowercase();

        if lower.starts_with("basic/") || lower.starts_with("scripts/") {
            findings.push(ThreatFinding {
                id: Uuid::new_v4().to_string(),
                code: "SEC-ODF-SCRIPTS-DIR".to_string(),
                severity: ThreatSeverity::Critical,
                category: ThreatCategory::MacroPayload,
                location: name.clone(),
                description: format!("ODF script library entry '{name}' detected."),
                attack_vector: "StarBasic / Python / JavaScript macro execution".to_string(),
                remediation: "Strip Basic/ and Scripts/ via Safe Copy.".to_string(),
            });
            continue;
        }

        if lower.ends_with(".xml") {
            let mut buf = Vec::new();
            let _ = file.by_ref().take(8 * 1024 * 1024).read_to_end(&mut buf);
            findings.extend(scan_xml_safety(&buf, &name));
            let text = String::from_utf8_lossy(&buf);
            if text.contains("<office:scripts") || text.contains("<script:event-listener") || text.contains("svg:script") || text.contains("<script") {
                findings.push(ThreatFinding {
                    id: Uuid::new_v4().to_string(),
                    code: "SEC-ODF-EVENT-SCRIPT".to_string(),
                    severity: ThreatSeverity::High,
                    category: ThreatCategory::ActiveScript,
                    location: name.clone(),
                    description: "Embedded script or event-listener XML node detected in ODF document.".to_string(),
                    attack_vector: "Document event script execution".to_string(),
                    remediation: "Strip <office:scripts> and <script:event-listener> nodes via Safe Copy.".to_string(),
                });
            }
            if text.contains("javascript:") || text.contains("ms-msdt:") {
                findings.push(ThreatFinding {
                    id: Uuid::new_v4().to_string(),
                    code: "SEC-ODF-DANGEROUS-HREF".to_string(),
                    severity: ThreatSeverity::High,
                    category: ThreatCategory::CommandLaunch,
                    location: name.clone(),
                    description: "Dangerous protocol URI detected in ODF document.".to_string(),
                    attack_vector: "URI command or script execution".to_string(),
                    remediation: "Strip unsafe URI targets via Safe Copy.".to_string(),
                });
            }
        }
    }

    findings
}

/// Scans RTF documents for embedded OLE objects, DDE fields, and Equation Editor payloads.
pub fn scan_rtf(bytes: &[u8]) -> Vec<ThreatFinding> {
    let mut findings = Vec::new();
    let text = String::from_utf8_lossy(bytes);
    let lower = text.to_ascii_lowercase();

    if lower.contains("\\object") || lower.contains("\\objdata") || lower.contains("\\objautlink") {
        let is_eq = lower.contains("equation.3") || lower.contains("package");
        findings.push(ThreatFinding {
            id: Uuid::new_v4().to_string(),
            code: "SEC-RTF-OBJDATA".to_string(),
            severity: if is_eq { ThreatSeverity::Critical } else { ThreatSeverity::High },
            category: ThreatCategory::EmbeddedExecutable,
            location: "rtf_object_block".to_string(),
            description: "Embedded RTF \\object / \\objdata payload detected.".to_string(),
            attack_vector: "RTF OLE object / Equation Editor / Package drop".to_string(),
            remediation: "Strip \\object and \\objdata blocks via Safe Copy.".to_string(),
        });
    }

    if lower.contains("ddeauto") || lower.contains("ms-msdt:") || (lower.contains("\\fldinst") && lower.contains("dde")) {
        findings.push(ThreatFinding {
            id: Uuid::new_v4().to_string(),
            code: "SEC-RTF-DDE".to_string(),
            severity: ThreatSeverity::Critical,
            category: ThreatCategory::DdeFieldInjection,
            location: "rtf_field".to_string(),
            description: "RTF field contains DDE or dangerous protocol directive.".to_string(),
            attack_vector: "RTF DDE / remote payload trigger".to_string(),
            remediation: "Strip active RTF fields via Safe Copy.".to_string(),
        });
    }

    findings
}

/// Scans HTML documents for executable scripts, inline event handlers, frames, and dangerous URIs.
pub fn scan_html(bytes: &[u8]) -> Vec<ThreatFinding> {
    let mut findings = Vec::new();
    let text = String::from_utf8_lossy(bytes);
    let script_re = Regex::new(r"(?i)<\s*script\b").expect("valid regex");
    let event_re = Regex::new(r"(?i)\bon[a-z]+\s*=").expect("valid regex");
    let frame_re = Regex::new(r"(?i)<\s*(iframe|object|embed|applet)\b").expect("valid regex");
    let uri_re = Regex::new(r"(?i)(javascript:|vbscript:|data:text/html)").expect("valid regex");

    if script_re.is_match(&text) {
        findings.push(ThreatFinding {
            id: Uuid::new_v4().to_string(),
            code: "SEC-HTML-SCRIPT".to_string(),
            severity: ThreatSeverity::Critical,
            category: ThreatCategory::ActiveScript,
            location: "html_dom".to_string(),
            description: "Executable <script> element detected in HTML document.".to_string(),
            attack_vector: "Active JavaScript execution / XSS".to_string(),
            remediation: "Strip script tags before rendering or editing.".to_string(),
        });
    }
    if event_re.is_match(&text) {
        findings.push(ThreatFinding {
            id: Uuid::new_v4().to_string(),
            code: "SEC-HTML-EVENT".to_string(),
            severity: ThreatSeverity::High,
            category: ThreatCategory::ActiveScript,
            location: "html_attributes".to_string(),
            description: "Inline DOM event handler (on*=) detected in HTML document.".to_string(),
            attack_vector: "Event-handler script execution".to_string(),
            remediation: "Strip inline event handler attributes.".to_string(),
        });
    }
    if frame_re.is_match(&text) || uri_re.is_match(&text) {
        findings.push(ThreatFinding {
            id: Uuid::new_v4().to_string(),
            code: "SEC-HTML-ACTIVE-TAG".to_string(),
            severity: ThreatSeverity::High,
            category: ThreatCategory::ExternalTemplateOrFetch,
            location: "html_embed".to_string(),
            description: "Embedded frame/object tag or executable URI scheme detected in HTML.".to_string(),
            attack_vector: "Frame injection or protocol handler invocation".to_string(),
            remediation: "Sanitize HTML into clean static markup.".to_string(),
        });
    }

    findings
}

/// Scans SVG vector files for scripts, foreignObject HTML payloads, DOM event handlers, XXE, and script URIs.
pub fn scan_svg(bytes: &[u8]) -> Vec<ThreatFinding> {
    let mut findings = crate::guards::scan_xml_safety(bytes, "svg_root");
    findings.extend(scan_html(bytes));
    let text = String::from_utf8_lossy(bytes);
    let foreign_re = Regex::new(r"(?i)<\s*foreignobject\b").expect("valid regex");
    if foreign_re.is_match(&text) {
        findings.push(ThreatFinding {
            id: Uuid::new_v4().to_string(),
            code: "SEC-SVG-FOREIGNOBJECT".to_string(),
            severity: ThreatSeverity::High,
            category: ThreatCategory::ActiveScript,
            location: "svg_dom".to_string(),
            description: "Embedded <foreignObject> element detected in SVG drawing.".to_string(),
            attack_vector: "HTML/script injection inside SVG foreignObject".to_string(),
            remediation: "Strip <foreignObject> elements via Safe Copy.".to_string(),
        });
    }
    findings
}
