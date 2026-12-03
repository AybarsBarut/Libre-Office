import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowRightLeft, FolderOpen, X } from "lucide-react";
import { t } from "../../i18n";
import { isTauriRuntime, pickSaveFilePath } from "../../lib/ipc";
import { useWorkspaceStore } from "../../store/workspace";
import type { CanonicalDocument, FormatId, VersionProfile } from "../../types/document";
import {
  FALLBACK_FORMATS,
  formatVersionLabel,
  getFormatExtension,
} from "../welcome/NewDocumentModal";

function buildDefaultDestPath(doc: CanonicalDocument, targetFormat: FormatId): string {
  const ext = getFormatExtension(targetFormat);
  if (doc.source_path) {
    if (/\.[^.\\/]+$/.test(doc.source_path)) {
      return doc.source_path.replace(/\.[^.\\/]+$/, `.converted.${ext}`);
    }
    return `${doc.source_path}.${ext}`;
  }
  const cleanTitle = doc.title.replace(/\.[^.]+$/, "") || "document";
  return `${cleanTitle}.${ext}`;
}

export function ConvertModal() {
  const open = useWorkspaceStore((s) => s.convertModalOpen);
  const setOpen = useWorkspaceStore((s) => s.setConvertModalOpen);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const formats = useWorkspaceStore((s) => s.formats);
  const convertActive = useWorkspaceStore((s) => s.convertActive);
  const loading = useWorkspaceStore((s) => s.loading);
  const language = useWorkspaceStore((s) => s.language);

  const activeDoc = tabs.find((tab) => tab.id === activeTabId)?.doc ?? null;
  const catalog = formats.length > 0 ? formats : FALLBACK_FORMATS;

  const convertibleTargets = useMemo<FormatId[]>(() => {
    if (!activeDoc) return [];
    const sourceInfo = catalog.find((f) => f.format === activeDoc.format);
    if (sourceInfo && sourceInfo.convertible_to.length > 0) {
      return sourceInfo.convertible_to;
    }
    return ["docx", "odt", "rtf", "markdown", "html", "txt", "pdf"];
  }, [activeDoc, catalog]);

  const [targetFormat, setTargetFormat] = useState<FormatId>("pdf");
  const [targetVersion, setTargetVersion] = useState<VersionProfile | "">("");
  const [destPath, setDestPath] = useState("");

  useEffect(() => {
    if (!open || !activeDoc) return;
    const initialTarget =
      convertibleTargets.find((f) => f !== activeDoc.format) ?? convertibleTargets[0] ?? "pdf";
    setTargetFormat(initialTarget);
    setTargetVersion("");
    setDestPath(buildDefaultDestPath(activeDoc, initialTarget));
  }, [open, activeDoc, convertibleTargets]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  if (!open || !activeDoc) return null;

  const targetInfo = catalog.find((f) => f.format === targetFormat);
  const targetVersions = targetInfo?.available_versions ?? [];

  const handleFormatChange = (nextFmt: FormatId) => {
    setTargetFormat(nextFmt);
    setTargetVersion("");
    setDestPath(buildDefaultDestPath(activeDoc, nextFmt));
  };

  const handleBrowse = async () => {
    const ext = getFormatExtension(targetFormat);
    const chosen = await pickSaveFilePath(`${activeDoc.title}.${ext}`, ext);
    if (chosen) {
      setDestPath(chosen);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const resolvedPath = destPath.trim() || buildDefaultDestPath(activeDoc, targetFormat);
    await convertActive(targetFormat, targetVersion === "" ? null : targetVersion, resolvedPath);
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="convert-modal-title"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-lg rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-popover)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--bg-active)] text-[var(--accent-primary)]">
              <ArrowRightLeft size={17} strokeWidth={1.75} />
            </div>
            <div>
              <h2 id="convert-modal-title" className="text-[14px] font-semibold text-[var(--text-primary)]">
                {t(language, "convertTitle")}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Source: {activeDoc.title}.{getFormatExtension(activeDoc.format)} (
                {formatVersionLabel(activeDoc.detected_version)})
              </p>
            </div>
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

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-5">
          <div>
            <label
              htmlFor="convert-target-format"
              className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
            >
              {t(language, "targetFormat")}
            </label>
            <select
              id="convert-target-format"
              value={targetFormat}
              onChange={(e) => handleFormatChange(e.target.value as FormatId)}
              className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[13px] text-[var(--text-primary)]"
            >
              {convertibleTargets.map((fmtId) => {
                const info = catalog.find((f) => f.format === fmtId);
                return (
                  <option key={fmtId} value={fmtId}>
                    .{getFormatExtension(fmtId).toUpperCase()} - {info?.label ?? fmtId.toUpperCase()}
                  </option>
                );
              })}
            </select>
          </div>

          <div>
            <label
              htmlFor="convert-target-version"
              className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
            >
              {t(language, "targetVersion")}
            </label>
            <select
              id="convert-target-version"
              value={targetVersion}
              onChange={(e) => setTargetVersion(e.target.value as VersionProfile | "")}
              className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[13px] text-[var(--text-primary)]"
            >
              <option value="">Default for target format</option>
              {targetVersions.map((ver) => (
                <option key={ver} value={ver}>
                  {formatVersionLabel(ver)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="convert-dest-path"
              className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
            >
              {t(language, "destPath")}
            </label>
            <div className="flex gap-2">
              <input
                id="convert-dest-path"
                type="text"
                value={destPath}
                onChange={(e) => setDestPath(e.target.value)}
                required
                className="flex-1 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[13px] text-[var(--text-primary)]"
              />
              {isTauriRuntime() && (
                <button
                  type="button"
                  onClick={() => void handleBrowse()}
                  aria-label="Browse destination path"
                  className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <FolderOpen size={14} strokeWidth={1.75} />
                  Browse
                </button>
              )}
            </div>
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
              disabled={loading || !destPath.trim()}
              className="rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-4 py-1.5 text-[12px] font-medium text-[var(--text-on-accent)] transition hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
            >
              {t(language, "convertBtn")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
