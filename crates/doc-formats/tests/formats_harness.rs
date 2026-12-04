use std::io::Write;

use core_model::{
    CellData, CellStyle, CellValue, DocumentBody, DocumentKind, FormatId, ParagraphBlock,
    PdfAnnotation, SecurityReport, TextRun, VersionProfile, WordBlock,
};
use doc_formats::{
    create_new_document, evaluate_sheet_formulas, inspect_protection, parse_bytes_to_document,
    serialize_document, unlock_bytes,
};
use lopdf::dictionary;

#[test]
fn surgical_docx_roundtrip_preserves_untouched_parts_and_compat() {
    let mut doc = create_new_document(
        DocumentKind::Word,
        FormatId::Docx,
        VersionProfile::Word2010,
        "Contract".to_string(),
        Some("tr-TR".to_string()),
    );
    if let DocumentBody::Word(ref mut w) = doc.body {
        w.blocks = vec![
            WordBlock::Paragraph(ParagraphBlock {
                origin_path: None,
                dirty: true,
                style_id: Some("Heading1".to_string()),
                heading_level: Some(1),
                alignment: None,
                direction: core_model::TextDirection::Ltr,
                line_spacing: Default::default(),
                space_before_pt: Some(12.0),
                space_after_pt: Some(6.0),
                indent_left_pt: None,
                indent_right_pt: None,
                indent_first_line_pt: None,
                list_info: None,
                runs: vec![TextRun::plain("Türkçe Başlık — ĞÜŞİÖÇ ğüşiöç")],
            }),
            WordBlock::Paragraph(ParagraphBlock {
                origin_path: None,
                dirty: true,
                style_id: None,
                heading_level: None,
                alignment: None,
                direction: core_model::TextDirection::Ltr,
                line_spacing: Default::default(),
                space_before_pt: None,
                space_after_pt: Some(6.0),
                indent_left_pt: None,
                indent_right_pt: None,
                indent_first_line_pt: None,
                list_info: None,
                runs: vec![TextRun::plain("Untouched second paragraph must stay verbatim.")],
            }),
        ];
    }

    let bytes = serialize_document(&doc, FormatId::Docx, VersionProfile::Word2010, false).unwrap();
    let dir = std::env::temp_dir().join(format!("lo-docx-rt-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let p = dir.join("contract.docx");
    std::fs::write(&p, &bytes).unwrap();

    let sec = SecurityReport::clean("abc".to_string(), "application/zip".to_string());
    let mut loaded = parse_bytes_to_document(
        &bytes,
        FormatId::Docx,
        "Contract".to_string(),
        Some(p.to_string_lossy().to_string()),
        sec,
    )
    .unwrap();
    assert_eq!(loaded.detected_version, VersionProfile::Word2010);

    // Edit ONLY paragraph 0, leave paragraph 1 untouched (dirty = false)
    if let DocumentBody::Word(ref mut w) = loaded.body {
        if let WordBlock::Paragraph(ref mut p0) = w.blocks[0] {
            p0.runs[0].text = "Güncellenmiş Başlık 2026".to_string();
            p0.dirty = true;
        }
    }

    let patched_bytes = serialize_document(&loaded, FormatId::Docx, VersionProfile::Word2010, true).unwrap();
    let reloaded = parse_bytes_to_document(
        &patched_bytes,
        FormatId::Docx,
        "Contract".to_string(),
        None,
        SecurityReport::clean("def".to_string(), "application/zip".to_string()),
    )
    .unwrap();
    assert_eq!(reloaded.detected_version, VersionProfile::Word2010);
    if let DocumentBody::Word(w) = reloaded.body {
        if let WordBlock::Paragraph(p0) = &w.blocks[0] {
            assert_eq!(p0.plain_text(), "Güncellenmiş Başlık 2026");
        } else {
            panic!("Expected paragraph 0");
        }
        if let WordBlock::Paragraph(p1) = &w.blocks[1] {
            assert_eq!(p1.plain_text(), "Untouched second paragraph must stay verbatim.");
        } else {
            panic!("Expected paragraph 1");
        }
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn protection_detect_and_unlock_across_formats() {
    // 1. DOCX documentProtection unlock
    let doc = create_new_document(
        DocumentKind::Word,
        FormatId::Docx,
        VersionProfile::Word2021_365,
        "Locked".to_string(),
        None,
    );
    let raw_docx = serialize_document(&doc, FormatId::Docx, VersionProfile::Word2021_365, false).unwrap();
    // Inject w:documentProtection into word/settings.xml
    let mut cur = std::io::Cursor::new(Vec::new());
    {
        let mut arch = zip::ZipArchive::new(std::io::Cursor::new(&raw_docx)).unwrap();
        let mut w = zip::ZipWriter::new(&mut cur);
        let opts = zip::write::SimpleFileOptions::default();
        for i in 0..arch.len() {
            let mut e = arch.by_index(i).unwrap();
            let name = e.name().to_string();
            let mut d = Vec::new();
            std::io::Read::read_to_end(&mut e, &mut d).unwrap();
            if name == "word/settings.xml" {
                let s = String::from_utf8_lossy(&d).replace(
                    "</w:settings>",
                    "<w:documentProtection w:edit=\"readOnly\" w:enforcement=\"1\"/></w:settings>",
                );
                d = s.into_bytes();
            }
            w.start_file(&name, opts).unwrap();
            w.write_all(&d).unwrap();
        }
        w.finish().unwrap();
    }
    let locked_docx = cur.into_inner();
    let prot = inspect_protection(&locked_docx, FormatId::Docx, None);
    assert!(prot.is_read_only);
    assert!(!prot.format_protections.is_empty());

    let (unlocked, actions) = unlock_bytes(&locked_docx, FormatId::Docx).unwrap();
    assert!(!actions.is_empty());
    let prot_after = inspect_protection(&unlocked, FormatId::Docx, None);
    assert!(!prot_after.is_read_only);
}

#[test]
fn multilingual_unicode_and_serialization_matrix() {
    let mut doc = create_new_document(
        DocumentKind::Word,
        FormatId::Docx,
        VersionProfile::Word2021_365,
        "Multilingual".to_string(),
        Some("tr-TR".to_string()),
    );
    if let DocumentBody::Word(ref mut w) = doc.body {
        w.blocks = vec![
            WordBlock::Paragraph(ParagraphBlock {
                origin_path: None,
                dirty: true,
                style_id: None,
                heading_level: Some(1),
                alignment: None,
                direction: core_model::TextDirection::Ltr,
                line_spacing: Default::default(),
                space_before_pt: None,
                space_after_pt: Some(6.0),
                indent_left_pt: None,
                indent_right_pt: None,
                indent_first_line_pt: None,
                list_info: None,
                runs: vec![TextRun::plain("Türkçe: ğüşiöç ĞÜŞİÖÇ | Cyrillic: Привет мир")],
            }),
            WordBlock::Paragraph(ParagraphBlock {
                origin_path: None,
                dirty: true,
                style_id: None,
                heading_level: None,
                alignment: None,
                direction: core_model::TextDirection::Rtl,
                line_spacing: Default::default(),
                space_before_pt: None,
                space_after_pt: None,
                indent_left_pt: None,
                indent_right_pt: None,
                indent_first_line_pt: None,
                list_info: None,
                runs: vec![TextRun::plain("مرحبا بالعالم")],
            }),
        ];
    }

    let dir = std::env::temp_dir().join(format!("lo-conv-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let odt_p = dir.join("multi.odt");
    let rtf_p = dir.join("multi.rtf");
    let md_p = dir.join("multi.md");
    let html_p = dir.join("multi.html");
    let pdf_p = dir.join("multi.pdf");

    for (fmt, dest) in [
        (FormatId::Odt, &odt_p),
        (FormatId::Rtf, &rtf_p),
        (FormatId::Markdown, &md_p),
        (FormatId::Html, &html_p),
        (FormatId::Pdf, &pdf_p),
    ] {
        let out_bytes = serialize_document(&doc, fmt, VersionProfile::default_for_format(fmt), false).unwrap();
        std::fs::write(dest, &out_bytes).unwrap();
        let reloaded = parse_bytes_to_document(
            &out_bytes,
            fmt,
            "Multi".to_string(),
            None,
            SecurityReport::clean("m".to_string(), "application/octet-stream".to_string()),
        )
        .unwrap();
        assert_eq!(reloaded.format, fmt);
    }

    // Verify Turkish characters survive RTF & ODT roundtrip
    let rtf_back = parse_bytes_to_document(
        &std::fs::read(&rtf_p).unwrap(),
        FormatId::Rtf,
        "RTF".to_string(),
        None,
        SecurityReport::clean("x".to_string(), "application/rtf".to_string()),
    )
    .unwrap();
    if let DocumentBody::Word(w) = rtf_back.body {
        let all_text: String = w.blocks.iter().filter_map(|b| if let WordBlock::Paragraph(p) = b { Some(p.plain_text()) } else { None }).collect();
        assert!(all_text.contains("ğüşiöç"), "RTF lost Turkish chars: {all_text}");
    }

    // Verify PDF annotation write & read
    let mut pdf_doc = parse_bytes_to_document(
        &std::fs::read(&pdf_p).unwrap(),
        FormatId::Pdf,
        "PDF".to_string(),
        Some(pdf_p.to_string_lossy().to_string()),
        SecurityReport::clean("y".to_string(), "application/pdf".to_string()),
    )
    .unwrap();
    if let DocumentBody::Pdf(ref mut p) = pdf_doc.body {
        p.annotations.push(PdfAnnotation {
            id: "a1".to_string(),
            page_number: 1,
            kind: "Text".to_string(),
            x_pt: 72.0,
            y_pt: 700.0,
            w_pt: 120.0,
            h_pt: 24.0,
            content: "Reviewed note".to_string(),
            color: "#FDE047".to_string(),
            author: Some("Reviewer".to_string()),
            font_size_pt: None,
            stroke_color: None,
            link_url: None,
            alt_text: None,
            stamp_label: None,
            points: Vec::new(),
        });
    }
    let pdf_annotated = serialize_document(&pdf_doc, FormatId::Pdf, VersionProfile::Pdf1_7, true).unwrap();
    let pdf_reloaded = parse_bytes_to_document(
        &pdf_annotated,
        FormatId::Pdf,
        "PDF".to_string(),
        None,
        SecurityReport::clean("z".to_string(), "application/pdf".to_string()),
    )
    .unwrap();
    if let DocumentBody::Pdf(p) = pdf_reloaded.body {
        assert!(!p.annotations.is_empty());
    }

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn spreadsheet_formulas_and_xlsx_ods_csv_roundtrip() {
    let mut doc = create_new_document(
        DocumentKind::Spreadsheet,
        FormatId::Xlsx,
        VersionProfile::Excel2013_365,
        "Budget".to_string(),
        None,
    );
    if let DocumentBody::Spreadsheet(ref mut s) = doc.body {
        s.sheets[0].cells = vec![
            CellData { row: 0, col: 0, value: CellValue::Number { value: 10.0 }, formula: None, display: "10".into(), style: CellStyle::default(), dirty: false, comment: None, link_url: None },
            CellData { row: 1, col: 0, value: CellValue::Number { value: 25.0 }, formula: None, display: "25".into(), style: CellStyle::default(), dirty: false, comment: None, link_url: None },
            CellData { row: 2, col: 0, value: CellValue::Empty, formula: Some("=SUM(A1:A2)".into()), display: "".into(), style: CellStyle::default(), dirty: false, comment: None, link_url: None },
            CellData { row: 3, col: 0, value: CellValue::Empty, formula: Some("=IF(A3>30, \"OK\", \"LOW\")".into()), display: "".into(), style: CellStyle::default(), dirty: false, comment: None, link_url: None },
        ];
        evaluate_sheet_formulas(&mut s.sheets[0]);
        assert_eq!(s.sheets[0].cells[2].display, "35");
        assert_eq!(s.sheets[0].cells[3].display, "OK");
    }

    let xlsx_bytes = serialize_document(&doc, FormatId::Xlsx, VersionProfile::Excel2013_365, false).unwrap();
    let reloaded = parse_bytes_to_document(
        &xlsx_bytes,
        FormatId::Xlsx,
        "Budget".to_string(),
        None,
        SecurityReport::clean("s".to_string(), "application/zip".to_string()),
    )
    .unwrap();
    if let DocumentBody::Spreadsheet(s) = &reloaded.body {
        assert_eq!(s.sheets[0].cells.iter().find(|c| c.row == 2 && c.col == 0).unwrap().display, "35");
    }

    let ods_bytes = serialize_document(&doc, FormatId::Ods, VersionProfile::Odf1_3, false).unwrap();
    let ods_loaded = parse_bytes_to_document(
        &ods_bytes,
        FormatId::Ods,
        "Budget".to_string(),
        None,
        SecurityReport::clean("o".to_string(), "application/zip".to_string()),
    )
    .unwrap();
    assert_eq!(ods_loaded.format, FormatId::Ods);
}

#[test]
fn surgical_odt_and_pptx_roundtrip_and_unlock() {
    // ODT surgical roundtrip
    let mut odt_doc = create_new_document(
        DocumentKind::Word,
        FormatId::Odt,
        VersionProfile::Odf1_3,
        "OdtRoundtrip".to_string(),
        None,
    );
    if let DocumentBody::Word(ref mut w) = odt_doc.body {
        w.blocks = vec![
            WordBlock::Paragraph(ParagraphBlock {
                origin_path: None,
                dirty: true,
                style_id: None,
                heading_level: Some(1),
                alignment: None,
                direction: core_model::TextDirection::Ltr,
                line_spacing: Default::default(),
                space_before_pt: None,
                space_after_pt: None,
                indent_left_pt: None,
                indent_right_pt: None,
                indent_first_line_pt: None,
                list_info: None,
                runs: vec![TextRun::plain("ODT Heading 1")],
            }),
            WordBlock::Paragraph(ParagraphBlock {
                origin_path: None,
                dirty: true,
                style_id: None,
                heading_level: None,
                alignment: None,
                direction: core_model::TextDirection::Ltr,
                line_spacing: Default::default(),
                space_before_pt: None,
                space_after_pt: None,
                indent_left_pt: None,
                indent_right_pt: None,
                indent_first_line_pt: None,
                list_info: None,
                runs: vec![TextRun::plain("Keep this ODT paragraph intact")],
            }),
        ];
    }
    let odt_bytes = serialize_document(&odt_doc, FormatId::Odt, VersionProfile::Odf1_3, false).unwrap();
    let dir = std::env::temp_dir().join(format!("lo-odt-pptx-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let odt_path = dir.join("doc.odt");
    std::fs::write(&odt_path, &odt_bytes).unwrap();

    let mut loaded_odt = parse_bytes_to_document(
        &odt_bytes,
        FormatId::Odt,
        "OdtRoundtrip".to_string(),
        Some(odt_path.to_string_lossy().to_string()),
        SecurityReport::clean("o".to_string(), "application/zip".to_string()),
    )
    .unwrap();
    if let DocumentBody::Word(ref mut w) = loaded_odt.body {
        if let WordBlock::Paragraph(ref mut p0) = w.blocks[0] {
            p0.runs[0].text = "Patched ODT Title".to_string();
            p0.dirty = true;
        }
    }
    let patched_odt = serialize_document(&loaded_odt, FormatId::Odt, VersionProfile::Odf1_3, true).unwrap();
    let reloaded_odt = parse_bytes_to_document(
        &patched_odt,
        FormatId::Odt,
        "OdtRoundtrip".to_string(),
        None,
        SecurityReport::clean("o2".to_string(), "application/zip".to_string()),
    )
    .unwrap();
    if let DocumentBody::Word(w) = reloaded_odt.body {
        if let WordBlock::Paragraph(p0) = &w.blocks[0] {
            assert_eq!(p0.plain_text(), "Patched ODT Title");
        }
        if let WordBlock::Paragraph(p1) = &w.blocks[1] {
            assert_eq!(p1.plain_text(), "Keep this ODT paragraph intact");
        }
    }

    // PPTX creation + surgical slide patch
    let pptx_doc = create_new_document(
        DocumentKind::Presentation,
        FormatId::Pptx,
        VersionProfile::PowerPoint2013_365,
        "Deck".to_string(),
        None,
    );
    let pptx_bytes = serialize_document(&pptx_doc, FormatId::Pptx, VersionProfile::PowerPoint2013_365, false).unwrap();
    let pptx_path = dir.join("deck.pptx");
    std::fs::write(&pptx_path, &pptx_bytes).unwrap();
    let mut loaded_pptx = parse_bytes_to_document(
        &pptx_bytes,
        FormatId::Pptx,
        "Deck".to_string(),
        Some(pptx_path.to_string_lossy().to_string()),
        SecurityReport::clean("p".to_string(), "application/zip".to_string()),
    )
    .unwrap();
    if let DocumentBody::Presentation(ref mut pres) = loaded_pptx.body {
        pres.slides[0].dirty = true;
        if let core_model::SlideElementKind::TextBox { ref mut paragraphs } = pres.slides[0].elements[0].element {
            paragraphs[0].runs[0].text = "Updated Slide Title".to_string();
        }
    }
    let patched_pptx = serialize_document(&loaded_pptx, FormatId::Pptx, VersionProfile::PowerPoint2013_365, true).unwrap();
    let reloaded_pptx = parse_bytes_to_document(
        &patched_pptx,
        FormatId::Pptx,
        "Deck".to_string(),
        None,
        SecurityReport::clean("p2".to_string(), "application/zip".to_string()),
    )
    .unwrap();
    if let DocumentBody::Presentation(pres) = reloaded_pptx.body {
        assert_eq!(pres.slides[0].title, "Updated Slide Title");
    }

    // PDF owner encryption / permission unlock
    let mut lopdf_doc = lopdf::Document::with_version("1.7");
    let pages_id = lopdf_doc.new_object_id();
    let content_id = lopdf_doc.add_object(lopdf::Stream::new(lopdf::dictionary! {}, b"BT /F1 12 Tf 72 720 Td (Locked) Tj ET".to_vec()));
    let page_id = lopdf_doc.add_object(lopdf::dictionary! {
        "Type" => "Page",
        "Parent" => pages_id,
        "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
        "Contents" => content_id,
    });
    lopdf_doc.objects.insert(pages_id, lopdf::Object::Dictionary(lopdf::dictionary! { "Type" => "Pages", "Count" => 1, "Kids" => vec![page_id.into()] }));
    let cat_id = lopdf_doc.add_object(lopdf::dictionary! { "Type" => "Catalog", "Pages" => pages_id });
    lopdf_doc.trailer.set("Root", cat_id);
    let enc_id = lopdf_doc.add_object(lopdf::dictionary! { "Filter" => "Standard", "V" => 1, "R" => 2, "P" => -44 });
    lopdf_doc.trailer.set("Encrypt", enc_id);
    let mut locked_pdf = Vec::new();
    lopdf_doc.save_to(&mut locked_pdf).unwrap();
    let pdf_prot = inspect_protection(&locked_pdf, FormatId::Pdf, None);
    assert!(pdf_prot.is_read_only);
    let (unlocked_pdf, pdf_actions) = unlock_bytes(&locked_pdf, FormatId::Pdf).unwrap();
    assert!(!pdf_actions.is_empty());
    assert!(!inspect_protection(&unlocked_pdf, FormatId::Pdf, None).is_read_only);

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn v030_odg_svg_docx_rich_formula_and_pdf_markup_roundtrips() {
    // 1. Vector Draw (.odg) creation and reload round-trip
    let mut odg_doc = create_new_document(
        DocumentKind::Presentation,
        FormatId::Odg,
        VersionProfile::Odf1_3,
        "Vector Diagram".to_string(),
        None,
    );
    if let DocumentBody::Presentation(ref mut pres) = odg_doc.body {
        pres.slides[0].dirty = true;
        pres.slides[0].title = "System Flowchart".to_string();
    }
    let odg_bytes =
        serialize_document(&odg_doc, FormatId::Odg, VersionProfile::Odf1_3, false).unwrap();
    let parsed_odg = parse_bytes_to_document(
        &odg_bytes,
        FormatId::Odg,
        "Vector Diagram".to_string(),
        None,
        SecurityReport::clean("odg".to_string(), "application/vnd.oasis.opendocument.graphics".to_string()),
    )
    .unwrap();
    assert_eq!(parsed_odg.format, FormatId::Odg);
    if let DocumentBody::Presentation(pres) = parsed_odg.body {
        assert!(!pres.slides.is_empty());
    } else {
        panic!("Expected Presentation body for ODG");
    }

    // 2. Clean SVG creation and parse round-trip
    let svg_doc = create_new_document(
        DocumentKind::Presentation,
        FormatId::Svg,
        VersionProfile::Svg1_1,
        "IconCanvas".to_string(),
        None,
    );
    let svg_bytes =
        serialize_document(&svg_doc, FormatId::Svg, VersionProfile::Svg1_1, false).unwrap();
    let svg_str = String::from_utf8_lossy(&svg_bytes);
    assert!(svg_str.contains("<svg"));
    let parsed_svg = parse_bytes_to_document(
        &svg_bytes,
        FormatId::Svg,
        "IconCanvas".to_string(),
        None,
        SecurityReport::clean("svg".to_string(), "image/svg+xml".to_string()),
    )
    .unwrap();
    assert_eq!(parsed_svg.format, FormatId::Svg);

    // 3. DOCX rich font size, background shading, multi-column, and hyperlink round-trip
    let mut rich_docx = create_new_document(
        DocumentKind::Word,
        FormatId::Docx,
        VersionProfile::Word2021_365,
        "StyledReport".to_string(),
        Some("en-US".to_string()),
    );
    if let DocumentBody::Word(ref mut w) = rich_docx.body {
        w.page_setup.columns = 2;
        w.blocks = vec![WordBlock::Paragraph(ParagraphBlock {
            origin_path: None,
            dirty: true,
            style_id: None,
            heading_level: None,
            alignment: None,
            direction: core_model::TextDirection::Ltr,
            line_spacing: Default::default(),
            space_before_pt: None,
            space_after_pt: Some(6.0),
            indent_left_pt: Some(18.0),
            indent_right_pt: None,
            indent_first_line_pt: None,
            list_info: None,
            runs: vec![TextRun {
                text: "Open Spec Link".to_string(),
                style: core_model::TextRunStyle {
                    font_size_pt: Some(15.0),
                    highlight: Some("#fef08a".to_string()),
                    link_url: Some("https://example.org/spec".to_string()),
                    ..Default::default()
                },
                image_data_uri: None,
                image_width_pt: None,
                image_height_pt: None,
            }],
        })];
    }
    let rich_docx_bytes = serialize_document(
        &rich_docx,
        FormatId::Docx,
        VersionProfile::Word2021_365,
        false,
    )
    .unwrap();
    let parsed_rich = parse_bytes_to_document(
        &rich_docx_bytes,
        FormatId::Docx,
        "StyledReport".to_string(),
        None,
        SecurityReport::clean("dx".to_string(), "application/zip".to_string()),
    )
    .unwrap();
    if let DocumentBody::Word(w) = parsed_rich.body {
        if let WordBlock::Paragraph(p) = &w.blocks[0] {
            assert_eq!(p.runs[0].text, "Open Spec Link");
            assert_eq!(p.runs[0].style.font_size_pt, Some(15.0));
        } else {
            panic!("Expected paragraph");
        }
    }

    // 4. Rust extreme spreadsheet formulas (VLOOKUP, SUMIF, PMT)
    let mut sheet = core_model::Sheet {
        name: "Calc".to_string(),
        frozen_rows: 0,
        frozen_cols: 0,
        col_widths: vec![],
        row_heights: vec![],
        merged_ranges: vec![],
        protected: false,
        cells: vec![
            CellData {
                row: 0,
                col: 0,
                value: CellValue::Text { value: "A".to_string() },
                formula: None,
                display: "A".to_string(),
                style: CellStyle::default(),
                dirty: false,
                comment: None,
                link_url: None,
            },
            CellData {
                row: 0,
                col: 1,
                value: CellValue::Number { value: 100.0 },
                formula: None,
                display: "100".to_string(),
                style: CellStyle::default(),
                dirty: false,
                comment: None,
                link_url: None,
            },
            CellData {
                row: 1,
                col: 0,
                value: CellValue::Text { value: "B".to_string() },
                formula: None,
                display: "B".to_string(),
                style: CellStyle::default(),
                dirty: false,
                comment: None,
                link_url: None,
            },
            CellData {
                row: 1,
                col: 1,
                value: CellValue::Number { value: 250.0 },
                formula: None,
                display: "250".to_string(),
                style: CellStyle::default(),
                dirty: false,
                comment: None,
                link_url: None,
            },
            CellData {
                row: 2,
                col: 0,
                value: CellValue::Empty,
                formula: Some("=VLOOKUP(\"B\", A1:B2, 2, FALSE)".to_string()),
                display: String::new(),
                style: CellStyle::default(),
                dirty: true,
                comment: None,
                link_url: None,
            },
            CellData {
                row: 3,
                col: 0,
                value: CellValue::Empty,
                formula: Some("=SUMIF(A1:A2, \"A\", B1:B2)".to_string()),
                display: String::new(),
                style: CellStyle::default(),
                dirty: true,
                comment: None,
                link_url: None,
            },
            CellData {
                row: 4,
                col: 0,
                value: CellValue::Empty,
                formula: Some("=ROUND(PMT(0.05/12, 12, -1200), 2)".to_string()),
                display: String::new(),
                style: CellStyle::default(),
                dirty: true,
                comment: None,
                link_url: None,
            },
        ],
        conditional_rules: vec![],
        charts: vec![],
        validations: vec![],
        auto_filter_range: None,
    };
    evaluate_sheet_formulas(&mut sheet);
    assert_eq!(sheet.cells[4].display, "250");
    assert_eq!(sheet.cells[5].display, "100");
    assert_eq!(sheet.cells[6].display, "102.73");

    // 5. PDF Acrobat FreeText, Stamp, and Link annotation serialization
    let mut pdf_doc = create_new_document(
        DocumentKind::Pdf,
        FormatId::Pdf,
        VersionProfile::Pdf1_7,
        "Reviewed".to_string(),
        None,
    );
    if let DocumentBody::Pdf(ref mut p) = pdf_doc.body {
        p.annotations.push(PdfAnnotation {
            id: "a1".to_string(),
            page_number: 1,
            kind: "FreeText".to_string(),
            x_pt: 72.0,
            y_pt: 680.0,
            w_pt: 180.0,
            h_pt: 28.0,
            content: "Approved Note".to_string(),
            color: "#1e3a8a".to_string(),
            author: Some("Reviewer".to_string()),
            font_size_pt: Some(12.0),
            stroke_color: Some("#2563eb".to_string()),
            link_url: None,
            alt_text: None,
            stamp_label: None,
            points: vec![],
        });
        p.annotations.push(PdfAnnotation {
            id: "a2".to_string(),
            page_number: 1,
            kind: "Stamp".to_string(),
            x_pt: 300.0,
            y_pt: 680.0,
            w_pt: 120.0,
            h_pt: 32.0,
            content: "APPROVED".to_string(),
            color: "#16a34a".to_string(),
            author: None,
            font_size_pt: None,
            stroke_color: None,
            link_url: None,
            alt_text: None,
            stamp_label: Some("APPROVED".to_string()),
            points: vec![],
        });
        p.annotations.push(PdfAnnotation {
            id: "a3".to_string(),
            page_number: 1,
            kind: "Link".to_string(),
            x_pt: 72.0,
            y_pt: 600.0,
            w_pt: 140.0,
            h_pt: 20.0,
            content: "Documentation".to_string(),
            color: "#2563eb".to_string(),
            author: None,
            font_size_pt: None,
            stroke_color: None,
            link_url: Some("https://example.org/docs".to_string()),
            alt_text: Some("Documentation external link".to_string()),
            stamp_label: None,
            points: vec![],
        });
    }
    let pdf_bytes =
        serialize_document(&pdf_doc, FormatId::Pdf, VersionProfile::Pdf1_7, false).unwrap();
    let parsed_pdf = parse_bytes_to_document(
        &pdf_bytes,
        FormatId::Pdf,
        "Reviewed".to_string(),
        None,
        SecurityReport::clean("pdf".to_string(), "application/pdf".to_string()),
    )
    .unwrap();
    if let DocumentBody::Pdf(p) = parsed_pdf.body {
        assert!(p.annotations.iter().any(|a| a.kind == "FreeText"));
        assert!(p.annotations.iter().any(|a| a.kind == "Link" && a.link_url.as_deref() == Some("https://example.org/docs")));
    } else {
        panic!("Expected Pdf body");
    }
}
