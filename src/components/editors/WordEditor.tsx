import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor, type JSONContent } from "@tiptap/react";
import { Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Paragraph from "@tiptap/extension-paragraph";
import Heading from "@tiptap/extension-heading";
import Underline from "@tiptap/extension-underline";
import TextStyle from "@tiptap/extension-text-style";
import Color from "@tiptap/extension-color";
import Highlight from "@tiptap/extension-highlight";
import FontFamily from "@tiptap/extension-font-family";
import TextAlign from "@tiptap/extension-text-align";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import Image from "@tiptap/extension-image";
import Link from "@tiptap/extension-link";
import {
  FileText,
  Lock,
  ShieldCheck,
  Unlock,
  AlignLeft,
  AlignRight,
  Languages,
} from "lucide-react";
import type {
  CanonicalDocument,
  ParagraphBlock,
  TableBlock,
  TableCellBlock,
  TableRowBlock,
  TextAlign as CanonicalTextAlign,
  TextDirection,
  TextRun,
  TextRunStyle,
  WordBlock,
  WordBody,
} from "../../types/document";
import { useWorkspaceStore } from "../../store/workspace";
import { t } from "../../i18n";

const MM_TO_PX = 96 / 25.4;

const OriginParagraph = Paragraph.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      originPath: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-origin-path"),
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.originPath ? { "data-origin-path": String(attributes.originPath) } : {},
      },
      dir: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute("dir"),
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.dir ? { dir: String(attributes.dir) } : {},
      },
    };
  },
});

const OriginHeading = Heading.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      originPath: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-origin-path"),
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.originPath ? { "data-origin-path": String(attributes.originPath) } : {},
      },
      dir: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute("dir"),
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.dir ? { dir: String(attributes.dir) } : {},
      },
    };
  },
});

const OriginTable = Table.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      originPath: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-origin-path"),
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.originPath ? { "data-origin-path": String(attributes.originPath) } : {},
      },
    };
  },
});

const OriginTableCell = TableCell.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      originPath: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-origin-path"),
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.originPath ? { "data-origin-path": String(attributes.originPath) } : {},
      },
      background: {
        default: null,
        parseHTML: (element: HTMLElement) => element.style.backgroundColor || null,
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.background ? { style: `background-color: ${String(attributes.background)}` } : {},
      },
    };
  },
});

const PageBreakNode = Node.create({
  name: "pageBreak",
  group: "block",
  atom: true,
  parseHTML() {
    return [{ tag: 'div[data-page-break="true"]' }];
  },
  renderHTML() {
    return [
      "div",
      {
        "data-page-break": "true",
        class: "my-6 flex items-center gap-3 select-none",
      },
      ["div", { class: "flex-1 border-t border-dashed border-slate-300" }],
      [
        "span",
        { class: "text-[10px] font-medium uppercase tracking-wider text-slate-400" },
        "Page Break",
      ],
      ["div", { class: "flex-1 border-t border-dashed border-slate-300" }],
    ];
  },
});

function defaultRunStyle(): TextRunStyle {
  return {
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    superscript: false,
    subscript: false,
    font_family: null,
    font_size_pt: null,
    color: null,
    highlight: null,
    language: null,
    rtl: false,
    link_url: null,
  };
}

function runToTiptapNodes(run: TextRun): JSONContent[] {
  const nodes: JSONContent[] = [];

  if (run.image_data_uri) {
    nodes.push({
      type: "image",
      attrs: {
        src: run.image_data_uri,
        alt: run.text || "Embedded image",
      },
    });
    if (!run.text) {
      return nodes;
    }
  }

  if (run.text.length === 0) {
    return nodes;
  }

  const marks: NonNullable<JSONContent["marks"]> = [];
  const s = run.style;
  if (s.bold) marks.push({ type: "bold" });
  if (s.italic) marks.push({ type: "italic" });
  if (s.underline) marks.push({ type: "underline" });
  if (s.strike) marks.push({ type: "strike" });
  if (s.superscript) marks.push({ type: "superscript" });
  if (s.subscript) marks.push({ type: "subscript" });
  if (s.highlight) marks.push({ type: "highlight", attrs: { color: s.highlight } });
  if (s.font_family || s.color) {
    const textStyleAttrs: Record<string, string> = {};
    if (s.font_family) textStyleAttrs.fontFamily = s.font_family;
    if (s.color) textStyleAttrs.color = s.color;
    marks.push({ type: "textStyle", attrs: textStyleAttrs });
  }
  if (s.link_url) {
    marks.push({ type: "link", attrs: { href: s.link_url } });
  }

  nodes.push({
    type: "text",
    text: run.text,
    ...(marks.length > 0 ? { marks } : {}),
  });

  return nodes;
}

