//! Unified format registry, surgical round-trip writers, versioned document creators, and protection unlocking.

pub mod docx;
pub mod formula;
pub mod legacy_ole2;
pub mod odf;
pub mod pdf;
pub mod presentation;
pub mod protection;
pub mod rtf;
pub mod spreadsheet;
pub mod text_markup;

use std::fs;
use std::path::Path;

use core_model::{
    CanonicalDocument, CellData, CellStyle, CellValue, DocumentBody, DocumentKind,
    DocumentMetadata, FormatId, FormatSupportInfo, LineSpacing, PageSetup, ParagraphBlock,
    PdfBody, PresentationBody, PreservationMode, ProtectionState, SecurityReport, Sheet, Slide,
    SlideElement, SlideElementKind, SpreadsheetBody, TextDirection, TextRun, VersionProfile,
    WordBlock, WordBody,
};
use uuid::Uuid;

pub use formula::evaluate_sheet_formulas;
pub use protection::{clear_os_readonly, inspect_protection, unlock_bytes};

/// Detects FormatId from file path extension, falling back to magic bytes.
pub fn detect_format(path: Option<&Path>, bytes: &[u8]) -> FormatId {
    if let Some(ext) = path.and_then(|p| p.extension()).and_then(|e| e.to_str()) {
        if let Some(fmt) = FormatId::from_extension(ext) {
            return fmt;
        }
    }
    if bytes.windows(5).take(1024).any(|w| w == b"%PDF-") {
        return FormatId::Pdf;
    }
    if bytes.starts_with(b"{\\rtf") {
        return FormatId::Rtf;
    }
    FormatId::Txt
}

/// Parses raw bytes into a CanonicalDocument along with ProtectionState.
pub fn parse_bytes_to_document(
    bytes: &[u8],
    format: FormatId,
    title: String,
    source_path: Option<String>,
    security: SecurityReport,
) -> Result<CanonicalDocument, String> {
    let path_ref = source_path.as_deref().map(Path::new);
    let protection = inspect_protection(bytes, format, path_ref);

    match format {
        FormatId::Docx | FormatId::Docm | FormatId::Dotx => {
            docx::read_docx(bytes, format, title, source_path, security, protection)
        }
        FormatId::Doc => legacy_ole2::read_legacy_doc(bytes, title, source_path, security, protection),
        FormatId::Odt | FormatId::Odp | FormatId::Odg => {
            odf::read_odf_word_or_pres(bytes, format, title, source_path, security, protection)
        }
        FormatId::Rtf => Ok(rtf::read_rtf(bytes, title, source_path, security, protection)),
        FormatId::Markdown => Ok(text_markup::read_markdown(bytes, title, source_path, security, protection)),
        FormatId::Html => Ok(text_markup::read_html(bytes, title, source_path, security, protection)),
        FormatId::Txt => Ok(text_markup::read_plain_text(bytes, title, source_path, security, protection)),
        FormatId::Epub => text_markup::read_epub(bytes, title, source_path, security, protection),
        FormatId::Xlsx
        | FormatId::Xlsm
        | FormatId::Xls
        | FormatId::Xlsb
        | FormatId::Ods
        | FormatId::Csv
        | FormatId::Tsv => spreadsheet::read_spreadsheet(bytes, format, title, source_path, security, protection),
        FormatId::Pptx | FormatId::Pptm => {
            presentation::read_pptx(bytes, format, title, source_path, security, protection)
        }
        FormatId::Ppt => legacy_ole2::read_legacy_ppt(bytes, title, source_path, security, protection),
        FormatId::Svg => presentation::read_svg(bytes, title, source_path, security, protection),
        FormatId::Pdf => pdf::read_pdf(bytes, title, source_path, security, protection),
    }
}

