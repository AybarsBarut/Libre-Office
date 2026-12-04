use serde::{Deserialize, Serialize};

/// High-level office document family.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DocumentKind {
    Word,
    Spreadsheet,
    Presentation,
    Pdf,
    PlainText,
}

/// Supported file formats across Word, Spreadsheet, Presentation, PDF, and Text families.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FormatId {
    Docx,
    Docm,
    Dotx,
    Doc,
    Odt,
    Rtf,
    Markdown,
    Html,
    Txt,
    Epub,
    Xlsx,
    Xlsm,
    Xls,
    Xlsb,
    Ods,
    Csv,
    Tsv,
    Pptx,
    Pptm,
    Ppt,
    Odp,
    Odg,
    Svg,
    Pdf,
}

impl FormatId {
    /// Returns the canonical lowercase file extension without dot.
    pub fn extension(self) -> &'static str {
        match self {
            Self::Docx => "docx",
            Self::Docm => "docm",
            Self::Dotx => "dotx",
            Self::Doc => "doc",
            Self::Odt => "odt",
            Self::Rtf => "rtf",
            Self::Markdown => "md",
            Self::Html => "html",
            Self::Txt => "txt",
            Self::Epub => "epub",
            Self::Xlsx => "xlsx",
            Self::Xlsm => "xlsm",
            Self::Xls => "xls",
            Self::Xlsb => "xlsb",
            Self::Ods => "ods",
            Self::Csv => "csv",
            Self::Tsv => "tsv",
            Self::Pptx => "pptx",
            Self::Pptm => "pptm",
            Self::Ppt => "ppt",
            Self::Odp => "odp",
            Self::Odg => "odg",
            Self::Svg => "svg",
            Self::Pdf => "pdf",
        }
    }

    /// Maps an extension string (case-insensitive, with or without dot) to FormatId.
    pub fn from_extension(ext: &str) -> Option<Self> {
        let norm = ext.trim().trim_start_matches('.').to_ascii_lowercase();
        match norm.as_str() {
            "docx" => Some(Self::Docx),
            "docm" => Some(Self::Docm),
            "dotx" => Some(Self::Dotx),
            "doc" => Some(Self::Doc),
            "odt" => Some(Self::Odt),
            "rtf" => Some(Self::Rtf),
            "md" | "markdown" => Some(Self::Markdown),
            "html" | "htm" => Some(Self::Html),
            "txt" | "log" | "json" | "xml" | "yaml" | "yml" => Some(Self::Txt),
            "epub" => Some(Self::Epub),
            "xlsx" => Some(Self::Xlsx),
            "xlsm" => Some(Self::Xlsm),
            "xls" => Some(Self::Xls),
            "xlsb" => Some(Self::Xlsb),
            "ods" => Some(Self::Ods),
            "csv" => Some(Self::Csv),
            "tsv" => Some(Self::Tsv),
            "pptx" => Some(Self::Pptx),
            "pptm" => Some(Self::Pptm),
            "ppt" => Some(Self::Ppt),
            "odp" => Some(Self::Odp),
            "odg" => Some(Self::Odg),
            "svg" => Some(Self::Svg),
            "pdf" => Some(Self::Pdf),
            _ => None,
        }
    }

    /// Returns the document family for this format.
    pub fn kind(self) -> DocumentKind {
        match self {
            Self::Docx
            | Self::Docm
            | Self::Dotx
            | Self::Doc
            | Self::Odt
            | Self::Rtf
            | Self::Markdown
            | Self::Html
            | Self::Epub => DocumentKind::Word,
            Self::Txt => DocumentKind::PlainText,
            Self::Xlsx | Self::Xlsm | Self::Xls | Self::Xlsb | Self::Ods | Self::Csv | Self::Tsv => {
                DocumentKind::Spreadsheet
            }
            Self::Pptx | Self::Pptm | Self::Ppt | Self::Odp | Self::Odg | Self::Svg => {
                DocumentKind::Presentation
            }
            Self::Pdf => DocumentKind::Pdf,
        }
    }
}

/// Exact format/year version profile for backward-compatible reading and targeted creation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VersionProfile {
    Word2007,
    Word2010,
    Word2013_2019,
    Word2021_365,
    Word97_2003,
    OoxmlStrict,
    Odf1_1,
    Odf1_2,
    Odf1_3,
    Rtf1_9,
    Html5,
    CommonMark,
    Utf8Plain,
    Excel2007,
    Excel2013_365,
    Excel97_2003,
    Rfc4180Csv,
    Tsv,
    PowerPoint2007,
    PowerPoint2013_365,
    PowerPoint97_2003,
    Svg1_1,
    Pdf1_4,
    Pdf1_7,
    Pdf2_0,
    PdfA2b,
    Unknown,
}