function paragraphToTiptapNode(p: ParagraphBlock): JSONContent {
  const inlineContent: JSONContent[] = [];
  for (const run of p.runs) {
    inlineContent.push(...runToTiptapNodes(run));
  }

  const dirAttr: string | null =
    p.direction === "rtl" || p.direction === "ltr" ? p.direction : null;

  const isHeading =
    !p.list_info &&
    typeof p.heading_level === "number" &&
    p.heading_level >= 1 &&
    p.heading_level <= 6;

  if (isHeading) {
    return {
      type: "heading",
      attrs: {
        level: p.heading_level,
        originPath: p.origin_path ?? null,
        dir: dirAttr,
        ...(p.alignment ? { textAlign: p.alignment } : {}),
      },
      ...(inlineContent.length > 0 ? { content: inlineContent } : {}),
    };
  }

  return {
    type: "paragraph",
    attrs: {
      originPath: p.origin_path ?? null,
      dir: dirAttr,
      ...(p.alignment ? { textAlign: p.alignment } : {}),
    },
    ...(inlineContent.length > 0 ? { content: inlineContent } : {}),
  };
}

function tableBlockToTiptapNode(table: TableBlock): JSONContent {
  const rows: JSONContent[] = table.rows.map((row) => ({
    type: "tableRow",
    content: row.cells.map((cell) => {
      const cellParagraphs =
        cell.paragraphs.length > 0
          ? cell.paragraphs.map(paragraphToTiptapNode)
          : [{ type: "paragraph" }];
      return {
        type: "tableCell",
        attrs: {
          colspan: cell.col_span || 1,
          rowspan: cell.row_span || 1,
          originPath: cell.origin_path ?? null,
          background: cell.background ?? null,
        },
        content: cellParagraphs,
      };
    }),
  }));

  return {
    type: "table",
    attrs: {
      originPath: table.origin_path ?? null,
    },
    content: rows.length > 0 ? rows : [{ type: "tableRow", content: [{ type: "tableCell", content: [{ type: "paragraph" }] }] }],
  };
}

function wordBodyToTiptapDoc(body: WordBody): JSONContent {
  const content: JSONContent[] = [];
  let activeListKind: "bullet" | "numbered" | null = null;
  let activeListItems: JSONContent[] = [];

  const flushList = () => {
    if (activeListKind && activeListItems.length > 0) {
      content.push({
        type: activeListKind === "bullet" ? "bulletList" : "orderedList",
        content: activeListItems,
      });
    }
    activeListKind = null;
    activeListItems = [];
  };

  for (const block of body.blocks) {
    if (block.kind === "paragraph") {
      if (block.list_info) {
        const listKind = block.list_info.kind;
        if (activeListKind && activeListKind !== listKind) {
          flushList();
        }
        activeListKind = listKind;
        activeListItems.push({
          type: "listItem",
          content: [paragraphToTiptapNode(block)],
        });
      } else {
        flushList();
        content.push(paragraphToTiptapNode(block));
      }
    } else {
      flushList();
      if (block.kind === "table") {
        content.push(tableBlockToTiptapNode(block));
      } else if (block.kind === "horizontal_rule") {
        content.push({ type: "horizontalRule" });
      } else if (block.kind === "page_break") {
        content.push({ type: "pageBreak" });
      }
    }
  }
  flushList();

  if (content.length === 0) {
    content.push({ type: "paragraph" });
  }

  return {
    type: "doc",
    content,
  };
}

