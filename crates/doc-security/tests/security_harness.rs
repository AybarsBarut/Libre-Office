use std::io::{Cursor, Write};

use core_model::{FormatId, RiskLevel};
use doc_security::{sanitize_bytes, scan_bytes, QuarantineVault};
use lopdf::{dictionary, Document as LopdfDoc, Object, Stream};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

fn build_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut cur = Cursor::new(Vec::new());
    {
        let mut w = ZipWriter::new(&mut cur);
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        for (name, data) in entries {
            w.start_file(*name, opts).unwrap();
            w.write_all(data).unwrap();
        }
        w.finish().unwrap();
    }
    cur.into_inner()
}

fn build_malicious_pdf() -> Vec<u8> {
    let mut doc = LopdfDoc::with_version("1.7");
    let pages_id = doc.new_object_id();
    let content_id = doc.add_object(Stream::new(dictionary! {}, b"BT /F1 12 Tf 72 720 Td (SafeText) Tj ET".to_vec()));
    let page_id = doc.add_object(dictionary! {
        "Type" => "Page",
        "Parent" => pages_id,
        "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
        "Contents" => content_id,
    });
    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Count" => 1,
            "Kids" => vec![page_id.into()],
        }),
    );
    let js_action = doc.add_object(dictionary! {
        "Type" => "Action",
        "S" => "JavaScript",
        "JS" => Object::string_literal("app.alert('pwned');"),
    });
    let launch_action = doc.add_object(dictionary! {
        "Type" => "Action",
        "S" => "Launch",
        "F" => Object::string_literal("cmd.exe"),
    });
    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
        "OpenAction" => js_action,
        "AA" => dictionary! { "O" => launch_action },
    });
    doc.trailer.set("Root", catalog_id);
    let mut out = Vec::new();
    doc.save_to(&mut out).unwrap();
    out
}

#[test]
fn detects_and_sanitizes_malicious_pdf() {
    let evil_pdf = build_malicious_pdf();
    let report = scan_bytes(&evil_pdf, Some(FormatId::Pdf));
    assert!(report.quarantined, "Malicious PDF must be quarantined");
    assert_eq!(report.risk_level, RiskLevel::Critical);
    assert!(report.findings.iter().any(|f| f.code == "SEC-PDF-JS"));
    assert!(report.findings.iter().any(|f| f.code == "SEC-PDF-LAUNCH"));
    assert!(report.findings.iter().any(|f| f.code == "SEC-PDF-OPENACTION"));

    let (clean_pdf, actions) = sanitize_bytes(&evil_pdf, FormatId::Pdf).unwrap();
    assert!(!actions.is_empty());
    let rescan = scan_bytes(&clean_pdf, Some(FormatId::Pdf));
    assert!(!rescan.quarantined, "Sanitized PDF should no longer trigger quarantine: {:?}", rescan.findings);
    assert_eq!(rescan.risk_level, RiskLevel::Safe);
}

#[test]
fn detects_and_sanitizes_ooxml_vba_dde_follina_xxe() {
    let rels = br#"<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/attachedTemplate" Target="ms-msdt:/id PCWDiagnostic /skip force" TargetMode="External"/></Relationships>"#;
    let doc_xml = br#"<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:instrText>DDEAUTO c:\\windows\\system32\\cmd.exe "/c calc"</w:instrText></w:r></w:p><w:p><w:r><w:t>Benign text</w:t></w:r></w:p></w:body></w:document>"#;
    let ct = br#"<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.ms-word.document.macroEnabled.main+xml"/></Types>"#;

    let evil_docm = build_zip(&[
        ("[Content_Types].xml", ct),
        ("word/_rels/document.xml.rels", rels),
        ("word/document.xml", doc_xml),
        ("word/vbaProject.bin", b"MZ\x90\x00FAKE_VBA"),
        ("word/activeX/activeX1.bin", b"ACTIVEX_PAYLOAD"),
    ]);

    let report = scan_bytes(&evil_docm, Some(FormatId::Docm));
    assert!(report.quarantined);
    assert!(report.findings.iter().any(|f| f.code == "SEC-OOXML-VBA"));
    assert!(report.findings.iter().any(|f| f.code == "SEC-OOXML-ACTIVEX"));
    assert!(report.findings.iter().any(|f| f.code == "SEC-OOXML-DDE"));
    assert!(report.findings.iter().any(|f| f.code == "SEC-OOXML-EXT-TEMPLATE"));
    assert!(report.findings.iter().any(|f| f.code == "SEC-XML-XXE"));

    let (clean_docx, actions) = sanitize_bytes(&evil_docm, FormatId::Docm).unwrap();
    assert!(!actions.is_empty());
    let rescan = scan_bytes(&clean_docx, Some(FormatId::Docx));
    assert!(!rescan.quarantined, "Sanitized OOXML must be clean: {:?}", rescan.findings);
    let clean_str = String::from_utf8_lossy(&clean_docx);
    assert!(!clean_str.contains("ms-msdt:"));
}

