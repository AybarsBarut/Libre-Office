import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Palette,
  Play,
  Plus,
  StickyNote,
  Trash2,
  Type,
  Unlock,
  X,
} from "lucide-react";
import type {
  CanonicalDocument,
  ParagraphBlock,
  PresentationBody,
  Slide,
  SlideElement,
  TextRunStyle,
} from "../../types/document";
import { useWorkspaceStore } from "../../store/workspace";
import { t } from "../../i18n";

interface PresentationEditorProps {
  doc: CanonicalDocument;
}

const PT_TO_PX = 96 / 72;
const THUMB_WIDTH_PX = 184;

function defaultRunStyle(): TextRunStyle {
  return {
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    superscript: false,
    subscript: false,
    font_family: null,
    font_size_pt: 18,
    color: "#1d1d1f",
    highlight: null,
    language: null,
    rtl: false,
    link_url: null,
  };
}

function createParagraph(text: string, styleOverrides?: Partial<TextRunStyle>): ParagraphBlock {
  return {
    origin_path: null,
    dirty: true,
    style_id: null,
    heading_level: null,
    alignment: "left",
    direction: "ltr",
    line_spacing: { line_multiple: 1.2, exact_pt: null },
    space_before_pt: null,
    space_after_pt: null,
    indent_left_pt: null,
    indent_right_pt: null,
    indent_first_line_pt: null,
    list_info: null,
    runs: [
      {
        text,
        style: { ...defaultRunStyle(), ...styleOverrides },
        image_data_uri: null,
        image_width_pt: null,
        image_height_pt: null,
      },
    ],
  };
}

function paragraphsToText(paragraphs: ParagraphBlock[]): string {
  return paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join("\n");
}

function textToParagraphs(text: string, existing: ParagraphBlock[]): ParagraphBlock[] {
  const lines = text.split("\n");
  const fallbackStyle = existing[0]?.runs[0]?.style ?? defaultRunStyle();
  return lines.map((line, idx) => {
    const prev = existing[idx];
    const style = prev?.runs[0]?.style ?? fallbackStyle;
    if (prev) {
      return {
        ...prev,
        dirty: true,
        runs: [
          {
            text: line,
            style,
            image_data_uri: null,
            image_width_pt: null,
            image_height_pt: null,
          },
        ],
      };
    }
    return {
      ...createParagraph(line),
      alignment: existing[0]?.alignment ?? "left",
      direction: existing[0]?.direction ?? "ltr",
      runs: [
        {
          text: line,
          style,
          image_data_uri: null,
          image_width_pt: null,
          image_height_pt: null,
        },
      ],
    };
  });
}

function makeElementId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function createBlankSlide(index: number, widthPt: number, heightPt: number): Slide {
  const titleText = `Slide ${index + 1}`;
  return {
    index,
    origin_path: null,
    dirty: true,
    title: titleText,
    background_color: "#ffffff",
    notes: "",
    elements: [
      {
        id: makeElementId("title"),
        origin_path: null,
        dirty: true,
        x_pt: Math.round(widthPt * 0.07),
        y_pt: Math.round(heightPt * 0.08),
        w_pt: Math.round(widthPt * 0.86),
        h_pt: Math.round(heightPt * 0.18),
        element: {
          kind: "text_box",
          paragraphs: [
            {
              ...createParagraph(titleText, { bold: true, font_size_pt: 28 }),
              alignment: "left",
            },
          ],
        },
      },
      {
        id: makeElementId("body"),
        origin_path: null,
        dirty: true,
        x_pt: Math.round(widthPt * 0.07),
        y_pt: Math.round(heightPt * 0.3),
        w_pt: Math.round(widthPt * 0.86),
        h_pt: Math.round(heightPt * 0.56),
        element: {
          kind: "text_box",
          paragraphs: [createParagraph("Click to edit text", { font_size_pt: 16 })],
        },
      },
    ],
  };
}

function cloneSlide(slide: Slide, newIndex: number): Slide {
  return {
    ...slide,
    index: newIndex,
    origin_path: null,
    dirty: true,
    elements: slide.elements.map((el) => ({
      ...el,
      id: makeElementId("el"),
      origin_path: null,
      dirty: true,
    })),
  };
}

function normalizeHexColor(color?: string | null): string {
  if (!color) return "#ffffff";
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return "#ffffff";
}