function tiptapInlineToRuns(nodes: JSONContent[] | undefined, isRtlParagraph: boolean): TextRun[] {
  if (!nodes || nodes.length === 0) return [];
  const runs: TextRun[] = [];

  for (const node of nodes) {
    if (node.type === "image") {
      const src = typeof node.attrs?.src === "string" ? node.attrs.src : null;
      const alt = typeof node.attrs?.alt === "string" ? node.attrs.alt : "";
      if (src) {
        runs.push({
          text: alt,
          style: defaultRunStyle(),
          image_data_uri: src,
          image_width_pt: null,
          image_height_pt: null,
        });
      }
      continue;
    }

    if (node.type === "hardBreak") {
      runs.push({
        text: "\n",
        style: { ...defaultRunStyle(), rtl: isRtlParagraph },
      });
      continue;
    }

    if (node.type === "text" && typeof node.text === "string") {
      const style = defaultRunStyle();
      style.rtl = isRtlParagraph;

      for (const mark of node.marks ?? []) {
        switch (mark.type) {
          case "bold":
            style.bold = true;
            break;
          case "italic":
            style.italic = true;
            break;
          case "underline":
            style.underline = true;
            break;
          case "strike":
            style.strike = true;
            break;
          case "superscript":
            style.superscript = true;
            break;
          case "subscript":
            style.subscript = true;
            break;
          case "highlight":
            if (typeof mark.attrs?.color === "string") {
              style.highlight = mark.attrs.color;
            }
            break;
          case "textStyle":
            if (typeof mark.attrs?.fontFamily === "string") {
              style.font_family = mark.attrs.fontFamily;
            }
            if (typeof mark.attrs?.color === "string") {
              style.color = mark.attrs.color;
            }
            break;
          case "link":
            if (typeof mark.attrs?.href === "string") {
              style.link_url = mark.attrs.href;
            }
            break;
          default:
            break;
        }
      }

      runs.push({
        text: node.text,
        style,
      });
    }
  }

  return runs;
}

function normalizeDirection(raw: unknown, fallback: TextDirection = "auto"): TextDirection {
  if (raw === "ltr" || raw === "rtl" || raw === "auto") return raw;
  return fallback;
}

function normalizeAlignment(raw: unknown): CanonicalTextAlign | null {
  if (raw === "left" || raw === "center" || raw === "right" || raw === "justify") {
    return raw;
  }
  return null;
}

function paragraphSignature(p: ParagraphBlock): string {
  return JSON.stringify({
    h: p.heading_level ?? null,
    a: p.alignment ?? null,
    d: p.direction === "auto" ? null : p.direction,
    l: p.list_info ? { k: p.list_info.kind, lv: p.list_info.level } : null,
    r: p.runs.map((run) => ({
      t: run.text,
      img: run.image_data_uri ?? null,
      b: run.style.bold,
      i: run.style.italic,
      u: run.style.underline,
      s: run.style.strike,
      sup: run.style.superscript,
      sub: run.style.subscript,
      ff: run.style.font_family ?? null,
      c: run.style.color ?? null,
      hl: run.style.highlight ?? null,
      lnk: run.style.link_url ?? null,
    })),
  });
}

function tableSignature(tbl: TableBlock): string {
  return JSON.stringify(
    tbl.rows.map((r) =>
      r.cells.map((c) => ({
        cs: c.col_span,
        rs: c.row_span,
        bg: c.background ?? null,
        p: c.paragraphs.map(paragraphSignature),
      })),
    ),
  );
}

interface BaselineState {
  paragraphs: Map<string, { sig: string; original: ParagraphBlock }>;
  tables: Map<string, { sig: string; original: TableBlock }>;
}

function buildBaselines(blocks: WordBlock[], existing?: BaselineState): BaselineState {
  const paragraphs = new Map(existing?.paragraphs ?? []);
  const tables = new Map(existing?.tables ?? []);

  const recordParagraph = (p: ParagraphBlock) => {
    if (p.origin_path && !p.dirty) {
      paragraphs.set(p.origin_path, {
        sig: paragraphSignature(p),
        original: p,
      });
    }
  };

  for (const block of blocks) {
    if (block.kind === "paragraph") {
      recordParagraph(block);
    } else if (block.kind === "table") {
      if (block.origin_path && !block.dirty) {
        tables.set(block.origin_path, {
          sig: tableSignature(block),
          original: block,
        });
      }
      for (const row of block.rows) {
        for (const cell of row.cells) {
          for (const cp of cell.paragraphs) {
            recordParagraph(cp);
          }
        }
      }
    }
  }

  return { paragraphs, tables };
}

