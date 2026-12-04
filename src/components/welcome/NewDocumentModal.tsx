import { useEffect, useMemo, useState, type FormEvent } from "react";
import { FilePlus2, X } from "lucide-react";
import { t } from "../../i18n";
import { useWorkspaceStore } from "../../store/workspace";
import type {
  DocumentKind,
  FormatId,
  FormatSupportInfo,
  VersionProfile,
} from "../../types/document";

const VERSION_LABELS: Record<VersionProfile, string> = {
  word2007: "Word 2007 (OOXML Compat 12)",
  word2010: "Word 2010 (OOXML Compat 14)",
  word2013_2019: "Word 2013-2019 (OOXML Compat 15)",
  word2021_365: "Word 2021 / 365 (OOXML w16)",
  word97_2003: "Word 97-2003 (OLE2 Binary)",
  ooxml_strict: "OOXML Strict (ISO/IEC 29500)",
  odf1_1: "OpenDocument 1.1",
  odf1_2: "OpenDocument 1.2",
  odf1_3: "OpenDocument 1.3",
  rtf1_9: "RTF 1.9 (Unicode)",
  html5: "HTML5 Document",
  common_mark: "CommonMark Markdown",
  utf8_plain: "UTF-8 Plain Text",
  excel2007: "Excel 2007 (OOXML)",
  excel2013_365: "Excel 2013-365 (OOXML)",
  excel97_2003: "Excel 97-2003 (BIFF8)",
  rfc4180_csv: "CSV (RFC 4180 UTF-8)",
  tsv: "TSV (Tab-Separated)",
  power_point2007: "PowerPoint 2007 (OOXML)",
  power_point2013_365: "PowerPoint 2013-365 (OOXML)",
  power_point97_2003: "PowerPoint 97-2003 (OLE2)",
  svg1_1: "SVG 1.1 Vector Drawing",
  pdf1_4: "PDF 1.4",
  pdf1_7: "PDF 1.7 (ISO 32000-1)",
  pdf2_0: "PDF 2.0 (ISO 32000-2)",
  pdf_a2b: "PDF/A-2b (Archival)",
  unknown: "Auto-Detected",
};

export function formatVersionLabel(version: VersionProfile): string {
  return VERSION_LABELS[version] ?? version;
}

export function getFormatExtension(format: FormatId): string {
  return format === "markdown" ? "md" : format;
}

const WORD_EXPORTS: FormatId[] = ["docx", "odt", "rtf", "markdown", "html", "txt", "pdf"];
const SHEET_EXPORTS: FormatId[] = ["xlsx", "ods", "csv", "tsv", "html", "pdf"];
const PRES_EXPORTS: FormatId[] = ["pptx", "odp", "odg", "svg", "html", "pdf"];

