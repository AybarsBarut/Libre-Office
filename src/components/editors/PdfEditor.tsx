/// <reference types="vite/client" />
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  Accessibility,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileOutput,
  Highlighter,
  Layers,
  ListTree,
  Lock,
  MessageSquare,
  MessageSquarePlus,
  RotateCw,
  Search,
  Tag,
  Trash2,
  Unlock,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type {
  CanonicalDocument,
  PdfAnnotation,
  PdfBody,
  PdfPageInfo,
} from "../../types/document";
import { useWorkspaceStore } from "../../store/workspace";
import { t } from "../../i18n";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const PT_TO_PX = 96 / 72;

type AnnotationTool =
  | "select"
  | "hand"
  | "note"
  | "highlight"
  | "underline"
  | "strikeout"
  | "freetext"
  | "rect"
  | "ellipse"
  | "arrow"
  | "ink"
  | "stamp"
  | "redact"
  | "link";

interface SearchHighlightBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface PageSearchMatch {
  pageNumber: number;
  occurrences: number;
  snippet: string;
}

interface A11yCheckItem {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

interface SemanticTagNode {
  id: string;
  tag: "Document" | "Sect" | "H1" | "P" | "Table" | "Figure" | "Link";
  label: string;
  pageNumber: number;
}

function decodePdfBase64(rawBase64: string): Uint8Array | null {
  try {
    const cleaned = rawBase64.includes(",") ? rawBase64.split(",")[1] ?? "" : rawBase64;
    if (!cleaned.trim()) return null;
    const binary = atob(cleaned.trim());
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

type PdfTextContent = Awaited<ReturnType<pdfjsLib.PDFPageProxy["getTextContent"]>>;
type PdfTextItem = PdfTextContent["items"][number];
type SecurePdfDocumentParams = Exclude<
  Parameters<typeof pdfjsLib.getDocument>[0],
  string | URL | ArrayBuffer | ArrayBufferView | undefined
> & {
  enableScripting?: boolean;
};

function isTextItem(
  item: PdfTextItem,
): item is PdfTextItem & {
  str: string;
  transform: number[];
  width: number;
  height: number;
} {
  return "str" in item && typeof item.str === "string" && "transform" in item;
}

function renderHighlightedText(text: string, query: string): React.ReactNode {
  const trimmed = query.trim();
  if (!trimmed) return text;
  const lowerText = text.toLowerCase();
  const lowerQuery = trimmed.toLowerCase();
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let keyIdx = 0;

  while (cursor < text.length) {
    const idx = lowerText.indexOf(lowerQuery, cursor);
    if (idx === -1) {
      parts.push(text.slice(cursor));
      break;
    }
    if (idx > cursor) {
      parts.push(text.slice(cursor, idx));
    }
    parts.push(
      <mark key={`hl-${keyIdx}`} className="rounded-xs bg-amber-300/80 px-0.5 text-slate-950">
        {text.slice(idx, idx + trimmed.length)}
      </mark>,
    );
    keyIdx += 1;
    cursor = idx + trimmed.length;
  }

  return parts;
}

interface PdfThumbnailProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy | null;
  pageInfo: PdfPageInfo;
  isActive: boolean;
  rotationOffset: number;
  annotationCount: number;
  hasSearchMatch: boolean;
  onSelect: () => void;
}

function PdfThumbnail({
  pdfDoc,
  pageInfo,
  isActive,
  rotationOffset,
  annotationCount,
  hasSearchMatch,
  onSelect,
}: PdfThumbnailProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!pdfDoc) return;
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    const drawThumbnail = async () => {
      try {
        const page = await pdfDoc.getPage(pageInfo.page_number);
        if (cancelled) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const totalRotation = (pageInfo.rotation + rotationOffset + 360) % 360;
        const baseViewport = page.getViewport({ scale: 1, rotation: totalRotation });
        const thumbScale = 136 / Math.max(1, baseViewport.width);
        const viewport = page.getViewport({ scale: thumbScale, rotation: totalRotation });

        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));

        renderTask = page.render({ canvasContext: ctx, viewport });
        await renderTask.promise;
      } catch {
        // Cancelled or unavailable thumbnail render
      }
    };

    void drawThumbnail();

    return () => {
      cancelled = true;
      if (renderTask) renderTask.cancel();
    };
  }, [pdfDoc, pageInfo.page_number, pageInfo.rotation, rotationOffset]);

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`group flex w-full flex-col items-center gap-1.5 rounded-[var(--radius-md)] border p-2 text-left transition-colors ${
        isActive ? "border-[var(--accent-primary)] bg-[var(--bg-active)]" : "border-transparent hover:bg-[var(--bg-hover)]"
      }`}
    >
      <div className="relative flex w-[136px] items-center justify-center overflow-hidden rounded-xs border border-[var(--border-subtle)] bg-white shadow-xs">
        {pdfDoc ? (
          <canvas ref={canvasRef} className="block max-w-full" />
        ) : (
          <div className="h-[176px] w-[136px] overflow-hidden bg-white p-2 text-[6px] leading-[1.35] text-slate-600">
            {pageInfo.text_content.trim() ? (
              <p className="line-clamp-[16] whitespace-pre-wrap break-words">{pageInfo.text_content}</p>
            ) : (
              <div className="flex h-full items-center justify-center text-[9px] text-slate-400">
                Page {pageInfo.page_number}
              </div>
            )}
          </div>
        )}
        {hasSearchMatch && (
          <span className="absolute right-1 top-1 rounded-xs bg-amber-400 px-1 py-0.5 text-[9px] font-semibold text-slate-950">
            Match
          </span>
        )}
      </div>

      <div className="flex w-full items-center justify-between px-1 text-[11px]">
        <span className={`font-medium tabular-nums ${isActive ? "text-[var(--accent-primary)]" : "text-[var(--text-secondary)]"}`}>
          Page {pageInfo.page_number}
        </span>
        {annotationCount > 0 && (
          <span className="rounded-[var(--radius-pill)] bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--text-secondary)]">
            {annotationCount}
          </span>
        )}
      </div>
    </button>
  );
}

export interface PdfEditorProps {
  doc: CanonicalDocument;
}

export function PdfEditor({ doc }: PdfEditorProps) {
  if (doc.body.type !== "pdf") {
    return null;
  }
  return <PdfEditorCanvas doc={doc} pdfBody={doc.body} />;
}

interface PdfEditorCanvasProps {
  doc: CanonicalDocument;
  pdfBody: PdfBody;
}

