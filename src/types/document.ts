export type DocumentKind = "word" | "spreadsheet" | "presentation" | "pdf" | "plain_text";

export type FormatId =
  | "docx"
  | "docm"
  | "dotx"
  | "doc"
  | "odt"
  | "rtf"
  | "markdown"
  | "html"
  | "txt"
  | "epub"
  | "xlsx"
  | "xlsm"
  | "xls"
  | "xlsb"
  | "ods"
  | "csv"
  | "tsv"
  | "pptx"
  | "pptm"
  | "ppt"
  | "odp"
  | "odg"
  | "svg"
  | "pdf";

export type VersionProfile =
  | "word2007"
  | "word2010"
  | "word2013_2019"
  | "word2021_365"
  | "word97_2003"
  | "ooxml_strict"
  | "odf1_1"
  | "odf1_2"
  | "odf1_3"
  | "rtf1_9"
  | "html5"
  | "common_mark"
  | "utf8_plain"
  | "excel2007"
  | "excel2013_365"
  | "excel97_2003"
  | "rfc4180_csv"
  | "tsv"
  | "power_point2007"
  | "power_point2013_365"
  | "power_point97_2003"
  | "svg1_1"
  | "pdf1_4"
  | "pdf1_7"
  | "pdf2_0"
  | "pdf_a2b"
  | "unknown";

export type RiskLevel = "safe" | "low" | "medium" | "high" | "critical";
export type ThreatSeverity = "info" | "low" | "medium" | "high" | "critical";

export interface ThreatFinding {
  id: string;
  code: string;
  severity: ThreatSeverity;
  category: string;
  location: string;
  description: string;
  attack_vector: string;
  remediation: string;
}

export interface SecurityReport {
  sha256: string;
  detected_mime: string;
  extension_mismatch: boolean;
  risk_level: RiskLevel;
  quarantined: boolean;
  quarantine_id?: string | null;
  code_execution_blocked: boolean;
  external_network_blocked: boolean;
  findings: ThreatFinding[];
  sanitization_applied: boolean;
  sanitization_actions: string[];
  scanned_at: string;
}

export interface ProtectionDetail {
  kind: string;
  location: string;
  removable_without_password: boolean;
  requires_user_password: boolean;
  description: string;
}

export interface ProtectionState {
  is_read_only: boolean;
  os_read_only: boolean;
  format_protections: ProtectionDetail[];
  unlocked_by_user: boolean;
}

export interface QuarantineEntry {
  id: string;
  original_name: string;
  original_path?: string | null;
  quarantined_path: string;
  sha256: string;
  risk_level: RiskLevel;
  findings_count: number;
  summary: string;
  quarantined_at: string;
}

export interface FormatSupportInfo {
  format: FormatId;
  kind: DocumentKind;
  extension: string;
  label: string;
  can_read: boolean;
  can_edit_surgical: boolean;
  can_create: boolean;
  can_unlock_protection: boolean;
  available_versions: VersionProfile[];
  convertible_to: FormatId[];
}

export type TextAlign = "left" | "center" | "right" | "justify";
export type TextDirection = "ltr" | "rtl" | "auto";