export const FALLBACK_FORMATS: FormatSupportInfo[] = [
  {
    format: "docx",
    kind: "word",
    extension: "docx",
    label: "Microsoft Word (OOXML)",
    can_read: true,
    can_edit_surgical: true,
    can_create: true,
    can_unlock_protection: true,
    available_versions: ["word2021_365", "word2013_2019", "word2010", "word2007", "ooxml_strict"],
    convertible_to: WORD_EXPORTS,
  },
  {
    format: "odt",
    kind: "word",
    extension: "odt",
    label: "OpenDocument Text (ODF)",
    can_read: true,
    can_edit_surgical: true,
    can_create: true,
    can_unlock_protection: true,
    available_versions: ["odf1_3", "odf1_2", "odf1_1"],
    convertible_to: WORD_EXPORTS,
  },
  {
    format: "rtf",
    kind: "word",
    extension: "rtf",
    label: "Rich Text Format (RTF)",
    can_read: true,
    can_edit_surgical: false,
    can_create: true,
    can_unlock_protection: false,
    available_versions: ["rtf1_9"],
    convertible_to: WORD_EXPORTS,
  },
  {
    format: "markdown",
    kind: "word",
    extension: "md",
    label: "Markdown (CommonMark)",
    can_read: true,
    can_edit_surgical: false,
    can_create: true,
    can_unlock_protection: false,
    available_versions: ["common_mark"],
    convertible_to: WORD_EXPORTS,
  },
  {
    format: "html",
    kind: "word",
    extension: "html",
    label: "HTML5 Document",
    can_read: true,
    can_edit_surgical: false,
    can_create: true,
    can_unlock_protection: false,
    available_versions: ["html5"],
    convertible_to: WORD_EXPORTS,
  },
  {
    format: "txt",
    kind: "plain_text",
    extension: "txt",
    label: "Plain Text (UTF-8)",
    can_read: true,
    can_edit_surgical: false,
    can_create: true,
    can_unlock_protection: false,
    available_versions: ["utf8_plain"],
    convertible_to: WORD_EXPORTS,
  },
  {
    format: "xlsx",
    kind: "spreadsheet",
    extension: "xlsx",
    label: "Microsoft Excel (OOXML)",
    can_read: true,
    can_edit_surgical: true,
    can_create: true,
    can_unlock_protection: true,
    available_versions: ["excel2013_365", "excel2007", "ooxml_strict"],
    convertible_to: SHEET_EXPORTS,
  },
  {
    format: "ods",
    kind: "spreadsheet",
    extension: "ods",
    label: "OpenDocument Spreadsheet (ODF)",
    can_read: true,
    can_edit_surgical: false,
    can_create: true,
    can_unlock_protection: true,
    available_versions: ["odf1_3", "odf1_2"],
    convertible_to: SHEET_EXPORTS,
  },
  {
    format: "csv",
    kind: "spreadsheet",
    extension: "csv",
    label: "CSV (RFC 4180)",
    can_read: true,
    can_edit_surgical: false,
    can_create: true,
    can_unlock_protection: false,
    available_versions: ["rfc4180_csv"],
    convertible_to: SHEET_EXPORTS,
  },
  {
    format: "pptx",
    kind: "presentation",
    extension: "pptx",
    label: "Microsoft PowerPoint (OOXML)",
    can_read: true,
    can_edit_surgical: true,
    can_create: true,
    can_unlock_protection: true,
    available_versions: ["power_point2013_365", "power_point2007", "ooxml_strict"],
    convertible_to: PRES_EXPORTS,
  },
  {
    format: "odp",
    kind: "presentation",
    extension: "odp",
    label: "OpenDocument Presentation (ODF)",
    can_read: true,
    can_edit_surgical: false,
    can_create: true,
    can_unlock_protection: true,
    available_versions: ["odf1_3", "odf1_2"],
    convertible_to: PRES_EXPORTS,
  },
  {
    format: "odg",
    kind: "presentation",
    extension: "odg",
    label: "OpenDocument Drawing (ODF)",
    can_read: true,
    can_edit_surgical: true,
    can_create: true,
    can_unlock_protection: true,
    available_versions: ["odf1_3", "odf1_2"],
    convertible_to: PRES_EXPORTS,
  },
  {
    format: "svg",
    kind: "presentation",
    extension: "svg",
    label: "Scalable Vector Graphics (SVG)",
    can_read: true,
    can_edit_surgical: false,
    can_create: true,
    can_unlock_protection: false,
    available_versions: ["svg1_1"],
    convertible_to: PRES_EXPORTS,
  },
  {
    format: "pdf",
    kind: "pdf",
    extension: "pdf",
    label: "Portable Document Format (PDF)",
    can_read: true,
    can_edit_surgical: true,
    can_create: true,
    can_unlock_protection: true,
    available_versions: ["pdf1_7", "pdf2_0", "pdf1_4"],
    convertible_to: WORD_EXPORTS,
  },
];

type FamilyChoice = "word" | "spreadsheet" | "presentation" | "pdf";

const FAMILY_OPTIONS: { id: FamilyChoice; label: string }[] = [
  { id: "word", label: "Word & Text" },
  { id: "spreadsheet", label: "Spreadsheet" },
  { id: "presentation", label: "Presentation & Draw" },
  { id: "pdf", label: "PDF" },
];

const SCRIPT_LANGUAGES: { code: string; label: string }[] = [
  { code: "tr-TR", label: "Turkish (tr-TR) - LTR" },
  { code: "en-US", label: "English (en-US) - LTR" },
  { code: "ar-SA", label: "Arabic (ar-SA) - RTL" },
  { code: "de-DE", label: "German (de-DE) - LTR" },
  { code: "fr-FR", label: "French (fr-FR) - LTR" },
  { code: "es-ES", label: "Spanish (es-ES) - LTR" },
  { code: "ja-JP", label: "Japanese (ja-JP) - LTR" },
  { code: "zh-CN", label: "Chinese (zh-CN) - LTR" },
  { code: "ru-RU", label: "Russian (ru-RU) - LTR" },
];