/// Creates a blank or templated CanonicalDocument targeting a specific FormatId and VersionProfile.
pub fn create_new_document(
    kind: DocumentKind,
    format: FormatId,
    version_profile: VersionProfile,
    title: String,
    language: Option<String>,
) -> CanonicalDocument {
    let dir = match language.as_deref() {
        Some(l) if l.starts_with("ar") || l.starts_with("he") || l.starts_with("fa") => TextDirection::Rtl,
        _ => TextDirection::Ltr,
    };

    let body = match kind {
        DocumentKind::Word | DocumentKind::PlainText => DocumentBody::Word(WordBody {
            page_setup: PageSetup::default(),
            headers: Vec::new(),
            footers: Vec::new(),
            blocks: vec![WordBlock::Paragraph(ParagraphBlock {
                origin_path: None,
                dirty: true,
                style_id: None,
                heading_level: None,
                alignment: None,
                direction: dir,
                line_spacing: LineSpacing {
                    line_multiple: Some(1.15),
                    exact_pt: None,
                },
                space_before_pt: None,
                space_after_pt: Some(6.0),
                indent_left_pt: None,
                indent_right_pt: None,
                indent_first_line_pt: None,
                list_info: None,
                runs: vec![TextRun::plain("")],
            })],
        }),
        DocumentKind::Spreadsheet => DocumentBody::Spreadsheet(SpreadsheetBody {
            sheets: vec![Sheet {
                name: "Sheet1".to_string(),
                frozen_rows: 0,
                frozen_cols: 0,
                col_widths: Vec::new(),
                row_heights: Vec::new(),
                merged_ranges: Vec::new(),
                protected: false,
                cells: vec![CellData {
                    row: 0,
                    col: 0,
                    value: CellValue::Text { value: "".to_string() },
                    formula: None,
                    display: String::new(),
                    style: CellStyle::default(),
                    dirty: false,
                    comment: None,
                    link_url: None,
                }],
                conditional_rules: Vec::new(),
                charts: Vec::new(),
                validations: Vec::new(),
                auto_filter_range: None,
            }],
            active_sheet_index: 0,
            named_ranges: std::collections::BTreeMap::new(),
        }),
        DocumentKind::Presentation => DocumentBody::Presentation(PresentationBody {
            width_pt: if format == FormatId::Odg || format == FormatId::Svg { 842.0 } else { 960.0 },
            height_pt: if format == FormatId::Odg || format == FormatId::Svg { 595.0 } else { 540.0 },
            slides: vec![Slide {
                index: 0,
                origin_path: None,
                dirty: true,
                title: title.clone(),
                background_color: Some("#FFFFFF".to_string()),
                notes: String::new(),
                transition: None,
                layout_name: None,
                elements: vec![SlideElement {
                    id: Uuid::new_v4().to_string(),
                    origin_path: None,
                    dirty: true,
                    x_pt: 80.0,
                    y_pt: 160.0,
                    w_pt: 800.0,
                    h_pt: 110.0,
                    rotation_deg: 0.0,
                    opacity: None,
                    z_index: 0,
                    link_url: None,
                    animation: None,
                    element: SlideElementKind::TextBox {
                        paragraphs: vec![ParagraphBlock {
                            origin_path: None,
                            dirty: true,
                            style_id: Some("Title".to_string()),
                            heading_level: Some(1),
                            alignment: None,
                            direction: dir,
                            line_spacing: LineSpacing::default(),
                            space_before_pt: None,
                            space_after_pt: None,
                            indent_left_pt: None,
                            indent_right_pt: None,
                            indent_first_line_pt: None,
                            list_info: None,
                            runs: vec![TextRun::plain(title.clone())],
                        }],
                    },
                }],
            }],
        }),
        DocumentKind::Pdf => DocumentBody::Pdf(PdfBody {
            pdf_version: "1.7".to_string(),
            page_count: 1,
            pages: vec![],
            annotations: vec![],
            outlines: vec![],
            sanitized_pdf_base64: None,
            can_extract_text: true,
            encrypted_restrictions: vec![],
            deleted_pages: vec![],
        }),
    };

    CanonicalDocument {
        id: Uuid::new_v4().to_string(),
        source_path: None,
        title,
        kind,
        format,
        detected_version: version_profile,
        encoding: "UTF-8".to_string(),
        metadata: DocumentMetadata {
            language,
            ..Default::default()
        },
        protection: ProtectionState::default(),
        security: SecurityReport::clean(String::new(), "application/x-new-document".to_string()),
        preservation_mode: PreservationMode::FullRewrite,
        body,
    }
}

