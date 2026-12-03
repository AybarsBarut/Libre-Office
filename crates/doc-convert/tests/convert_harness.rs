use core_model::{DocumentBody, DocumentKind, FormatId, ParagraphBlock, TextRun, VersionProfile, WordBlock};
use doc_convert::convert_file;
use doc_formats::{create_new_document, serialize_document};

#[test]
fn converts_across_word_and_presentation_families() {
    let mut doc = create_new_document(
        DocumentKind::Word,
        FormatId::Docx,
        VersionProfile::Word2021_365,
        "Convert".to_string(),
        Some("tr-TR".to_string()),
    );
    if let DocumentBody::Word(ref mut w) = doc.body {
        w.blocks = vec![WordBlock::Paragraph(ParagraphBlock {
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
            runs: vec![TextRun::plain("Conversion check ğüşiöç")],
        })];
    }

    let dir = std::env::temp_dir().join(format!("lo-docconv-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let src = dir.join("src.docx");
    std::fs::write(&src, serialize_document(&doc, FormatId::Docx, VersionProfile::Word2021_365, false).unwrap()).unwrap();

    for (fmt, ext) in [
        (FormatId::Odt, "odt"),
        (FormatId::Rtf, "rtf"),
        (FormatId::Markdown, "md"),
        (FormatId::Html, "html"),
        (FormatId::Txt, "txt"),
        (FormatId::Pdf, "pdf"),
    ] {
        let dest = dir.join(format!("out.{ext}"));
        let res = convert_file(&src, fmt, None, &dest).unwrap();
        assert_eq!(res.format, fmt);
        assert!(dest.exists());
    }
    let _ = std::fs::remove_dir_all(&dir);
}