export function NewDocumentModal() {
  const open = useWorkspaceStore((s) => s.newDocModalOpen);
  const setOpen = useWorkspaceStore((s) => s.setNewDocModalOpen);
  const formats = useWorkspaceStore((s) => s.formats);
  const createNew = useWorkspaceStore((s) => s.createNew);
  const loading = useWorkspaceStore((s) => s.loading);
  const language = useWorkspaceStore((s) => s.language);

  const catalog = formats.length > 0 ? formats : FALLBACK_FORMATS;

  const [title, setTitle] = useState("Untitled Document");
  const [family, setFamily] = useState<FamilyChoice>("word");
  const [selectedFormat, setSelectedFormat] = useState<FormatId>("docx");
  const [selectedVersion, setSelectedVersion] = useState<VersionProfile>("word2021_365");
  const [docLang, setDocLang] = useState("en-US");

  const familyFormats = useMemo(() => {
    return catalog.filter((f) => {
      if (!f.can_create) return false;
      if (family === "word") {
        return f.kind === "word" || f.kind === "plain_text";
      }
      return f.kind === family;
    });
  }, [catalog, family]);

  const activeFormatInfo = useMemo(() => {
    return (
      familyFormats.find((f) => f.format === selectedFormat) ??
      familyFormats[0] ??
      catalog[0]
    );
  }, [familyFormats, selectedFormat, catalog]);

  const availableVersions = activeFormatInfo?.available_versions ?? [];

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  const handleFamilyChange = (nextFamily: FamilyChoice) => {
    setFamily(nextFamily);
    const matching = catalog.filter((f) =>
      f.can_create && (nextFamily === "word" ? f.kind === "word" || f.kind === "plain_text" : f.kind === nextFamily),
    );
    const first = matching[0];
    if (first) {
      setSelectedFormat(first.format);
      if (first.available_versions[0]) {
        setSelectedVersion(first.available_versions[0]);
      }
    }
  };

  const handleFormatChange = (fmt: FormatId) => {
    setSelectedFormat(fmt);
    const info = familyFormats.find((f) => f.format === fmt);
    if (info && info.available_versions[0]) {
      setSelectedVersion(info.available_versions[0]);
    }
  };

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const fmt = activeFormatInfo?.format ?? selectedFormat;
    const actualKind: DocumentKind = activeFormatInfo?.kind ?? (family === "word" && fmt === "txt" ? "plain_text" : family);
    const ver = availableVersions.includes(selectedVersion)
      ? selectedVersion
      : (availableVersions[0] ?? "word2021_365");
    await createNew(actualKind, fmt, ver, title.trim() || "Untitled Document", docLang);
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-doc-modal-title"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-lg rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-popover)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--bg-active)] text-[var(--accent-primary)]">
              <FilePlus2 size={17} strokeWidth={1.75} />
            </div>
            <h2 id="new-doc-modal-title" className="text-[14px] font-semibold text-[var(--text-primary)]">
              {t(language, "createTitle")}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label={t(language, "cancelBtn")}
            className="rounded-[var(--radius-sm)] p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div>
            <label
              htmlFor="new-doc-title"
              className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
            >
              {t(language, "docTitleLabel")}
            </label>
            <input
              id="new-doc-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              autoFocus
              className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[13px] text-[var(--text-primary)]"
            />
          </div>

          <div>
            <span className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
              {t(language, "docFamilyLabel")}
            </span>
            <div className="grid grid-cols-4 gap-2">
              {FAMILY_OPTIONS.map((opt) => {
                const active = family === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleFamilyChange(opt.id)}
                    className={`rounded-[var(--radius-sm)] border px-2.5 py-2 text-[12px] font-medium transition ${
                      active
                        ? "border-[var(--accent-primary)] bg-[var(--bg-active)] text-[var(--accent-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="new-doc-format"
                className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
              >
                {t(language, "docFormatLabel")}
              </label>
              <select
                id="new-doc-format"
                value={activeFormatInfo?.format ?? selectedFormat}
                onChange={(e) => handleFormatChange(e.target.value as FormatId)}
                className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
              >
                {familyFormats.map((f) => (
                  <option key={f.format} value={f.format}>
                    .{f.extension} - {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="new-doc-version"
                className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
              >
                {t(language, "docVersionLabel")}
              </label>
              <select
                id="new-doc-version"
                value={
                  availableVersions.includes(selectedVersion)
                    ? selectedVersion
                    : (availableVersions[0] ?? "")
                }
                onChange={(e) => setSelectedVersion(e.target.value as VersionProfile)}
                className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
              >
                {availableVersions.map((ver) => (
                  <option key={ver} value={ver}>
                    {formatVersionLabel(ver)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="new-doc-lang"
              className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
            >
              {t(language, "docLanguageLabel")}
            </label>
            <select
              id="new-doc-lang"
              value={docLang}
              onChange={(e) => setDocLang(e.target.value)}
              className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
            >
              {SCRIPT_LANGUAGES.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] pt-4">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
            >
              {t(language, "cancelBtn")}
            </button>
            <button
              type="submit"
              disabled={loading}
              className="rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-4 py-1.5 text-[12px] font-medium text-[var(--text-on-accent)] transition hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
            >
              {t(language, "createBtn")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