function tiptapNodeToParagraphBlock(
  node: JSONContent,
  listInfo: ParagraphBlock["list_info"],
  seenOriginPaths: Set<string>,
  baselines: BaselineState,
): ParagraphBlock {
  const rawOrigin = typeof node.attrs?.originPath === "string" ? node.attrs.originPath : null;
  let originPath: string | null = null;
  if (rawOrigin && !seenOriginPaths.has(rawOrigin)) {
    seenOriginPaths.add(rawOrigin);
    originPath = rawOrigin;
  }

  const baseline = originPath ? baselines.paragraphs.get(originPath) : undefined;
  const dir = normalizeDirection(node.attrs?.dir, baseline?.original.direction ?? "auto");
  const isRtl = dir === "rtl";
  const headingLevel =
    node.type === "heading" && typeof node.attrs?.level === "number" ? node.attrs.level : null;
  const alignment = normalizeAlignment(node.attrs?.textAlign);
  const runs = tiptapInlineToRuns(node.content, isRtl);

  const candidate: ParagraphBlock = {
    origin_path: originPath,
    dirty: true,
    style_id: baseline?.original.style_id ?? null,
    heading_level: headingLevel,
    alignment,
    direction: dir,
    line_spacing: baseline?.original.line_spacing ?? { line_multiple: 1.15, exact_pt: null },
    space_before_pt: baseline?.original.space_before_pt ?? null,
    space_after_pt: baseline?.original.space_after_pt ?? null,
    indent_left_pt: baseline?.original.indent_left_pt ?? null,
    indent_right_pt: baseline?.original.indent_right_pt ?? null,
    indent_first_line_pt: baseline?.original.indent_first_line_pt ?? null,
    list_info: listInfo
      ? {
          kind: listInfo.kind,
          level: listInfo.level,
          num_id: baseline?.original.list_info?.num_id ?? null,
        }
      : null,
    runs,
  };

  if (baseline && paragraphSignature(candidate) === baseline.sig) {
    return {
      ...baseline.original,
      dirty: false,
    };
  }

  return candidate;
}

function tiptapDocToWordBlocks(docJson: JSONContent, baselines: BaselineState): WordBlock[] {
  const blocks: WordBlock[] = [];
  const seenOriginPaths = new Set<string>();
  const seenTablePaths = new Set<string>();

  const extractList = (
    listNode: JSONContent,
    kind: "bullet" | "numbered",
    level: number,
  ) => {
    for (const item of listNode.content ?? []) {
      if (item.type !== "listItem") continue;
      for (const child of item.content ?? []) {
        if (child.type === "paragraph" || child.type === "heading") {
          const p = tiptapNodeToParagraphBlock(
            child,
            { kind, level, num_id: null },
            seenOriginPaths,
            baselines,
          );
          blocks.push({ kind: "paragraph", ...p });
        } else if (child.type === "bulletList") {
          extractList(child, "bullet", level + 1);
        } else if (child.type === "orderedList") {
          extractList(child, "numbered", level + 1);
        }
      }
    }
  };

  for (const node of docJson.content ?? []) {
    if (node.type === "paragraph" || node.type === "heading") {
      const p = tiptapNodeToParagraphBlock(node, null, seenOriginPaths, baselines);
      blocks.push({ kind: "paragraph", ...p });
    } else if (node.type === "bulletList") {
      extractList(node, "bullet", 0);
    } else if (node.type === "orderedList") {
      extractList(node, "numbered", 0);
    } else if (node.type === "horizontalRule") {
      blocks.push({ kind: "horizontal_rule" });
    } else if (node.type === "pageBreak") {
      blocks.push({ kind: "page_break" });
    } else if (node.type === "table") {
      const rawOrigin = typeof node.attrs?.originPath === "string" ? node.attrs.originPath : null;
      let originPath: string | null = null;
      if (rawOrigin && !seenTablePaths.has(rawOrigin)) {
        seenTablePaths.add(rawOrigin);
        originPath = rawOrigin;
      }

      const rows: TableRowBlock[] = [];
      for (const rowNode of node.content ?? []) {
        if (rowNode.type !== "tableRow") continue;
        const cells: TableCellBlock[] = [];
        for (const cellNode of rowNode.content ?? []) {
          if (cellNode.type !== "tableCell" && cellNode.type !== "tableHeader") continue;
          const cellParagraphs: ParagraphBlock[] = [];
          for (const cellChild of cellNode.content ?? []) {
            if (cellChild.type === "paragraph" || cellChild.type === "heading") {
              cellParagraphs.push(
                tiptapNodeToParagraphBlock(cellChild, null, seenOriginPaths, baselines),
              );
            }
          }
          cells.push({
            origin_path:
              typeof cellNode.attrs?.originPath === "string" ? cellNode.attrs.originPath : null,
            col_span: typeof cellNode.attrs?.colspan === "number" ? cellNode.attrs.colspan : 1,
            row_span: typeof cellNode.attrs?.rowspan === "number" ? cellNode.attrs.rowspan : 1,
            width_pt: null,
            background:
              typeof cellNode.attrs?.background === "string" ? cellNode.attrs.background : null,
            paragraphs: cellParagraphs,
          });
        }
        rows.push({ cells });
      }

      const candidateTable: TableBlock = {
        origin_path: originPath,
        dirty: true,
        rows,
      };
      const tableBaseline = originPath ? baselines.tables.get(originPath) : undefined;
      if (tableBaseline && tableSignature(candidateTable) === tableBaseline.sig) {
        blocks.push({
          kind: "table",
          ...tableBaseline.original,
          dirty: false,
        });
      } else {
        blocks.push({
          kind: "table",
          ...candidateTable,
        });
      }
    }
  }

  return blocks;
}