/// Serializes a CanonicalDocument to bytes, using surgical XML patching when `surgical_patch` is true and a compatible source exists.
pub fn serialize_document(
    doc: &CanonicalDocument,
    target_format: FormatId,
    target_version: VersionProfile,
    surgical_patch: bool,
) -> Result<Vec<u8>, String> {
    if surgical_patch && target_format == doc.format {
        if let Some(src) = &doc.source_path {
            if let Ok(orig_bytes) = fs::read(src) {
                match (&doc.body, target_format) {
                    (DocumentBody::Word(w), FormatId::Docx | FormatId::Dotx) => {
                        return docx::patch_docx(&orig_bytes, w);
                    }
                    (DocumentBody::Word(w), FormatId::Odt) => {
                        return odf::patch_odt(&orig_bytes, w);
                    }
                    (DocumentBody::Spreadsheet(s), FormatId::Xlsx) => {
                        return spreadsheet::patch_xlsx(&orig_bytes, s);
                    }
                    (DocumentBody::Presentation(p), FormatId::Pptx) => {
                        return presentation::patch_pptx(&orig_bytes, p);
                    }
                    (DocumentBody::Pdf(pdf_body), FormatId::Pdf) => {
                        return pdf::save_pdf_with_annotations(&orig_bytes, pdf_body);
                    }
                    _ => {}
                }
            }
        }
    }

    match (&doc.body, target_format) {
        (DocumentBody::Word(w), FormatId::Docx | FormatId::Dotx | FormatId::Docm) => {
            docx::create_docx(&doc.title, w, target_version, doc.metadata.language.as_deref())
        }
        (DocumentBody::Word(w), FormatId::Odt) => odf::create_odt(&doc.title, w, target_version),
        (DocumentBody::Word(w), FormatId::Rtf) => Ok(rtf::write_rtf(w)),
        (DocumentBody::Word(w), FormatId::Markdown) => Ok(text_markup::write_markdown(w)),
        (DocumentBody::Word(w), FormatId::Txt) => Ok(text_markup::write_plain_text(w)),
        (_, FormatId::Html) => Ok(text_markup::write_html(&doc.title, &doc.body)),
        (DocumentBody::Spreadsheet(s), FormatId::Xlsx | FormatId::Xlsm) => spreadsheet::create_xlsx(s),
        (DocumentBody::Spreadsheet(s), FormatId::Ods) => spreadsheet::create_ods(s, target_version),
        (DocumentBody::Spreadsheet(s), FormatId::Csv) => spreadsheet::write_delimited(s, b','),
        (DocumentBody::Spreadsheet(s), FormatId::Tsv) => spreadsheet::write_delimited(s, b'\t'),
        (DocumentBody::Presentation(p), FormatId::Pptx | FormatId::Pptm) => presentation::create_pptx(p, target_version),
        (DocumentBody::Presentation(p), FormatId::Odp) => odf::create_odp(p, target_version),
        (DocumentBody::Presentation(p), FormatId::Odg) => odf::create_odg(p, target_version),
        (DocumentBody::Presentation(p), FormatId::Svg) => Ok(presentation::write_svg(p)),
        (_, FormatId::Pdf) => pdf::write_pdf_from_document(doc, target_version),
        // Fallback when converting PDF/Presentation/Spreadsheet into Word-family text formats
        (other_body, FormatId::Docx | FormatId::Odt | FormatId::Rtf | FormatId::Markdown | FormatId::Txt) => {
            let synthetic_word = body_to_word_fallback(other_body);
            let synthetic_doc = CanonicalDocument {
                body: DocumentBody::Word(synthetic_word),
                ..doc.clone()
            };
            serialize_document(&synthetic_doc, target_format, target_version, false)
        }
        _ => Err(format!(
            "Unsupported target format serialization: {:?}",
            target_format
        )),
    }
}