impl VersionProfile {
    /// Human-readable label shown in the UI version badge and new-document selector.
    pub fn display_name(self) -> &'static str {
        match self {
            Self::Word2007 => "Word 2007 (OOXML Compat 12)",
            Self::Word2010 => "Word 2010 (OOXML Compat 14)",
            Self::Word2013_2019 => "Word 2013-2019 (OOXML Compat 15)",
            Self::Word2021_365 => "Word 2021 / 365 (OOXML w16)",
            Self::Word97_2003 => "Word 97-2003 (OLE2 Binary)",
            Self::OoxmlStrict => "OOXML Strict (ISO/IEC 29500)",
            Self::Odf1_1 => "OpenDocument 1.1",
            Self::Odf1_2 => "OpenDocument 1.2",
            Self::Odf1_3 => "OpenDocument 1.3",
            Self::Rtf1_9 => "RTF 1.9 (Unicode)",
            Self::Html5 => "HTML5 Document",
            Self::CommonMark => "CommonMark Markdown",
            Self::Utf8Plain => "UTF-8 Plain Text",
            Self::Excel2007 => "Excel 2007 (OOXML)",
            Self::Excel2013_365 => "Excel 2013-365 (OOXML)",
            Self::Excel97_2003 => "Excel 97-2003 (BIFF8)",
            Self::Rfc4180Csv => "CSV (RFC 4180 UTF-8)",
            Self::Tsv => "TSV (Tab-Separated)",
            Self::PowerPoint2007 => "PowerPoint 2007 (OOXML)",
            Self::PowerPoint2013_365 => "PowerPoint 2013-365 (OOXML)",
            Self::PowerPoint97_2003 => "PowerPoint 97-2003 (OLE2)",
            Self::Svg1_1 => "SVG 1.1 Vector Drawing",
            Self::Pdf1_4 => "PDF 1.4",
            Self::Pdf1_7 => "PDF 1.7 (ISO 32000-1)",
            Self::Pdf2_0 => "PDF 2.0 (ISO 32000-2)",
            Self::PdfA2b => "PDF/A-2b (Archival)",
            Self::Unknown => "Auto-Detected",
        }
    }

    /// OOXML Word w:compatSetting compatibilityMode integer when applicable.
    pub fn word_compat_mode(self) -> &'static str {
        match self {
            Self::Word2007 => "12",
            Self::Word2010 => "14",
            Self::Word2013_2019 | Self::Word2021_365 | Self::OoxmlStrict => "15",
            _ => "15",
        }
    }

    /// Default version profile for a given FormatId.
    pub fn default_for_format(format: FormatId) -> Self {
        match format {
            FormatId::Docx | FormatId::Docm | FormatId::Dotx => Self::Word2021_365,
            FormatId::Doc => Self::Word97_2003,
            FormatId::Odt | FormatId::Ods | FormatId::Odp | FormatId::Odg => Self::Odf1_3,
            FormatId::Svg => Self::Svg1_1,
            FormatId::Rtf => Self::Rtf1_9,
            FormatId::Markdown => Self::CommonMark,
            FormatId::Html | FormatId::Epub => Self::Html5,
            FormatId::Txt => Self::Utf8Plain,
            FormatId::Xlsx | FormatId::Xlsm => Self::Excel2013_365,
            FormatId::Xls | FormatId::Xlsb => Self::Excel97_2003,
            FormatId::Csv => Self::Rfc4180Csv,
            FormatId::Tsv => Self::Tsv,
            FormatId::Pptx | FormatId::Pptm => Self::PowerPoint2013_365,
            FormatId::Ppt => Self::PowerPoint97_2003,
            FormatId::Pdf => Self::Pdf1_7,
        }
    }
}

/// Descriptor returned to UI so users can pick any supported format and target year/version.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FormatSupportInfo {
    pub format: FormatId,
    pub kind: DocumentKind,
    pub extension: String,
    pub label: String,
    pub can_read: bool,
    pub can_edit_surgical: bool,
    pub can_create: bool,
    pub can_unlock_protection: bool,
    pub available_versions: Vec<VersionProfile>,
    pub convertible_to: Vec<FormatId>,
}