function countStats(blocks: WordBlock[]): { words: number; chars: number; dirtyCount: number; totalOriginCount: number } {
  let text = "";
  let dirtyCount = 0;
  let totalOriginCount = 0;

  const inspectParagraph = (p: ParagraphBlock) => {
    if (p.origin_path) totalOriginCount += 1;
    if (p.dirty) dirtyCount += 1;
    for (const r of p.runs) {
      if (r.text) text += `${r.text} `;
    }
  };

  for (const b of blocks) {
    if (b.kind === "paragraph") {
      inspectParagraph(b);
    } else if (b.kind === "table") {
      if (b.origin_path) totalOriginCount += 1;
      if (b.dirty) dirtyCount += 1;
      for (const row of b.rows) {
        for (const cell of row.cells) {
          for (const cp of cell.paragraphs) {
            inspectParagraph(cp);
          }
        }
      }
    }
  }

  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const chars = trimmed.length;
  return { words, chars, dirtyCount, totalOriginCount };
}

interface HorizontalRulerProps {
  widthMm: number;
  marginLeftMm: number;
  marginRightMm: number;
  scale: number;
}

function HorizontalRuler({ widthMm, marginLeftMm, marginRightMm, scale }: HorizontalRulerProps) {
  const ticks = useMemo(() => {
    const items: { mm: number; major: boolean; medium: boolean; cmLabel: number | null }[] = [];
    const totalMm = Math.max(50, Math.round(widthMm));
    for (let mm = 0; mm <= totalMm; mm += 2) {
      const major = mm % 10 === 0;
      const medium = !major && mm % 5 === 0;
      items.push({
        mm,
        major,
        medium,
        cmLabel: major && mm > 0 && mm < totalMm ? mm / 10 : null,
      });
    }
    return items;
  }, [widthMm]);

  const rulerWidthPx = widthMm * MM_TO_PX * scale;
  const leftMarginPct = Math.min(45, (marginLeftMm / widthMm) * 100);
  const rightMarginPct = Math.min(45, (marginRightMm / widthMm) * 100);

  return (
    <div
      className="no-print relative mx-auto mb-3 h-6 select-none overflow-hidden rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xs"
      style={{ width: `${rulerWidthPx}px` }}
      aria-label="Horizontal page ruler"
    >
      {/* Left margin shaded zone */}
      <div
        className="absolute inset-y-0 left-0 bg-[var(--bg-muted)]/60 border-r border-[var(--border-strong)]"
        style={{ width: `${leftMarginPct}%` }}
      />
      {/* Right margin shaded zone */}
      <div
        className="absolute inset-y-0 right-0 bg-[var(--bg-muted)]/60 border-l border-[var(--border-strong)]"
        style={{ width: `${rightMarginPct}%` }}
      />
      {/* Tick marks */}
      {ticks.map((tick) => (
        <div
          key={tick.mm}
          className="absolute bottom-0 flex flex-col items-center"
          style={{ left: `${(tick.mm / widthMm) * 100}%` }}
        >
          {tick.cmLabel !== null && (
            <span className="mb-0.5 -translate-x-1/2 text-[9px] font-medium tabular-nums text-[var(--text-muted)]">
              {tick.cmLabel}
            </span>
          )}
          <div
            className={
              tick.major
                ? "h-2.5 w-px bg-[var(--text-secondary)]/60"
                : tick.medium
                  ? "h-1.5 w-px bg-[var(--text-muted)]/55"
                  : "h-1 w-px bg-[var(--text-muted)]/35"
            }
          />
        </div>
      ))}
    </div>
  );
}

export interface WordEditorProps {
  doc: CanonicalDocument;
}

export function WordEditor({ doc }: WordEditorProps) {
  if (doc.body.type !== "word") {
    return null;
  }
  return <WordEditorCanvas doc={doc} wordBody={doc.body} />;
}