fn body_to_word_fallback(body: &DocumentBody) -> WordBody {
    let mut blocks = Vec::new();
    match body {
        DocumentBody::Word(w) => return w.clone(),
        DocumentBody::Pdf(pdf) => {
            for p in &pdf.pages {
                for line in p.text_content.lines() {
                    blocks.push(WordBlock::Paragraph(ParagraphBlock {
                        origin_path: None,
                        dirty: true,
                        style_id: None,
                        heading_level: None,
                        alignment: None,
                        direction: text_markup::detect_dir(line),
                        line_spacing: LineSpacing::default(),
                        space_before_pt: None,
                        space_after_pt: Some(6.0),
                        indent_left_pt: None,
                        indent_right_pt: None,
                        indent_first_line_pt: None,
                        list_info: None,
                        runs: vec![TextRun::plain(line)],
                    }));
                }
            }
        }
        DocumentBody::Spreadsheet(s) => {
            for sheet in &s.sheets {
                blocks.push(WordBlock::Paragraph(ParagraphBlock {
                    origin_path: None,
                    dirty: true,
                    style_id: Some("Heading2".to_string()),
                    heading_level: Some(2),
                    alignment: None,
                    direction: TextDirection::Ltr,
                    line_spacing: LineSpacing::default(),
                    space_before_pt: None,
                    space_after_pt: Some(6.0),
                    indent_left_pt: None,
                    indent_right_pt: None,
                    indent_first_line_pt: None,
                    list_info: None,
                    runs: vec![TextRun::plain(&sheet.name)],
                }));
                let max_r = sheet.cells.iter().map(|c| c.row).max().unwrap_or(0);
                let max_c = sheet.cells.iter().map(|c| c.col).max().unwrap_or(0);
                for r in 0..=max_r {
                    let row_line: Vec<String> = (0..=max_c)
                        .map(|c| {
                            sheet
                                .cells
                                .iter()
                                .find(|x| x.row == r && x.col == c)
                                .map(|x| x.display.clone())
                                .unwrap_or_default()
                        })
                        .collect();
                    if row_line.iter().any(|v| !v.is_empty()) {
                        blocks.push(WordBlock::Paragraph(ParagraphBlock {
                            origin_path: None,
                            dirty: true,
                            style_id: None,
                            heading_level: None,
                            alignment: None,
                            direction: TextDirection::Auto,
                            line_spacing: LineSpacing::default(),
                            space_before_pt: None,
                            space_after_pt: None,
                            indent_left_pt: None,
                            indent_right_pt: None,
                            indent_first_line_pt: None,
                            list_info: None,
                            runs: vec![TextRun::plain(row_line.join("\t"))],
                        }));
                    }
                }
            }
        }
        DocumentBody::Presentation(pres) => {
            for slide in &pres.slides {
                blocks.push(WordBlock::Paragraph(ParagraphBlock {
                    origin_path: None,
                    dirty: true,
                    style_id: Some("Heading2".to_string()),
                    heading_level: Some(2),
                    alignment: None,
                    direction: TextDirection::Auto,
                    line_spacing: LineSpacing::default(),
                    space_before_pt: None,
                    space_after_pt: Some(6.0),
                    indent_left_pt: None,
                    indent_right_pt: None,
                    indent_first_line_pt: None,
                    list_info: None,
                    runs: vec![TextRun::plain(format!("Slide {}: {}", slide.index + 1, slide.title))],
                }));
                for el in &slide.elements {
                    if let SlideElementKind::TextBox { paragraphs } | SlideElementKind::Shape { paragraphs, .. } = &el.element {
                        for p in paragraphs {
                            blocks.push(WordBlock::Paragraph(p.clone()));
                        }
                    }
                }
            }
        }
    }
    WordBody {
        page_setup: PageSetup::default(),
        headers: Vec::new(),
        footers: Vec::new(),
        blocks,
    }
}

