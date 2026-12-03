import { useEffect, useMemo } from "react";
import { Printer, X } from "lucide-react";
import { t } from "../../i18n";
import { useWorkspaceStore } from "../../store/workspace";
import type { ParagraphBlock, WordBlock } from "../../types/document";

function splitWordPages(blocks: WordBlock[]): WordBlock[][] {
  const pages: WordBlock[][] = [[]];
  for (const block of blocks) {
    if (block.kind === "page_break") {
      pages.push([]);
    } else {
      pages[pages.length - 1].push(block);
    }
  }
  return pages;
}

function renderParagraphText(p: ParagraphBlock): string {
  return p.runs.map((r) => r.text).join("");
}

export function PrintPreviewModal() {
  const open = useWorkspaceStore((s) => s.printPreviewOpen);
  const setOpen = useWorkspaceStore((s) => s.setPrintPreviewOpen);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const language = useWorkspaceStore((s) => s.language);

  const activeDoc = tabs.find((tab) => tab.id === activeTabId)?.doc ?? null;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  const wordPages = useMemo(() => {
    if (!activeDoc || activeDoc.body.type !== "word") return [];
    return splitWordPages(activeDoc.body.blocks);
  }, [activeDoc]);

  if (!open || !activeDoc) return null;

  const { body } = activeDoc;

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex flex-col bg-black/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="print-preview-title"
    >
      <div className="glass-chrome flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3">
        <div className="flex items-center gap-3">
          <Printer size={18} strokeWidth={1.75} className="text-[var(--accent-primary)]" />
          <div>
            <h2 id="print-preview-title" className="text-[14px] font-semibold text-[var(--text-primary)]">
              {t(language, "printPreview")} — {activeDoc.title}
            </h2>
            <p className="tabular-nums text-[11px] text-[var(--text-muted)]">
              {body.type === "word" &&
                `${wordPages.length} page(s) · ${body.page_setup.width_mm}mm x ${body.page_setup.height_mm}mm (${body.page_setup.orientation})`}
              {body.type === "spreadsheet" && `${body.sheets.length} sheet(s)`}
              {body.type === "presentation" && `${body.slides.length} slide(s)`}
              {body.type === "pdf" && `${body.page_count} page(s) · PDF ${body.pdf_version}`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-on-accent)] transition hover:bg-[var(--accent-primary-hover)]"
          >
            <Printer size={14} strokeWidth={1.75} />
            {t(language, "print")}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close Print Preview"
            className="rounded-[var(--radius-sm)] p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto bg-[var(--bg-canvas)] p-8">
        <div className="mx-auto flex max-w-4xl flex-col items-center gap-6">
          {body.type === "word" &&
            wordPages.map((pageBlocks, pageIdx) => {
              const aspectRatio = body.page_setup.width_mm / Math.max(1, body.page_setup.height_mm);
              return (
                <div
                  key={pageIdx}
                  className="w-full max-w-[740px] rounded-[var(--radius-sm)] bg-[var(--bg-paper)] text-[#1d1d1f] shadow-[var(--shadow-paper)]"
                  style={{
                    minHeight: `${Math.round(740 / aspectRatio)}px`,
                    paddingTop: `${body.page_setup.margins_mm.top * 1.4}px`,
                    paddingBottom: `${body.page_setup.margins_mm.bottom * 1.4}px`,
                    paddingLeft: `${body.page_setup.margins_mm.left * 1.4}px`,
                    paddingRight: `${body.page_setup.margins_mm.right * 1.4}px`,
                  }}
                >
                  {body.headers[0] && (
                    <div className="mb-4 border-b border-black/10 pb-1 text-right text-[10px] text-neutral-500">
                      {body.headers[0]}
                    </div>
                  )}
                  <div className="space-y-2.5 text-[12px] leading-relaxed">
                    {pageBlocks.map((block, bIdx) => {
                      if (block.kind === "horizontal_rule") {
                        return <hr key={bIdx} className="my-3 border-neutral-300" />;
                      }
                      if (block.kind === "table") {
                        return (
                          <table key={bIdx} className="my-2 w-full border-collapse text-[11px]">
                            <tbody>
                              {block.rows.map((row, rIdx) => (
                                <tr key={rIdx}>
                                  {row.cells.map((cell, cIdx) => (
                                    <td
                                      key={cIdx}
                                      colSpan={cell.col_span}
                                      rowSpan={cell.row_span}
                                      className="border border-neutral-300 px-2 py-1"
                                    >
                                      {cell.paragraphs.map(renderParagraphText).join(" ")}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        );
                      }
                      if (block.kind === "paragraph") {
                        const text = renderParagraphText(block);
                        const headingClass =
                          block.heading_level === 1
                            ? "text-[20px] font-bold"
                            : block.heading_level === 2
                              ? "text-[16px] font-semibold"
                              : block.heading_level === 3
                                ? "text-[13px] font-semibold"
                                : "";
                        return (
                          <p
                            key={bIdx}
                            dir={block.direction === "auto" ? undefined : block.direction}
                            style={{ textAlign: block.alignment ?? undefined }}
                            className={headingClass}
                          >
                            {text || "\u00A0"}
                          </p>
                        );
                      }
                      return null;
                    })}
                  </div>
                  <div className="mt-6 flex items-center justify-between border-t border-black/10 pt-2 text-[10px] text-neutral-500">
                    <span>{body.footers[0] ?? ""}</span>
                    <span className="tabular-nums">Page {pageIdx + 1} / {wordPages.length}</span>
                  </div>
                </div>
              );
            })}

          {body.type === "spreadsheet" &&
            body.sheets.map((sheet, idx) => {
              const maxRow = Math.min(30, sheet.cells.reduce((m, c) => Math.max(m, c.row + 1), 5));
              const maxCol = Math.min(12, sheet.cells.reduce((m, c) => Math.max(m, c.col + 1), 5));
              const lookup = new Map(sheet.cells.map((c) => [`${c.row}:${c.col}`, c.display]));
              return (
                <div
                  key={idx}
                  className="w-full max-w-[840px] rounded-[var(--radius-sm)] bg-[var(--bg-paper)] p-8 text-[#1d1d1f] shadow-[var(--shadow-paper)]"
                >
                  <div className="mb-3 flex items-center justify-between border-b border-neutral-200 pb-2 text-[12px] font-semibold">
                    <span>{sheet.name}</span>
                    <span className="tabular-nums text-[11px] font-normal text-neutral-500">
                      Sheet {idx + 1} / {body.sheets.length}
                    </span>
                  </div>
                  <table className="w-full border-collapse text-[11px]">
                    <tbody>
                      {Array.from({ length: maxRow }, (_, r) => (
                        <tr key={r}>
                          {Array.from({ length: maxCol }, (_, c) => (
                            <td key={c} className="border border-neutral-300 px-2 py-1">
                              {lookup.get(`${r}:${c}`) ?? ""}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })}

          {body.type === "presentation" &&
            body.slides.map((slide, idx) => (
              <div
                key={idx}
                className="flex aspect-video w-full max-w-[780px] flex-col justify-between rounded-[var(--radius-sm)] bg-[var(--bg-paper)] p-8 text-[#1d1d1f] shadow-[var(--shadow-paper)]"
                style={{ backgroundColor: slide.background_color ?? "#ffffff" }}
              >
                <div>
                  <h3 className="text-[20px] font-bold">{slide.title || `Slide ${idx + 1}`}</h3>
                  <div className="mt-4 space-y-2 text-[13px]">
                    {slide.elements.map((el) => {
                      if (el.element.kind === "text_box" || el.element.kind === "shape") {
                        return el.element.paragraphs.map((p, pIdx) => (
                          <p key={`${el.id}-${pIdx}`}>{renderParagraphText(p)}</p>
                        ));
                      }
                      return null;
                    })}
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-black/10 pt-2 text-[10px] text-neutral-500">
                  <span className="truncate">{slide.notes}</span>
                  <span className="tabular-nums">
                    Slide {idx + 1} / {body.slides.length}
                  </span>
                </div>
              </div>
            ))}

          {body.type === "pdf" &&
            body.pages.map((page) => (
              <div
                key={page.page_number}
                className="w-full max-w-[740px] rounded-[var(--radius-sm)] bg-[var(--bg-paper)] p-10 text-[#1d1d1f] shadow-[var(--shadow-paper)]"
              >
                <div className="mb-3 flex items-center justify-between border-b border-neutral-200 pb-2 text-[11px] text-neutral-500">
                  <span>{activeDoc.title}</span>
                  <span className="tabular-nums">
                    Page {page.page_number} / {body.page_count}
                  </span>
                </div>
                <pre className="whitespace-pre-wrap font-sans text-[12px] leading-relaxed">
                  {page.text_content || "(Vector / raster page content)"}
                </pre>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