export interface MarginsMm {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface PageSetup {
  width_mm: number;
  height_mm: number;
  orientation: "portrait" | "landscape";
  margins_mm: MarginsMm;
  columns: number;
  page_color?: string | null;
  watermark_text?: string | null;
}

export interface LineSpacing {
  line_multiple?: number | null;
  exact_pt?: number | null;
}

export interface TextRunStyle {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  superscript: boolean;
  subscript: boolean;
  font_family?: string | null;
  font_size_pt?: number | null;
  color?: string | null;
  highlight?: string | null;
  language?: string | null;
  rtl: boolean;
  link_url?: string | null;
}

export interface TextRun {
  text: string;
  style: TextRunStyle;
  image_data_uri?: string | null;
  image_width_pt?: number | null;
  image_height_pt?: number | null;
}

export interface ParagraphBlock {
  origin_path?: string | null;
  dirty: boolean;
  style_id?: string | null;
  heading_level?: number | null;
  alignment?: TextAlign | null;
  direction: TextDirection;
  line_spacing: LineSpacing;
  space_before_pt?: number | null;
  space_after_pt?: number | null;
  indent_left_pt?: number | null;
  indent_right_pt?: number | null;
  indent_first_line_pt?: number | null;
  list_info?: { kind: "bullet" | "numbered"; level: number; num_id?: string | null } | null;
  runs: TextRun[];
}

export interface TableCellBlock {
  origin_path?: string | null;
  col_span: number;
  row_span: number;
  width_pt?: number | null;
  background?: string | null;
  paragraphs: ParagraphBlock[];
}

export interface TableRowBlock {
  cells: TableCellBlock[];
}

export interface TableBlock {
  origin_path?: string | null;
  dirty: boolean;
  rows: TableRowBlock[];
}

export type WordBlock =
  | ({ kind: "paragraph" } & ParagraphBlock)
  | ({ kind: "table" } & TableBlock)
  | { kind: "page_break" }
  | { kind: "horizontal_rule" };

export interface WordBody {
  type: "word";
  page_setup: PageSetup;
  headers: string[];
  footers: string[];
  blocks: WordBlock[];
}

export type CellValue =
  | { kind: "empty" }
  | { kind: "text"; value: string }
  | { kind: "number"; value: number }
  | { kind: "bool"; value: boolean }
  | { kind: "error"; value: string };

export interface CellStyle {
  bold: boolean;
  italic: boolean;
  underline?: boolean;
  strike?: boolean;
  wrap_text?: boolean;
  vertical_align?: "top" | "middle" | "bottom" | string | null;
  border?: string | null;
  decimals?: number | null;
  text_color?: string | null;
  background_color?: string | null;
  align?: TextAlign | null;
  number_format?: string | null;
  font_family?: string | null;
  font_size_pt?: number | null;
}

export interface CellData {
  row: number;
  col: number;
  value: CellValue;
  formula?: string | null;
  display: string;
  style: CellStyle;
  dirty: boolean;
  comment?: string | null;
  link_url?: string | null;
}

export interface ConditionalRule {
  id: string;
  range: string;
  rule_type: string;
  operator: string;
  value1: string;
  value2?: string | null;
  fill_color?: string | null;
  text_color?: string | null;
}

export interface SheetChart {
  id: string;
  chart_type: string;
  title: string;
  data_range: string;
  x_px: number;
  y_px: number;
  w_px: number;
  h_px: number;
}

export interface DataValidationRule {
  id: string;
  range: string;
  kind: string;
  criteria: string;
  allow_blank?: boolean;
}

export interface Sheet {
  name: string;
  frozen_rows: number;
  frozen_cols: number;
  col_widths: [number, number][];
  row_heights: [number, number][];
  merged_ranges: { start_row: number; start_col: number; end_row: number; end_col: number }[];
  protected: boolean;
  cells: CellData[];
  conditional_rules?: ConditionalRule[];
  charts?: SheetChart[];
  validations?: DataValidationRule[];
  auto_filter_range?: string | null;
}

export interface SpreadsheetBody {
  type: "spreadsheet";
  sheets: Sheet[];
  active_sheet_index: number;
  named_ranges?: Record<string, string>;
}

export type SlideElementKind =
  | { kind: "text_box"; paragraphs: ParagraphBlock[] }
  | {
      kind: "shape";
      shape_type: string;
      fill_color?: string | null;
      stroke_color?: string | null;
      stroke_width_pt?: number | null;
      stroke_dash?: string | null;
      paragraphs: ParagraphBlock[];
    }
  | { kind: "image"; data_uri: string; alt?: string | null }
  | { kind: "table"; table: TableBlock };

export interface SlideElement {
  id: string;
  origin_path?: string | null;
  dirty: boolean;
  x_pt: number;
  y_pt: number;
  w_pt: number;
  h_pt: number;
  rotation_deg?: number;
  opacity?: number | null;
  z_index?: number;
  link_url?: string | null;
  animation?: string | null;
  element: SlideElementKind;
}

export interface Slide {
  index: number;
  origin_path?: string | null;
  dirty: boolean;
  title: string;
  background_color?: string | null;
  notes: string;
  transition?: string | null;
  layout_name?: string | null;
  elements: SlideElement[];
}

export interface PresentationBody {
  type: "presentation";
  width_pt: number;
  height_pt: number;
  slides: Slide[];
}

export interface PdfPageInfo {
  page_number: number;
  width_pt: number;
  height_pt: number;
  rotation: number;
  text_content: string;
}

export interface PdfAnnotation {
  id: string;
  page_number: number;
  kind: string;
  x_pt: number;
  y_pt: number;
  w_pt: number;
  h_pt: number;
  content: string;
  color: string;
  author?: string | null;
  font_size_pt?: number | null;
  stroke_color?: string | null;
  link_url?: string | null;
  alt_text?: string | null;
  stamp_label?: string | null;
  points?: [number, number][];
}

export interface PdfBody {
  type: "pdf";
  pdf_version: string;
  page_count: number;
  pages: PdfPageInfo[];
  annotations: PdfAnnotation[];
  outlines: { title: string; page_number?: number | null; level: number }[];
  sanitized_pdf_base64?: string | null;
  can_extract_text: boolean;
  encrypted_restrictions: string[];
  deleted_pages?: number[];
}

export type DocumentBody = WordBody | SpreadsheetBody | PresentationBody | PdfBody;

export interface CanonicalDocument {
  id: string;
  source_path?: string | null;
  title: string;
  kind: DocumentKind;
  format: FormatId;
  detected_version: VersionProfile;
  encoding: string;
  metadata: {
    author?: string | null;
    subject?: string | null;
    keywords?: string | null;
    created_at?: string | null;
    modified_at?: string | null;
    language?: string | null;
    application?: string | null;
  };
  protection: ProtectionState;
  security: SecurityReport;
  preservation_mode: "surgical_patch" | "full_rewrite";
  body: DocumentBody;
}

export interface UpdateCheckResult {
  current_version: string;
  latest_version: string;
  tag_name: string;
  update_available: boolean;
  release_name: string;
  release_notes: string;
  published_at: string;
  html_url: string;
  asset_name?: string | null;
  asset_url?: string | null;
  asset_size?: number | null;
  checksums_url?: string | null;
  repo: string;
}

export interface UpdateInstallResult {
  installed_version: string;
  sha256_verified: boolean;
  restarting: boolean;
  message: string;
}