function renderParagraphs(paragraphs: ParagraphBlock[]): React.ReactNode {
  return paragraphs.map((p, pIdx) => {
    const align = p.alignment ?? "left";
    const textDir = p.direction === "auto" ? undefined : p.direction;
    return (
      <div
        key={pIdx}
        dir={textDir}
        style={{
          textAlign: align,
          lineHeight: p.line_spacing.line_multiple ?? 1.25,
          marginTop: p.space_before_pt ? `${p.space_before_pt}pt` : undefined,
          marginBottom: p.space_after_pt ? `${p.space_after_pt}pt` : "4pt",
          paddingLeft: p.indent_left_pt ? `${p.indent_left_pt}pt` : undefined,
          paddingRight: p.indent_right_pt ? `${p.indent_right_pt}pt` : undefined,
          minHeight: "1em",
          whiteSpace: "pre-wrap",
          wordBreak: "break-word",
        }}
      >
        {p.runs.length === 0 ? (
          <span>{"\u00A0"}</span>
        ) : (
          p.runs.map((run, rIdx) => {
            const decorations: string[] = [];
            if (run.style.underline) decorations.push("underline");
            if (run.style.strike) decorations.push("line-through");
            return (
              <span
                key={rIdx}
                style={{
                  fontWeight: run.style.bold ? 700 : 400,
                  fontStyle: run.style.italic ? "italic" : "normal",
                  textDecoration:
                    decorations.length > 0 ? decorations.join(" ") : undefined,
                  fontFamily: run.style.font_family ?? "var(--font-sans)",
                  fontSize: run.style.font_size_pt
                    ? `${run.style.font_size_pt}pt`
                    : "14pt",
                  color: run.style.color ?? "#1d1d1f",
                  backgroundColor: run.style.highlight ?? undefined,
                  verticalAlign: run.style.superscript
                    ? "super"
                    : run.style.subscript
                      ? "sub"
                      : undefined,
                }}
              >
                {run.text || (p.runs.length === 1 ? "\u00A0" : "")}
              </span>
            );
          })
        )}
      </div>
    );
  });
}

interface SlideStageProps {
  slide: Slide;
  widthPt: number;
  heightPt: number;
  scale: number;
  interactive?: boolean;
  isReadOnly?: boolean;
  selectedElementId?: string | null;
  editingElementId?: string | null;
  draftText?: string;
  onBackgroundClick?: () => void;
  onSelectElement?: (el: SlideElement) => void;
  onDraftChange?: (value: string) => void;
  onFinishEdit?: () => void;
  onCancelEdit?: () => void;
}

