/// <reference types="vite/client" />
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  ChevronLeft,
  ChevronRight,
  FileOutput,
  Highlighter,
  Layers,
  ListTree,
  Lock,
  MessageSquarePlus,
  RotateCw,
  Search,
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

type AnnotationTool = "select" | "note" | "highlight";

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
      <mark
        key={`hl-${keyIdx}`}
        className="rounded-xs bg-amber-300/80 px-0.5 text-slate-950"
      >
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

        const totalRotation = (pageInfo.rotation + rotationOffset) % 360;
        const baseViewport = page.getViewport({ scale: 1, rotation: totalRotation });
        const thumbScale = 136 / Math.max(1, baseViewport.width);
        const viewport = page.getViewport({ scale: thumbScale, rotation: totalRotation });

        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));

        renderTask = page.render({
          canvasContext: ctx,
          viewport,
        });
        await renderTask.promise;
      } catch {
        // Cancelled or unavailable thumbnail render
      }
    };

    void drawThumbnail();

    return () => {
      cancelled = true;
      if (renderTask) {
        renderTask.cancel();
      }
    };
  }, [pdfDoc, pageInfo.page_number, pageInfo.rotation, rotationOffset]);

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`group flex w-full flex-col items-center gap-1.5 rounded-[var(--radius-md)] border p-2 text-left transition-colors ${
        isActive
          ? "border-[var(--accent-primary)] bg-[var(--bg-active)]"
          : "border-transparent hover:bg-[var(--bg-hover)]"
      }`}
    >
      <div className="relative flex w-[136px] items-center justify-center overflow-hidden rounded-xs border border-[var(--border-subtle)] bg-white shadow-xs">
        {pdfDoc ? (
          <canvas ref={canvasRef} className="block max-w-full" />
        ) : (
          <div className="h-[176px] w-[136px] overflow-hidden bg-white p-2 text-[6px] leading-[1.35] text-slate-600">
            {pageInfo.text_content.trim() ? (
              <p className="line-clamp-[16] whitespace-pre-wrap break-words">
                {pageInfo.text_content}
              </p>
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
        <span
          className={`font-medium tabular-nums ${
            isActive ? "text-[var(--accent-primary)]" : "text-[var(--text-secondary)]"
          }`}
        >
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

  const [sidebarTab, setSidebarTab] = useState<"thumbnails" | "outline">("thumbnails");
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
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);

  const [dragHighlightStart, setDragHighlightStart] = useState<{ xPx: number; yPx: number } | null>(
    null,
  );
  const [dragHighlightCurrent, setDragHighlightCurrent] = useState<{
    xPx: number;
    yPx: number;
  } | null>(null);

  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pageSurfaceRef = useRef<HTMLDivElement | null>(null);
  const [renderedSizePx, setRenderedSizePx] = useState<{ width: number; height: number }>({
    width: Math.round(595 * PT_TO_PX * (zoom / 100)),
    height: Math.round(842 * PT_TO_PX * (zoom / 100)),
  });

  // Reset page state when switching documents
  useEffect(() => {
    setCurrentPage(1);
    setPageInput("1");
    setRotationOffset(0);
    setSelectedAnnotationId(null);
    setActiveTool("select");
    setExtractedTexts({});
  }, [doc.id]);

  // Load sanitized PDF binary stream securely (no eval, no scripting)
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
      if (loadedProxy) {
        void loadedProxy.destroy();
      }
    };
  }, [doc.id, pdfBody.sanitized_pdf_base64]);

  const totalPages = pdfDoc ? pdfDoc.numPages : pages.length;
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
  const effectiveRotation = (activePageInfo.rotation + rotationOffset) % 360;
  const isQuarterTurn = effectiveRotation === 90 || effectiveRotation === 270;
  const baseWidthPt = isQuarterTurn ? activePageInfo.height_pt : activePageInfo.width_pt;
  const baseHeightPt = isQuarterTurn ? activePageInfo.width_pt : activePageInfo.height_pt;
  const fallbackWidthPx = Math.max(100, Math.round(baseWidthPt * PT_TO_PX * scale));
  const fallbackHeightPx = Math.max(140, Math.round(baseHeightPt * PT_TO_PX * scale));

  // Render active page onto <canvas> + compute search highlight boxes
  useEffect(() => {
    if (!pdfDoc) {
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

        setRenderedSizePx({
          width: Math.round(viewport.width),
          height: Math.round(viewport.height),
        });

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderTask = page.render({
          canvasContext: ctx,
          viewport,
        });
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
      if (renderTask) {
        renderTask.cancel();
      }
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

  // Search across all pages (using extracted text_content or pdfjs extracted fallback)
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
      const nextBody: PdfBody = {
        ...pdfBody,
        annotations: nextAnnotations,
      };
      updateActiveBody(nextBody, true);
    },
    [pdfBody, updateActiveBody],
  );

  const addAnnotationAt = useCallback(
    (kind: "note" | "highlight", xPt: number, yPt: number, wPt: number, hPt: number) => {
      if (doc.protection.is_read_only) {
        addToast("warning", t(language, "readOnlyBannerTitle"));
        return;
      }
      const newAnnotation: PdfAnnotation = {
        id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        page_number: clampedPage,
        kind,
        x_pt: Math.max(0, Math.round(xPt)),
        y_pt: Math.max(0, Math.round(yPt)),
        w_pt: Math.max(18, Math.round(wPt)),
        h_pt: Math.max(14, Math.round(hPt)),
        content: kind === "note" ? "New note" : "Highlighted passage",
        color: activeColor,
        author: doc.metadata.author ?? "Reviewer",
      };
      commitAnnotations([...pdfBody.annotations, newAnnotation]);
      setSelectedAnnotationId(newAnnotation.id);
      setActiveTool("select");
    },
    [
      doc.protection.is_read_only,
      doc.metadata.author,
      clampedPage,
      activeColor,
      pdfBody.annotations,
      commitAnnotations,
      addToast,
      language,
    ],
  );

  const updateAnnotationContent = useCallback(
    (id: string, content: string) => {
      if (doc.protection.is_read_only) return;
      commitAnnotations(
        pdfBody.annotations.map((ann) => (ann.id === id ? { ...ann, content } : ann)),
      );
    },
    [doc.protection.is_read_only, pdfBody.annotations, commitAnnotations],
  );

  const deleteAnnotation = useCallback(
    (id: string) => {
      if (doc.protection.is_read_only) return;
      commitAnnotations(pdfBody.annotations.filter((ann) => ann.id !== id));
      if (selectedAnnotationId === id) {
        setSelectedAnnotationId(null);
      }
    },
    [doc.protection.is_read_only, pdfBody.annotations, commitAnnotations, selectedAnnotationId],
  );

  const pxToPtFactor = 1 / (PT_TO_PX * scale);

  const handleSurfacePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool === "select" || doc.protection.is_read_only) return;
    const rect = pageSurfaceRef.current?.getBoundingClientRect();
    if (!rect) return;
    const xPx = e.clientX - rect.left;
    const yPx = e.clientY - rect.top;

    if (activeTool === "note") {
      addAnnotationAt("note", xPx * pxToPtFactor, yPx * pxToPtFactor, 26, 26);
      return;
    }

    if (activeTool === "highlight") {
      setDragHighlightStart({ xPx, yPx });
      setDragHighlightCurrent({ xPx, yPx });
    }
  };

  const handleSurfacePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragHighlightStart) return;
    const rect = pageSurfaceRef.current?.getBoundingClientRect();
    if (!rect) return;
    setDragHighlightCurrent({
      xPx: Math.max(0, Math.min(rect.width, e.clientX - rect.left)),
      yPx: Math.max(0, Math.min(rect.height, e.clientY - rect.top)),
    });
  };

  const handleSurfacePointerUp = () => {
    if (!dragHighlightStart || !dragHighlightCurrent) return;
    const leftPx = Math.min(dragHighlightStart.xPx, dragHighlightCurrent.xPx);
    const topPx = Math.min(dragHighlightStart.yPx, dragHighlightCurrent.yPx);
    const widthPx = Math.abs(dragHighlightCurrent.xPx - dragHighlightStart.xPx);
    const heightPx = Math.abs(dragHighlightCurrent.yPx - dragHighlightStart.yPx);

    setDragHighlightStart(null);
    setDragHighlightCurrent(null);

    // If user clicked rather than dragged, insert a standard highlight bar
    const finalWidthPt = widthPx < 8 ? 140 : widthPx * pxToPtFactor;
    const finalHeightPt = heightPx < 8 ? 16 : heightPx * pxToPtFactor;
    addAnnotationAt(
      "highlight",
      leftPx * pxToPtFactor,
      topPx * pxToPtFactor,
      finalWidthPt,
      finalHeightPt,
    );
  };

  const goToPage = (target: number) => {
    const next = Math.max(1, Math.min(totalPages, target));
    setCurrentPage(next);
    setSelectedAnnotationId(null);
  };

  const handlePageInputSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(pageInput, 10);
    if (!Number.isNaN(parsed)) {
      goToPage(parsed);
    } else {
      setPageInput(String(clampedPage));
    }
  };

  const annotationColors = ["#fde047", "#86efac", "#93c5fd", "#fda4af"];
  const activePageText = activePageInfo.text_content || extractedTexts[clampedPage] || "";

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {/* Read-Only / Permissions Lock Banner */}
      {doc.protection.is_read_only && (
        <div
          className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-2"
          style={{ backgroundColor: "var(--status-warning-bg)" }}
          role="status"
        >
          <div className="flex items-center gap-2.5 text-xs">
            <Lock className="h-4 w-4 shrink-0 text-[var(--status-warning)]" />
            <span className="font-semibold text-[var(--text-primary)]">
              {t(language, "readOnlyBannerTitle")}
            </span>
            {pdfBody.encrypted_restrictions.length > 0 && (
              <span className="text-[var(--text-secondary)]">
                ({pdfBody.encrypted_restrictions.join(", ")})
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={loading || !doc.source_path}
            onClick={() => void unlockActive()}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
          >
            <Unlock className="h-3.5 w-3.5" />
            Unlock Permissions
          </button>
        </div>
      )}

      {/* Top PDF Control & Annotation Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
        {/* Left: Sidebar Toggle + Page Navigation + Zoom + Rotate */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium transition-colors ${
              sidebarOpen
                ? "bg-[var(--bg-active)] text-[var(--accent-primary)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
            title="Toggle Thumbnails & Outline Sidebar"
          >
            <Layers className="h-3.5 w-3.5" />
          </button>

          <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />

          <button
            type="button"
            disabled={clampedPage <= 1}
            onClick={() => goToPage(clampedPage - 1)}
            className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
            title="Previous Page"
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
              className="w-10 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-center text-xs tabular-nums text-[var(--text-primary)]"
            />
            <span className="tabular-nums text-[var(--text-muted)]">/ {totalPages}</span>
          </form>

          <button
            type="button"
            disabled={clampedPage >= totalPages}
            onClick={() => goToPage(clampedPage + 1)}
            className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
            title="Next Page"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" />
          </button>

          <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />

          <button
            type="button"
            onClick={() => setZoom(zoom - 15)}
            className="rounded-[var(--radius-sm)] p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            title="Zoom Out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[42px] text-center text-xs font-medium tabular-nums text-[var(--text-primary)]">
            {zoom}%
          </span>
          <button
            type="button"
            onClick={() => setZoom(zoom + 15)}
            className="rounded-[var(--radius-sm)] p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            title="Zoom In"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setRotationOffset((r) => (r + 90) % 360)}
            className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            title="Rotate 90 degrees clockwise"
          >
            <RotateCw className="h-3.5 w-3.5" />
            {effectiveRotation > 0 ? `${effectiveRotation}°` : "Rotate"}
          </button>
        </div>

        {/* Center: Search across extracted pages */}
        <div className="flex items-center gap-1.5">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search PDF text..."
              aria-label="Search PDF text"
              className="w-44 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-1 pl-7 pr-6 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                aria-label="Clear search"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          {searchQuery.trim() && (
            <div className="flex items-center gap-1 text-[11px] tabular-nums text-[var(--text-secondary)]">
              <span>
                {searchMatches.length > 0
                  ? `${activeMatchIdx + 1}/${searchMatches.length} pg`
                  : "0 matches"}
              </span>
              <button
                type="button"
                disabled={searchMatches.length === 0}
                onClick={() => jumpToSearchMatch(-1)}
                className="rounded-xs p-0.5 hover:bg-[var(--bg-hover)] disabled:opacity-40"
                title="Previous match page"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={searchMatches.length === 0}
                onClick={() => jumpToSearchMatch(1)}
                className="rounded-xs p-0.5 hover:bg-[var(--bg-hover)] disabled:opacity-40"
                title="Next match page"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Right: Annotation Toolbar & Convert Quick Action */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={doc.protection.is_read_only}
            onClick={() => setActiveTool((tMode) => (tMode === "note" ? "select" : "note"))}
            className={`inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-40 ${
              activeTool === "note"
                ? "bg-[var(--accent-primary)] text-[var(--text-on-accent)]"
                : "border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            }`}
            title="Click on page to place a note annotation"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            Add Note
          </button>

          <button
            type="button"
            disabled={doc.protection.is_read_only}
            onClick={() =>
              setActiveTool((tMode) => (tMode === "highlight" ? "select" : "highlight"))
            }
            className={`inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-40 ${
              activeTool === "highlight"
                ? "bg-[var(--accent-primary)] text-[var(--text-on-accent)]"
                : "border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            }`}
            title="Click or drag on page to add a highlight annotation"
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
                className={`h-3.5 w-3.5 rounded-full border transition-transform ${
                  activeColor === col
                    ? "scale-110 border-[var(--text-primary)] ring-1 ring-[var(--focus-ring)]"
                    : "border-black/20"
                }`}
                style={{ backgroundColor: col }}
                title={`Annotation color ${col}`}
              />
            ))}
          </div>

          <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />

          <button
            type="button"
            onClick={() => setConvertModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
          >
            <FileOutput className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            Convert PDF to DOCX / MD
          </button>
        </div>
      </div>

      {/* Placement Mode Helper Strip */}
      {activeTool !== "select" && (
        <div className="no-print flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--status-info-bg)] px-4 py-1 text-xs text-[var(--status-info)]">
          <span>
            {activeTool === "note"
              ? "Click anywhere on the page to place a sticky note annotation."
              : "Click or drag across a region on the page to add a highlight annotation."}
          </span>
          <button
            type="button"
            onClick={() => setActiveTool("select")}
            className="font-medium underline"
          >
            Done
          </button>
        </div>
      )}

      {/* Main Workspace: Left Sidebar + Page Viewport + Annotation Inspector */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Thumbnail / Outline Sidebar */}
        {sidebarOpen && (
          <aside className="no-print flex w-56 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="flex border-b border-[var(--border-subtle)] p-1.5">
              <button
                type="button"
                onClick={() => setSidebarTab("thumbnails")}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] py-1 text-xs font-medium transition-colors ${
                  sidebarTab === "thumbnails"
                    ? "bg-[var(--bg-active)] text-[var(--accent-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                {t(language, "pages")} ({totalPages})
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab("outline")}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] py-1 text-xs font-medium transition-colors ${
                  sidebarTab === "outline"
                    ? "bg-[var(--bg-active)] text-[var(--accent-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                }`}
              >
                <ListTree className="h-3.5 w-3.5" />
                Outline
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-2">
              {sidebarTab === "thumbnails" ? (
                <div className="flex flex-col gap-2">
                  {pages.map((p) => (
                    <PdfThumbnail
                      key={p.page_number}
                      pdfDoc={pdfDoc}
                      pageInfo={p}
                      isActive={p.page_number === clampedPage}
                      rotationOffset={rotationOffset}
                      annotationCount={
                        pdfBody.annotations.filter((a) => a.page_number === p.page_number).length
                      }
                      hasSearchMatch={searchMatches.some((m) => m.pageNumber === p.page_number)}
                      onSelect={() => goToPage(p.page_number)}
                    />
                  ))}
                </div>
              ) : pdfBody.outlines.length > 0 ? (
                <ul className="space-y-1">
                  {pdfBody.outlines.map((item, idx) => (
                    <li key={`${item.title}-${idx}`}>
                      <button
                        type="button"
                        onClick={() => {
                          if (item.page_number) goToPage(item.page_number);
                        }}
                        style={{ paddingLeft: `${Math.min(item.level, 5) * 12 + 8}px` }}
                        className="flex w-full items-center justify-between rounded-[var(--radius-sm)] py-1.5 pr-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                      >
                        <span className="truncate">{item.title}</span>
                        {item.page_number && (
                          <span className="ml-2 shrink-0 text-[10px] tabular-nums text-[var(--text-muted)]">
                            {item.page_number}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="px-3 py-6 text-center text-xs text-[var(--text-muted)]">
                  No document outline bookmarks embedded in this PDF.
                </div>
              )}
            </div>
          </aside>
        )}

        {/* Center PDF Canvas / Fallback Page Surface */}
        <div className="print-canvas flex-1 overflow-auto p-6">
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
              activeTool === "note"
                ? "cursor-crosshair"
                : activeTool === "highlight"
                  ? "cursor-text"
                  : ""
            }`}
            style={{
              width: `${renderedSizePx.width}px`,
              height: `${renderedSizePx.height}px`,
              boxShadow: "var(--shadow-paper)",
            }}
          >
            {pdfDoc ? (
              <canvas ref={mainCanvasRef} className="block" />
            ) : (
              /* Graceful Fallback when no sanitized_pdf_base64 stream is attached */
              <div
                className="flex h-full w-full flex-col justify-between overflow-auto p-10"
                style={{
                  fontSize: `${Math.max(9, Math.round(11 * scale))}pt`,
                  lineHeight: 1.55,
                }}
              >
                <div>
                  <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-2 text-[10px] uppercase tracking-wider text-slate-400">
                    <span>
                      {doc.title} · {pdfBody.pdf_version.toUpperCase()}
                    </span>
                    <span>
                      Page {clampedPage} of {totalPages}
                    </span>
                  </div>
                  {activePageText.trim() ? (
                    <div className="whitespace-pre-wrap break-words text-slate-800">
                      {renderHighlightedText(activePageText, searchQuery)}
                    </div>
                  ) : (
                    <div className="flex h-64 items-center justify-center rounded-[var(--radius-md)] border border-dashed border-slate-200 text-xs text-slate-400">
                      Blank PDF Page {clampedPage} ({Math.round(activePageInfo.width_pt)} x{" "}
                      {Math.round(activePageInfo.height_pt)} pt)
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Search Match Overlay on Canvas */}
            {pdfDoc &&
              searchBoxes.map((box, idx) => (
                <div
                  key={`sbox-${idx}`}
                  className="pointer-events-none absolute rounded-xs bg-amber-300/45 ring-1 ring-amber-500/70"
                  style={{
                    left: `${box.left}px`,
                    top: `${box.top}px`,
                    width: `${box.width}px`,
                    height: `${box.height}px`,
                  }}
                />
              ))}

            {/* Live Highlight Drag Preview */}
            {dragHighlightStart && dragHighlightCurrent && (
              <div
                className="pointer-events-none absolute rounded-xs opacity-45"
                style={{
                  backgroundColor: activeColor,
                  left: `${Math.min(dragHighlightStart.xPx, dragHighlightCurrent.xPx)}px`,
                  top: `${Math.min(dragHighlightStart.yPx, dragHighlightCurrent.yPx)}px`,
                  width: `${Math.abs(dragHighlightCurrent.xPx - dragHighlightStart.xPx)}px`,
                  height: `${Math.abs(dragHighlightCurrent.yPx - dragHighlightStart.yPx)}px`,
                }}
              />
            )}

            {/* Persisted Annotations Overlay */}
            {pageAnnotations.map((ann) => {
              const leftPx = ann.x_pt * PT_TO_PX * scale;
              const topPx = ann.y_pt * PT_TO_PX * scale;
              const widthPx = ann.w_pt * PT_TO_PX * scale;
              const heightPx = ann.h_pt * PT_TO_PX * scale;
              const isSelected = ann.id === selectedAnnotationId;

              if (ann.kind === "highlight") {
                return (
                  <button
                    key={ann.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedAnnotationId(ann.id);
                    }}
                    title={ann.content}
                    className={`absolute rounded-xs transition-shadow ${
                      isSelected ? "ring-2 ring-[#0071e3]" : ""
                    }`}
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
                  className={`absolute flex items-center justify-center rounded-md border border-black/15 shadow-sm transition-transform hover:scale-105 ${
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

        {/* Right Annotation & Search Match Strip (shown when page has annotations or search matches) */}
        {(selectedAnnotation || pageAnnotations.length > 0 || searchMatches.length > 0) && (
          <aside className="no-print flex w-64 shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            {selectedAnnotation && (
              <div className="border-b border-[var(--border-subtle)] p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                    {selectedAnnotation.kind === "note" ? "Sticky Note" : "Highlight Note"}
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
                      title="Close annotation detail"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <textarea
                  value={selectedAnnotation.content}
                  disabled={doc.protection.is_read_only}
                  onChange={(e) => updateAnnotationContent(selectedAnnotation.id, e.target.value)}
                  rows={4}
                  className="w-full resize-none rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 text-xs text-[var(--text-primary)] disabled:opacity-60"
                />
                <div className="mt-1.5 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                  <span>Page {selectedAnnotation.page_number}</span>
                  <span>
                    {selectedAnnotation.x_pt}, {selectedAnnotation.y_pt} pt
                  </span>
                </div>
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
                      className={`flex w-full items-start gap-2 rounded-[var(--radius-sm)] border p-2 text-left text-xs transition-colors ${
                        ann.id === selectedAnnotationId
                          ? "border-[var(--accent-primary)] bg-[var(--bg-active)]"
                          : "border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]"
                      }`}
                    >
                      <span
                        className="mt-0.5 h-2.5 w-2.5 shrink-0 rounded-full border border-black/20"
                        style={{ backgroundColor: ann.color }}
                      />
                      <span className="line-clamp-2 flex-1 text-[var(--text-primary)]">
                        {ann.content || "(Empty annotation)"}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {searchMatches.length > 0 && (
              <div className="flex-1 overflow-y-auto p-3">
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
                      className={`w-full rounded-[var(--radius-sm)] border p-2 text-left text-xs transition-colors ${
                        m.pageNumber === clampedPage
                          ? "border-[var(--accent-primary)] bg-[var(--bg-active)]"
                          : "border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]"
                      }`}
                    >
                      <div className="mb-0.5 flex items-center justify-between font-medium text-[var(--text-primary)]">
                        <span>Page {m.pageNumber}</span>
                        <span className="text-[10px] tabular-nums text-[var(--text-muted)]">
                          {m.occurrences} hit(s)
                        </span>
                      </div>
                      <div className="line-clamp-2 text-[11px] text-[var(--text-secondary)]">
                        {renderHighlightedText(m.snippet, searchQuery)}
                      </div>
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
}
