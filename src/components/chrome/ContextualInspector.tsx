import { useState } from "react";
import {
  FileCheck2,
  Lock,
  MessageSquareText,
  Presentation,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  TableProperties,
  Unlock,
  X,
} from "lucide-react";
import { t } from "../../i18n";
import { useWorkspaceStore } from "../../store/workspace";
import type { MarginsMm } from "../../types/document";
import { getRiskMeta } from "../overlays/SecurityDrawer";
import { formatVersionLabel, getFormatExtension } from "../welcome/NewDocumentModal";

export function ContextualInspector() {
  const inspectorOpen = useWorkspaceStore((s) => s.inspectorOpen);
  const toggleInspector = useWorkspaceStore((s) => s.toggleInspector);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const unlockActive = useWorkspaceStore((s) => s.unlockActive);
  const setSecurityDrawerOpen = useWorkspaceStore((s) => s.setSecurityDrawerOpen);
  const updateActiveBody = useWorkspaceStore((s) => s.updateActiveBody);
  const loading = useWorkspaceStore((s) => s.loading);
  const language = useWorkspaceStore((s) => s.language);

  const [selectedSlideIdx, setSelectedSlideIdx] = useState(0);

  const activeDoc = tabs.find((tab) => tab.id === activeTabId)?.doc ?? null;
  if (!inspectorOpen || !activeDoc) return null;

  const { metadata, protection, security, body } = activeDoc;
  const risk = getRiskMeta(security.risk_level);

  const updateWordMargin = (side: keyof MarginsMm, value: number) => {
    if (body.type !== "word" || Number.isNaN(value)) return;
    updateActiveBody({
      ...body,
      page_setup: {
        ...body.page_setup,
        margins_mm: {
          ...body.page_setup.margins_mm,
          [side]: Math.max(0, Math.min(100, value)),
        },
      },
    });
  };

  const updateHeaderFooter = (kind: "headers" | "footers", value: string) => {
    if (body.type !== "word") return;
    const next = [...body[kind]];
    next[0] = value;
    updateActiveBody({
      ...body,
      [kind]: next,
    });
  };

  return (
    <aside
      aria-label={t(language, "inspector")}
      className="glass-chrome no-print flex h-full w-[280px] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] select-none"
    >
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <SlidersHorizontal size={14} strokeWidth={1.75} className="text-[var(--accent-primary)]" />
          <span className="text-[12px] font-semibold text-[var(--text-primary)]">
            {t(language, "inspector")}
          </span>
        </div>
        <button
          type="button"
          onClick={toggleInspector}
          aria-label="Close Inspector"
          className="rounded p-1 text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <X size={14} strokeWidth={1.75} />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-3.5 text-[12px]">
        <section className="space-y-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Document Profile
          </div>
          <div className="truncate font-semibold text-[var(--text-primary)]" title={activeDoc.title}>
            {activeDoc.title}.{getFormatExtension(activeDoc.format)}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <span className="rounded-[var(--radius-pill)] bg-[var(--bg-active)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-primary)]">
              {formatVersionLabel(activeDoc.detected_version)}
            </span>
            <span
              className="inline-flex items-center gap-1 rounded-[var(--radius-pill)] px-2 py-0.5 text-[10px] font-semibold"
              style={{
                color:
                  activeDoc.preservation_mode === "surgical_patch"
                    ? "var(--status-safe)"
                    : "var(--status-info)",
                backgroundColor:
                  activeDoc.preservation_mode === "surgical_patch"
                    ? "var(--status-safe-bg)"
                    : "var(--status-info-bg)",
              }}
            >
              <FileCheck2 size={11} strokeWidth={1.75} />
              {activeDoc.preservation_mode === "surgical_patch"
                ? t(language, "surgicalMode")
                : t(language, "rewriteMode")}
            </span>
          </div>

          <dl className="grid grid-cols-[74px_1fr] gap-x-2 gap-y-1 pt-1 text-[11px]">
            <dt className="text-[var(--text-muted)]">Encoding</dt>
            <dd className="truncate font-medium text-[var(--text-primary)]">{activeDoc.encoding}</dd>
            {metadata.author && (
              <>
                <dt className="text-[var(--text-muted)]">Author</dt>
                <dd className="truncate text-[var(--text-primary)]">{metadata.author}</dd>
              </>
            )}
            {metadata.application && (
              <>
                <dt className="text-[var(--text-muted)]">Generator</dt>
                <dd className="truncate text-[var(--text-primary)]">{metadata.application}</dd>
              </>
            )}
            {metadata.language && (
              <>
                <dt className="text-[var(--text-muted)]">Language</dt>
                <dd className="truncate text-[var(--text-primary)]">{metadata.language}</dd>
              </>
            )}
            {metadata.modified_at && (
              <>
                <dt className="text-[var(--text-muted)]">Modified</dt>
                <dd className="tabular-nums truncate text-[var(--text-primary)]">
                  {metadata.modified_at}
                </dd>
              </>
            )}
          </dl>
        </section>

        <section className="space-y-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Protection
            </span>
            <span
              className="inline-flex items-center gap-1 rounded-[var(--radius-pill)] px-2 py-0.5 text-[10px] font-semibold"
              style={{
                color: protection.is_read_only ? "var(--status-warning)" : "var(--status-safe)",
                backgroundColor: protection.is_read_only
                  ? "var(--status-warning-bg)"
                  : "var(--status-safe-bg)",
              }}
            >
              {protection.is_read_only ? (
                <Lock size={10} strokeWidth={1.75} />
              ) : (
                <Unlock size={10} strokeWidth={1.75} />
              )}
              {protection.is_read_only
                ? t(language, "readOnlyLocked")
                : t(language, "readOnlyUnlocked")}
            </span>
          </div>

          {protection.format_protections.length > 0 && (
            <ul className="space-y-1 text-[11px] text-[var(--text-secondary)]">
              {protection.format_protections.map((prot, idx) => (
                <li
                  key={idx}
                  className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1"
                >
                  <div className="font-medium text-[var(--text-primary)]">{prot.kind}</div>
                  <div className="text-[10px] text-[var(--text-muted)]">{prot.description}</div>
                </li>
              ))}
            </ul>
          )}

          {protection.is_read_only && (
            <button
              type="button"
              disabled={loading || !activeDoc.source_path}
              onClick={() => void unlockActive()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--status-warning)] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:opacity-90 disabled:opacity-45"
            >
              <Unlock size={13} strokeWidth={1.75} />
              {t(language, "unlockAction")}
            </button>
          )}
        </section>

        <section className="space-y-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Security Shield
            </span>
            <span
              className="inline-flex items-center gap-1 rounded-[var(--radius-pill)] px-2 py-0.5 text-[10px] font-semibold"
              style={{ color: risk.color, backgroundColor: risk.bg }}
            >
              {security.quarantined ? (
                <ShieldAlert size={10} strokeWidth={1.75} />
              ) : (
                <ShieldCheck size={10} strokeWidth={1.75} />
              )}
              {risk.label}
            </span>
          </div>

          <div className="tabular-nums text-[11px] text-[var(--text-secondary)]">
            {security.findings.length} finding(s) · Code Exec{" "}
            {security.code_execution_blocked ? "Blocked" : "Checked"}
          </div>

          <button
            type="button"
            onClick={() => setSecurityDrawerOpen(true)}
            className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
          >
            View Details
          </button>
        </section>

        {body.type === "word" && (
          <section className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Page Setup & Headers
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[10px] text-[var(--text-muted)]">
                  Orientation
                </label>
                <select
                  aria-label="Page orientation"
                  value={body.page_setup.orientation}
                  onChange={(e) => {
                    const nextOrient = e.target.value as "portrait" | "landscape";
                    const minD = Math.min(body.page_setup.width_mm, body.page_setup.height_mm);
                    const maxD = Math.max(body.page_setup.width_mm, body.page_setup.height_mm);
                    updateActiveBody({
                      ...body,
                      page_setup: {
                        ...body.page_setup,
                        orientation: nextOrient,
                        width_mm: nextOrient === "landscape" ? maxD : minD,
                        height_mm: nextOrient === "landscape" ? minD : maxD,
                      },
                    });
                  }}
                  className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-[var(--text-muted)]">
                  Columns
                </label>
                <input
                  type="number"
                  min={1}
                  max={4}
                  aria-label="Page columns"
                  value={body.page_setup.columns}
                  onChange={(e) =>
                    updateActiveBody({
                      ...body,
                      page_setup: {
                        ...body.page_setup,
                        columns: Math.max(1, Math.min(4, Number(e.target.value) || 1)),
                      },
                    })
                  }
                  className="tabular-nums w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
                />
              </div>
            </div>

            <div>
              <div className="mb-1 text-[10px] text-[var(--text-muted)]">Margins (mm)</div>
              <div className="grid grid-cols-2 gap-1.5">
                {(["top", "bottom", "left", "right"] as (keyof MarginsMm)[]).map((side) => (
                  <label key={side} className="flex items-center justify-between gap-1 text-[10px]">
                    <span className="capitalize text-[var(--text-secondary)]">{side}</span>
                    <input
                      type="number"
                      step={0.5}
                      min={0}
                      max={100}
                      value={body.page_setup.margins_mm[side]}
                      onChange={(e) => updateWordMargin(side, parseFloat(e.target.value))}
                      className="tabular-nums w-14 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-right text-[11px] text-[var(--text-primary)]"
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <div>
                <label
                  htmlFor="inspector-header"
                  className="mb-1 block text-[10px] text-[var(--text-muted)]"
                >
                  Document Header
                </label>
                <input
                  id="inspector-header"
                  type="text"
                  value={body.headers[0] ?? ""}
                  onChange={(e) => updateHeaderFooter("headers", e.target.value)}
                  placeholder="Optional running header..."
                  className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label
                  htmlFor="inspector-footer"
                  className="mb-1 block text-[10px] text-[var(--text-muted)]"
                >
                  Document Footer
                </label>
                <input
                  id="inspector-footer"
                  type="text"
                  value={body.footers[0] ?? ""}
                  onChange={(e) => updateHeaderFooter("footers", e.target.value)}
                  placeholder="Optional running footer..."
                  className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
                />
              </div>
            </div>
          </section>
        )}

        {body.type === "spreadsheet" && (
          <section className="space-y-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <TableProperties size={13} strokeWidth={1.75} />
              <span>Workbook & Sheet Protection</span>
            </div>
            {(() => {
              const sheet = body.sheets[body.active_sheet_index] ?? body.sheets[0];
              if (!sheet) return null;
              return (
                <div className="space-y-2 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">Active Sheet</span>
                    <span className="font-semibold text-[var(--text-primary)]">{sheet.name}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">Sheet Lock</span>
                    <span
                      className="rounded-[var(--radius-pill)] px-2 py-0.5 text-[10px] font-semibold"
                      style={{
                        color: sheet.protected ? "var(--status-warning)" : "var(--status-safe)",
                        backgroundColor: sheet.protected
                          ? "var(--status-warning-bg)"
                          : "var(--status-safe-bg)",
                      }}
                    >
                      {sheet.protected ? "Protected" : "Unprotected"}
                    </span>
                  </div>
                  <div className="tabular-nums flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">Populated Cells</span>
                    <span className="text-[var(--text-primary)]">{sheet.cells.length}</span>
                  </div>
                  <div className="tabular-nums flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">Frozen Panes</span>
                    <span className="text-[var(--text-primary)]">
                      {sheet.frozen_rows}R x {sheet.frozen_cols}C
                    </span>
                  </div>
                  {sheet.protected && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextSheets = body.sheets.map((s, idx) =>
                          idx === body.active_sheet_index ? { ...s, protected: false } : s,
                        );
                        updateActiveBody({ ...body, sheets: nextSheets });
                      }}
                      className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      Remove Sheet Lock
                    </button>
                  )}
                </div>
              );
            })()}
          </section>
        )}

        {body.type === "presentation" && (
          <section className="space-y-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <Presentation size={13} strokeWidth={1.75} />
              <span>Slide Size & Speaker Notes</span>
            </div>
            <div className="tabular-nums flex items-center justify-between text-[11px]">
              <span className="text-[var(--text-muted)]">Canvas Dimensions</span>
              <span className="font-medium text-[var(--text-primary)]">
                {Math.round(body.width_pt)} x {Math.round(body.height_pt)} pt
              </span>
            </div>

            {body.slides.length > 0 && (
              <>
                <div>
                  <label
                    htmlFor="inspector-slide-select"
                    className="mb-1 block text-[10px] text-[var(--text-muted)]"
                  >
                    Slide
                  </label>
                  <select
                    id="inspector-slide-select"
                    value={Math.min(selectedSlideIdx, body.slides.length - 1)}
                    onChange={(e) => setSelectedSlideIdx(Number(e.target.value))}
                    className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
                  >
                    {body.slides.map((s, idx) => (
                      <option key={idx} value={idx}>
                        Slide {idx + 1}: {s.title || "Untitled"}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="inspector-slide-notes"
                    className="mb-1 block text-[10px] text-[var(--text-muted)]"
                  >
                    Speaker Notes
                  </label>
                  <textarea
                    id="inspector-slide-notes"
                    rows={4}
                    value={body.slides[Math.min(selectedSlideIdx, body.slides.length - 1)]?.notes ?? ""}
                    onChange={(e) => {
                      const targetIdx = Math.min(selectedSlideIdx, body.slides.length - 1);
                      const nextSlides = body.slides.map((s, idx) =>
                        idx === targetIdx ? { ...s, dirty: true, notes: e.target.value } : s,
                      );
                      updateActiveBody({ ...body, slides: nextSlides });
                    }}
                    placeholder="Add speaker notes..."
                    className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2 text-[11px] text-[var(--text-primary)]"
                  />
                </div>
              </>
            )}
          </section>
        )}

        {body.type === "pdf" && (
          <section className="space-y-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <MessageSquareText size={13} strokeWidth={1.75} />
              <span>PDF Inspector</span>
            </div>
            <dl className="grid grid-cols-2 gap-y-1 text-[11px]">
              <dt className="text-[var(--text-muted)]">PDF Version</dt>
              <dd className="tabular-nums text-right font-medium text-[var(--text-primary)]">
                {body.pdf_version}
              </dd>
              <dt className="text-[var(--text-muted)]">Pages</dt>
              <dd className="tabular-nums text-right font-medium text-[var(--text-primary)]">
                {body.page_count}
              </dd>
              <dt className="text-[var(--text-muted)]">Text Extractable</dt>
              <dd className="text-right font-medium text-[var(--text-primary)]">
                {body.can_extract_text ? "Yes" : "No"}
              </dd>
            </dl>

            <div className="pt-1">
              <div className="mb-1 text-[10px] font-medium text-[var(--text-muted)]">
                Annotations ({body.annotations.length})
              </div>
              {body.annotations.length === 0 ? (
                <div className="text-[11px] text-[var(--text-muted)]">No annotations recorded.</div>
              ) : (
                <ul className="max-h-44 space-y-1.5 overflow-y-auto">
                  {body.annotations.map((ann) => (
                    <li
                      key={ann.id}
                      className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 text-[11px]"
                    >
                      <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                        <span className="font-semibold uppercase">{ann.kind}</span>
                        <span className="tabular-nums">Page {ann.page_number}</span>
                      </div>
                      <div className="mt-0.5 text-[var(--text-primary)]">
                        {ann.content || "(Highlight / markup)"}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}
      </div>
    </aside>
  );
}