const SlideStage: React.FC<SlideStageProps> = ({
  slide,
  widthPt,
  heightPt,
  scale,
  interactive = false,
  isReadOnly = false,
  selectedElementId = null,
  editingElementId = null,
  draftText = "",
  onBackgroundClick,
  onSelectElement,
  onDraftChange,
  onFinishEdit,
  onCancelEdit,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (interactive && editingElementId && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [interactive, editingElementId]);

  const bgColor = slide.background_color || "#ffffff";

  return (
    <div
      className="relative overflow-hidden"
      style={{
        width: `${widthPt * scale}pt`,
        height: `${heightPt * scale}pt`,
      }}
    >
      <div
        onClick={(e) => {
          if (!interactive) return;
          if (e.target === e.currentTarget) {
            onBackgroundClick?.();
          }
        }}
        style={{
          width: `${widthPt}pt`,
          height: `${heightPt}pt`,
          transform: `scale(${scale})`,
          transformOrigin: "top left",
          backgroundColor: bgColor,
          position: "relative",
          color: "#1d1d1f",
        }}
      >
        {slide.elements.map((el) => {
          const isSelected = interactive && selectedElementId === el.id;
          const isEditing =
            interactive && !isReadOnly && editingElementId === el.id;
          const kind = el.element.kind;
          const isEditableKind = kind === "text_box" || kind === "shape";

          let shapeRadius: string | undefined;
          if (kind === "shape") {
            const st = el.element.shape_type.toLowerCase();
            if (
              st.includes("ellipse") ||
              st.includes("oval") ||
              st.includes("circle")
            ) {
              shapeRadius = "50%";
            } else if (st.includes("round")) {
              shapeRadius = "10pt";
            }
          }

          const firstPara =
            kind === "text_box" || kind === "shape"
              ? el.element.paragraphs[0]
              : undefined;
          const firstRunStyle = firstPara?.runs[0]?.style;

          return (
            <div
              key={el.id}
              onClick={(e) => {
                if (!interactive) return;
                e.stopPropagation();
                onSelectElement?.(el);
              }}
              style={{
                position: "absolute",
                left: `${el.x_pt}pt`,
                top: `${el.y_pt}pt`,
                width: `${el.w_pt}pt`,
                height: `${el.h_pt}pt`,
                cursor: interactive && isEditableKind && !isReadOnly ? "text" : "default",
                outline: isSelected
                  ? "1.5pt solid var(--accent-primary)"
                  : interactive && isEditableKind
                    ? "1pt dashed transparent"
                    : undefined,
                backgroundColor:
                  kind === "shape"
                    ? (el.element.fill_color ?? "rgba(0, 113, 227, 0.12)")
                    : undefined,
                border:
                  kind === "shape"
                    ? `1.5pt solid ${el.element.stroke_color ?? "#0071e3"}`
                    : undefined,
                borderRadius: shapeRadius,
                padding: kind === "text_box" || kind === "shape" ? "6pt 8pt" : undefined,
                overflow: "hidden",
              }}
            >
              {kind === "text_box" || kind === "shape" ? (
                isEditing ? (
                  <textarea
                    ref={textareaRef}
                    value={draftText}
                    onChange={(e) => onDraftChange?.(e.target.value)}
                    onBlur={() => onFinishEdit?.()}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.preventDefault();
                        onCancelEdit?.();
                      }
                    }}
                    onClick={(e) => e.stopPropagation()}
                    className="h-full w-full resize-none bg-transparent outline-none"
                    style={{
                      fontFamily: firstRunStyle?.font_family ?? "var(--font-sans)",
                      fontSize: firstRunStyle?.font_size_pt
                        ? `${firstRunStyle.font_size_pt}pt`
                        : "14pt",
                      fontWeight: firstRunStyle?.bold ? 700 : 400,
                      fontStyle: firstRunStyle?.italic ? "italic" : "normal",
                      color: firstRunStyle?.color ?? "#1d1d1f",
                      textAlign: firstPara?.alignment ?? "left",
                      lineHeight: firstPara?.line_spacing.line_multiple ?? 1.25,
                    }}
                  />
                ) : (
                  <div className="h-full w-full overflow-hidden">
                    {renderParagraphs(el.element.paragraphs)}
                  </div>
                )
              ) : kind === "image" ? (
                <img
                  src={el.element.data_uri}
                  alt={el.element.alt ?? "Slide element"}
                  className="h-full w-full object-contain pointer-events-none select-none"
                />
              ) : (
                <table className="h-full w-full border-collapse table-fixed">
                  <tbody>
                    {el.element.table.rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {row.cells.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            colSpan={cell.col_span > 1 ? cell.col_span : undefined}
                            rowSpan={cell.row_span > 1 ? cell.row_span : undefined}
                            style={{
                              border: "0.75pt solid #cbd5e1",
                              padding: "3pt 5pt",
                              verticalAlign: "top",
                              backgroundColor: cell.background ?? undefined,
                            }}
                          >
                            {renderParagraphs(cell.paragraphs)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const PresentationEditor: React.FC<PresentationEditorProps> = ({ doc }) => {
  const zoom = useWorkspaceStore((s) => s.zoom);
  const language = useWorkspaceStore((s) => s.language);
  const presentMode = useWorkspaceStore((s) => s.presentMode);
  const setPresentMode = useWorkspaceStore((s) => s.setPresentMode);
  const updateActiveBody = useWorkspaceStore((s) => s.updateActiveBody);
  const unlockActive = useWorkspaceStore((s) => s.unlockActive);

  const [activeSlideIndex, setActiveSlideIndex] = useState<number>(0);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [editingElementId, setEditingElementId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState<string>("");
  const [notesOpen, setNotesOpen] = useState<boolean>(true);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({
    w: typeof window !== "undefined" ? window.innerWidth : 1280,
    h: typeof window !== "undefined" ? window.innerHeight : 720,
  });

  const initialTextRef = useRef<string>("");

  const body: PresentationBody | null =
    doc.body.type === "presentation" ? doc.body : null;

  const widthPt = body && body.width_pt > 0 ? body.width_pt : 720;
  const heightPt = body && body.height_pt > 0 ? body.height_pt : 405;
  const slides = body?.slides ?? [];
  const safeSlideIndex = Math.min(
    Math.max(0, activeSlideIndex),
    Math.max(0, slides.length - 1),
  );
  const activeSlide: Slide | undefined = slides[safeSlideIndex];
  const isReadOnly = doc.protection.is_read_only;

  useEffect(() => {
    setActiveSlideIndex(0);
    setSelectedElementId(null);
    setEditingElementId(null);
  }, [doc.id]);

  useEffect(() => {
    if (activeSlideIndex !== safeSlideIndex) {
      setActiveSlideIndex(safeSlideIndex);
    }
  }, [activeSlideIndex, safeSlideIndex]);

  useEffect(() => {
    const handleResize = () => {
      setViewportSize({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const goPrevSlide = useCallback(() => {
    setSelectedElementId(null);
    setEditingElementId(null);
    setActiveSlideIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const goNextSlide = useCallback(() => {
    setSelectedElementId(null);
    setEditingElementId(null);
    setActiveSlideIndex((prev) => Math.min(Math.max(0, slides.length - 1), prev + 1));
  }, [slides.length]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (presentMode) {
        if (e.key === "Escape") {
          e.preventDefault();
          setPresentMode(false);
        } else if (
          e.key === "ArrowRight" ||
          e.key === "ArrowDown" ||
          e.key === "PageDown" ||
          e.key === " "
        ) {
          e.preventDefault();
          goNextSlide();
        } else if (
          e.key === "ArrowLeft" ||
          e.key === "ArrowUp" ||
          e.key === "PageUp"
        ) {
          e.preventDefault();
          goPrevSlide();
        }
        return;
      }

      if (e.key === "F5") {
        e.preventDefault();
        setEditingElementId(null);
        setPresentMode(true);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [presentMode, setPresentMode, goNextSlide, goPrevSlide]);

  const updateSlideAt = useCallback(
    (index: number, updater: (slide: Slide) => Slide) => {
      if (!body) return;
      const nextSlides = body.slides.map((s, i) =>
        i === index ? updater(s) : s,
      );
      updateActiveBody({ ...body, slides: nextSlides }, true);
    },
    [body, updateActiveBody],
  );

  const applyElementText = useCallback(
    (elementId: string, nextText: string) => {
      if (!activeSlide || isReadOnly) return;
      const firstTextBoxId = activeSlide.elements.find(
        (el) => el.element.kind === "text_box",
      )?.id;

      updateSlideAt(safeSlideIndex, (slide) => {
        const nextElements = slide.elements.map((el) => {
          if (el.id !== elementId) return el;
          if (el.element.kind === "text_box") {
            return {
              ...el,
              dirty: true,
              element: {
                ...el.element,
                paragraphs: textToParagraphs(nextText, el.element.paragraphs),
              },
            };
          }
          if (el.element.kind === "shape") {
            return {
              ...el,
              dirty: true,
              element: {
                ...el.element,
                paragraphs: textToParagraphs(nextText, el.element.paragraphs),
              },
            };
          }
          return el;
        });

        const nextTitle =
          elementId === firstTextBoxId
            ? (nextText.split("\n")[0]?.trim() ?? "")
            : slide.title;

        return {
          ...slide,
          dirty: true,
          title: nextTitle,
          elements: nextElements,
        };
      });
    },
    [activeSlide, isReadOnly, safeSlideIndex, updateSlideAt],
  );

  const handleSelectElement = useCallback(
    (el: SlideElement) => {
      setSelectedElementId(el.id);
      if (isReadOnly) return;
      if (el.element.kind === "text_box" || el.element.kind === "shape") {
        const text = paragraphsToText(el.element.paragraphs);
        initialTextRef.current = text;
        setDraftText(text);
        setEditingElementId(el.id);
      } else {
        setEditingElementId(null);
      }
    },
    [isReadOnly],
  );

  const handleDraftChange = useCallback(
    (nextText: string) => {
      setDraftText(nextText);
      if (editingElementId) {
        applyElementText(editingElementId, nextText);
      }
    },
    [editingElementId, applyElementText],
  );

  const handleCancelEdit = useCallback(() => {
    if (editingElementId) {
      applyElementText(editingElementId, initialTextRef.current);
    }
    setEditingElementId(null);
  }, [editingElementId, applyElementText]);

  const handleNewSlide = useCallback(() => {
    if (!body || isReadOnly) return;
    const insertAt = slides.length > 0 ? safeSlideIndex + 1 : 0;
    const blank = createBlankSlide(insertAt, widthPt, heightPt);
    const nextSlides = [
      ...body.slides.slice(0, insertAt),
      blank,
      ...body.slides.slice(insertAt),
    ].map((s, idx) => ({ ...s, index: idx }));
    updateActiveBody({ ...body, slides: nextSlides }, true);
    setActiveSlideIndex(insertAt);
    setSelectedElementId(null);
    setEditingElementId(null);
  }, [body, isReadOnly, slides.length, safeSlideIndex, widthPt, heightPt, updateActiveBody]);

  const handleDuplicateSlide = useCallback(() => {
    if (!body || !activeSlide || isReadOnly) return;
    const insertAt = safeSlideIndex + 1;
    const dup = cloneSlide(activeSlide, insertAt);
    const nextSlides = [
      ...body.slides.slice(0, insertAt),
      dup,
      ...body.slides.slice(insertAt),
    ].map((s, idx) => ({ ...s, index: idx }));
    updateActiveBody({ ...body, slides: nextSlides }, true);
    setActiveSlideIndex(insertAt);
    setSelectedElementId(null);
    setEditingElementId(null);
  }, [body, activeSlide, isReadOnly, safeSlideIndex, updateActiveBody]);

  const handleDeleteSlide = useCallback(() => {
    if (!body || isReadOnly || body.slides.length <= 1) return;
    const nextSlides = body.slides
      .filter((_, idx) => idx !== safeSlideIndex)
      .map((s, idx) => ({ ...s, index: idx }));
    const nextIdx = Math.min(safeSlideIndex, nextSlides.length - 1);
    updateActiveBody({ ...body, slides: nextSlides }, true);
    setActiveSlideIndex(nextIdx);
    setSelectedElementId(null);
    setEditingElementId(null);
  }, [body, isReadOnly, safeSlideIndex, updateActiveBody]);

  const handleAddTextBox = useCallback(() => {
    if (!activeSlide || isReadOnly) return;
    const offset = (activeSlide.elements.length % 5) * 18;
    const initialText = "New Text Box";
    const newEl: SlideElement = {
      id: makeElementId("textbox"),
      origin_path: null,
      dirty: true,
      x_pt: Math.round(widthPt * 0.14) + offset,
      y_pt: Math.round(heightPt * 0.25) + offset,
      w_pt: Math.round(widthPt * 0.45),
      h_pt: Math.round(heightPt * 0.16),
      element: {
        kind: "text_box",
        paragraphs: [createParagraph(initialText, { font_size_pt: 18 })],
      },
    };
    updateSlideAt(safeSlideIndex, (slide) => ({
      ...slide,
      dirty: true,
      title:
        slide.elements.some((e) => e.element.kind === "text_box")
          ? slide.title
          : initialText,
      elements: [...slide.elements, newEl],
    }));
    initialTextRef.current = initialText;
    setSelectedElementId(newEl.id);
    setEditingElementId(newEl.id);
    setDraftText(initialText);
  }, [activeSlide, isReadOnly, widthPt, heightPt, safeSlideIndex, updateSlideAt]);

  const handleBackgroundColorChange = useCallback(
    (hex: string) => {
      if (!activeSlide || isReadOnly) return;
      updateSlideAt(safeSlideIndex, (slide) => ({
        ...slide,
        dirty: true,
        background_color: hex,
      }));
    },
    [activeSlide, isReadOnly, safeSlideIndex, updateSlideAt],
  );

  const handleNotesChange = useCallback(
    (notes: string) => {
      if (!activeSlide || isReadOnly) return;
      updateSlideAt(safeSlideIndex, (slide) => ({
        ...slide,
        dirty: true,
        notes,
      }));
    },
    [activeSlide, isReadOnly, safeSlideIndex, updateSlideAt],
  );

  const stageScale = zoom / 100;
  const thumbScale = useMemo(
    () => THUMB_WIDTH_PX / (widthPt * PT_TO_PX),
    [widthPt],
  );
  const presentScale = useMemo(() => {
    const availW = Math.max(320, viewportSize.w - 48);
    const availH = Math.max(240, viewportSize.h - 104);
    return Math.min(
      availW / (widthPt * PT_TO_PX),
      availH / (heightPt * PT_TO_PX),
    );
  }, [viewportSize, widthPt, heightPt]);

  if (!body) return null;

  return (
    <div
      className="flex h-full w-full flex-col overflow-hidden"
      style={{
        backgroundColor: "var(--bg-canvas)",
        color: "var(--text-primary)",
      }}
    >
      {isReadOnly && (
        <div
          className="flex items-center justify-between gap-3 border-b px-4 py-2 text-xs"
          style={{
            backgroundColor: "var(--status-warning-bg)",
            borderColor: "var(--border-subtle)",
            color: "var(--status-warning)",
          }}
        >
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              {t(language, "readOnlyBannerTitle")} - {t(language, "readOnlyBannerDesc")}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              void unlockActive();
            }}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors cursor-pointer"
            style={{
              backgroundColor: "var(--bg-surface)",
              color: "var(--text-primary)",
              border: "1px solid var(--border-strong)",
            }}
          >
            <Unlock className="h-3.5 w-3.5" />
            <span>{t(language, "unlockAction")}</span>
          </button>
        </div>
      )}

      {/* Presentation Toolbar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={isReadOnly}
            onClick={handleAddTextBox}
            className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              backgroundColor: "var(--bg-canvas)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-primary)",
            }}
          >
            <Type className="h-3.5 w-3.5" />
            <span>+ Add Text Box</span>
          </button>

          <label
            className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer"
            style={{
              backgroundColor: "var(--bg-canvas)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-primary)",
            }}
          >
            <Palette className="h-3.5 w-3.5" />
            <span>Slide Background Color</span>
            <input
              type="color"
              disabled={isReadOnly || !activeSlide}
              value={normalizeHexColor(activeSlide?.background_color)}
              onChange={(e) => handleBackgroundColorChange(e.target.value)}
              aria-label="Slide Background Color"
              className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0 disabled:cursor-not-allowed"
            />
          </label>
        </div>

        <div className="flex items-center gap-2">
          <span
            className="tabular-nums text-xs"
            style={{ color: "var(--text-muted)" }}
          >
            Slide {slides.length > 0 ? safeSlideIndex + 1 : 0} / {slides.length}
          </span>
          <button
            type="button"
            disabled={slides.length === 0}
            onClick={() => {
              setEditingElementId(null);
              setPresentMode(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40"
            style={{
              backgroundColor: "var(--accent-primary)",
              color: "var(--text-on-accent)",
            }}
          >
            <Play className="h-3.5 w-3.5" />
            <span>Present (F5)</span>
          </button>
        </div>
      </div>

      {/* Main Split: Filmstrip Sidebar + Stage & Notes */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Filmstrip Sidebar */}
        <aside
          className="flex w-56 shrink-0 flex-col border-r"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div
            className="flex flex-wrap items-center gap-1 border-b p-2"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <button
              type="button"
              disabled={isReadOnly}
              onClick={handleNewSlide}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              style={{
                backgroundColor: "var(--bg-canvas)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            >
              <Plus className="h-3 w-3" />
              <span>New Slide</span>
            </button>
            <button
              type="button"
              disabled={isReadOnly || !activeSlide}
              onClick={handleDuplicateSlide}
              title="Duplicate Slide"
              className="inline-flex items-center justify-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              style={{
                backgroundColor: "var(--bg-canvas)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            >
              <Copy className="h-3 w-3" />
              <span>Duplicate</span>
            </button>
            <button
              type="button"
              disabled={isReadOnly || slides.length <= 1}
              onClick={handleDeleteSlide}
              title="Delete Slide"
              className="inline-flex w-full items-center justify-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              style={{
                backgroundColor: "var(--bg-canvas)",
                borderColor: "var(--border-subtle)",
                color: "var(--status-danger)",
              }}
            >
              <Trash2 className="h-3 w-3" />
              <span>Delete Slide</span>
            </button>
          </div>

          <div className="flex-1 space-y-2.5 overflow-y-auto p-2.5">
            {slides.map((slide, idx) => {
              const isSelected = idx === safeSlideIndex;
              return (
                <button
                  key={`${slide.index}-${idx}`}
                  type="button"
                  onClick={() => {
                    setActiveSlideIndex(idx);
                    setSelectedElementId(null);
                    setEditingElementId(null);
                  }}
                  className="group flex w-full flex-col gap-1 rounded-lg p-1.5 text-left transition-colors cursor-pointer"
                  style={{
                    backgroundColor: isSelected
                      ? "var(--bg-active)"
                      : "transparent",
                    border: isSelected
                      ? "1.5px solid var(--accent-primary)"
                      : "1.5px solid transparent",
                  }}
                >
                  <div className="flex items-center justify-between gap-1 px-0.5 text-[11px]">
                    <span
                      className="tabular-nums font-semibold"
                      style={{
                        color: isSelected
                          ? "var(--accent-primary)"
                          : "var(--text-muted)",
                      }}
                    >
                      {idx + 1}
                    </span>
                    <span
                      className="truncate text-[10px]"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {slide.title || `Slide ${idx + 1}`}
                    </span>
                  </div>
                  <div
                    className="aspect-video w-full overflow-hidden rounded border"
                    style={{
                      borderColor: "var(--border-strong)",
                      backgroundColor: slide.background_color || "#ffffff",
                    }}
                  >
                    <div className="pointer-events-none">
                      <SlideStage
                        slide={slide}
                        widthPt={widthPt}
                        heightPt={heightPt}
                        scale={thumbScale}
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Center Stage + Collapsible Speaker Notes */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex flex-1 items-center justify-center overflow-auto p-8">
            {activeSlide ? (
              <div
                className="overflow-hidden rounded-sm"
                style={{ boxShadow: "var(--shadow-paper)" }}
              >
                <SlideStage
                  slide={activeSlide}
                  widthPt={widthPt}
                  heightPt={heightPt}
                  scale={stageScale}
                  interactive
                  isReadOnly={isReadOnly}
                  selectedElementId={selectedElementId}
                  editingElementId={editingElementId}
                  draftText={draftText}
                  onBackgroundClick={() => {
                    setSelectedElementId(null);
                    setEditingElementId(null);
                  }}
                  onSelectElement={handleSelectElement}
                  onDraftChange={handleDraftChange}
                  onFinishEdit={() => setEditingElementId(null)}
                  onCancelEdit={handleCancelEdit}
                />
              </div>
            ) : (
              <div className="text-sm" style={{ color: "var(--text-muted)" }}>
                No slides in presentation.
              </div>
            )}
          </div>

          {/* Bottom Collapsible Speaker Notes */}
          <div
            className="border-t"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <button
              type="button"
              onClick={() => setNotesOpen((prev) => !prev)}
              className="flex w-full items-center justify-between px-4 py-1.5 text-xs font-medium cursor-pointer"
              style={{ color: "var(--text-secondary)" }}
            >
              <span className="inline-flex items-center gap-1.5">
                <StickyNote className="h-3.5 w-3.5" />
                <span>Speaker Notes</span>
              </span>
              {notesOpen ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5" />
              )}
            </button>
            {notesOpen && (
              <div className="px-4 pb-3">
                <textarea
                  rows={3}
                  readOnly={isReadOnly}
                  value={activeSlide?.notes ?? ""}
                  onChange={(e) => handleNotesChange(e.target.value)}
                  placeholder="Add speaker notes for this slide..."
                  aria-label="Speaker notes"
                  className="w-full resize-y rounded-md border px-3 py-2 text-xs outline-none"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Fullscreen Presentation Mode */}
      {presentMode && activeSlide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Fullscreen Presentation"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black p-6"
        >
          <div className="flex flex-1 items-center justify-center">
            <div className="overflow-hidden shadow-2xl">
              <SlideStage
                slide={activeSlide}
                widthPt={widthPt}
                heightPt={heightPt}
                scale={presentScale}
              />
            </div>
          </div>

          <div className="mt-4 flex items-center gap-3 rounded-full bg-zinc-900/90 px-4 py-2 text-xs text-white border border-white/15">
            <button
              type="button"
              disabled={safeSlideIndex <= 0}
              onClick={goPrevSlide}
              aria-label="Previous slide"
              className="inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium transition-colors hover:bg-white/10 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Previous</span>
            </button>

            <span className="tabular-nums px-2 text-zinc-300">
              {safeSlideIndex + 1} / {slides.length}
            </span>

            <button
              type="button"
              disabled={safeSlideIndex >= slides.length - 1}
              onClick={goNextSlide}
              aria-label="Next slide"
              className="inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium transition-colors hover:bg-white/10 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <span>Next</span>
              <ChevronRight className="h-4 w-4" />
            </button>

            <div className="h-4 w-px bg-white/20" />

            <button
              type="button"
              onClick={() => setPresentMode(false)}
              aria-label="Exit presentation"
              className="inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium text-zinc-200 transition-colors hover:bg-white/10 cursor-pointer"
            >
              <X className="h-4 w-4" />
              <span>Esc</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default PresentationEditor;