#[test]
fn detects_disguised_executable_and_polyglot() {
    let pe_as_docx = b"MZ\x90\x00\x03\x00\x00\x00FAKE_PE_HEADER";
    let r1 = scan_bytes(pe_as_docx, Some(FormatId::Docx));
    assert!(r1.quarantined);
    assert_eq!(r1.risk_level, RiskLevel::Critical);
    assert!(r1.findings.iter().any(|f| f.code == "SEC-MAGIC-EXEC"));

    let polyglot = b"PK\x03\x04SOME_ZIP_DATA%PDF-1.7\n";
    let r2 = scan_bytes(polyglot, Some(FormatId::Pdf));
    assert!(r2.findings.iter().any(|f| f.code == "SEC-POLYGLOT-PDF"));
}

#[test]
fn detects_zip_slip_and_odf_scripts() {
    let evil_zip = build_zip(&[
        ("mimetype", b"application/vnd.oasis.opendocument.text"),
        ("../../Windows/System32/evil.dll", b"PAYLOAD"),
        ("Basic/Standard/Module1.xba", b"<script:module>Shell(\"cmd\")</script:module>"),
        ("content.xml", br#"<office:document-content><office:scripts><office:script/></office:scripts></office:document-content>"#),
    ]);
    let report = scan_bytes(&evil_zip, Some(FormatId::Odt));
    assert!(report.quarantined);
    assert!(report.findings.iter().any(|f| f.code == "SEC-ZIP-SLIP"));
    assert!(report.findings.iter().any(|f| f.code == "SEC-ODF-SCRIPTS-DIR"));
    assert!(report.findings.iter().any(|f| f.code == "SEC-ODF-EVENT-SCRIPT"));

    let (clean_odt, _) = sanitize_bytes(&evil_zip, FormatId::Odt).unwrap();
    let rescan = scan_bytes(&clean_odt, Some(FormatId::Odt));
    assert!(!rescan.quarantined, "Sanitized ODT must be clean: {:?}", rescan.findings);
}

#[test]
fn detects_and_sanitizes_rtf_and_html_threats() {
    let evil_rtf = br#"{\rtf1\ansi {\*\object\objemb{\*\objclass Equation.3}{\*\objdata 01050000}} Hello World}"#;
    let r_rtf = scan_bytes(evil_rtf, Some(FormatId::Rtf));
    assert!(r_rtf.quarantined);
    assert!(r_rtf.findings.iter().any(|f| f.code == "SEC-RTF-OBJDATA"));

    let (clean_rtf, _) = sanitize_bytes(evil_rtf, FormatId::Rtf).unwrap();
    let rescan_rtf = scan_bytes(&clean_rtf, Some(FormatId::Rtf));
    assert!(!rescan_rtf.quarantined);
    assert!(String::from_utf8_lossy(&clean_rtf).contains("Hello World"));

    let evil_html = br#"<html><body onload="fetch('http://evil')"><script>alert(1)</script><p>Safe</p></body></html>"#;
    let r_html = scan_bytes(evil_html, Some(FormatId::Html));
    assert!(r_html.quarantined);
    let (clean_html, _) = sanitize_bytes(evil_html, FormatId::Html).unwrap();
    let rescan_html = scan_bytes(&clean_html, Some(FormatId::Html));
    assert!(!rescan_html.quarantined);
    assert!(String::from_utf8_lossy(&clean_html).contains("Safe"));
}

#[test]
fn detects_ole2_vba_and_equation3() {
    let mut cur = Cursor::new(Vec::new());
    {
        let mut comp = cfb::CompoundFile::create(&mut cur).unwrap();
        comp.create_storage("/Macros").unwrap();
        let mut s = comp.create_stream("/Macros/VBA").unwrap();
        let mut payload = vec![0u8; 32];
        payload[4..20].copy_from_slice(&[0x02, 0xCE, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46]);
        s.write_all(&payload).unwrap();
    }
    let bytes = cur.into_inner();
    let report = scan_bytes(&bytes, Some(FormatId::Doc));
    assert!(report.quarantined);
    assert!(report.findings.iter().any(|f| f.code == "SEC-OLE2-VBA"));
    assert!(report.findings.iter().any(|f| f.code == "SEC-OLE2-EQ3"));
}

#[test]
fn quarantine_vault_roundtrip() {
    let dir = std::env::temp_dir().join(format!("lo-vault-test-{}", uuid::Uuid::new_v4()));
    let vault = QuarantineVault::new(&dir).unwrap();
    let payload = b"MZ_BAD_FILE";
    let report = scan_bytes(payload, Some(FormatId::Docx));
    let entry = vault.isolate("invoice.docx", None, payload, &report).unwrap();
    let listed = vault.list().unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].id, entry.id);
    assert!(vault.delete(&entry.id).unwrap());
    assert!(vault.list().unwrap().is_empty());
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn detects_pdf_hex_name_obfuscation_and_implicit_external_rels() {
    let obf_pdf = b"%PDF-1.7\n1 0 obj << /Type /Catalog /Open#41ction << /S /J#53 /JS (app.alert(1)) >> >> endobj";
    let r = scan_bytes(obf_pdf, Some(FormatId::Pdf));
    assert!(r.quarantined, "Obfuscated PDF /Open#41ction + /J#53 must be quarantined");
    assert!(r.findings.iter().any(|f| f.code == "SEC-PDF-JS-SHORT" || f.code == "SEC-PDF-JS"));

    let implicit_rels = br#"<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/attachedTemplate" Target="ms-msdt:/id PCWDiagnostic"/></Relationships>"#;
    let doc_xml = br#"<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Test</w:t></w:r></w:p></w:body></w:document>"#;
    let zip_bytes = build_zip(&[
        ("word/_rels/document.xml.rels", implicit_rels),
        ("word/document.xml", doc_xml),
    ]);
    let r2 = scan_bytes(&zip_bytes, Some(FormatId::Docx));
    assert!(r2.quarantined);
    assert!(r2.findings.iter().any(|f| f.code == "SEC-OOXML-EXT-TEMPLATE"));
}

