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
  TableBlock,
  TextAlign,
  TextRunStyle,
} from "../../types/document";
import { useWorkspaceStore } from "../../store/workspace";
import { t } from "../../i18n";
import { SHAPE_CATALOG, ShapeSvg } from "./ShapeSvg";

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

function createBlankSlide(index: number, widthPt: number, heightPt: number, layout = "title_content"): Slide {
  const titleText = `Slide ${index + 1}`;
  const elements: SlideElement[] = [];

  if (layout === "title") {
    elements.push(
      {
        id: makeElementId("title"),
        origin_path: null,
        dirty: true,
        x_pt: Math.round(widthPt * 0.08),
        y_pt: Math.round(heightPt * 0.28),
        w_pt: Math.round(widthPt * 0.84),
        h_pt: Math.round(heightPt * 0.2),
        rotation_deg: 0,
        z_index: 1,
        element: {
          kind: "text_box",
          paragraphs: [{ ...createParagraph(titleText, { bold: true, font_size_pt: 34 }), alignment: "center" }],
        },
      },
      {
        id: makeElementId("sub"),
        origin_path: null,
        dirty: true,
        x_pt: Math.round(widthPt * 0.14),
        y_pt: Math.round(heightPt * 0.52),
        w_pt: Math.round(widthPt * 0.72),
        h_pt: Math.round(heightPt * 0.16),
        rotation_deg: 0,
        z_index: 2,
        element: {
          kind: "text_box",
          paragraphs: [{ ...createParagraph("Subtitle or Author", { font_size_pt: 18 }), alignment: "center" }],
        },
      },
    );
  } else if (layout === "two_col") {
    elements.push(
      {
        id: makeElementId("title"),
        origin_path: null,
        dirty: true,
        x_pt: Math.round(widthPt * 0.06),
        y_pt: Math.round(heightPt * 0.06),
        w_pt: Math.round(widthPt * 0.88),
        h_pt: Math.round(heightPt * 0.16),
        rotation_deg: 0,
        z_index: 1,
        element: {
          kind: "text_box",
          paragraphs: [createParagraph(titleText, { bold: true, font_size_pt: 26 })],
        },
      },
      {
        id: makeElementId("col1"),
        origin_path: null,
        dirty: true,
        x_pt: Math.round(widthPt * 0.06),
        y_pt: Math.round(heightPt * 0.26),
        w_pt: Math.round(widthPt * 0.41),
        h_pt: Math.round(heightPt * 0.62),
        rotation_deg: 0,
        z_index: 2,
        element: { kind: "text_box", paragraphs: [createParagraph("Left Column", { font_size_pt: 16 })] },
      },
      {
        id: makeElementId("col2"),
        origin_path: null,
        dirty: true,
        x_pt: Math.round(widthPt * 0.53),
        y_pt: Math.round(heightPt * 0.26),
        w_pt: Math.round(widthPt * 0.41),
        h_pt: Math.round(heightPt * 0.62),
        rotation_deg: 0,
        z_index: 3,
        element: { kind: "text_box", paragraphs: [createParagraph("Right Column", { font_size_pt: 16 })] },
      },
    );
  } else if (layout === "diagram") {
    elements.push(
      {
        id: makeElementId("node1"),
        origin_path: null,
        dirty: true,
        x_pt: Math.round(widthPt * 0.1),
        y_pt: Math.round(heightPt * 0.35),
        w_pt: 150,
        h_pt: 70,
        rotation_deg: 0,
        z_index: 1,
        element: {
          kind: "shape",
          shape_type: "round_rect",
          fill_color: "#dbeafe",
          stroke_color: "#2563eb",
          stroke_width_pt: 1.5,
          paragraphs: [{ ...createParagraph("Input Step", { font_size_pt: 14, bold: true }), alignment: "center" }],
        },
      },
      {
        id: makeElementId("arr1"),
        origin_path: null,
        dirty: true,
        x_pt: Math.round(widthPt * 0.1) + 160,
        y_pt: Math.round(heightPt * 0.35) + 18,
        w_pt: 80,
        h_pt: 34,
        rotation_deg: 0,
        z_index: 2,
        element: {
          kind: "shape",
          shape_type: "right_arrow",
          fill_color: "#93c5fd",
          stroke_color: "#1d4ed8",
          stroke_width_pt: 1.5,
          paragraphs: [],
        },
      },
      {
        id: makeElementId("node2"),
        origin_path: null,
        dirty: true,
        x_pt: Math.round(widthPt * 0.1) + 250,
        y_pt: Math.round(heightPt * 0.35),
        w_pt: 150,
        h_pt: 70,
        rotation_deg: 0,
        z_index: 3,
        element: {
          kind: "shape",
          shape_type: "round_rect",
          fill_color: "#dcfce7",
          stroke_color: "#059669",
          stroke_width_pt: 1.5,
          paragraphs: [{ ...createParagraph("Outcome", { font_size_pt: 14, bold: true }), alignment: "center" }],
        },
      },
    );
  } else if (layout !== "blank") {
    elements.push(
      {
        id: makeElementId("title"),
        origin_path: null,
        dirty: true,
        x_pt: Math.round(widthPt * 0.07),
        y_pt: Math.round(heightPt * 0.08),
        w_pt: Math.round(widthPt * 0.86),
        h_pt: Math.round(heightPt * 0.18),
        rotation_deg: 0,
        z_index: 1,
        element: {
          kind: "text_box",
          paragraphs: [{ ...createParagraph(titleText, { bold: true, font_size_pt: 28 }), alignment: "left" }],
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
        rotation_deg: 0,
        z_index: 2,
        element: {
          kind: "text_box",
          paragraphs: [createParagraph("Click to edit text", { font_size_pt: 16 })],
        },
      },
    );
  }

  return {
    index,
    origin_path: null,
    dirty: true,
    title: titleText,
    background_color: "#ffffff",
    notes: "",
    transition: "none",
    layout_name: layout,
    elements,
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
                  textDecoration: decorations.length > 0 ? decorations.join(" ") : undefined,
                  fontFamily: run.style.font_family ?? "var(--font-sans)",
                  fontSize: run.style.font_size_pt ? `${run.style.font_size_pt}pt` : "14pt",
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
  showGrid?: boolean;
  selectedElementId?: string | null;
  editingElementId?: string | null;
  draftText?: string;
  onBackgroundClick?: () => void;
  onSelectElement?: (el: SlideElement, startEditing?: boolean) => void;
  onMoveResizeElement?: (id: string, patch: Partial<Pick<SlideElement, "x_pt" | "y_pt" | "w_pt" | "h_pt">>) => void;
  onDraftChange?: (value: string) => void;
  onFinishEdit?: () => void;
  onCancelEdit?: () => void;
  onUpdateTableCell?: (elId: string, rIdx: number, cIdx: number, val: string) => void;
}

const SlideStage: React.FC<SlideStageProps> = ({
  slide,
  widthPt,
  heightPt,
  scale,
  interactive = false,
  isReadOnly = false,
  showGrid = false,
  selectedElementId = null,
  editingElementId = null,
  draftText = "",
  onBackgroundClick,
  onSelectElement,
  onMoveResizeElement,
  onDraftChange,
  onFinishEdit,
  onCancelEdit,
  onUpdateTableCell,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const dragRef = useRef<{
    mode: "move" | "resize";
    elId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  useEffect(() => {
    if (interactive && editingElementId && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [interactive, editingElementId]);

  useEffect(() => {
    if (!interactive) return;
    const onMove = (e: MouseEvent) => {
      const d = dragRef.current;
      if (!d || !onMoveResizeElement) return;
      const dxPt = (e.clientX - d.startX) / (PT_TO_PX * scale);
      const dyPt = (e.clientY - d.startY) / (PT_TO_PX * scale);
      const snap = (v: number) => (showGrid ? Math.round(v / 8) * 8 : Math.round(v));
      if (d.mode === "move") {
        onMoveResizeElement(d.elId, {
          x_pt: snap(Math.max(0, d.origX + dxPt)),
          y_pt: snap(Math.max(0, d.origY + dyPt)),
        });
      } else {
        onMoveResizeElement(d.elId, {
          w_pt: snap(Math.max(24, d.origW + dxPt)),
          h_pt: snap(Math.max(20, d.origH + dyPt)),
        });
      }
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [interactive, scale, showGrid, onMoveResizeElement]);

  const bgColor = slide.background_color || "#ffffff";
  const sortedElements = useMemo(
    () => [...slide.elements].sort((a, b) => (a.z_index ?? 0) - (b.z_index ?? 0)),
    [slide.elements],
  );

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
          backgroundImage:
            interactive && showGrid
              ? "linear-gradient(to right, rgba(148,163,184,0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.18) 1px, transparent 1px)"
              : undefined,
          backgroundSize: interactive && showGrid ? "16pt 16pt" : undefined,
          position: "relative",
          color: "#1d1d1f",
        }}
      >
        {sortedElements.map((el) => {
          const isSelected = interactive && selectedElementId === el.id;
          const isEditing = interactive && !isReadOnly && editingElementId === el.id;
          const kind = el.element.kind;
          const firstPara =
            el.element.kind === "text_box" || el.element.kind === "shape"
              ? el.element.paragraphs[0]
              : undefined;
          const firstRunStyle = firstPara?.runs[0]?.style;

          return (
            <div
              key={el.id}
              onMouseDown={(e) => {
                if (!interactive || isReadOnly || isEditing) return;
                e.stopPropagation();
                onSelectElement?.(el, false);
                dragRef.current = {
                  mode: "move",
                  elId: el.id,
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: el.x_pt,
                  origY: el.y_pt,
                  origW: el.w_pt,
                  origH: el.h_pt,
                };
              }}
              onDoubleClick={(e) => {
                if (!interactive || isReadOnly) return;
                e.stopPropagation();
                onSelectElement?.(el, true);
              }}
              onClick={(e) => {
                if (!interactive) return;
                e.stopPropagation();
                onSelectElement?.(el, false);
              }}
              style={{
                position: "absolute",
                left: `${el.x_pt}pt`,
                top: `${el.y_pt}pt`,
                width: `${el.w_pt}pt`,
                height: `${el.h_pt}pt`,
                transform: el.rotation_deg ? `rotate(${el.rotation_deg}deg)` : undefined,
                opacity: el.opacity ?? 1,
                cursor: interactive && !isReadOnly ? (isEditing ? "text" : "move") : "default",
                outline: isSelected ? "1.5pt solid var(--accent-primary)" : undefined,
                padding: kind === "text_box" ? "6pt 8pt" : undefined,
                overflow: kind === "shape" ? "visible" : "hidden",
              }}
            >
              {kind === "shape" && (
                <div className="pointer-events-none absolute inset-0">
                  <ShapeSvg
                    shapeType={el.element.shape_type}
                    fillColor={el.element.fill_color}
                    strokeColor={el.element.stroke_color}
                    strokeWidthPt={el.element.stroke_width_pt}
                    strokeDash={el.element.stroke_dash}
                  />
                </div>
              )}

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
                    className="relative z-10 h-full w-full resize-none bg-transparent p-1 outline-none"
                    style={{
                      fontFamily: firstRunStyle?.font_family ?? "var(--font-sans)",
                      fontSize: firstRunStyle?.font_size_pt ? `${firstRunStyle.font_size_pt}pt` : "14pt",
                      fontWeight: firstRunStyle?.bold ? 700 : 400,
                      fontStyle: firstRunStyle?.italic ? "italic" : "normal",
                      color: firstRunStyle?.color ?? "#1d1d1f",
                      textAlign: firstPara?.alignment ?? (kind === "shape" ? "center" : "left"),
                      lineHeight: firstPara?.line_spacing.line_multiple ?? 1.25,
                    }}
                  />
                ) : (
                  <div
                    className={`relative z-10 h-full w-full overflow-hidden ${
                      kind === "shape" ? "flex flex-col justify-center px-2" : ""
                    }`}
                  >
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
                <table className="h-full w-full border-collapse table-fixed bg-white/95">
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
                              backgroundColor: cell.background ?? (rIdx === 0 ? "#f1f5f9" : undefined),
                            }}
                          >
                            {interactive && isSelected && !isReadOnly ? (
                              <input
                                type="text"
                                value={cell.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join(" ")}
                                onChange={(e) => onUpdateTableCell?.(el.id, rIdx, cIdx, e.target.value)}
                                onClick={(e) => e.stopPropagation()}
                                className="w-full bg-transparent text-[10pt] outline-none"
                              />
                            ) : (
                              renderParagraphs(cell.paragraphs)
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {isSelected && !isReadOnly && (
                <div
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    dragRef.current = {
                      mode: "resize",
                      elId: el.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: el.x_pt,
                      origY: el.y_pt,
                      origW: el.w_pt,
                      origH: el.h_pt,
                    };
                  }}
                  title="Drag to resize"
                  className="absolute -bottom-1.5 -right-1.5 z-20 h-3.5 w-3.5 cursor-nwse-resize rounded-xs border border-white bg-[var(--accent-primary)] shadow"
                />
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
  const setEditorActions = useWorkspaceStore((s) => s.setEditorActions);
  const setEditorState = useWorkspaceStore((s) => s.setEditorState);
  const addToast = useWorkspaceStore((s) => s.addToast);

  const isDrawFormat = doc.format === "odg" || doc.format === "svg";

  const [activeSlideIndex, setActiveSlideIndex] = useState<number>(0);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [editingElementId, setEditingElementId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState<string>("");
  const [notesOpen, setNotesOpen] = useState<boolean>(!isDrawFormat);
  const [shapesDockOpen, setShapesDockOpen] = useState<boolean>(isDrawFormat);
  const [showGrid, setShowGrid] = useState<boolean>(isDrawFormat);
  const [showRuler, setShowRuler] = useState<boolean>(isDrawFormat);
  const [undoStack, setUndoStack] = useState<PresentationBody[]>([]);
  const [redoStack, setRedoStack] = useState<PresentationBody[]>([]);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({
    w: typeof window !== "undefined" ? window.innerWidth : 1280,
    h: typeof window !== "undefined" ? window.innerHeight : 720,
  });

  const initialTextRef = useRef<string>("");
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const body: PresentationBody | null =
    doc.body.type === "presentation" ? doc.body : null;

  const widthPt = body && body.width_pt > 0 ? body.width_pt : 720;
  const heightPt = body && body.height_pt > 0 ? body.height_pt : 405;
  const slides = body?.slides ?? [];
  const safeSlideIndex = Math.min(Math.max(0, activeSlideIndex), Math.max(0, slides.length - 1));
  const activeSlide: Slide | undefined = slides[safeSlideIndex];
  const isReadOnly = doc.protection.is_read_only;

  const selectedElement = useMemo(
    () => activeSlide?.elements.find((e) => e.id === selectedElementId) ?? null,
    [activeSlide, selectedElementId],
  );

  useEffect(() => {
    setActiveSlideIndex(0);
    setSelectedElementId(null);
    setEditingElementId(null);
    setShapesDockOpen(doc.format === "odg" || doc.format === "svg");
    setShowGrid(doc.format === "odg" || doc.format === "svg");
    setShowRuler(doc.format === "odg" || doc.format === "svg");
    setNotesOpen(doc.format !== "odg" && doc.format !== "svg");
  }, [doc.id, doc.format]);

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

  const commitBody = useCallback(
    (nextBody: PresentationBody) => {
      if (body) {
        setUndoStack((prev) => [...prev.slice(-20), body]);
        setRedoStack([]);
      }
      updateActiveBody(nextBody, true);
    },
    [body, updateActiveBody],
  );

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
        } else if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "PageDown" || e.key === " ") {
          e.preventDefault();
          goNextSlide();
        } else if (e.key === "ArrowLeft" || e.key === "ArrowUp" || e.key === "PageUp") {
          e.preventDefault();
          goPrevSlide();
        }
        return;
      }

      if (e.key === "F5") {
        e.preventDefault();
        setEditingElementId(null);
        if (!e.shiftKey) setActiveSlideIndex(0);
        setPresentMode(true);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [presentMode, setPresentMode, goNextSlide, goPrevSlide]);

  const updateSlideAt = useCallback(
    (index: number, updater: (slide: Slide) => Slide) => {
      if (!body) return;
      const nextSlides = body.slides.map((s, i) => (i === index ? updater(s) : s));
      commitBody({ ...body, slides: nextSlides });
    },
    [body, commitBody],
  );

  const applyElementText = useCallback(
    (elementId: string, nextText: string) => {
      if (!activeSlide || isReadOnly) return;
      const firstTextBoxId = activeSlide.elements.find((el) => el.element.kind === "text_box")?.id;

      updateSlideAt(safeSlideIndex, (slide) => {
        const nextElements = slide.elements.map((el) => {
          if (el.id !== elementId) return el;
          if (el.element.kind === "text_box" || el.element.kind === "shape") {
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
          elementId === firstTextBoxId ? (nextText.split("\n")[0]?.trim() ?? "") : slide.title;

        return { ...slide, dirty: true, title: nextTitle, elements: nextElements };
      });
    },
    [activeSlide, isReadOnly, safeSlideIndex, updateSlideAt],
  );

  const handleSelectElement = useCallback(
    (el: SlideElement, startEditing = false) => {
      setSelectedElementId(el.id);
      if (isReadOnly) return;
      if (startEditing && (el.element.kind === "text_box" || el.element.kind === "shape")) {
        const text = paragraphsToText(el.element.paragraphs);
        initialTextRef.current = text;
        setDraftText(text);
        setEditingElementId(el.id);
      } else if (!startEditing && editingElementId !== el.id) {
        setEditingElementId(null);
      }
    },
    [isReadOnly, editingElementId],
  );

  const handleDraftChange = useCallback(
    (nextText: string) => {
      setDraftText(nextText);
      if (editingElementId) applyElementText(editingElementId, nextText);
    },
    [editingElementId, applyElementText],
  );

  const handleCancelEdit = useCallback(() => {
    if (editingElementId) applyElementText(editingElementId, initialTextRef.current);
    setEditingElementId(null);
  }, [editingElementId, applyElementText]);

  const handleNewSlide = useCallback(
    (layout = "title_content") => {
      if (!body || isReadOnly) return;
      const insertAt = slides.length > 0 ? safeSlideIndex + 1 : 0;
      const blank = createBlankSlide(insertAt, widthPt, heightPt, layout);
      const nextSlides = [
        ...body.slides.slice(0, insertAt),
        blank,
        ...body.slides.slice(insertAt),
      ].map((s, idx) => ({ ...s, index: idx }));
      commitBody({ ...body, slides: nextSlides });
      setActiveSlideIndex(insertAt);
      setSelectedElementId(null);
      setEditingElementId(null);
    },
    [body, isReadOnly, slides.length, safeSlideIndex, widthPt, heightPt, commitBody],
  );

  const handleDuplicateSlide = useCallback(() => {
    if (!body || !activeSlide || isReadOnly) return;
    const insertAt = safeSlideIndex + 1;
    const dup = cloneSlide(activeSlide, insertAt);
    const nextSlides = [
      ...body.slides.slice(0, insertAt),
      dup,
      ...body.slides.slice(insertAt),
    ].map((s, idx) => ({ ...s, index: idx }));
    commitBody({ ...body, slides: nextSlides });
    setActiveSlideIndex(insertAt);
    setSelectedElementId(null);
    setEditingElementId(null);
  }, [body, activeSlide, isReadOnly, safeSlideIndex, commitBody]);

  const handleDeleteSlide = useCallback(() => {
    if (!body || isReadOnly || body.slides.length <= 1) return;
    const nextSlides = body.slides
      .filter((_, idx) => idx !== safeSlideIndex)
      .map((s, idx) => ({ ...s, index: idx }));
    const nextIdx = Math.min(safeSlideIndex, nextSlides.length - 1);
    commitBody({ ...body, slides: nextSlides });
    setActiveSlideIndex(nextIdx);
    setSelectedElementId(null);
    setEditingElementId(null);
  }, [body, isReadOnly, safeSlideIndex, commitBody]);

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
      rotation_deg: 0,
      z_index: activeSlide.elements.length + 1,
      element: {
        kind: "text_box",
        paragraphs: [createParagraph(initialText, { font_size_pt: 18 })],
      },
    };
    updateSlideAt(safeSlideIndex, (slide) => ({
      ...slide,
      dirty: true,
      title: slide.elements.some((e) => e.element.kind === "text_box") ? slide.title : initialText,
      elements: [...slide.elements, newEl],
    }));
    initialTextRef.current = initialText;
    setSelectedElementId(newEl.id);
    setEditingElementId(newEl.id);
    setDraftText(initialText);
  }, [activeSlide, isReadOnly, widthPt, heightPt, safeSlideIndex, updateSlideAt]);

  const handleAddShape = useCallback(
    (shapeType: string) => {
      if (!activeSlide || isReadOnly) return;
      const offset = (activeSlide.elements.length % 6) * 16;
      const isLine = shapeType === "line" || shapeType === "arrow" || shapeType === "double_arrow";
      const newEl: SlideElement = {
        id: makeElementId("shape"),
        origin_path: null,
        dirty: true,
        x_pt: Math.round(widthPt * 0.25) + offset,
        y_pt: Math.round(heightPt * 0.25) + offset,
        w_pt: isLine ? 180 : 140,
        h_pt: isLine ? 36 : 90,
        rotation_deg: 0,
        z_index: activeSlide.elements.length + 1,
        element: {
          kind: "shape",
          shape_type: shapeType,
          fill_color: "#dbeafe",
          stroke_color: "#0071e3",
          stroke_width_pt: 1.75,
          stroke_dash: "solid",
          paragraphs: isLine ? [] : [{ ...createParagraph("", { font_size_pt: 14 }), alignment: "center" }],
        },
      };
      updateSlideAt(safeSlideIndex, (slide) => ({
        ...slide,
        dirty: true,
        elements: [...slide.elements, newEl],
      }));
      setSelectedElementId(newEl.id);
      setEditingElementId(null);
    },
    [activeSlide, isReadOnly, widthPt, heightPt, safeSlideIndex, updateSlideAt],
  );

  const handleBackgroundColorChange = useCallback(
    (hex: string) => {
      if (!activeSlide || isReadOnly) return;
      updateSlideAt(safeSlideIndex, (slide) => ({ ...slide, dirty: true, background_color: hex }));
    },
    [activeSlide, isReadOnly, safeSlideIndex, updateSlideAt],
  );

  const handleNotesChange = useCallback(
    (notes: string) => {
      if (!activeSlide || isReadOnly) return;
      updateSlideAt(safeSlideIndex, (slide) => ({ ...slide, dirty: true, notes }));
    },
    [activeSlide, isReadOnly, safeSlideIndex, updateSlideAt],
  );

  const updateSelectedElementRunStyle = useCallback(
    (patch: Partial<TextRunStyle> | ((cur: TextRunStyle) => Partial<TextRunStyle>)) => {
      if (!selectedElement || isReadOnly) return;
      updateSlideAt(safeSlideIndex, (slide) => ({
        ...slide,
        dirty: true,
        elements: slide.elements.map((el) => {
          if (el.id !== selectedElement.id) return el;
          if (el.element.kind !== "text_box" && el.element.kind !== "shape") return el;
          return {
            ...el,
            dirty: true,
            element: {
              ...el.element,
              paragraphs: el.element.paragraphs.map((p) => ({
                ...p,
                dirty: true,
                runs: p.runs.map((r) => ({
                  ...r,
                  style: { ...r.style, ...(typeof patch === "function" ? patch(r.style) : patch) },
                })),
              })),
            },
          };
        }),
      }));
    },
    [selectedElement, isReadOnly, safeSlideIndex, updateSlideAt],
  );

  // Publish ribbon state
  useEffect(() => {
    const firstStyle =
      selectedElement && (selectedElement.element.kind === "text_box" || selectedElement.element.kind === "shape")
        ? selectedElement.element.paragraphs[0]?.runs[0]?.style
        : undefined;
    const shEl = selectedElement?.element.kind === "shape" ? selectedElement.element : undefined;

    setEditorState({
      "pres.hasSelection": selectedElement !== null,
      "pres.bold": Boolean(firstStyle?.bold),
      "pres.italic": Boolean(firstStyle?.italic),
      "pres.underline": Boolean(firstStyle?.underline),
      "pres.strike": Boolean(firstStyle?.strike),
      "pres.fontFamily": firstStyle?.font_family ?? "Segoe UI",
      "pres.fontSize": String(firstStyle?.font_size_pt ?? 18),
      "pres.textColor": firstStyle?.color ?? "#1d1d1f",
      "pres.fillColor": shEl?.fill_color ?? "#dbeafe",
      "pres.strokeColor": shEl?.stroke_color ?? "#0071e3",
      "pres.strokeWidth": String(shEl?.stroke_width_pt ?? 1.5),
      "pres.strokeDash": shEl?.stroke_dash ?? "solid",
      "pres.shapesOpen": shapesDockOpen,
      "pres.gridSnap": showGrid,
      "pres.showRuler": showRuler,
      "pres.slideBg": activeSlide?.background_color ?? "#ffffff",
      "pres.transition": activeSlide?.transition ?? "none",
      "pres.animation": selectedElement?.animation ?? "none",
      "pres.sizePreset":
        Math.abs(widthPt - 842) < 5
          ? "a4_land"
          : Math.abs(widthPt - 595) < 5
            ? "a4_port"
            : Math.abs(widthPt / heightPt - 4 / 3) < 0.08
              ? "4:3"
              : "16:9",
    });
  }, [selectedElement, shapesDockOpen, showGrid, showRuler, activeSlide, widthPt, heightPt, setEditorState]);

  // Register ribbon actions
  useEffect(() => {
    if (!body) return;
    setEditorActions({
      findReplace: (q: unknown, rep?: unknown, replaceAll?: unknown) => {
        const needle = String(q ?? "").trim().toLowerCase();
        if (!needle) return;
        for (let sIdx = 0; sIdx < body.slides.length; sIdx++) {
          const sl = body.slides[sIdx];
          for (const el of sl.elements) {
            if (el.element.kind !== "text_box" && el.element.kind !== "shape") continue;
            const txt = paragraphsToText(el.element.paragraphs);
            if (txt.toLowerCase().includes(needle)) {
              if (rep !== undefined && !isReadOnly) {
                const re = new RegExp(String(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), replaceAll ? "gi" : "i");
                const nextTxt = txt.replace(re, String(rep));
                updateSlideAt(sIdx, (slide) => ({
                  ...slide,
                  dirty: true,
                  elements: slide.elements.map((x) =>
                    x.id === el.id && (x.element.kind === "text_box" || x.element.kind === "shape")
                      ? { ...x, dirty: true, element: { ...x.element, paragraphs: textToParagraphs(nextTxt, x.element.paragraphs) } }
                      : x,
                  ),
                }));
                if (!replaceAll) return;
              } else {
                setActiveSlideIndex(sIdx);
                setSelectedElementId(el.id);
                return;
              }
            }
          }
        }
      },
      "pres.undo": () => {
        if (undoStack.length === 0) return;
        const prev = undoStack[undoStack.length - 1];
        setUndoStack((s) => s.slice(0, -1));
        setRedoStack((s) => [...s, body]);
        updateActiveBody(prev, true);
      },
      "pres.redo": () => {
        if (redoStack.length === 0) return;
        const next = redoStack[redoStack.length - 1];
        setRedoStack((s) => s.slice(0, -1));
        setUndoStack((s) => [...s, body]);
        updateActiveBody(next, true);
      },
      "pres.newSlide": () => handleNewSlide("title_content"),
      "pres.applyLayout": (layout: unknown) => handleNewSlide(String(layout ?? "title_content")),
      "pres.dupSlide": handleDuplicateSlide,
      "pres.delSlide": handleDeleteSlide,
      "pres.fontFamily": (v: unknown) => updateSelectedElementRunStyle({ font_family: String(v) }),
      "pres.fontSize": (v: unknown) => updateSelectedElementRunStyle({ font_size_pt: Number(v) || 18 }),
      "pres.bold": () => updateSelectedElementRunStyle((cur) => ({ bold: !cur.bold })),
      "pres.italic": () => updateSelectedElementRunStyle((cur) => ({ italic: !cur.italic })),
      "pres.underline": () => updateSelectedElementRunStyle((cur) => ({ underline: !cur.underline })),
      "pres.strike": () => updateSelectedElementRunStyle((cur) => ({ strike: !cur.strike })),
      "pres.textColor": (c: unknown) => updateSelectedElementRunStyle({ color: String(c) }),
      "pres.align": (a: unknown) => {
        if (!selectedElement || isReadOnly) return;
        updateSlideAt(safeSlideIndex, (slide) => ({
          ...slide,
          dirty: true,
          elements: slide.elements.map((el) =>
            el.id === selectedElement.id && (el.element.kind === "text_box" || el.element.kind === "shape")
              ? {
                  ...el,
                  dirty: true,
                  element: {
                    ...el.element,
                    paragraphs: el.element.paragraphs.map((p) => ({ ...p, alignment: a as TextAlign })),
                  },
                }
              : el,
          ),
        }));
      },
      "pres.toggleBullet": () => {
        if (!selectedElement || isReadOnly) return;
        updateSlideAt(safeSlideIndex, (slide) => ({
          ...slide,
          dirty: true,
          elements: slide.elements.map((el) => {
            if (el.id !== selectedElement.id) return el;
            if (el.element.kind !== "text_box" && el.element.kind !== "shape") return el;
            const cur = paragraphsToText(el.element.paragraphs);
            const toggled = cur
              .split("\n")
              .map((l) => (l.startsWith("• ") ? l.slice(2) : `• ${l}`))
              .join("\n");
            return { ...el, dirty: true, element: { ...el.element, paragraphs: textToParagraphs(toggled, el.element.paragraphs) } };
          }),
        }));
      },
      "pres.addTextBox": handleAddTextBox,
      "pres.addShape": (st: unknown) => handleAddShape(String(st ?? "rect")),
      "pres.pickImage": () => imageInputRef.current?.click(),
      "pres.addTable": () => {
        if (!activeSlide || isReadOnly) return;
        const tbl: TableBlock = {
          origin_path: null,
          dirty: true,
          rows: [0, 1, 2].map((r) => ({
            cells: [0, 1, 2].map((c) => ({
              origin_path: null,
              col_span: 1,
              row_span: 1,
              width_pt: null,
              background: null,
              paragraphs: [createParagraph(r === 0 ? `Header ${c + 1}` : `Cell ${r},${c + 1}`, { font_size_pt: 11, bold: r === 0 })],
            })),
          })),
        };
        const newEl: SlideElement = {
          id: makeElementId("tbl"),
          origin_path: null,
          dirty: true,
          x_pt: Math.round(widthPt * 0.15),
          y_pt: Math.round(heightPt * 0.25),
          w_pt: Math.round(widthPt * 0.7),
          h_pt: Math.round(heightPt * 0.35),
          rotation_deg: 0,
          z_index: activeSlide.elements.length + 1,
          element: { kind: "table", table: tbl },
        };
        updateSlideAt(safeSlideIndex, (slide) => ({ ...slide, dirty: true, elements: [...slide.elements, newEl] }));
        setSelectedElementId(newEl.id);
      },
      "pres.setLink": (url: unknown) => {
        if (!selectedElement || isReadOnly) return;
        const clean = String(url ?? "").trim();
        if (!/^https?:\/\/|^mailto:/i.test(clean)) {
          addToast("error", "Use https://, http://, or mailto:.");
          return;
        }
        updateSlideAt(safeSlideIndex, (slide) => ({
          ...slide,
          dirty: true,
          elements: slide.elements.map((el) => (el.id === selectedElement.id ? { ...el, link_url: clean } : el)),
        }));
        addToast("success", "Attached hyperlink to slide object.");
      },
      "pres.fillColor": (c: unknown) => {
        if (!selectedElement || isReadOnly) return;
        updateSlideAt(safeSlideIndex, (slide) => ({
          ...slide,
          dirty: true,
          elements: slide.elements.map((el) =>
            el.id === selectedElement.id && el.element.kind === "shape"
              ? { ...el, dirty: true, element: { ...el.element, fill_color: String(c) } }
              : el,
          ),
        }));
      },
      "pres.strokeColor": (c: unknown) => {
        if (!selectedElement || isReadOnly) return;
        updateSlideAt(safeSlideIndex, (slide) => ({
          ...slide,
          dirty: true,
          elements: slide.elements.map((el) =>
            el.id === selectedElement.id && el.element.kind === "shape"
              ? { ...el, dirty: true, element: { ...el.element, stroke_color: String(c) } }
              : el,
          ),
        }));
      },
      "pres.strokeWidth": (w: unknown) => {
        if (!selectedElement || isReadOnly) return;
        updateSlideAt(safeSlideIndex, (slide) => ({
          ...slide,
          dirty: true,
          elements: slide.elements.map((el) =>
            el.id === selectedElement.id && el.element.kind === "shape"
              ? { ...el, dirty: true, element: { ...el.element, stroke_width_pt: Number(w) || 1.5 } }
              : el,
          ),
        }));
      },
      "pres.strokeDash": (d: unknown) => {
        if (!selectedElement || isReadOnly) return;
        updateSlideAt(safeSlideIndex, (slide) => ({
          ...slide,
          dirty: true,
          elements: slide.elements.map((el) =>
            el.id === selectedElement.id && el.element.kind === "shape"
              ? { ...el, dirty: true, element: { ...el.element, stroke_dash: String(d) } }
              : el,
          ),
        }));
      },
      "pres.zOrder": (dir: unknown) => {
        if (!selectedElement || !activeSlide || isReadOnly) return;
        const maxZ = Math.max(0, ...activeSlide.elements.map((e) => e.z_index ?? 0));
        const minZ = Math.min(0, ...activeSlide.elements.map((e) => e.z_index ?? 0));
        updateSlideAt(safeSlideIndex, (slide) => ({
          ...slide,
          dirty: true,
          elements: slide.elements.map((el) =>
            el.id === selectedElement.id ? { ...el, z_index: dir === "front" ? maxZ + 1 : minZ - 1 } : el,
          ),
        }));
      },
      "pres.rotate": (deg: unknown) => {
        if (!selectedElement || isReadOnly) return;
        updateSlideAt(safeSlideIndex, (slide) => ({
          ...slide,
          dirty: true,
          elements: slide.elements.map((el) =>
            el.id === selectedElement.id ? { ...el, rotation_deg: ((el.rotation_deg ?? 0) + Number(deg)) % 360 } : el,
          ),
        }));
      },
      "pres.alignStage": (axis: unknown) => {
        if (!selectedElement || isReadOnly) return;
        updateSlideAt(safeSlideIndex, (slide) => ({
          ...slide,
          dirty: true,
          elements: slide.elements.map((el) =>
            el.id === selectedElement.id
              ? {
                  ...el,
                  x_pt: axis === "centerX" ? Math.round((widthPt - el.w_pt) / 2) : el.x_pt,
                  y_pt: axis === "centerY" ? Math.round((heightPt - el.h_pt) / 2) : el.y_pt,
                }
              : el,
          ),
        }));
      },
      "pres.deleteEl": () => {
        if (!selectedElement || isReadOnly) return;
        updateSlideAt(safeSlideIndex, (slide) => ({
          ...slide,
          dirty: true,
          elements: slide.elements.filter((el) => el.id !== selectedElement.id),
        }));
        setSelectedElementId(null);
      },
      "pres.applyTheme": (themeArg: unknown) => {
        const th = themeArg as { bg: string; fg: string; accent: string };
        if (!th || isReadOnly) return;
        updateSlideAt(safeSlideIndex, (slide) => ({
          ...slide,
          dirty: true,
          background_color: th.bg,
          elements: slide.elements.map((el) => {
            if (el.element.kind === "text_box") {
              return {
                ...el,
                dirty: true,
                element: {
                  ...el.element,
                  paragraphs: el.element.paragraphs.map((p) => ({
                    ...p,
                    runs: p.runs.map((r) => ({ ...r, style: { ...r.style, color: th.fg } })),
                  })),
                },
              };
            }
            if (el.element.kind === "shape") {
              return {
                ...el,
                dirty: true,
                element: {
                  ...el.element,
                  stroke_color: th.accent,
                  paragraphs: el.element.paragraphs.map((p) => ({
                    ...p,
                    runs: p.runs.map((r) => ({ ...r, style: { ...r.style, color: th.fg } })),
                  })),
                },
              };
            }
            return el;
          }),
        }));
      },
      "pres.setCanvasSize": (preset: unknown) => {
        if (isReadOnly) return;
        const dims =
          preset === "4:3"
            ? { w: 720, h: 540 }
            : preset === "a4_land"
              ? { w: 842, h: 595 }
              : preset === "a4_port"
                ? { w: 595, h: 842 }
                : { w: 960, h: 540 };
        commitBody({ ...body, width_pt: dims.w, height_pt: dims.h });
      },
      "pres.slideBg": (c: unknown) => handleBackgroundColorChange(String(c)),
      "pres.transition": (tr: unknown) => {
        if (isReadOnly) return;
        updateSlideAt(safeSlideIndex, (slide) => ({ ...slide, dirty: true, transition: String(tr) }));
      },
      "pres.transitionAll": () => {
        if (isReadOnly || !activeSlide) return;
        const tr = activeSlide.transition ?? "none";
        commitBody({
          ...body,
          slides: body.slides.map((s) => ({ ...s, dirty: true, transition: tr })),
        });
        addToast("info", `Applied "${tr}" transition to all slides.`);
      },
      "pres.animation": (anim: unknown) => {
        if (!selectedElement || isReadOnly) return;
        updateSlideAt(safeSlideIndex, (slide) => ({
          ...slide,
          dirty: true,
          elements: slide.elements.map((el) =>
            el.id === selectedElement.id ? { ...el, animation: String(anim) } : el,
          ),
        }));
      },
      "pres.presentFromStart": () => {
        setEditingElementId(null);
        setActiveSlideIndex(0);
        setPresentMode(true);
      },
      "pres.presentFromCurrent": () => {
        setEditingElementId(null);
        setPresentMode(true);
      },
      "pres.toggleShapesDock": () => setShapesDockOpen((v) => !v),
      "pres.toggleGridSnap": () => setShowGrid((v) => !v),
      "pres.toggleRuler": () => setShowRuler((v) => !v),
    });

    return () => {
      setEditorActions({});
      setEditorState({});
    };
  }, [
    body,
    activeSlide,
    safeSlideIndex,
    selectedElement,
    widthPt,
    heightPt,
    isReadOnly,
    undoStack,
    redoStack,
    commitBody,
    updateActiveBody,
    updateSlideAt,
    updateSelectedElementRunStyle,
    handleNewSlide,
    handleDuplicateSlide,
    handleDeleteSlide,
    handleAddTextBox,
    handleAddShape,
    handleBackgroundColorChange,
    setPresentMode,
    setEditorActions,
    setEditorState,
    addToast,
  ]);

  const handleImagePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !activeSlide) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUri = typeof reader.result === "string" ? reader.result : null;
      if (!dataUri || !dataUri.startsWith("data:image/")) return;
      const newEl: SlideElement = {
        id: makeElementId("img"),
        origin_path: null,
        dirty: true,
        x_pt: Math.round(widthPt * 0.25),
        y_pt: Math.round(heightPt * 0.2),
        w_pt: 260,
        h_pt: 180,
        rotation_deg: 0,
        z_index: activeSlide.elements.length + 1,
        element: { kind: "image", data_uri: dataUri, alt: file.name },
      };
      updateSlideAt(safeSlideIndex, (slide) => ({ ...slide, dirty: true, elements: [...slide.elements, newEl] }));
      setSelectedElementId(newEl.id);
    };
    reader.readAsDataURL(file);
  };

  const stageScale = zoom / 100;
  const thumbScale = useMemo(() => THUMB_WIDTH_PX / (widthPt * PT_TO_PX), [widthPt]);
  const presentScale = useMemo(() => {
    const availW = Math.max(320, viewportSize.w - 48);
    const availH = Math.max(240, viewportSize.h - 104);
    return Math.min(availW / (widthPt * PT_TO_PX), availH / (heightPt * PT_TO_PX));
  }, [viewportSize, widthPt, heightPt]);

  if (!body) return null;

  return (
    <div
      className="flex h-full w-full flex-col overflow-hidden"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-primary)" }}
    >
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        onChange={handleImagePicked}
        className="hidden"
      />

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
            onClick={() => void unlockActive()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold cursor-pointer"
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

      {/* Presentation & Draw Quick Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={isReadOnly}
            onClick={handleAddTextBox}
            className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer disabled:opacity-40"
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
              className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
            />
          </label>

          {selectedElement && (
            <span className="tabular-nums rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] text-[var(--text-secondary)]">
              X:{Math.round(selectedElement.x_pt)} Y:{Math.round(selectedElement.y_pt)} | W:{Math.round(selectedElement.w_pt)} H:{Math.round(selectedElement.h_pt)} pt
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="tabular-nums text-xs" style={{ color: "var(--text-muted)" }}>
            Slide {slides.length > 0 ? safeSlideIndex + 1 : 0} / {slides.length}
          </span>
          <button
            type="button"
            disabled={slides.length === 0}
            onClick={() => {
              setEditingElementId(null);
              setPresentMode(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold cursor-pointer disabled:opacity-40"
            style={{ backgroundColor: "var(--accent-primary)", color: "var(--text-on-accent)" }}
          >
            <Play className="h-3.5 w-3.5" />
            <span>Present (F5)</span>
          </button>
        </div>
      </div>

      {/* Main Split: Filmstrip Sidebar + Canvas Stage + Optional Shapes Dock */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside
          className="flex w-52 shrink-0 flex-col border-r"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <div className="flex flex-wrap items-center gap-1 border-b p-2" style={{ borderColor: "var(--border-subtle)" }}>
            <button
              type="button"
              disabled={isReadOnly}
              onClick={() => handleNewSlide("title_content")}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer disabled:opacity-40"
              style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
            >
              <Plus className="h-3 w-3" />
              <span>New Slide</span>
            </button>
            <button
              type="button"
              disabled={isReadOnly || !activeSlide}
              onClick={handleDuplicateSlide}
              className="inline-flex items-center justify-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer disabled:opacity-40"
              style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
            >
              <Copy className="h-3 w-3" />
              <span>Duplicate</span>
            </button>
            <button
              type="button"
              disabled={isReadOnly || slides.length <= 1}
              onClick={handleDeleteSlide}
              className="inline-flex w-full items-center justify-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer disabled:opacity-40"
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
                    backgroundColor: isSelected ? "var(--bg-active)" : "transparent",
                    border: isSelected ? "1.5px solid var(--accent-primary)" : "1.5px solid transparent",
                  }}
                >
                  <div className="flex items-center justify-between gap-1 px-0.5 text-[11px]">
                    <span className="tabular-nums font-semibold" style={{ color: isSelected ? "var(--accent-primary)" : "var(--text-muted)" }}>
                      {idx + 1}
                    </span>
                    <span className="truncate text-[10px]" style={{ color: "var(--text-secondary)" }}>
                      {slide.title || `Slide ${idx + 1}`}
                    </span>
                  </div>
                  <div
                    className="aspect-video w-full overflow-hidden rounded border"
                    style={{ borderColor: "var(--border-strong)", backgroundColor: slide.background_color || "#ffffff" }}
                  >
                    <div className="pointer-events-none">
                      <SlideStage slide={slide} widthPt={widthPt} heightPt={heightPt} scale={thumbScale} />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Center Stage + Speaker Notes */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex flex-1 flex-col items-center justify-center overflow-auto p-6">
            {showRuler && activeSlide && (
              <div
                className="mb-2 flex h-4 items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-[9px] tabular-nums text-[var(--text-muted)]"
                style={{ width: `${widthPt * stageScale}pt` }}
              >
                <span>0</span>
                <span>{Math.round(widthPt * 0.25)}pt</span>
                <span>{Math.round(widthPt * 0.5)}pt</span>
                <span>{Math.round(widthPt * 0.75)}pt</span>
                <span>{Math.round(widthPt)}pt</span>
              </div>
            )}
            {activeSlide ? (
              <div className="overflow-hidden rounded-sm" style={{ boxShadow: "var(--shadow-paper)" }}>
                <SlideStage
                  slide={activeSlide}
                  widthPt={widthPt}
                  heightPt={heightPt}
                  scale={stageScale}
                  interactive
                  isReadOnly={isReadOnly}
                  showGrid={showGrid}
                  selectedElementId={selectedElementId}
                  editingElementId={editingElementId}
                  draftText={draftText}
                  onBackgroundClick={() => {
                    setSelectedElementId(null);
                    setEditingElementId(null);
                  }}
                  onSelectElement={handleSelectElement}
                  onMoveResizeElement={(id, patch) => {
                    updateSlideAt(safeSlideIndex, (slide) => ({
                      ...slide,
                      dirty: true,
                      elements: slide.elements.map((el) => (el.id === id ? { ...el, dirty: true, ...patch } : el)),
                    }));
                  }}
                  onDraftChange={handleDraftChange}
                  onFinishEdit={() => setEditingElementId(null)}
                  onCancelEdit={handleCancelEdit}
                  onUpdateTableCell={(elId, rIdx, cIdx, val) => {
                    updateSlideAt(safeSlideIndex, (slide) => ({
                      ...slide,
                      dirty: true,
                      elements: slide.elements.map((el) => {
                        if (el.id !== elId || el.element.kind !== "table") return el;
                        const nextRows = el.element.table.rows.map((row, ri) =>
                          ri !== rIdx
                            ? row
                            : {
                                cells: row.cells.map((cell, ci) =>
                                  ci !== cIdx
                                    ? cell
                                    : { ...cell, paragraphs: [createParagraph(val, { font_size_pt: 11, bold: ri === 0 })] },
                                ),
                              },
                        );
                        return { ...el, dirty: true, element: { kind: "table", table: { ...el.element.table, rows: nextRows } } };
                      }),
                    }));
                  }}
                />
              </div>
            ) : (
              <div className="text-sm" style={{ color: "var(--text-muted)" }}>
                No slides in presentation.
              </div>
            )}
          </div>

          <div className="border-t" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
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
              {notesOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
            </button>
            {notesOpen && (
              <div className="px-4 pb-3">
                <textarea
                  rows={2}
                  readOnly={isReadOnly}
                  value={activeSlide?.notes ?? ""}
                  onChange={(e) => handleNotesChange(e.target.value)}
                  placeholder="Add speaker notes for this slide..."
                  aria-label="Speaker notes"
                  className="w-full resize-y rounded-md border px-3 py-1.5 text-xs outline-none"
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

        {/* Right Shapes & Connectors Dock (LibreOffice Draw Style) */}
        {shapesDockOpen && (
          <aside
            aria-label="Shapes Dock"
            className="w-56 shrink-0 overflow-y-auto border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
          >
            <div className="mb-2 flex items-center justify-between text-xs font-semibold">
              <span>Shapes & Connectors</span>
              <button type="button" onClick={() => setShapesDockOpen(false)}>
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {(["Lines & Arrows", "Connectors", "Basic Shapes", "Block Arrows", "Symbols & Callouts"] as const).map(
              (cat) => (
                <div key={cat} className="mb-3">
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {cat}
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {SHAPE_CATALOG.filter((s) => s.category === cat).map((sh) => (
                      <button
                        key={sh.type}
                        type="button"
                        disabled={isReadOnly}
                        title={sh.label}
                        onClick={() => handleAddShape(sh.type)}
                        className="flex h-10 items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1.5 hover:border-[var(--accent-primary)] hover:bg-[var(--bg-active)] disabled:opacity-40"
                      >
                        <ShapeSvg shapeType={sh.type} />
                      </button>
                    ))}
                  </div>
                </div>
              ),
            )}
          </aside>
        )}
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
            <div className="overflow-hidden shadow-2xl transition-all duration-300">
              <SlideStage slide={activeSlide} widthPt={widthPt} heightPt={heightPt} scale={presentScale} />
            </div>
          </div>

          <div className="mt-4 flex items-center gap-3 rounded-full bg-zinc-900/90 px-4 py-2 text-xs text-white border border-white/15">
            <button
              type="button"
              disabled={safeSlideIndex <= 0}
              onClick={goPrevSlide}
              aria-label="Previous slide"
              className="inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium hover:bg-white/10 disabled:opacity-35"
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
              className="inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium hover:bg-white/10 disabled:opacity-35"
            >
              <span>Next</span>
              <ChevronRight className="h-4 w-4" />
            </button>
            <div className="h-4 w-px bg-white/20" />
            <button
              type="button"
              onClick={() => setPresentMode(false)}
              aria-label="Exit presentation"
              className="inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium text-zinc-200 hover:bg-white/10"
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
