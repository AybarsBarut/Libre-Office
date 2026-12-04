use serde::{Deserialize, Serialize};

use crate::security::{ProtectionState, SecurityReport};
use crate::versions::{DocumentKind, FormatId, VersionProfile};

/// Strategy used when saving changes back to disk.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PreservationMode {
    /// Patch only modified XML nodes inside the original archive, preserving everything else verbatim.
    SurgicalPatch,
    /// Write a clean, full archive/document targeting the chosen VersionProfile.
    FullRewrite,
}

/// Common document metadata.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DocumentMetadata {
    pub author: Option<String>,
    pub subject: Option<String>,
    pub keywords: Option<String>,
    pub created_at: Option<String>,
    pub modified_at: Option<String>,
    pub language: Option<String>,
    pub application: Option<String>,
}

/// Complete canonical document payload exchanged across Rust crates, sandbox worker, Tauri IPC, and React UI.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CanonicalDocument {
    pub id: String,
    pub source_path: Option<String>,
    pub title: String,
    pub kind: DocumentKind,
    pub format: FormatId,
    pub detected_version: VersionProfile,
    pub encoding: String,
    pub metadata: DocumentMetadata,
    pub protection: ProtectionState,
    pub security: SecurityReport,
    pub preservation_mode: PreservationMode,
    pub body: DocumentBody,
}

/// Variant document body per office family.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum DocumentBody {
    Word(WordBody),
    Spreadsheet(SpreadsheetBody),
    Presentation(PresentationBody),
    Pdf(PdfBody),
}