#[test]
fn defeats_nested_html_and_escaped_rtf_bypasses() {
    let nested_html = br#"<html><body><scr<script>ipt>alert(1)</script><svg/onload=fetch('http://evil')><p>Safe</p></body></html>"#;
    let (clean_html, _) = sanitize_bytes(nested_html, FormatId::Html).unwrap();
    let clean_str = String::from_utf8_lossy(&clean_html).to_ascii_lowercase();
    assert!(!clean_str.contains("<script"));
    assert!(!clean_str.contains("onload"));
    assert!(clean_str.contains("safe"));

    let escaped_rtf = br#"{\rtf1\ansi {\*\object\objdata 0102\{34\}} SafeText}"#;
    let (clean_rtf, _) = sanitize_bytes(escaped_rtf, FormatId::Rtf).unwrap();
    let rtf_str = String::from_utf8_lossy(&clean_rtf);
    assert!(!rtf_str.contains("\\objdata"));
    assert!(rtf_str.contains("SafeText"));
}

#[test]
fn detects_and_sanitizes_svg_active_threats_preserving_vectors() {
    let malicious_svg = br##"<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><script>alert(1)</script><foreignObject width="100" height="50"><div>bad</div></foreignObject><rect x="10" y="10" width="80" height="40" fill="#2563eb" onclick="evil()"/></svg>"##;
    let report = scan_bytes(malicious_svg, Some(FormatId::Svg));
    assert_eq!(report.risk_level, RiskLevel::Critical);
    assert!(report.quarantined);
    assert!(report.findings.iter().any(|f| f.code == "SEC-HTML-SCRIPT" || f.code == "SEC-SVG-SCRIPT"));
    assert!(report.findings.iter().any(|f| f.code == "SEC-SVG-FOREIGNOBJECT"));

    let (clean_svg, actions) = sanitize_bytes(malicious_svg, FormatId::Svg).unwrap();
    assert!(!actions.is_empty());
    let clean_str = String::from_utf8_lossy(&clean_svg).to_ascii_lowercase();
    assert!(!clean_str.contains("<script"));
    assert!(!clean_str.contains("<foreignobject"));
    assert!(!clean_str.contains("onclick"));
    assert!(clean_str.contains("<rect"));

    let rescan = scan_bytes(&clean_svg, Some(FormatId::Svg));
    assert!(!rescan.quarantined);
}