function PdfEditorCanvas({ doc, pdfBody }: PdfEditorCanvasProps) {
  const zoom = useWorkspaceStore((s) => s.zoom);
  const setZoom = useWorkspaceStore((s) => s.setZoom);
  const language = useWorkspaceStore((s) => s.language);
  const loading = useWorkspaceStore((s) => s.loading);
  const unlockActive = useWorkspaceStore((s) => s.unlockActive);
  const updateActiveBody = useWorkspaceStore((s) => s.updateActiveBody);
  const setConvertModalOpen = useWorkspaceStore((s) => s.setConvertModalOpen);
  const setEditorActions = useWorkspaceStore((s) => s.setEditorActions);
  const setEditorState = useWorkspaceStore((s) => s.setEditorState);
  const addToast = useWorkspaceStore((s) => s.addToast);

  const pages: PdfPageInfo[] = useMemo(() => {
    if (pdfBody.pages.length > 0) return pdfBody.pages;
    const count = Math.max(1, pdfBody.page_count);
    return Array.from({ length: count }, (_, idx) => ({
      page_number: idx + 1,
      width_pt: 595,
      height_pt: 842,
      rotation: 0,
      text_content: "",
    }));
  }, [pdfBody.pages, pdfBody.page_count]);

  const [sidebarTab, setSidebarTab] = useState<"thumbnails" | "outline" | "comments" | "tags">("thumbnails");
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageInput, setPageInput] = useState<string>("1");
  const [rotationOffset, setRotationOffset] = useState<number>(0);

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pdfLoadError, setPdfLoadError] = useState<string | null>(null);
  const [extractedTexts, setExtractedTexts] = useState<Record<number, string>>({});

  const [searchQuery, setSearchQuery] = useState<string>("");
  const [activeMatchIdx, setActiveMatchIdx] = useState<number>(0);
  const [searchBoxes, setSearchBoxes] = useState<SearchHighlightBox[]>([]);

  const [activeTool, setActiveTool] = useState<AnnotationTool>("select");
  const [activeColor, setActiveColor] = useState<string>("#fde047");
  const [activeFontSize, setActiveFontSize] = useState<number>(12);
  const [activeStamp, setActiveStamp] = useState<string>("APPROVED");
  const [pendingLink, setPendingLink] = useState<{ url: string; alt: string }>({ url: "https://", alt: "" });
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);

  const [a11yPanelOpen, setA11yPanelOpen] = useState<boolean>(false);
  const [readingOrderMode, setReadingOrderMode] = useState<boolean>(false);
  const [autotagged, setAutotagged] = useState<boolean>(false);
  const [a11yReport, setA11yReport] = useState<A11yCheckItem[] | null>(null);

  const [dragBoxStart, setDragBoxStart] = useState<{ xPx: number; yPx: number } | null>(null);
  const [dragBoxCurrent, setDragBoxCurrent] = useState<{ xPx: number; yPx: number } | null>(null);
  const [inkPointsPx, setInkPointsPx] = useState<[number, number][]>([]);
  const panStartRef = useRef<{ clientX: number; clientY: number; scrollLeft: number; scrollTop: number } | null>(null);

  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pageSurfaceRef = useRef<HTMLDivElement | null>(null);
  const scrollViewportRef = useRef<HTMLDivElement | null>(null);
  const [renderedSizePx, setRenderedSizePx] = useState<{ width: number; height: number }>({
    width: Math.round(595 * PT_TO_PX * (zoom / 100)),
    height: Math.round(842 * PT_TO_PX * (zoom / 100)),
  });

  useEffect(() => {
    setCurrentPage(1);
    setPageInput("1");
    setRotationOffset(0);
    setSelectedAnnotationId(null);
    setActiveTool("select");
    setExtractedTexts({});
    setA11yReport(null);
  }, [doc.id]);

  useEffect(() => {
    const rawB64 = pdfBody.sanitized_pdf_base64;
    if (!rawB64) {
      setPdfDoc(null);
      setPdfLoadError(null);
      return;
    }

    const bytes = decodePdfBase64(rawB64);
    if (!bytes) {
      setPdfDoc(null);
      setPdfLoadError("Invalid PDF stream; displaying extracted text fallback.");
      return;
    }

    let cancelled = false;
    let loadedProxy: pdfjsLib.PDFDocumentProxy | null = null;

    const initParams: SecurePdfDocumentParams = {
      data: bytes,
      isEvalSupported: false,
      enableScripting: false,
    };

    const loadingTask = pdfjsLib.getDocument(initParams);

    loadingTask.promise
      .then((proxy) => {
        if (cancelled) {
          void proxy.destroy();
          return;
        }
        loadedProxy = proxy;
        setPdfDoc(proxy);
        setPdfLoadError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setPdfDoc(null);
        setPdfLoadError(err instanceof Error ? err.message : "Unable to render PDF stream");
      });

    return () => {
      cancelled = true;
      void loadingTask.destroy();
      if (loadedProxy) void loadedProxy.destroy();
    };
  }, [doc.id, pdfBody.sanitized_pdf_base64]);

  const totalPages = pdfDoc ? Math.max(pages.length, pdfDoc.numPages) : pages.length;
  const clampedPage = Math.max(1, Math.min(currentPage, Math.max(1, totalPages)));
  const activePageInfo: PdfPageInfo = pages[clampedPage - 1] ?? {
    page_number: clampedPage,
    width_pt: 595,
    height_pt: 842,
    rotation: 0,
    text_content: "",
  };

  useEffect(() => {
    setPageInput(String(clampedPage));
  }, [clampedPage]);

  const scale = zoom / 100;
  const effectiveRotation = ((activePageInfo.rotation + rotationOffset) % 360 + 360) % 360;
  const isQuarterTurn = effectiveRotation === 90 || effectiveRotation === 270;
  const baseWidthPt = isQuarterTurn ? activePageInfo.height_pt : activePageInfo.width_pt;
  const baseHeightPt = isQuarterTurn ? activePageInfo.width_pt : activePageInfo.height_pt;
  const fallbackWidthPx = Math.max(100, Math.round(baseWidthPt * PT_TO_PX * scale));
  const fallbackHeightPx = Math.max(140, Math.round(baseHeightPt * PT_TO_PX * scale));

  useEffect(() => {
    if (!pdfDoc || clampedPage > pdfDoc.numPages) {
      setRenderedSizePx({ width: fallbackWidthPx, height: fallbackHeightPx });
      setSearchBoxes([]);
      return;
    }

    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    const renderPage = async () => {
      try {
        const page = await pdfDoc.getPage(clampedPage);
        if (cancelled) return;
        const canvas = mainCanvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const cssScale = PT_TO_PX * scale;
        const viewport = page.getViewport({ scale: cssScale, rotation: effectiveRotation });
        const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;

        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${Math.round(viewport.width)}px`;
        canvas.style.height = `${Math.round(viewport.height)}px`;

        setRenderedSizePx({ width: Math.round(viewport.width), height: Math.round(viewport.height) });

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderTask = page.render({ canvasContext: ctx, viewport });
        await renderTask.promise;
        if (cancelled) return;

        const textContent = await page.getTextContent();
        if (cancelled) return;

        const pageTextItems = textContent.items.filter(isTextItem);
        const joinedText = pageTextItems.map((it) => it.str).join(" ");
        if (!activePageInfo.text_content && joinedText.trim()) {
          setExtractedTexts((prev) =>
            prev[clampedPage] === joinedText ? prev : { ...prev, [clampedPage]: joinedText },
          );
        }

        const needle = searchQuery.trim().toLowerCase();
        if (!needle) {
          setSearchBoxes([]);
          return;
        }

        const boxes: SearchHighlightBox[] = [];
        for (const item of pageTextItems) {
          if (!item.str.toLowerCase().includes(needle)) continue;
          const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
          const fontHeight = Math.max(10, Math.hypot(tx[2], tx[3]) || item.height * cssScale);
          const itemWidth = Math.max(12, item.width * cssScale);
          boxes.push({
            left: tx[4],
            top: tx[5] - fontHeight * 0.85,
            width: itemWidth,
            height: fontHeight * 1.1,
          });
        }
        setSearchBoxes(boxes);
      } catch {
        // Render cancelled or failed gracefully
      }
    };

    void renderPage();

    return () => {
      cancelled = true;
      if (renderTask) renderTask.cancel();
    };
  }, [
    pdfDoc,
    clampedPage,
    scale,
    effectiveRotation,
    searchQuery,
    fallbackWidthPx,
    fallbackHeightPx,
    activePageInfo.text_content,
  ]);

  const searchMatches: PageSearchMatch[] = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    if (!needle) return [];

    const results: PageSearchMatch[] = [];
    for (const p of pages) {
      const content = p.text_content || extractedTexts[p.page_number] || "";
      if (!content) continue;
      const lower = content.toLowerCase();
      let idx = 0;
      let occurrences = 0;
      let firstIdx = -1;
      while (idx <= lower.length - needle.length) {
        const found = lower.indexOf(needle, idx);
        if (found === -1) break;
        if (firstIdx === -1) firstIdx = found;
        occurrences += 1;
        idx = found + Math.max(1, needle.length);
      }
      if (occurrences > 0 && firstIdx !== -1) {
        const start = Math.max(0, firstIdx - 28);
        const end = Math.min(content.length, firstIdx + needle.length + 36);
        results.push({
          pageNumber: p.page_number,
          occurrences,
          snippet: content.slice(start, end).replace(/\s+/g, " ").trim(),
        });
      }
    }
    return results;
  }, [pages, extractedTexts, searchQuery]);

  const jumpToSearchMatch = useCallback(
    (delta: number) => {
      if (searchMatches.length === 0) return;
      const nextIdx = (activeMatchIdx + delta + searchMatches.length) % searchMatches.length;
      setActiveMatchIdx(nextIdx);
      setCurrentPage(searchMatches[nextIdx].pageNumber);
    },
    [searchMatches, activeMatchIdx],
  );

  useEffect(() => {
    setActiveMatchIdx(0);
    if (searchMatches.length > 0 && !searchMatches.some((m) => m.pageNumber === clampedPage)) {
      setCurrentPage(searchMatches[0].pageNumber);
    }
  }, [searchQuery]);

  const pageAnnotations = useMemo(
    () => pdfBody.annotations.filter((a) => a.page_number === clampedPage),
    [pdfBody.annotations, clampedPage],
  );

  const selectedAnnotation = useMemo(
    () => pdfBody.annotations.find((a) => a.id === selectedAnnotationId) ?? null,
    [pdfBody.annotations, selectedAnnotationId],
  );

  const commitAnnotations = useCallback(
    (nextAnnotations: PdfAnnotation[]) => {
      updateActiveBody({ ...pdfBody, annotations: nextAnnotations }, true);
    },
    [pdfBody, updateActiveBody],
  );

  const addAnnotation = useCallback(
    (ann: PdfAnnotation) => {
      if (doc.protection.is_read_only) {
        addToast("warning", t(language, "readOnlyBannerTitle"));
        return;
      }
      commitAnnotations([...pdfBody.annotations, ann]);
      setSelectedAnnotationId(ann.id);
      setActiveTool("select");
    },
    [doc.protection.is_read_only, pdfBody.annotations, commitAnnotations, addToast, language],
  );

  const updateAnnotation = useCallback(
    (id: string, patch: Partial<PdfAnnotation>) => {
      if (doc.protection.is_read_only) return;
      commitAnnotations(pdfBody.annotations.map((ann) => (ann.id === id ? { ...ann, ...patch } : ann)));
    },
    [doc.protection.is_read_only, pdfBody.annotations, commitAnnotations],
  );

  const deleteAnnotation = useCallback(
    (id: string) => {
      if (doc.protection.is_read_only) return;
      commitAnnotations(pdfBody.annotations.filter((ann) => ann.id !== id));
      if (selectedAnnotationId === id) setSelectedAnnotationId(null);
    },
    [doc.protection.is_read_only, pdfBody.annotations, commitAnnotations, selectedAnnotationId],
  );

  const semanticTags: SemanticTagNode[] = useMemo(() => {
    const nodes: SemanticTagNode[] = [];
    pages.forEach((p) => {
      const txt = (p.text_content || extractedTexts[p.page_number] || "").trim();
      const lines = txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length > 0) {
        nodes.push({ id: `tag-h-${p.page_number}`, tag: "H1", label: lines[0].slice(0, 48), pageNumber: p.page_number });
        lines.slice(1, 5).forEach((l, idx) => {
          const looksTable = l.includes("\t") || /\s{3,}/.test(l);
          nodes.push({
            id: `tag-p-${p.page_number}-${idx}`,
            tag: looksTable ? "Table" : "P",
            label: l.slice(0, 48),
            pageNumber: p.page_number,
          });
        });
      }
    });
    pdfBody.annotations.forEach((ann) => {
      if (ann.kind === "link") {
        nodes.push({
          id: `tag-lnk-${ann.id}`,
          tag: "Link",
          label: `${ann.alt_text || ann.link_url || "Hyperlink"}`,
          pageNumber: ann.page_number,
        });
      } else if (ann.kind === "stamp" || ann.kind === "rect" || ann.kind === "ellipse") {
        nodes.push({
          id: `tag-fig-${ann.id}`,
          tag: "Figure",
          label: ann.alt_text || ann.stamp_label || ann.kind,
          pageNumber: ann.page_number,
        });
      }
    });
    return nodes;
  }, [pages, extractedTexts, pdfBody.annotations]);

  const runAccessibilityCheck = useCallback(() => {
    const linksWithoutAlt = pdfBody.annotations.filter(
      (a) => (a.kind === "link" || a.kind === "stamp") && !(a.alt_text ?? "").trim(),
    );
    const hasText = pdfBody.can_extract_text || pages.some((p) => (p.text_content || extractedTexts[p.page_number] || "").trim().length > 0);
    const report: A11yCheckItem[] = [
      {
        id: "title",
        label: "Document Title",
        passed: Boolean(doc.title.trim()),
        detail: doc.title.trim() ? `Title set: "${doc.title}"` : "Missing document title.",
      },
      {
        id: "lang",
        label: "Primary Document Language",
        passed: Boolean(doc.metadata.language?.trim()),
        detail: doc.metadata.language ? `Language: ${doc.metadata.language}` : "Language metadata not specified.",
      },
      {
        id: "text",
        label: "Extractable Unicode Text",
        passed: hasText,
        detail: hasText ? "Searchable Unicode text stream verified." : "No extractable text layer found.",
      },
      {
        id: "tags",
        label: "Semantic Structure Tags",
        passed: autotagged || semanticTags.length > 0,
        detail: autotagged || semanticTags.length > 0 ? `${semanticTags.length} structure tag(s) mapped.` : "Run Autotag Document to create tags.",
      },
      {
        id: "alt",
        label: "Hyperlink & Figure Alt Text",
        passed: linksWithoutAlt.length === 0,
        detail: linksWithoutAlt.length === 0 ? "All links and figures include alternate text." : `${linksWithoutAlt.length} link/figure missing Alt Text.`,
      },
      {
        id: "outline",
        label: "Navigation Bookmarks",
        passed: totalPages <= 1 || pdfBody.outlines.length > 0,
        detail: pdfBody.outlines.length > 0 ? `${pdfBody.outlines.length} outline bookmark(s).` : totalPages <= 1 ? "Single-page document." : "Add outline bookmarks for multi-page navigation.",
      },
    ];
    setA11yReport(report);
    setA11yPanelOpen(true);
  }, [pdfBody, pages, extractedTexts, doc.title, doc.metadata.language, autotagged, semanticTags.length, totalPages]);

  // Publish Ribbon state & actions
  useEffect(() => {
    setEditorState({
      "pdf.tool": activeTool,
      "pdf.color": activeColor,
      "pdf.fontSize": String(activeFontSize),
      "pdf.sidebarOpen": sidebarOpen,
      "pdf.a11yOpen": a11yPanelOpen,
      "pdf.readingOrder": readingOrderMode,
    });
  }, [activeTool, activeColor, activeFontSize, sidebarOpen, a11yPanelOpen, readingOrderMode, setEditorState]);

  useEffect(() => {
    setEditorActions({
      findReplace: (q: unknown) => {
        setSearchQuery(String(q ?? ""));
      },
      "pdf.setTool": (tool: unknown) => setActiveTool(tool as AnnotationTool),
      "pdf.setColor": (c: unknown) => setActiveColor(String(c)),
      "pdf.setFontSize": (sz: unknown) => setActiveFontSize(Number(sz) || 12),
      "pdf.setStamp": (lbl: unknown) => {
        setActiveStamp(String(lbl));
        setActiveTool("stamp");
      },
      "pdf.prepareLink": (payload: unknown) => {
        const p = payload as { url?: string; alt?: string };
        const clean = (p.url ?? "").trim();
        if (!/^https?:\/\/|^mailto:/i.test(clean)) {
          addToast("error", "Blocked unsafe URI scheme. Use https://, http://, or mailto:.");
          return;
        }
        setPendingLink({ url: clean, alt: p.alt ?? "" });
        setActiveTool("link");
      },
      "pdf.toggleSidebar": () => setSidebarOpen((v) => !v),
      "pdf.rotate": (deg: unknown) => {
        const delta = Number(deg) || 90;
        const nextPages = pages.map((p) =>
          p.page_number === clampedPage ? { ...p, rotation: ((p.rotation + delta) % 360 + 360) % 360 } : p,
        );
        updateActiveBody({ ...pdfBody, pages: nextPages }, true);
      },
      "pdf.insertBlankPage": () => {
        const nextNum = pages.length + 1;
        const blank: PdfPageInfo = {
          page_number: nextNum,
          width_pt: activePageInfo.width_pt,
          height_pt: activePageInfo.height_pt,
          rotation: 0,
          text_content: "",
        };
        updateActiveBody({ ...pdfBody, page_count: nextNum, pages: [...pages, blank] }, true);
        setCurrentPage(nextNum);
      },
      "pdf.deletePage": () => {
        if (pages.length <= 1) return;
        const nextPages = pages
          .filter((p) => p.page_number !== clampedPage)
          .map((p, idx) => ({ ...p, page_number: idx + 1 }));
        updateActiveBody(
          {
            ...pdfBody,
            page_count: nextPages.length,
            pages: nextPages,
            deleted_pages: [...(pdfBody.deleted_pages ?? []), clampedPage],
          },
          true,
        );
        setCurrentPage(Math.min(clampedPage, nextPages.length));
      },
      "pdf.addBookmark": (title: unknown) => {
        const lbl = String(title ?? "").trim() || `Page ${clampedPage}`;
        updateActiveBody(
          {
            ...pdfBody,
            outlines: [...pdfBody.outlines, { title: lbl, page_number: clampedPage, level: 1 }],
          },
          true,
        );
        setSidebarOpen(true);
        setSidebarTab("outline");
      },
      "pdf.autotag": () => {
        setAutotagged(true);
        setSidebarOpen(true);
        setSidebarTab("tags");
        setA11yPanelOpen(true);
        addToast("success", `Generated ${semanticTags.length} semantic accessibility tags.`);
      },
      "pdf.runA11yCheck": runAccessibilityCheck,
      "pdf.toggleA11yPanel": () => setA11yPanelOpen((v) => !v),
      "pdf.toggleReadingOrder": () => setReadingOrderMode((v) => !v),
      "pdf.fitWidth": () => setZoom(115),
    });

    return () => {
      setEditorActions({});
      setEditorState({});
    };
  }, [
    pages,
    clampedPage,
    activePageInfo,
    pdfBody,
    semanticTags.length,
    updateActiveBody,
    runAccessibilityCheck,
    setZoom,
    setEditorActions,
    setEditorState,
    addToast,
  ]);

  const pxToPtFactor = 1 / (PT_TO_PX * scale);

  const handleSurfacePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool === "hand") {
      if (scrollViewportRef.current) {
        panStartRef.current = {
          clientX: e.clientX,
          clientY: e.clientY,
          scrollLeft: scrollViewportRef.current.scrollLeft,
          scrollTop: scrollViewportRef.current.scrollTop,
        };
      }
      return;
    }
    if (activeTool === "select" || doc.protection.is_read_only) return;
    const rect = pageSurfaceRef.current?.getBoundingClientRect();
    if (!rect) return;
    const xPx = e.clientX - rect.left;
    const yPx = e.clientY - rect.top;

    if (activeTool === "note") {
      addAnnotation({
        id: `ann-${Date.now()}`,
        page_number: clampedPage,
        kind: "note",
        x_pt: Math.max(0, Math.round(xPx * pxToPtFactor)),
        y_pt: Math.max(0, Math.round(yPx * pxToPtFactor)),
        w_pt: 26,
        h_pt: 26,
        content: "New note",
        color: activeColor,
        author: doc.metadata.author ?? "Reviewer",
      });
      return;
    }

    if (activeTool === "freetext") {
      addAnnotation({
        id: `ann-${Date.now()}`,
        page_number: clampedPage,
        kind: "freetext",
        x_pt: Math.max(0, Math.round(xPx * pxToPtFactor)),
        y_pt: Math.max(0, Math.round(yPx * pxToPtFactor)),
        w_pt: 180,
        h_pt: 32,
        content: "Type text here...",
        color: activeColor === "#fde047" ? "#1d1d1f" : activeColor,
        font_size_pt: activeFontSize,
        author: doc.metadata.author ?? "Reviewer",
      });
      return;
    }

    if (activeTool === "stamp") {
      addAnnotation({
        id: `ann-${Date.now()}`,
        page_number: clampedPage,
        kind: "stamp",
        x_pt: Math.max(0, Math.round(xPx * pxToPtFactor)),
        y_pt: Math.max(0, Math.round(yPx * pxToPtFactor)),
        w_pt: 120,
        h_pt: 34,
        content: activeStamp,
        stamp_label: activeStamp,
        alt_text: `Stamp: ${activeStamp}`,
        color: activeStamp === "CONFIDENTIAL" ? "#dc2626" : "#059669",
      });
      return;
    }

    if (activeTool === "ink") {
      setInkPointsPx([[xPx, yPx]]);
      return;
    }

    setDragBoxStart({ xPx, yPx });
    setDragBoxCurrent({ xPx, yPx });
  };

  const handleSurfacePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool === "hand" && panStartRef.current && scrollViewportRef.current) {
      scrollViewportRef.current.scrollLeft = panStartRef.current.scrollLeft - (e.clientX - panStartRef.current.clientX);
      scrollViewportRef.current.scrollTop = panStartRef.current.scrollTop - (e.clientY - panStartRef.current.clientY);
      return;
    }
    const rect = pageSurfaceRef.current?.getBoundingClientRect();
    if (!rect) return;
    const xPx = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const yPx = Math.max(0, Math.min(rect.height, e.clientY - rect.top));

    if (activeTool === "ink" && inkPointsPx.length > 0) {
      setInkPointsPx((prev) => [...prev, [xPx, yPx]]);
      return;
    }
    if (dragBoxStart) {
      setDragBoxCurrent({ xPx, yPx });
    }
  };

  const handleSurfacePointerUp = () => {
    panStartRef.current = null;
    if (activeTool === "ink" && inkPointsPx.length > 1) {
      const xs = inkPointsPx.map((p) => p[0]);
      const ys = inkPointsPx.map((p) => p[1]);
      const minX = Math.min(...xs);
      const minY = Math.min(...ys);
      const maxX = Math.max(...xs);
      const maxY = Math.max(...ys);
      const ptsPt: [number, number][] = inkPointsPx.map(([x, y]) => [
        Math.round(x * pxToPtFactor),
        Math.round(y * pxToPtFactor),
      ]);
      setInkPointsPx([]);
      addAnnotation({
        id: `ann-${Date.now()}`,
        page_number: clampedPage,
        kind: "ink",
        x_pt: Math.round(minX * pxToPtFactor),
        y_pt: Math.round(minY * pxToPtFactor),
        w_pt: Math.max(20, Math.round((maxX - minX) * pxToPtFactor)),
        h_pt: Math.max(20, Math.round((maxY - minY) * pxToPtFactor)),
        content: "Freehand Ink",
        color: activeColor === "#fde047" ? "#dc2626" : activeColor,
        points: ptsPt,
      });
      return;
    }

    if (!dragBoxStart || !dragBoxCurrent) return;
    const leftPx = Math.min(dragBoxStart.xPx, dragBoxCurrent.xPx);
    const topPx = Math.min(dragBoxStart.yPx, dragBoxCurrent.yPx);
    const widthPx = Math.abs(dragBoxCurrent.xPx - dragBoxStart.xPx);
    const heightPx = Math.abs(dragBoxCurrent.yPx - dragBoxStart.yPx);

    setDragBoxStart(null);
    setDragBoxCurrent(null);

    const wPt = widthPx < 8 ? 140 : Math.round(widthPx * pxToPtFactor);
    const hPt = heightPx < 8 ? (activeTool === "rect" || activeTool === "ellipse" ? 60 : 18) : Math.round(heightPx * pxToPtFactor);

    addAnnotation({
      id: `ann-${Date.now()}`,
      page_number: clampedPage,
      kind: activeTool,
      x_pt: Math.max(0, Math.round(leftPx * pxToPtFactor)),
      y_pt: Math.max(0, Math.round(topPx * pxToPtFactor)),
      w_pt: wPt,
      h_pt: hPt,
      content:
        activeTool === "link"
          ? pendingLink.url
          : activeTool === "redact"
            ? "Redacted content"
            : `${activeTool} annotation`,
      color: activeTool === "redact" ? "#0f172a" : activeColor,
      link_url: activeTool === "link" ? pendingLink.url : undefined,
      alt_text: activeTool === "link" ? pendingLink.alt : undefined,
      author: doc.metadata.author ?? "Reviewer",
    });
  };

  const goToPage = (target: number) => {
    const next = Math.max(1, Math.min(totalPages, target));
    setCurrentPage(next);
    setSelectedAnnotationId(null);
  };

  const handlePageInputSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(pageInput, 10);
    if (!Number.isNaN(parsed)) goToPage(parsed);
    else setPageInput(String(clampedPage));
  };

  const annotationColors = ["#fde047", "#86efac", "#93c5fd", "#fda4af", "#1d1d1f"];
  const activePageText = activePageInfo.text_content || extractedTexts[clampedPage] || "";

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {doc.protection.is_read_only && (
        <div
          className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-2"
          style={{ backgroundColor: "var(--status-warning-bg)" }}
          role="status"
        >
          <div className="flex items-center gap-2.5 text-xs">
            <Lock className="h-4 w-4 shrink-0 text-[var(--status-warning)]" />
            <span className="font-semibold text-[var(--text-primary)]">{t(language, "readOnlyBannerTitle")}</span>
            {pdfBody.encrypted_restrictions.length > 0 && (
              <span className="text-[var(--text-secondary)]">({pdfBody.encrypted_restrictions.join(", ")})</span>
            )}
          </div>
          <button
            type="button"
            disabled={loading || !doc.source_path}
            onClick={() => void unlockActive()}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-[var(--text-on-accent)] disabled:opacity-50"
          >
            <Unlock className="h-3.5 w-3.5" />
            Unlock Permissions
          </button>
        </div>
      )}

      {/* Top PDF Control Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium ${
              sidebarOpen ? "bg-[var(--bg-active)] text-[var(--accent-primary)]" : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
            title="Toggle Left Sidebar"
          >
            <Layers className="h-3.5 w-3.5" />
          </button>
          <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
          <button
            type="button"
            disabled={clampedPage <= 1}
            onClick={() => goToPage(clampedPage - 1)}
            className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Prev
          </button>
          <form onSubmit={handlePageInputSubmit} className="inline-flex items-center gap-1 text-xs">
            <input
              type="text"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              aria-label="Current page number"
              className="w-10 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-center text-xs tabular-nums"
            />
            <span className="tabular-nums text-[var(--text-muted)]">/ {totalPages}</span>
          </form>
          <button
            type="button"
            disabled={clampedPage >= totalPages}
            onClick={() => goToPage(clampedPage + 1)}
            className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
          <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
          <button type="button" onClick={() => setZoom(zoom - 15)} className="rounded-[var(--radius-sm)] p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]" title="Zoom Out">
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[42px] text-center text-xs font-medium tabular-nums">{zoom}%</span>
          <button type="button" onClick={() => setZoom(zoom + 15)} className="rounded-[var(--radius-sm)] p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]" title="Zoom In">
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setRotationOffset((r) => (r + 90) % 360)}
            className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <RotateCw className="h-3.5 w-3.5" />
            {effectiveRotation > 0 ? `${effectiveRotation}°` : "Rotate"}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search PDF text..."
              aria-label="Search PDF text"
              className="w-40 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-1 pl-7 pr-6 text-xs"
            />
            {searchQuery && (
              <button type="button" onClick={() => setSearchQuery("")} className="absolute right-1.5 text-[var(--text-muted)]" aria-label="Clear search">
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          {searchQuery.trim() && (
            <div className="flex items-center gap-1 text-[11px] tabular-nums text-[var(--text-secondary)]">
              <span>{searchMatches.length > 0 ? `${activeMatchIdx + 1}/${searchMatches.length} pg` : "0 matches"}</span>
              <button type="button" disabled={searchMatches.length === 0} onClick={() => jumpToSearchMatch(-1)} className="rounded-xs p-0.5 hover:bg-[var(--bg-hover)] disabled:opacity-40">
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button type="button" disabled={searchMatches.length === 0} onClick={() => jumpToSearchMatch(1)} className="rounded-xs p-0.5 hover:bg-[var(--bg-hover)] disabled:opacity-40">
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={doc.protection.is_read_only}
            onClick={() => setActiveTool((m) => (m === "note" ? "select" : "note"))}
            className={`inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium disabled:opacity-40 ${
              activeTool === "note" ? "bg-[var(--accent-primary)] text-white" : "border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            Add Note
          </button>
          <button
            type="button"
            disabled={doc.protection.is_read_only}
            onClick={() => setActiveTool((m) => (m === "highlight" ? "select" : "highlight"))}
            className={`inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium disabled:opacity-40 ${
              activeTool === "highlight" ? "bg-[var(--accent-primary)] text-white" : "border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            <Highlighter className="h-3.5 w-3.5" />
            Highlight
          </button>
          <div className="flex items-center gap-1 px-1">
            {annotationColors.map((col) => (
              <button
                key={col}
                type="button"
                onClick={() => setActiveColor(col)}
                className={`h-3.5 w-3.5 rounded-full border ${activeColor === col ? "scale-110 border-[var(--text-primary)] ring-1 ring-[var(--focus-ring)]" : "border-black/20"}`}
                style={{ backgroundColor: col }}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => setA11yPanelOpen((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-[var(--radius-sm)] border px-2 py-1 text-xs font-medium ${
              a11yPanelOpen ? "border-[var(--accent-primary)] bg-[var(--bg-active)] text-[var(--accent-primary)]" : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
            }`}
          >
            <Accessibility className="h-3.5 w-3.5" />
            Accessibility
          </button>
          <button
            type="button"
            onClick={() => setConvertModalOpen(true)}
            className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-xs font-medium hover:bg-[var(--bg-hover)]"
          >
            <FileOutput className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            Convert PDF
          </button>
        </div>
      </div>

      {activeTool !== "select" && (
        <div className="no-print flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--status-info-bg)] px-4 py-1 text-xs text-[var(--status-info)]">
          <span>
            Active Tool: <strong>{activeTool.toUpperCase()}</strong> — Click or drag on page to place.
          </span>
          <button type="button" onClick={() => setActiveTool("select")} className="font-medium underline">
            Done
          </button>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {sidebarOpen && (
          <aside className="no-print flex w-60 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="grid grid-cols-4 border-b border-[var(--border-subtle)] p-1 text-[10px]">
              {[
                { id: "thumbnails" as const, icon: <Layers className="h-3 w-3" />, label: "Pages" },
                { id: "outline" as const, icon: <ListTree className="h-3 w-3" />, label: "Outline" },
                { id: "comments" as const, icon: <MessageSquare className="h-3 w-3" />, label: "Notes" },
                { id: "tags" as const, icon: <Tag className="h-3 w-3" />, label: "Tags" },
              ].map((tb) => (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => setSidebarTab(tb.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 rounded-[var(--radius-sm)] py-1 font-medium ${
                    sidebarTab === tb.id ? "bg-[var(--bg-active)] text-[var(--accent-primary)]" : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  {tb.icon}
                  <span>{tb.label}</span>
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-2">
              {sidebarTab === "thumbnails" && (
                <div className="flex flex-col gap-2">
                  {pages.map((p) => (
                    <PdfThumbnail
                      key={p.page_number}
                      pdfDoc={pdfDoc}
                      pageInfo={p}
                      isActive={p.page_number === clampedPage}
                      rotationOffset={rotationOffset}
                      annotationCount={pdfBody.annotations.filter((a) => a.page_number === p.page_number).length}
                      hasSearchMatch={searchMatches.some((m) => m.pageNumber === p.page_number)}
                      onSelect={() => goToPage(p.page_number)}
                    />
                  ))}
                </div>
              )}

              {sidebarTab === "outline" && (
                pdfBody.outlines.length > 0 ? (
                  <ul className="space-y-1">
                    {pdfBody.outlines.map((item, idx) => (
                      <li key={`${item.title}-${idx}`}>
                        <button
                          type="button"
                          onClick={() => { if (item.page_number) goToPage(item.page_number); }}
                          style={{ paddingLeft: `${Math.min(item.level, 5) * 12 + 8}px` }}
                          className="flex w-full items-center justify-between rounded-[var(--radius-sm)] py-1.5 pr-2 text-left text-xs hover:bg-[var(--bg-hover)]"
                        >
                          <span className="truncate">{item.title}</span>
                          {item.page_number && <span className="ml-2 text-[10px] text-[var(--text-muted)]">{item.page_number}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="px-3 py-6 text-center text-xs text-[var(--text-muted)]">No outline bookmarks.</div>
                )
              )}

              {sidebarTab === "comments" && (
                pdfBody.annotations.length > 0 ? (
                  <div className="space-y-1.5">
                    {pdfBody.annotations.map((ann) => (
                      <button
                        key={ann.id}
                        type="button"
                        onClick={() => {
                          goToPage(ann.page_number);
                          setSelectedAnnotationId(ann.id);
                        }}
                        className="flex w-full flex-col rounded border border-[var(--border-subtle)] p-2 text-left text-xs hover:bg-[var(--bg-hover)]"
                      >
                        <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                          <span className="uppercase font-semibold">{ann.kind}</span>
                          <span>P.{ann.page_number}</span>
                        </div>
                        <div className="truncate text-[var(--text-primary)]">{ann.content}</div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="px-3 py-6 text-center text-xs text-[var(--text-muted)]">No annotations yet.</div>
                )
              )}

              {sidebarTab === "tags" && (
                <div className="space-y-1 text-xs">
                  <div className="font-semibold text-[var(--text-secondary)]">&lt;Document&gt;</div>
                  <div className="pl-3 font-medium text-[var(--text-secondary)]">&lt;Sect&gt;</div>
                  <div className="pl-5 space-y-1">
                    {semanticTags.map((tg) => (
                      <button
                        key={tg.id}
                        type="button"
                        onClick={() => goToPage(tg.pageNumber)}
                        className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] hover:bg-[var(--bg-hover)]"
                      >
                        <span className="rounded bg-[var(--bg-muted)] px-1 font-mono text-[10px] text-[var(--accent-primary)]">
                          &lt;{tg.tag}&gt;
                        </span>
                        <span className="truncate">{tg.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}

        {/* Center PDF Viewport */}
        <div ref={scrollViewportRef} className="print-canvas flex-1 overflow-auto p-6">
          {pdfLoadError && (
            <div className="mx-auto mb-3 max-w-2xl rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--status-warning-bg)] px-3 py-1.5 text-xs text-[var(--status-warning)]">
              {pdfLoadError}
            </div>
          )}

          <div
            ref={pageSurfaceRef}
            onPointerDown={handleSurfacePointerDown}
            onPointerMove={handleSurfacePointerMove}
            onPointerUp={handleSurfacePointerUp}
            className={`print-paper relative mx-auto select-text bg-white text-[#1d1d1f] ${
              activeTool === "hand"
                ? "cursor-grab"
                : activeTool !== "select"
                  ? "cursor-crosshair"
                  : ""
            }`}
            style={{
              width: `${renderedSizePx.width}px`,
              height: `${renderedSizePx.height}px`,
              boxShadow: "var(--shadow-paper)",
            }}
          >
            {pdfDoc && clampedPage <= pdfDoc.numPages ? (
              <canvas ref={mainCanvasRef} className="block" />
            ) : (
              <div
                className="flex h-full w-full flex-col justify-between overflow-auto p-10"
                style={{ fontSize: `${Math.max(9, Math.round(11 * scale))}pt`, lineHeight: 1.55 }}
              >
                <div>
                  <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-2 text-[10px] uppercase tracking-wider text-slate-400">
                    <span>{doc.title} · {pdfBody.pdf_version.toUpperCase()}</span>
                    <span>Page {clampedPage} of {totalPages}</span>
                  </div>
                  {activePageText.trim() ? (
                    <div className="whitespace-pre-wrap break-words text-slate-800">
                      {renderHighlightedText(activePageText, searchQuery)}
                    </div>
                  ) : (
                    <div className="flex h-64 items-center justify-center rounded-[var(--radius-md)] border border-dashed border-slate-200 text-xs text-slate-400">
                      Blank PDF Page {clampedPage} ({Math.round(activePageInfo.width_pt)} x {Math.round(activePageInfo.height_pt)} pt)
                    </div>
                  )}
                </div>
              </div>
            )}

            {pdfDoc &&
              searchBoxes.map((box, idx) => (
                <div
                  key={`sbox-${idx}`}
                  className="pointer-events-none absolute rounded-xs bg-amber-300/45 ring-1 ring-amber-500/70"
                  style={{ left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` }}
                />
              ))}

            {dragBoxStart && dragBoxCurrent && (
              <div
                className="pointer-events-none absolute rounded-xs border border-[var(--accent-primary)] opacity-45"
                style={{
                  backgroundColor: activeTool === "redact" ? "#0f172a" : activeColor,
                  left: `${Math.min(dragBoxStart.xPx, dragBoxCurrent.xPx)}px`,
                  top: `${Math.min(dragBoxStart.yPx, dragBoxCurrent.yPx)}px`,
                  width: `${Math.abs(dragBoxCurrent.xPx - dragBoxStart.xPx)}px`,
                  height: `${Math.abs(dragBoxCurrent.yPx - dragBoxStart.yPx)}px`,
                }}
              />
            )}

            {inkPointsPx.length > 1 && (
              <svg className="pointer-events-none absolute inset-0 h-full w-full">
                <polyline
                  fill="none"
                  stroke={activeColor === "#fde047" ? "#dc2626" : activeColor}
                  strokeWidth={2.5}
                  points={inkPointsPx.map(([x, y]) => `${x},${y}`).join(" ")}
                />
              </svg>
            )}

            {/* Reading Order Overlay */}
            {readingOrderMode &&
              semanticTags
                .filter((tg) => tg.pageNumber === clampedPage)
                .map((tg, idx) => (
                  <div
                    key={tg.id}
                    className="pointer-events-none absolute left-4 flex items-center gap-1 rounded bg-purple-700/90 px-1.5 py-0.5 text-[10px] font-bold text-white shadow"
                    style={{ top: `${24 + idx * 36}px` }}
                  >
                    <span>#{idx + 1}</span>
                    <span>&lt;{tg.tag}&gt;</span>
                  </div>
                ))}

            {/* Annotations Layer */}
            {pageAnnotations.map((ann) => {
              const leftPx = ann.x_pt * PT_TO_PX * scale;
              const topPx = ann.y_pt * PT_TO_PX * scale;
              const widthPx = ann.w_pt * PT_TO_PX * scale;
              const heightPx = ann.h_pt * PT_TO_PX * scale;
              const isSelected = ann.id === selectedAnnotationId;
              const k = ann.kind.toLowerCase();

              if (k === "freetext") {
                return (
                  <div
                    key={ann.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedAnnotationId(ann.id);
                    }}
                    style={{
                      left: `${leftPx}px`,
                      top: `${topPx}px`,
                      minWidth: `${Math.max(120, widthPx)}px`,
                      color: ann.color || "#1d1d1f",
                      fontSize: `${(ann.font_size_pt ?? 12) * scale}pt`,
                    }}
                    className={`absolute rounded px-1.5 py-0.5 font-medium ${
                      isSelected ? "ring-2 ring-[#0071e3] bg-white/85" : "bg-white/60"
                    }`}
                  >
                    {ann.content}
                  </div>
                );
              }

              if (k === "stamp") {
                return (
                  <button
                    key={ann.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedAnnotationId(ann.id);
                    }}
                    style={{
                      left: `${leftPx}px`,
                      top: `${topPx}px`,
                      width: `${widthPx}px`,
                      height: `${heightPx}px`,
                      borderColor: ann.color || "#059669",
                      color: ann.color || "#059669",
                    }}
                    className={`absolute flex items-center justify-center rounded border-2 font-bold tracking-widest uppercase -rotate-6 bg-white/80 ${
                      isSelected ? "ring-2 ring-[#0071e3]" : ""
                    }`}
                  >
                    {ann.stamp_label || ann.content}
                  </button>
                );
              }

              if (k === "redact") {
                return (
                  <button
                    key={ann.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedAnnotationId(ann.id);
                    }}
                    style={{ left: `${leftPx}px`, top: `${topPx}px`, width: `${widthPx}px`, height: `${heightPx}px` }}
                    className={`absolute bg-slate-950 ${isSelected ? "ring-2 ring-[#0071e3]" : ""}`}
                    title="Redacted area"
                  />
                );
              }

              if (k === "link") {
                return (
                  <a
                    key={ann.id}
                    href={ann.link_url || "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setSelectedAnnotationId(ann.id);
                    }}
                    style={{ left: `${leftPx}px`, top: `${topPx}px`, width: `${widthPx}px`, height: `${heightPx}px` }}
                    className={`absolute border border-dashed border-[#0071e3] bg-blue-500/15 underline text-[10px] text-[#0071e3] px-1 ${
                      isSelected ? "ring-2 ring-[#0071e3]" : ""
                    }`}
                    title={`${ann.link_url || ""} ${ann.alt_text ? `(${ann.alt_text})` : ""}`}
                  >
                    {ann.alt_text || ann.link_url}
                  </a>
                );
              }

              if (k === "rect" || k === "ellipse" || k === "arrow") {
                return (
                  <button
                    key={ann.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedAnnotationId(ann.id);
                    }}
                    style={{
                      left: `${leftPx}px`,
                      top: `${topPx}px`,
                      width: `${widthPx}px`,
                      height: `${heightPx}px`,
                      borderColor: ann.color || "#dc2626",
                      borderRadius: k === "ellipse" ? "50%" : undefined,
                    }}
                    className={`absolute border-2 bg-transparent ${isSelected ? "ring-2 ring-[#0071e3]" : ""}`}
                  />
                );
              }

              if (k === "ink" && ann.points && ann.points.length > 1) {
                return (
                  <svg
                    key={ann.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedAnnotationId(ann.id);
                    }}
                    className="absolute inset-0 h-full w-full cursor-pointer"
                  >
                    <polyline
                      fill="none"
                      stroke={ann.color || "#dc2626"}
                      strokeWidth={2.5}
                      points={ann.points.map(([px, py]) => `${px * PT_TO_PX * scale},${py * PT_TO_PX * scale}`).join(" ")}
                    />
                  </svg>
                );
              }

              if (k === "underline" || k === "strikeout") {
                return (
                  <button
                    key={ann.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedAnnotationId(ann.id);
                    }}
                    style={{
                      left: `${leftPx}px`,
                      top: `${topPx}px`,
                      width: `${widthPx}px`,
                      height: `${heightPx}px`,
                      borderBottom: k === "underline" ? `2px solid ${ann.color || "#2563eb"}` : undefined,
                    }}
                    className={`absolute flex items-center ${isSelected ? "ring-2 ring-[#0071e3]" : ""}`}
                  >
                    {k === "strikeout" && <span className="h-0.5 w-full" style={{ backgroundColor: ann.color || "#dc2626" }} />}
                  </button>
                );
              }

              if (k === "highlight") {
                return (
                  <button
                    key={ann.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedAnnotationId(ann.id);
                    }}
                    title={ann.content}
                    className={`absolute rounded-xs ${isSelected ? "ring-2 ring-[#0071e3]" : ""}`}
                    style={{
                      left: `${leftPx}px`,
                      top: `${topPx}px`,
                      width: `${widthPx}px`,
                      height: `${heightPx}px`,
                      backgroundColor: ann.color || "#fde047",
                      opacity: 0.42,
                    }}
                  />
                );
              }

              return (
                <button
                  key={ann.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedAnnotationId(ann.id);
                  }}
                  title={ann.content}
                  className={`absolute flex items-center justify-center rounded-md border border-black/15 shadow-sm hover:scale-105 ${
                    isSelected ? "ring-2 ring-[#0071e3]" : ""
                  }`}
                  style={{
                    left: `${leftPx}px`,
                    top: `${topPx}px`,
                    width: `${Math.max(22, widthPx)}px`,
                    height: `${Math.max(22, heightPx)}px`,
                    backgroundColor: ann.color || "#fde047",
                    color: "#1d1d1f",
                  }}
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Panel: Selected Annotation, Accessibility Tools, Search Matches */}
        {(selectedAnnotation || pageAnnotations.length > 0 || searchMatches.length > 0 || a11yPanelOpen) && (
          <aside className="no-print flex w-72 shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-y-auto">
            {a11yPanelOpen && (
              <div className="border-b border-[var(--border-subtle)] p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-purple-700">
                    <Accessibility className="h-3.5 w-3.5" />
                    Accessibility Tools
                  </span>
                  <button type="button" onClick={() => setA11yPanelOpen(false)}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setAutotagged(true);
                      setSidebarOpen(true);
                      setSidebarTab("tags");
                    }}
                    className="flex items-center gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                  >
                    <Tag className="h-3.5 w-3.5 text-purple-600" />
                    <span>Autotag Document</span>
                  </button>
                  <button
                    type="button"
                    onClick={runAccessibilityCheck}
                    className="flex items-center gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Accessibility Check</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setReadingOrderMode((v) => !v)}
                    className="flex items-center gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                  >
                    <ListTree className="h-3.5 w-3.5 text-blue-600" />
                    <span>{readingOrderMode ? "Hide Reading Order" : "Show Reading Order"}</span>
                  </button>
                </div>

                {a11yReport && (
                  <div className="space-y-1 pt-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Accessibility Report ({a11yReport.filter((i) => i.passed).length}/{a11yReport.length} Passed)
                    </div>
                    {a11yReport.map((item) => (
                      <div key={item.id} className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 text-[11px]">
                        <div className="flex items-center justify-between font-medium">
                          <span>{item.label}</span>
                          <span className={item.passed ? "text-emerald-600" : "text-amber-600"}>
                            {item.passed ? "PASS" : "WARN"}
                          </span>
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)]">{item.detail}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {selectedAnnotation && (
              <div className="border-b border-[var(--border-subtle)] p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                    {selectedAnnotation.kind} Annotation
                  </span>
                  <div className="flex items-center gap-1">
                    {!doc.protection.is_read_only && (
                      <button
                        type="button"
                        onClick={() => deleteAnnotation(selectedAnnotation.id)}
                        className="rounded-xs p-1 text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)]"
                        title="Delete annotation"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedAnnotationId(null)}
                      className="rounded-xs p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <textarea
                  value={selectedAnnotation.content}
                  disabled={doc.protection.is_read_only}
                  onChange={(e) => updateAnnotation(selectedAnnotation.id, { content: e.target.value })}
                  rows={3}
                  className="w-full resize-none rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 text-xs"
                />
                <label className="block text-[11px]">
                  <span className="text-[var(--text-muted)]">Alternate Text (Accessibility)</span>
                  <input
                    type="text"
                    disabled={doc.protection.is_read_only}
                    value={selectedAnnotation.alt_text ?? ""}
                    onChange={(e) => updateAnnotation(selectedAnnotation.id, { alt_text: e.target.value })}
                    placeholder="Describe link or figure..."
                    className="mt-1 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-xs"
                  />
                </label>
              </div>
            )}

            {pageAnnotations.length > 0 && (
              <div className="border-b border-[var(--border-subtle)] p-3">
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Page Annotations ({pageAnnotations.length})
                </div>
                <div className="space-y-1.5">
                  {pageAnnotations.map((ann) => (
                    <button
                      key={ann.id}
                      type="button"
                      onClick={() => setSelectedAnnotationId(ann.id)}
                      className={`flex w-full items-start gap-2 rounded-[var(--radius-sm)] border p-2 text-left text-xs ${
                        ann.id === selectedAnnotationId ? "border-[var(--accent-primary)] bg-[var(--bg-active)]" : "border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]"
                      }`}
                    >
                      <span className="mt-0.5 h-2.5 w-2.5 shrink-0 rounded-full border border-black/20" style={{ backgroundColor: ann.color }} />
                      <span className="line-clamp-2 flex-1">{ann.content || "(Empty)"}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {searchMatches.length > 0 && (
              <div className="flex-1 p-3">
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Search Matches ({searchMatches.length} pages)
                </div>
                <div className="space-y-1.5">
                  {searchMatches.map((m, idx) => (
                    <button
                      key={`match-${m.pageNumber}`}
                      type="button"
                      onClick={() => {
                        setActiveMatchIdx(idx);
                        goToPage(m.pageNumber);
                      }}
                      className={`w-full rounded-[var(--radius-sm)] border p-2 text-left text-xs ${
                        idx === activeMatchIdx ? "border-[var(--accent-primary)] bg-[var(--bg-active)]" : "border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]"
                      }`}
                    >
                      <div className="mb-0.5 flex items-center justify-between text-[11px] font-semibold">
                        <span>Page {m.pageNumber}</span>
                        <span className="text-[var(--text-muted)]">{m.occurrences}x</span>
                      </div>
                      <p className="line-clamp-2 text-[11px] text-[var(--text-secondary)]">
                        {renderHighlightedText(m.snippet, searchQuery)}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
};

export default PdfEditor;