/// Returns the complete capability matrix exposed to UI and tests.
pub fn list_supported_formats() -> Vec<FormatSupportInfo> {
    let word_exports = vec![
        FormatId::Docx,
        FormatId::Odt,
        FormatId::Rtf,
        FormatId::Markdown,
        FormatId::Html,
        FormatId::Txt,
        FormatId::Pdf,
    ];
    let sheet_exports = vec![
        FormatId::Xlsx,
        FormatId::Ods,
        FormatId::Csv,
        FormatId::Tsv,
        FormatId::Html,
        FormatId::Pdf,
    ];
    let pres_exports = vec![FormatId::Pptx, FormatId::Odp, FormatId::Odg, FormatId::Svg, FormatId::Html, FormatId::Pdf];

    vec![
        FormatSupportInfo {
            format: FormatId::Docx,
            kind: DocumentKind::Word,
            extension: "docx".to_string(),
            label: "Microsoft Word (OOXML)".to_string(),
            can_read: true,
            can_edit_surgical: true,
            can_create: true,
            can_unlock_protection: true,
            available_versions: vec![
                VersionProfile::Word2021_365,
                VersionProfile::Word2013_2019,
                VersionProfile::Word2010,
                VersionProfile::Word2007,
                VersionProfile::OoxmlStrict,
            ],
            convertible_to: word_exports.clone(),
        },
        FormatSupportInfo {
            format: FormatId::Doc,
            kind: DocumentKind::Word,
            extension: "doc".to_string(),
            label: "Word 97-2003 (OLE2 Binary)".to_string(),
            can_read: true,
            can_edit_surgical: false,
            can_create: false,
            can_unlock_protection: true,
            available_versions: vec![VersionProfile::Word97_2003],
            convertible_to: word_exports.clone(),
        },
        FormatSupportInfo {
            format: FormatId::Odt,
            kind: DocumentKind::Word,
            extension: "odt".to_string(),
            label: "OpenDocument Text (ODF)".to_string(),
            can_read: true,
            can_edit_surgical: true,
            can_create: true,
            can_unlock_protection: true,
            available_versions: vec![VersionProfile::Odf1_3, VersionProfile::Odf1_2, VersionProfile::Odf1_1],
            convertible_to: word_exports.clone(),
        },
        FormatSupportInfo {
            format: FormatId::Rtf,
            kind: DocumentKind::Word,
            extension: "rtf".to_string(),
            label: "Rich Text Format (RTF)".to_string(),
            can_read: true,
            can_edit_surgical: false,
            can_create: true,
            can_unlock_protection: false,
            available_versions: vec![VersionProfile::Rtf1_9],
            convertible_to: word_exports.clone(),
        },
        FormatSupportInfo {
            format: FormatId::Markdown,
            kind: DocumentKind::Word,
            extension: "md".to_string(),
            label: "Markdown (CommonMark)".to_string(),
            can_read: true,
            can_edit_surgical: false,
            can_create: true,
            can_unlock_protection: false,
            available_versions: vec![VersionProfile::CommonMark],
            convertible_to: word_exports.clone(),
        },
        FormatSupportInfo {
            format: FormatId::Html,
            kind: DocumentKind::Word,
            extension: "html".to_string(),
            label: "HTML5 Document".to_string(),
            can_read: true,
            can_edit_surgical: false,
            can_create: true,
            can_unlock_protection: false,
            available_versions: vec![VersionProfile::Html5],
            convertible_to: word_exports.clone(),
        },
        FormatSupportInfo {
            format: FormatId::Txt,
            kind: DocumentKind::PlainText,
            extension: "txt".to_string(),
            label: "Plain Text (UTF-8 / Multi-Encoding)".to_string(),
            can_read: true,
            can_edit_surgical: false,
            can_create: true,
            can_unlock_protection: false,
            available_versions: vec![VersionProfile::Utf8Plain],
            convertible_to: word_exports.clone(),
        },
        FormatSupportInfo {
            format: FormatId::Epub,
            kind: DocumentKind::Word,
            extension: "epub".to_string(),
            label: "EPUB eBook".to_string(),
            can_read: true,
            can_edit_surgical: false,
            can_create: false,
            can_unlock_protection: false,
            available_versions: vec![VersionProfile::Html5],
            convertible_to: word_exports.clone(),
        },
        FormatSupportInfo {
            format: FormatId::Xlsx,
            kind: DocumentKind::Spreadsheet,
            extension: "xlsx".to_string(),
            label: "Microsoft Excel (OOXML)".to_string(),
            can_read: true,
            can_edit_surgical: true,
            can_create: true,
            can_unlock_protection: true,
            available_versions: vec![
                VersionProfile::Excel2013_365,
                VersionProfile::Excel2007,
                VersionProfile::OoxmlStrict,
            ],
            convertible_to: sheet_exports.clone(),
        },
        FormatSupportInfo {
            format: FormatId::Xls,
            kind: DocumentKind::Spreadsheet,
            extension: "xls".to_string(),
            label: "Excel 97-2003 (BIFF8)".to_string(),
            can_read: true,
            can_edit_surgical: false,
            can_create: false,
            can_unlock_protection: true,
            available_versions: vec![VersionProfile::Excel97_2003],
            convertible_to: sheet_exports.clone(),
        },
        FormatSupportInfo {
            format: FormatId::Ods,
            kind: DocumentKind::Spreadsheet,
            extension: "ods".to_string(),
            label: "OpenDocument Spreadsheet (ODF)".to_string(),
            can_read: true,
            can_edit_surgical: false,
            can_create: true,
            can_unlock_protection: true,
            available_versions: vec![VersionProfile::Odf1_3, VersionProfile::Odf1_2],
            convertible_to: sheet_exports.clone(),
        },
        FormatSupportInfo {
            format: FormatId::Csv,
            kind: DocumentKind::Spreadsheet,
            extension: "csv".to_string(),
            label: "CSV (RFC 4180)".to_string(),
            can_read: true,
            can_edit_surgical: false,
            can_create: true,
            can_unlock_protection: false,
            available_versions: vec![VersionProfile::Rfc4180Csv],
            convertible_to: sheet_exports.clone(),
        },
        FormatSupportInfo {
            format: FormatId::Pptx,
            kind: DocumentKind::Presentation,
            extension: "pptx".to_string(),
            label: "Microsoft PowerPoint (OOXML)".to_string(),
            can_read: true,
            can_edit_surgical: true,
            can_create: true,
            can_unlock_protection: true,
            available_versions: vec![
                VersionProfile::PowerPoint2013_365,
                VersionProfile::PowerPoint2007,
                VersionProfile::OoxmlStrict,
            ],
            convertible_to: pres_exports.clone(),
        },
        FormatSupportInfo {
            format: FormatId::Ppt,
            kind: DocumentKind::Presentation,
            extension: "ppt".to_string(),
            label: "PowerPoint 97-2003 (OLE2)".to_string(),
            can_read: true,
            can_edit_surgical: false,
            can_create: false,
            can_unlock_protection: true,
            available_versions: vec![VersionProfile::PowerPoint97_2003],
            convertible_to: pres_exports.clone(),
        },
        FormatSupportInfo {
            format: FormatId::Odp,
            kind: DocumentKind::Presentation,
            extension: "odp".to_string(),
            label: "OpenDocument Presentation (ODF)".to_string(),
            can_read: true,
            can_edit_surgical: false,
            can_create: true,
            can_unlock_protection: true,
            available_versions: vec![VersionProfile::Odf1_3, VersionProfile::Odf1_2],
            convertible_to: pres_exports.clone(),
        },
        FormatSupportInfo {
            format: FormatId::Odg,
            kind: DocumentKind::Presentation,
            extension: "odg".to_string(),
            label: "OpenDocument Drawing (ODF)".to_string(),
            can_read: true,
            can_edit_surgical: true,
            can_create: true,
            can_unlock_protection: true,
            available_versions: vec![VersionProfile::Odf1_3, VersionProfile::Odf1_2],
            convertible_to: pres_exports.clone(),
        },
        FormatSupportInfo {
            format: FormatId::Svg,
            kind: DocumentKind::Presentation,
            extension: "svg".to_string(),
            label: "Scalable Vector Graphics (SVG)".to_string(),
            can_read: true,
            can_edit_surgical: false,
            can_create: true,
            can_unlock_protection: false,
            available_versions: vec![VersionProfile::Svg1_1],
            convertible_to: pres_exports,
        },
        FormatSupportInfo {
            format: FormatId::Pdf,
            kind: DocumentKind::Pdf,
            extension: "pdf".to_string(),
            label: "Portable Document Format (PDF)".to_string(),
            can_read: true,
            can_edit_surgical: true,
            can_create: true,
            can_unlock_protection: true,
            available_versions: vec![
                VersionProfile::Pdf1_7,
                VersionProfile::Pdf2_0,
                VersionProfile::Pdf1_4,
            ],
            convertible_to: word_exports,
        },
    ]
}