// ------------------------- WORD / TEXT MODEL -------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PageOrientation {
    Portrait,
    Landscape,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TextAlign {
    Left,
    Center,
    Right,
    Justify,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TextDirection {
    Ltr,
    Rtl,
    Auto,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ListKind {
    Bullet,
    Numbered,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MarginsMm {
    pub top: f64,
    pub bottom: f64,
    pub left: f64,
    pub right: f64,
}

impl Default for MarginsMm {
    fn default() -> Self {
        Self {
            top: 25.4,
            bottom: 25.4,
            left: 25.4,
            right: 25.4,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PageSetup {
    pub width_mm: f64,
    pub height_mm: f64,
    pub orientation: PageOrientation,
    pub margins_mm: MarginsMm,
    pub columns: u16,
    #[serde(default)]
    pub page_color: Option<String>,
    #[serde(default)]
    pub watermark_text: Option<String>,
}

impl Default for PageSetup {
    fn default() -> Self {
        Self {
            width_mm: 210.0,
            height_mm: 297.0,
            orientation: PageOrientation::Portrait,
            margins_mm: MarginsMm::default(),
            columns: 1,
            page_color: None,
            watermark_text: None,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct LineSpacing {
    /// Multiplier such as 1.0, 1.15, 1.5, 2.0 when rule is proportional.
    pub line_multiple: Option<f64>,
    /// Exact line spacing in points when set.
    pub exact_pt: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ListInfo {
    pub kind: ListKind,
    pub level: u8,
    pub num_id: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TextRunStyle {
    pub bold: bool,
    pub italic: bool,
    pub underline: bool,
    pub strike: bool,
    pub superscript: bool,
    pub subscript: bool,
    pub font_family: Option<String>,
    pub font_size_pt: Option<f64>,
    pub color: Option<String>,
    pub highlight: Option<String>,
    pub language: Option<String>,
    pub rtl: bool,
    pub link_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextRun {
    pub text: String,
    pub style: TextRunStyle,
    /// Optional embedded image payload as base64 data URI when inline image exists.
    pub image_data_uri: Option<String>,
    pub image_width_pt: Option<f64>,
    pub image_height_pt: Option<f64>,
}

impl TextRun {
    pub fn plain(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            style: TextRunStyle::default(),
            image_data_uri: None,
            image_width_pt: None,
            image_height_pt: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParagraphBlock {
    /// Structural coordinate in the original XML (e.g. "p[3]" or "tbl[0]/tr[1]/tc[0]/p[0]").
    pub origin_path: Option<String>,
    /// True when the user modified this block so surgical round-trip updates only changed nodes.
    pub dirty: bool,
    pub style_id: Option<String>,
    pub heading_level: Option<u8>,
    pub alignment: Option<TextAlign>,
    pub direction: TextDirection,
    pub line_spacing: LineSpacing,
    pub space_before_pt: Option<f64>,
    pub space_after_pt: Option<f64>,
    pub indent_left_pt: Option<f64>,
    pub indent_right_pt: Option<f64>,
    pub indent_first_line_pt: Option<f64>,
    pub list_info: Option<ListInfo>,
    pub runs: Vec<TextRun>,
}

impl ParagraphBlock {
    pub fn plain_text(&self) -> String {
        let mut out = String::new();
        for r in &self.runs {
            out.push_str(&r.text);
        }
        out
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TableCellBlock {
    pub origin_path: Option<String>,
    pub col_span: u16,
    pub row_span: u16,
    pub width_pt: Option<f64>,
    pub background: Option<String>,
    pub paragraphs: Vec<ParagraphBlock>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TableRowBlock {
    pub cells: Vec<TableCellBlock>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TableBlock {
    pub origin_path: Option<String>,
    pub dirty: bool,
    pub rows: Vec<TableRowBlock>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum WordBlock {
    Paragraph(ParagraphBlock),
    Table(TableBlock),
    PageBreak,
    HorizontalRule,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct WordBody {
    pub page_setup: PageSetup,
    pub headers: Vec<String>,
    pub footers: Vec<String>,
    pub blocks: Vec<WordBlock>,
}

// ------------------------- SPREADSHEET MODEL -------------------------

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CellStyle {
    pub bold: bool,
    pub italic: bool,
    #[serde(default)]
    pub underline: bool,
    #[serde(default)]
    pub strike: bool,
    #[serde(default)]
    pub wrap_text: bool,
    #[serde(default)]
    pub vertical_align: Option<String>,
    #[serde(default)]
    pub border: Option<String>,
    #[serde(default)]
    pub decimals: Option<u8>,
    pub text_color: Option<String>,
    pub background_color: Option<String>,
    pub align: Option<TextAlign>,
    pub number_format: Option<String>,
    pub font_family: Option<String>,
    pub font_size_pt: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum CellValue {
    Empty,
    Text { value: String },
    Number { value: f64 },
    Bool { value: bool },
    Error { value: String },
}

impl CellValue {
    pub fn to_display_string(&self) -> String {
        match self {
            Self::Empty => String::new(),
            Self::Text { value } => value.clone(),
            Self::Number { value } => {
                if (value - value.trunc()).abs() < 1e-10 {
                    format!("{}", *value as i64)
                } else {
                    format!("{}", value)
                }
            }
            Self::Bool { value } => if *value { "TRUE" } else { "FALSE" }.to_string(),
            Self::Error { value } => value.clone(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CellData {
    pub row: u32,
    pub col: u32,
    pub value: CellValue,
    pub formula: Option<String>,
    pub display: String,
    pub style: CellStyle,
    pub dirty: bool,
    #[serde(default)]
    pub comment: Option<String>,
    #[serde(default)]
    pub link_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConditionalRule {
    pub id: String,
    pub range: String,
    pub rule_type: String,
    pub operator: String,
    pub value1: String,
    #[serde(default)]
    pub value2: Option<String>,
    #[serde(default)]
    pub fill_color: Option<String>,
    #[serde(default)]
    pub text_color: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SheetChart {
    pub id: String,
    pub chart_type: String,
    pub title: String,
    pub data_range: String,
    #[serde(default)]
    pub x_px: f64,
    #[serde(default)]
    pub y_px: f64,
    #[serde(default)]
    pub w_px: f64,
    #[serde(default)]
    pub h_px: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DataValidationRule {
    pub id: String,
    pub range: String,
    pub kind: String,
    pub criteria: String,
    #[serde(default)]
    pub allow_blank: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MergedRange {
    pub start_row: u32,
    pub start_col: u32,
    pub end_row: u32,
    pub end_col: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Sheet {
    pub name: String,
    pub frozen_rows: u32,
    pub frozen_cols: u32,
    pub col_widths: Vec<(u32, f64)>,
    pub row_heights: Vec<(u32, f64)>,
    pub merged_ranges: Vec<MergedRange>,
    pub protected: bool,
    pub cells: Vec<CellData>,
    #[serde(default)]
    pub conditional_rules: Vec<ConditionalRule>,
    #[serde(default)]
    pub charts: Vec<SheetChart>,
    #[serde(default)]
    pub validations: Vec<DataValidationRule>,
    #[serde(default)]
    pub auto_filter_range: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SpreadsheetBody {
    pub sheets: Vec<Sheet>,
    pub active_sheet_index: usize,
    #[serde(default)]
    pub named_ranges: std::collections::BTreeMap<String, String>,
}

// ------------------------- PRESENTATION MODEL -------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SlideElementKind {
    TextBox {
        paragraphs: Vec<ParagraphBlock>,
    },
    Shape {
        shape_type: String,
        fill_color: Option<String>,
        stroke_color: Option<String>,
        #[serde(default)]
        stroke_width_pt: Option<f64>,
        #[serde(default)]
        stroke_dash: Option<String>,
        paragraphs: Vec<ParagraphBlock>,
    },
    Image {
        data_uri: String,
        alt: Option<String>,
    },
    Table {
        table: TableBlock,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SlideElement {
    pub id: String,
    pub origin_path: Option<String>,
    pub dirty: bool,
    pub x_pt: f64,
    pub y_pt: f64,
    pub w_pt: f64,
    pub h_pt: f64,
    #[serde(default)]
    pub rotation_deg: f64,
    #[serde(default)]
    pub opacity: Option<f64>,
    #[serde(default)]
    pub z_index: i32,
    #[serde(default)]
    pub link_url: Option<String>,
    #[serde(default)]
    pub animation: Option<String>,
    pub element: SlideElementKind,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Slide {
    pub index: usize,
    pub origin_path: Option<String>,
    pub dirty: bool,
    pub title: String,
    pub background_color: Option<String>,
    pub notes: String,
    #[serde(default)]
    pub transition: Option<String>,
    #[serde(default)]
    pub layout_name: Option<String>,
    pub elements: Vec<SlideElement>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PresentationBody {
    pub width_pt: f64,
    pub height_pt: f64,
    pub slides: Vec<Slide>,
}

impl Default for PresentationBody {
    fn default() -> Self {
        Self {
            width_pt: 960.0,
            height_pt: 540.0,
            slides: Vec::new(),
        }
    }
}

// ------------------------- PDF MODEL -------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdfPageInfo {
    pub page_number: u32,
    pub width_pt: f64,
    pub height_pt: f64,
    pub rotation: i32,
    pub text_content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdfAnnotation {
    pub id: String,
    pub page_number: u32,
    pub kind: String,
    pub x_pt: f64,
    pub y_pt: f64,
    pub w_pt: f64,
    pub h_pt: f64,
    pub content: String,
    pub color: String,
    pub author: Option<String>,
    #[serde(default)]
    pub font_size_pt: Option<f64>,
    #[serde(default)]
    pub stroke_color: Option<String>,
    #[serde(default)]
    pub link_url: Option<String>,
    #[serde(default)]
    pub alt_text: Option<String>,
    #[serde(default)]
    pub stamp_label: Option<String>,
    #[serde(default)]
    pub points: Vec<(f64, f64)>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdfOutlineItem {
    pub title: String,
    pub page_number: Option<u32>,
    pub level: u8,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PdfBody {
    pub pdf_version: String,
    pub page_count: u32,
    pub pages: Vec<PdfPageInfo>,
    pub annotations: Vec<PdfAnnotation>,
    pub outlines: Vec<PdfOutlineItem>,
    pub sanitized_pdf_base64: Option<String>,
    pub can_extract_text: bool,
    pub encrypted_restrictions: Vec<String>,
    #[serde(default)]
    pub deleted_pages: Vec<u32>,
}