interface WordEditorCanvasProps {
  doc: CanonicalDocument;
  wordBody: WordBody;
}

function WordEditorCanvas({ doc, wordBody }: WordEditorCanvasProps) {
  const zoom = useWorkspaceStore((s) => s.zoom);
  const language = useWorkspaceStore((s) => s.language);
  const loading = useWorkspaceStore((s) => s.loading);
  const unlockActive = useWorkspaceStore((s) => s.unlockActive);
  const updateActiveBody = useWorkspaceStore((s) => s.updateActiveBody);
  const setWordFormatActions = useWorkspaceStore((s) => s.setWordFormatActions);
  const addToast = useWorkspaceStore((s) => s.addToast);

  const pageWidthMm = wordBody.page_setup.width_mm > 0 ? wordBody.page_setup.width_mm : 210;
  const pageHeightMm = wordBody.page_setup.height_mm > 0 ? wordBody.page_setup.height_mm : 297;
  const margins = wordBody.page_setup.margins_mm;

  const pageWidthPx = pageWidthMm * MM_TO_PX;
  const pageHeightPx = pageHeightMm * MM_TO_PX;
  const scale = zoom / 100;

  const baselinesRef = useRef<BaselineState>(buildBaselines(wordBody.blocks));
  const lastDocIdRef = useRef<string>(doc.id);
  const lastEmittedBodyRef = useRef<WordBody | null>(null);
  const paperRef = useRef<HTMLDivElement | null>(null);
  const [measuredPaperHeight, setMeasuredPaperHeight] = useState<number>(pageHeightPx);

  const initialContent = useMemo(() => wordBodyToTiptapDoc(wordBody), [doc.id]);

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        paragraph: false,
        heading: false,
      }),
      OriginParagraph,
      OriginHeading,
      Underline,
      TextStyle,
      Color,
      Highlight.configure({ multicolor: true }),
      FontFamily,
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Subscript,
      Superscript,
      OriginTable.configure({ resizable: true }),
      TableRow,
      TableHeader,
      OriginTableCell,
      Image.configure({ inline: true, allowBase64: true }),
      Link.configure({
        openOnClick: false,
        autolink: true,
        HTMLAttributes: {
          rel: "noopener noreferrer nofollow",
          class: "underline text-[#0071e3] cursor-pointer",
        },
      }),
      PageBreakNode,
    ],
    [],
  );

  const editor = useEditor(
    {
      extensions,
      content: initialContent,
      editable: !doc.protection.is_read_only,
      onUpdate: ({ editor: activeEditor }) => {
        const currentDoc = useWorkspaceStore
          .getState()
          .tabs.find((tab) => tab.id === doc.id)?.doc;
        const baseBody =
          currentDoc && currentDoc.body.type === "word" ? currentDoc.body : wordBody;
        const nextBlocks = tiptapDocToWordBlocks(activeEditor.getJSON(), baselinesRef.current);
        const nextBody: WordBody = {
          ...baseBody,
          blocks: nextBlocks,
        };
        lastEmittedBodyRef.current = nextBody;
        updateActiveBody(nextBody, true);
      },
    },
    [doc.id],
  );

  // Sync editable state whenever read-only protection changes
  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!doc.protection.is_read_only);
  }, [editor, doc.protection.is_read_only]);

  // Sync external body updates (initial load, save resetting dirty, unlock, etc.)
  useEffect(() => {
    if (!editor) return;

    if (lastDocIdRef.current !== doc.id) {
      lastDocIdRef.current = doc.id;
      baselinesRef.current = buildBaselines(wordBody.blocks);
      lastEmittedBodyRef.current = null;
      editor.commands.setContent(wordBodyToTiptapDoc(wordBody), false);
      return;
    }

    if (lastEmittedBodyRef.current !== wordBody) {
      // External replacement (e.g., saveActive returned clean document or unlockActive reloaded doc)
      baselinesRef.current = buildBaselines(wordBody.blocks, baselinesRef.current);
      editor.commands.setContent(wordBodyToTiptapDoc(wordBody), false);
    }
  }, [editor, doc.id, wordBody]);

  // Observe paper height so zoomed scroll box fits cleanly
  useEffect(() => {
    const el = paperRef.current;
    if (!el || typeof ResizeObserver === "undefined") {
      setMeasuredPaperHeight(pageHeightPx);
      return;
    }
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const h = entry.contentRect.height;
        if (h > 0) setMeasuredPaperHeight(Math.max(pageHeightPx, h));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [pageHeightPx]);

  const setParagraphDirection = useCallback(
    (dir: "ltr" | "rtl") => {
      if (!editor) return;
      editor
        .chain()
        .focus()
        .command(({ state, tr }) => {
          const { from, to } = state.selection;
          let modified = false;
          state.doc.nodesBetween(from, to, (node, pos) => {
            if (node.type.name === "paragraph" || node.type.name === "heading") {
              tr.setNodeMarkup(pos, undefined, {
                ...node.attrs,
                dir,
                textAlign: dir === "rtl" ? "right" : "left",
              });
              modified = true;
            }
          });
          return modified;
        })
        .run();
    },
    [editor],
  );

  const handleFindText = useCallback(
    (query: string, replaceWith?: string, replaceAll?: boolean) => {
      if (!editor || !query) return;
      const needle = query.toLowerCase();
      const { doc: pmDoc, selection } = editor.state;

      const matches: { from: number; to: number }[] = [];
      pmDoc.descendants((node, pos) => {
        if (!node.isText || !node.text) return;
        const lower = node.text.toLowerCase();
        let searchIdx = 0;
        while (searchIdx <= lower.length - needle.length) {
          const found = lower.indexOf(needle, searchIdx);
          if (found === -1) break;
          matches.push({ from: pos + found, to: pos + found + query.length });
          searchIdx = found + Math.max(1, query.length);
        }
      });

      if (matches.length === 0) {
        addToast("info", `No matches for "${query}"`);
        return;
      }

      if (replaceWith !== undefined && replaceAll) {
        const tr = editor.state.tr;
        for (let i = matches.length - 1; i >= 0; i -= 1) {
          const m = matches[i];
          tr.insertText(replaceWith, m.from, m.to);
        }
        editor.view.dispatch(tr);
        editor.commands.focus();
        addToast("success", `Replaced ${matches.length} occurrence(s)`);
        return;
      }

      if (replaceWith !== undefined) {
        const selectedExact = matches.find(
          (m) => m.from === selection.from && m.to === selection.to,
        );
        const target =
          selectedExact ??
          matches.find((m) => m.from >= selection.from) ??
          matches[0];
        const tr = editor.state.tr.insertText(replaceWith, target.from, target.to);
        editor.view.dispatch(tr);
        editor.commands.focus();
        return;
      }

      const nextMatch = matches.find((m) => m.from > selection.from) ?? matches[0];
      editor
        .chain()
        .focus()
        .setTextSelection({ from: nextMatch.from, to: nextMatch.to })
        .scrollIntoView()
        .run();
    },
    [editor, addToast],
  );

  // Register formatting actions into workspace store
  useEffect(() => {
    if (!editor) return;

    setWordFormatActions({
      toggleBold: () => editor.chain().focus().toggleBold().run(),
      toggleItalic: () => editor.chain().focus().toggleItalic().run(),
      toggleUnderline: () => editor.chain().focus().toggleUnderline().run(),
      toggleStrike: () => editor.chain().focus().toggleStrike().run(),
      setHeading: (lvl: 1 | 2 | 3 | 0) => {
        if (lvl === 0) {
          editor.chain().focus().setParagraph().run();
        } else {
          editor.chain().focus().toggleHeading({ level: lvl }).run();
        }
      },
      setAlign: (align: "left" | "center" | "right" | "justify") =>
        editor.chain().focus().setTextAlign(align).run(),
      setDirection: setParagraphDirection,
      toggleBulletList: () => editor.chain().focus().toggleBulletList().run(),
      toggleOrderedList: () => editor.chain().focus().toggleOrderedList().run(),
      insertTable: () =>
        editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
      insertHorizontalRule: () => editor.chain().focus().setHorizontalRule().run(),
      findText: handleFindText,
    });

    return () => {
      setWordFormatActions({});
    };
  }, [editor, setWordFormatActions, setParagraphDirection, handleFindText]);

  const stats = useMemo(() => countStats(wordBody.blocks), [wordBody.blocks]);

  const scaledWidthPx = Math.round(pageWidthPx * scale);
  const scaledHeightPx = Math.round(Math.max(pageHeightPx, measuredPaperHeight) * scale);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {/* Read-only lock banner */}
      {doc.protection.is_read_only && (
        <div
          className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-2.5"
          style={{ backgroundColor: "var(--status-warning-bg)" }}
          role="status"
        >
          <div className="flex items-center gap-2.5">
            <Lock className="h-4 w-4 shrink-0 text-[var(--status-warning)]" />
            <div className="text-xs">
              <span className="font-semibold text-[var(--text-primary)]">
                {t(language, "readOnlyBannerTitle")}
              </span>
              <span className="ml-2 text-[var(--text-secondary)]">
                {t(language, "readOnlyBannerDesc")}
              </span>
            </div>
          </div>
          <button
            type="button"
            disabled={loading || !doc.source_path}
            onClick={() => void unlockActive()}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
          >
            <Unlock className="h-3.5 w-3.5" />
            {t(language, "unlockAction")}
          </button>
        </div>
      )}

      {/* Subtle Word document telemetry & quick direction strip */}
      <div className="no-print flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-1.5 text-xs text-[var(--text-secondary)]">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
            <FileText className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            {Math.round(pageWidthMm)} x {Math.round(pageHeightMm)} mm
          </span>
          <span className="tabular-nums text-[var(--text-muted)]">
            {stats.words} {t(language, "words")} · {stats.chars} {t(language, "characters")}
          </span>
          {doc.preservation_mode === "surgical_patch" && (
            <span className="inline-flex items-center gap-1 rounded-[var(--radius-pill)] bg-[var(--status-safe-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--status-safe)]">
              <ShieldCheck className="h-3 w-3" />
              {t(language, "surgicalMode")} ({stats.dirtyCount}/{stats.totalOriginCount} patched)
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <span className="mr-1 inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
            <Languages className="h-3.5 w-3.5" />
            Dir:
          </span>
          <button
            type="button"
            disabled={doc.protection.is_read_only}
            onClick={() => setParagraphDirection("ltr")}
            className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
            title="Left-to-Right Paragraph Direction"
          >
            <AlignLeft className="h-3.5 w-3.5" />
            LTR
          </button>
          <button
            type="button"
            disabled={doc.protection.is_read_only}
            onClick={() => setParagraphDirection("rtl")}
            className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
            title="Right-to-Left Paragraph Direction"
          >
            <AlignRight className="h-3.5 w-3.5" />
            RTL
          </button>
        </div>
      </div>

      {/* Paginated Print Layout Canvas */}
      <div className="print-canvas flex-1 overflow-auto px-8 py-6">
        <HorizontalRuler
          widthMm={pageWidthMm}
          marginLeftMm={margins.left}
          marginRightMm={margins.right}
          scale={scale}
        />

        <div
          className="mx-auto"
          style={{
            width: `${scaledWidthPx}px`,
            minHeight: `${scaledHeightPx}px`,
          }}
        >
          <div
            ref={paperRef}
            className="print-paper relative flex flex-col bg-[var(--bg-paper)] text-[#1d1d1f]"
            style={{
              width: `${pageWidthPx}px`,
              minHeight: `${pageHeightPx}px`,
              transform: `scale(${scale})`,
              transformOrigin: "top left",
              boxShadow: "var(--shadow-paper)",
              paddingTop: `${margins.top * MM_TO_PX}px`,
              paddingBottom: `${margins.bottom * MM_TO_PX}px`,
              paddingLeft: `${margins.left * MM_TO_PX}px`,
              paddingRight: `${margins.right * MM_TO_PX}px`,
            }}
          >
            {/* Optional Document Header */}
            {wordBody.headers.length > 0 && (
              <header
                className="mb-4 border-b border-slate-200/70 pb-2 text-[10pt] text-slate-500 select-none"
                style={{
                  marginTop: `-${Math.max(0, (margins.top - 8) * MM_TO_PX * 0.45)}px`,
                }}
              >
                {wordBody.headers.map((line, idx) => (
                  <div key={`hdr-${idx}`} className="truncate">
                    {line}
                  </div>
                ))}
              </header>
            )}

            {/* Main TipTap Document Surface */}
            <div className="flex-1">
              <EditorContent editor={editor} />
            </div>

            {/* Optional Document Footer */}
            {wordBody.footers.length > 0 && (
              <footer
                className="mt-6 border-t border-slate-200/70 pt-2 text-[10pt] text-slate-500 select-none"
                style={{
                  marginBottom: `-${Math.max(0, (margins.bottom - 8) * MM_TO_PX * 0.45)}px`,
                }}
              >
                {wordBody.footers.map((line, idx) => (
                  <div key={`ftr-${idx}`} className="truncate">
                    {line}
                  </div>
                ))}
              </footer>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
