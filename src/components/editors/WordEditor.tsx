import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor, type JSONContent } from "@tiptap/react";
import { Extension, Node } from "@tiptap/core";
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
  AlignLeft,
  AlignRight,
  FileText,
  Languages,
  ListTree,
  Lock,
  ShieldCheck,
  Unlock,
  X,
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

const SAFE_LINK_RE = /^(https?:\/\/|mailto:|#)/i;

function isSafeHyperlink(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  return SAFE_LINK_RE.test(trimmed);
}

const FontSizeExtension = Extension.create({
  name: "fontSize",
  addGlobalAttributes() {
    return [
      {
        types: ["textStyle"],
        attributes: {
          fontSizePt: {
            default: null,
            parseHTML: (element: HTMLElement) => {
              const raw = element.style.fontSize;
              if (!raw) return null;
              const num = Number.parseFloat(raw);
              return Number.isFinite(num) ? num : null;
            },
            renderHTML: (attributes: Record<string, unknown>) =>
              attributes.fontSizePt ? { style: `font-size: ${Number(attributes.fontSizePt)}pt` } : {},
          },
        },
      },
    ];
  },
});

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
      indentLeftPt: {
        default: null,
        parseHTML: (element: HTMLElement) => {
          const pl = element.style.paddingLeft;
          return pl ? Number.parseFloat(pl) || null : null;
        },
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.indentLeftPt ? { style: `padding-left: ${Number(attributes.indentLeftPt)}pt` } : {},
      },
      lineSpacing: {
        default: null,
        parseHTML: (element: HTMLElement) => {
          const lh = element.style.lineHeight;
          return lh ? Number.parseFloat(lh) || null : null;
        },
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.lineSpacing ? { style: `line-height: ${Number(attributes.lineSpacing)}` } : {},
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

const ResizableImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      widthPct: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-width-pct"),
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.widthPct
            ? { "data-width-pct": String(attributes.widthPct), style: `width: ${String(attributes.widthPct)}%; max-width: 100%; height: auto;` }
            : { style: "max-width: 100%; height: auto;" },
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
  if (s.font_family || s.color || s.font_size_pt) {
    const textStyleAttrs: Record<string, unknown> = {};
    if (s.font_family) textStyleAttrs.fontFamily = s.font_family;
    if (s.color) textStyleAttrs.color = s.color;
    if (s.font_size_pt) textStyleAttrs.fontSizePt = s.font_size_pt;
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
      indentLeftPt: p.indent_left_pt ?? null,
      lineSpacing: p.line_spacing?.line_multiple ?? null,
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
            if (typeof mark.attrs?.fontSizePt === "number") {
              style.font_size_pt = mark.attrs.fontSizePt;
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
    ind: p.indent_left_pt ?? null,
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
      fs: run.style.font_size_pt ?? null,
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

  const indentLeft =
    typeof node.attrs?.indentLeftPt === "number"
      ? node.attrs.indentLeftPt
      : (baseline?.original.indent_left_pt ?? null);
  const lineMultiple =
    typeof node.attrs?.lineSpacing === "number"
      ? node.attrs.lineSpacing
      : (baseline?.original.line_spacing?.line_multiple ?? 1.15);

  const candidate: ParagraphBlock = {
    origin_path: originPath,
    dirty: true,
    style_id: baseline?.original.style_id ?? null,
    heading_level: headingLevel,
    alignment,
    direction: dir,
    line_spacing: {
      line_multiple: lineMultiple,
      exact_pt: baseline?.original.line_spacing?.exact_pt ?? null,
    },
    space_before_pt: baseline?.original.space_before_pt ?? null,
    space_after_pt: baseline?.original.space_after_pt ?? null,
    indent_left_pt: indentLeft,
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
    } else if (node.type === "blockquote" || node.type === "codeBlock") {
      if (node.type === "codeBlock") {
        const codeTxt = (node.content ?? []).map((c) => c.text ?? "").join("");
        blocks.push({
          kind: "paragraph",
          origin_path: null,
          dirty: true,
          style_id: "Code",
          heading_level: null,
          alignment: "left",
          direction: "ltr",
          line_spacing: { line_multiple: 1.2, exact_pt: null },
          space_before_pt: 4,
          space_after_pt: 4,
          indent_left_pt: 12,
          indent_right_pt: null,
          indent_first_line_pt: null,
          list_info: null,
          runs: [{ text: codeTxt, style: { ...defaultRunStyle(), font_family: "Consolas" } }],
        });
      } else {
        for (const inner of node.content ?? []) {
          if (inner.type === "paragraph") {
            const p = tiptapNodeToParagraphBlock(inner, null, seenOriginPaths, baselines);
            blocks.push({ kind: "paragraph", ...p, indent_left_pt: p.indent_left_pt ?? 18 });
          }
        }
      }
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

function countStats(blocks: WordBlock[]): {
  words: number;
  chars: number;
  charsNoSpace: number;
  paragraphs: number;
  readingMins: number;
  dirtyCount: number;
  totalOriginCount: number;
} {
  let text = "";
  let dirtyCount = 0;
  let totalOriginCount = 0;
  let paragraphs = 0;

  const inspectParagraph = (p: ParagraphBlock) => {
    paragraphs += 1;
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
  const charsNoSpace = trimmed.replace(/\s+/g, "").length;
  const readingMins = Math.max(1, Math.ceil(words / 200));
  return { words, chars, charsNoSpace, paragraphs, readingMins, dirtyCount, totalOriginCount };
}

function transformCaseText(str: string, mode: string): string {
  switch (mode) {
    case "upper":
      return str.toUpperCase();
    case "lower":
      return str.toLowerCase();
    case "title":
      return str.replace(/\b\w/g, (ch) => ch.toUpperCase());
    case "sentence":
      return str.toLowerCase().replace(/(^\s*\w|[.!?]\s+\w)/g, (ch) => ch.toUpperCase());
    default:
      return str;
  }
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
      <div
        className="absolute inset-y-0 left-0 bg-[var(--bg-muted)]/60 border-r border-[var(--border-strong)]"
        style={{ width: `${leftMarginPct}%` }}
      />
      <div
        className="absolute inset-y-0 right-0 bg-[var(--bg-muted)]/60 border-l border-[var(--border-strong)]"
        style={{ width: `${rightMarginPct}%` }}
      />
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
  const setEditorActions = useWorkspaceStore((s) => s.setEditorActions);
  const setEditorState = useWorkspaceStore((s) => s.setEditorState);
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
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [measuredPaperHeight, setMeasuredPaperHeight] = useState<number>(pageHeightPx);

  const [showRuler, setShowRuler] = useState(true);
  const [showMarks, setShowMarks] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [sourceMode, setSourceMode] = useState(false);
  const [headerFooterOpen, setHeaderFooterOpen] = useState(false);
  const [statsModalOpen, setStatsModalOpen] = useState(false);
  const [painterStyle, setPainterStyle] = useState<{
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strike: boolean;
    color?: string | null;
    fontFamily?: string | null;
    fontSizePt?: number | null;
  } | null>(null);
  const [footnoteCounter, setFootnoteCounter] = useState(1);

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
      FontSizeExtension,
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
      ResizableImage.configure({ inline: true, allowBase64: true }),
      Link.configure({
        openOnClick: false,
        autolink: true,
        validate: (href) => isSafeHyperlink(href),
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

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!doc.protection.is_read_only);
  }, [editor, doc.protection.is_read_only]);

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
      baselinesRef.current = buildBaselines(wordBody.blocks, baselinesRef.current);
      editor.commands.setContent(wordBodyToTiptapDoc(wordBody), false);
    }
  }, [editor, doc.id, wordBody]);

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

  // Apply Format Painter once on next selection if active
  useEffect(() => {
    if (!editor || !painterStyle) return;
    const applyOnce = () => {
      const { from, to } = editor.state.selection;
      if (from === to) return;
      const chain = editor.chain().focus();
      if (painterStyle.bold) chain.setBold();
      else chain.unsetBold();
      if (painterStyle.italic) chain.setItalic();
      else chain.unsetItalic();
      if (painterStyle.underline) chain.setUnderline();
      else chain.unsetUnderline();
      if (painterStyle.strike) chain.setStrike();
      else chain.unsetStrike();
      if (painterStyle.fontFamily) chain.setFontFamily(painterStyle.fontFamily);
      if (painterStyle.color) chain.setColor(painterStyle.color);
      if (painterStyle.fontSizePt) {
        chain.setMark("textStyle", { fontSizePt: painterStyle.fontSizePt });
      }
      chain.run();
      setPainterStyle(null);
      addToast("info", "Applied copied formatting.");
    };
    editor.on("selectionUpdate", applyOnce);
    return () => {
      editor.off("selectionUpdate", applyOnce);
    };
  }, [editor, painterStyle, addToast]);

  // Publish selection formatting state for WordRibbon
  useEffect(() => {
    if (!editor) return;
    const syncRibbonState = () => {
      const textAttrs = editor.getAttributes("textStyle") as Record<string, unknown>;
      const paraAttrs = editor.getAttributes("paragraph") as Record<string, unknown>;
      const headAttrs = editor.getAttributes("heading") as Record<string, unknown>;
      const align =
        (typeof paraAttrs.textAlign === "string" && paraAttrs.textAlign) ||
        (typeof headAttrs.textAlign === "string" && headAttrs.textAlign) ||
        "left";

      setEditorState({
        "word.bold": editor.isActive("bold"),
        "word.italic": editor.isActive("italic"),
        "word.underline": editor.isActive("underline"),
        "word.strike": editor.isActive("strike"),
        "word.subscript": editor.isActive("subscript"),
        "word.superscript": editor.isActive("superscript"),
        "word.bulletList": editor.isActive("bulletList"),
        "word.orderedList": editor.isActive("orderedList"),
        "word.h1": editor.isActive("heading", { level: 1 }),
        "word.h2": editor.isActive("heading", { level: 2 }),
        "word.h3": editor.isActive("heading", { level: 3 }),
        "word.blockquote": editor.isActive("blockquote"),
        "word.codeBlock": editor.isActive("codeBlock"),
        "word.inTable": editor.isActive("table"),
        "word.hasImage": editor.isActive("image"),
        "word.fontFamily": typeof textAttrs.fontFamily === "string" ? textAttrs.fontFamily : "Calibri",
        "word.fontSize":
          typeof textAttrs.fontSizePt === "number" ? String(textAttrs.fontSizePt) : "11",
        "word.color": typeof textAttrs.color === "string" ? textAttrs.color : "#1d1d1f",
        "word.highlight":
          typeof editor.getAttributes("highlight")?.color === "string"
            ? String(editor.getAttributes("highlight").color)
            : "#fde047",
        "word.align": align,
        "word.lineSpacing":
          typeof paraAttrs.lineSpacing === "number" ? String(paraAttrs.lineSpacing) : "1.15",
        "word.formatPainter": painterStyle !== null,
        "word.showRuler": showRuler,
        "word.showMarks": showMarks,
        "word.outlineOpen": outlineOpen,
        "word.sourceMode": sourceMode,
      });
    };
    syncRibbonState();
    editor.on("selectionUpdate", syncRibbonState);
    editor.on("transaction", syncRibbonState);
    return () => {
      editor.off("selectionUpdate", syncRibbonState);
      editor.off("transaction", syncRibbonState);
    };
  }, [editor, setEditorState, painterStyle, showRuler, showMarks, outlineOpen, sourceMode]);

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

  // Register formatting actions for WordRibbon + FindReplaceBar
  useEffect(() => {
    if (!editor) return;

    const plainTextBlocks = () =>
      wordBody.blocks.map((b) =>
        b.kind === "paragraph" ? b.runs.map((r) => r.text).join("") : "",
      );

    const replaceAllPlainLines = (lines: string[]) => {
      const nextBlocks: WordBlock[] = lines.map((line) => ({
        kind: "paragraph",
        origin_path: null,
        dirty: true,
        style_id: null,
        heading_level: null,
        alignment: null,
        direction: "auto",
        line_spacing: { line_multiple: 1.15, exact_pt: null },
        space_before_pt: null,
        space_after_pt: 6,
        indent_left_pt: null,
        indent_right_pt: null,
        indent_first_line_pt: null,
        list_info: null,
        runs: [{ text: line, style: defaultRunStyle() }],
      }));
      updateActiveBody({ ...wordBody, blocks: nextBlocks }, true);
    };

    setWordFormatActions({
      toggleBold: () => editor.chain().focus().toggleBold().run(),
      toggleItalic: () => editor.chain().focus().toggleItalic().run(),
      toggleUnderline: () => editor.chain().focus().toggleUnderline().run(),
      toggleStrike: () => editor.chain().focus().toggleStrike().run(),
      setHeading: (lvl: 1 | 2 | 3 | 0) =>
        lvl === 0
          ? editor.chain().focus().setParagraph().run()
          : editor.chain().focus().toggleHeading({ level: lvl }).run(),
      setAlign: (align) => editor.chain().focus().setTextAlign(align).run(),
      setDirection: setParagraphDirection,
      toggleBulletList: () => editor.chain().focus().toggleBulletList().run(),
      toggleOrderedList: () => editor.chain().focus().toggleOrderedList().run(),
      insertTable: () =>
        editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
      insertHorizontalRule: () => editor.chain().focus().setHorizontalRule().run(),
      findText: handleFindText,
    });

    setEditorActions({
      findReplace: (q: unknown, r?: unknown, all?: unknown) =>
        handleFindText(
          String(q ?? ""),
          r !== undefined ? String(r) : undefined,
          Boolean(all),
        ),
      "word.undo": () => editor.chain().focus().undo().run(),
      "word.redo": () => editor.chain().focus().redo().run(),
      "word.cut": () => {
        const { from, to } = editor.state.selection;
        const txt = editor.state.doc.textBetween(from, to, "\n");
        if (txt && navigator.clipboard) void navigator.clipboard.writeText(txt);
        editor.chain().focus().deleteSelection().run();
      },
      "word.copy": () => {
        const { from, to } = editor.state.selection;
        const txt = editor.state.doc.textBetween(from, to, "\n");
        if (txt && navigator.clipboard) {
          void navigator.clipboard.writeText(txt);
          addToast("info", "Copied selection to clipboard.");
        }
      },
      "word.pastePlain": async () => {
        try {
          const txt = await navigator.clipboard.readText();
          if (txt) editor.chain().focus().insertContent(txt).run();
        } catch {
          addToast("warning", "Use Ctrl+V to paste text.");
        }
      },
      "word.formatPainter": () => {
        if (painterStyle) {
          setPainterStyle(null);
          return;
        }
        const attrs = editor.getAttributes("textStyle") as Record<string, unknown>;
        setPainterStyle({
          bold: editor.isActive("bold"),
          italic: editor.isActive("italic"),
          underline: editor.isActive("underline"),
          strike: editor.isActive("strike"),
          color: typeof attrs.color === "string" ? attrs.color : null,
          fontFamily: typeof attrs.fontFamily === "string" ? attrs.fontFamily : null,
          fontSizePt: typeof attrs.fontSizePt === "number" ? attrs.fontSizePt : null,
        });
        addToast("info", "Format Painter active: select target text.");
      },
      "word.fontFamily": (ff: unknown) => {
        if (typeof ff === "string") editor.chain().focus().setFontFamily(ff).run();
      },
      "word.fontSize": (pt: unknown) => {
        const num = Number(pt);
        if (Number.isFinite(num) && num >= 6 && num <= 144) {
          editor.chain().focus().setMark("textStyle", { fontSizePt: num }).run();
        }
      },
      "word.growFont": () => {
        const cur = Number((editor.getAttributes("textStyle") as Record<string, unknown>).fontSizePt) || 11;
        editor.chain().focus().setMark("textStyle", { fontSizePt: Math.min(72, cur + 2) }).run();
      },
      "word.shrinkFont": () => {
        const cur = Number((editor.getAttributes("textStyle") as Record<string, unknown>).fontSizePt) || 11;
        editor.chain().focus().setMark("textStyle", { fontSizePt: Math.max(8, cur - 2) }).run();
      },
      "word.bold": () => editor.chain().focus().toggleBold().run(),
      "word.italic": () => editor.chain().focus().toggleItalic().run(),
      "word.underline": () => editor.chain().focus().toggleUnderline().run(),
      "word.strike": () => editor.chain().focus().toggleStrike().run(),
      "word.subscript": () => editor.chain().focus().toggleSubscript().run(),
      "word.superscript": () => editor.chain().focus().toggleSuperscript().run(),
      "word.color": (c: unknown) => {
        if (typeof c === "string") editor.chain().focus().setColor(c).run();
      },
      "word.highlight": (c: unknown) => {
        if (typeof c === "string") editor.chain().focus().toggleHighlight({ color: c }).run();
      },
      "word.changeCase": (mode: unknown) => {
        const { from, to } = editor.state.selection;
        if (from === to) return;
        const txt = editor.state.doc.textBetween(from, to, "\n");
        const next = transformCaseText(txt, String(mode ?? "upper"));
        editor.chain().focus().insertContentAt({ from, to }, next).run();
      },
      "word.clearFormatting": () => editor.chain().focus().unsetAllMarks().clearNodes().run(),
      "word.bulletList": () => editor.chain().focus().toggleBulletList().run(),
      "word.orderedList": () => editor.chain().focus().toggleOrderedList().run(),
      "word.indent": () => {
        editor.chain().focus().command(({ state, tr }) => {
          const { from, to } = state.selection;
          let changed = false;
          state.doc.nodesBetween(from, to, (node, pos) => {
            if (node.type.name === "paragraph") {
              const cur = Number(node.attrs.indentLeftPt) || 0;
              tr.setNodeMarkup(pos, undefined, { ...node.attrs, indentLeftPt: Math.min(180, cur + 18) });
              changed = true;
            }
          });
          return changed;
        }).run();
      },
      "word.outdent": () => {
        editor.chain().focus().command(({ state, tr }) => {
          const { from, to } = state.selection;
          let changed = false;
          state.doc.nodesBetween(from, to, (node, pos) => {
            if (node.type.name === "paragraph") {
              const cur = Number(node.attrs.indentLeftPt) || 0;
              tr.setNodeMarkup(pos, undefined, { ...node.attrs, indentLeftPt: cur > 18 ? cur - 18 : null });
              changed = true;
            }
          });
          return changed;
        }).run();
      },
      "word.align": (a: unknown) => {
        if (a === "left" || a === "center" || a === "right" || a === "justify") {
          editor.chain().focus().setTextAlign(a).run();
        }
      },
      "word.lineSpacing": (ls: unknown) => {
        const mult = Number(ls) || 1.15;
        editor.chain().focus().command(({ state, tr }) => {
          const { from, to } = state.selection;
          let changed = false;
          state.doc.nodesBetween(from, to, (node, pos) => {
            if (node.type.name === "paragraph") {
              tr.setNodeMarkup(pos, undefined, { ...node.attrs, lineSpacing: mult });
              changed = true;
            }
          });
          return changed;
        }).run();
      },
      "word.dir": (d: unknown) => {
        if (d === "ltr" || d === "rtl") setParagraphDirection(d);
      },
      "word.sortParas": (order: unknown) => {
        const lines = plainTextBlocks().filter((l) => l.trim().length > 0);
        lines.sort((a, b) => (order === "desc" ? b.localeCompare(a) : a.localeCompare(b)));
        replaceAllPlainLines(lines);
      },
      "word.toggleMarks": () => setShowMarks((v) => !v),
      "word.heading": (lvl: unknown) => {
        const n = Number(lvl);
        if (n === 0) editor.chain().focus().setParagraph().run();
        else if (n >= 1 && n <= 3) editor.chain().focus().toggleHeading({ level: n as 1 | 2 | 3 }).run();
      },
      "word.blockquote": () => editor.chain().focus().toggleBlockquote().run(),
      "word.codeBlock": () => editor.chain().focus().toggleCodeBlock().run(),
      "word.toggleSourceMode": () => setSourceMode((v) => !v),
      "word.textTransform": (kind: unknown) => {
        const lines = plainTextBlocks();
        if (kind === "trim") {
          replaceAllPlainLines(lines.map((l) => l.trim()));
        } else if (kind === "remove_empty") {
          replaceAllPlainLines(lines.filter((l) => l.trim().length > 0));
        } else if (kind === "dedupe") {
          replaceAllPlainLines(Array.from(new Set(lines)));
        } else if (kind === "pretty_json" || kind === "minify_json") {
          try {
            const parsed = JSON.parse(lines.join("\n"));
            const formatted = kind === "pretty_json" ? JSON.stringify(parsed, null, 2) : JSON.stringify(parsed);
            replaceAllPlainLines(formatted.split("\n"));
          } catch {
            addToast("error", "Document text is not valid JSON.");
          }
        }
      },
      "word.insertTable": (dims: unknown) => {
        const d = (dims as { rows?: number; cols?: number }) ?? {};
        editor
          .chain()
          .focus()
          .insertTable({ rows: d.rows ?? 3, cols: d.cols ?? 3, withHeaderRow: true })
          .run();
      },
      "word.tableOp": (op: unknown) => {
        const c = editor.chain().focus();
        if (op === "addRowAfter") c.addRowAfter().run();
        else if (op === "deleteRow") c.deleteRow().run();
        else if (op === "addColAfter") c.addColumnAfter().run();
        else if (op === "deleteCol") c.deleteColumn().run();
        else if (op === "mergeCells") c.mergeCells().run();
        else if (op === "splitCell") c.splitCell().run();
        else if (op === "deleteTable") c.deleteTable().run();
      },
      "word.tableCellBg": (col: unknown) => {
        if (typeof col === "string") {
          editor.chain().focus().setCellAttribute("background", col).run();
        }
      },
      "word.pickImage": () => imageInputRef.current?.click(),
      "word.resizeImage": (pct: unknown) => {
        editor.chain().focus().updateAttributes("image", { widthPct: String(pct) }).run();
      },
      "word.setLink": (payload: unknown) => {
        const { url, text } = (payload as { url?: string; text?: string }) ?? {};
        const cleanUrl = (url ?? "").trim();
        if (!isSafeHyperlink(cleanUrl)) {
          addToast("error", "Blocked unsafe link scheme. Use https://, http://, mailto:, or #.");
          return;
        }
        const { from, to } = editor.state.selection;
        if (from === to) {
          const label = (text ?? "").trim() || cleanUrl;
          editor
            .chain()
            .focus()
            .insertContent(`<a href="${cleanUrl}">${label}</a>`)
            .run();
        } else {
          editor.chain().focus().extendMarkRange("link").setLink({ href: cleanUrl }).run();
        }
      },
      "word.unsetLink": () => editor.chain().focus().unsetLink().run(),
      "word.toggleHeaderFooter": () => setHeaderFooterOpen((v) => !v),
      "word.pageBreak": () => {
        editor.chain().focus().insertContent({ type: "pageBreak" }).run();
      },
      "word.hr": () => editor.chain().focus().setHorizontalRule().run(),
      "word.insertDateTime": () => {
        editor.chain().focus().insertContent(new Date().toLocaleString()).run();
      },
      "word.insertText": (txt: unknown) => {
        if (typeof txt === "string") editor.chain().focus().insertContent(txt).run();
      },
      "word.insertToc": () => {
        const headings: { level: number; text: string }[] = [];
        editor.state.doc.descendants((node) => {
          if (node.type.name === "heading" && node.textContent.trim()) {
            headings.push({ level: Number(node.attrs.level) || 1, text: node.textContent.trim() });
          }
        });
        const lines =
          headings.length > 0
            ? headings.map((h, i) => `${"  ".repeat(Math.max(0, h.level - 1))}${i + 1}. ${h.text}`)
            : ["(No headings found in document)"];
        const tocNodes: JSONContent[] = [
          { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Table of Contents" }] },
          ...lines.map((line) => ({
            type: "paragraph",
            content: [{ type: "text", text: line }],
          })),
        ];
        editor.chain().focus().insertContentAt(0, tocNodes).run();
        addToast("success", "Inserted Table of Contents at document start.");
      },
      "word.insertFootnote": () => {
        const num = footnoteCounter;
        setFootnoteCounter((n) => n + 1);
        editor
          .chain()
          .focus()
          .insertContent(`<sup>[${num}]</sup>`)
          .insertContentAt(editor.state.doc.content.size, {
            type: "paragraph",
            content: [{ type: "text", text: `[${num}] Footnote text...` }],
          })
          .run();
      },
      "word.insertCitation": (c: unknown) => {
        const { author, title } = (c as { author?: string; title?: string }) ?? {};
        const refText = ` (${author || "Author"} — ${title || "Source"})`;
        editor.chain().focus().insertContent(refText).run();
      },
      "word.toggleOutline": () => setOutlineOpen((v) => !v),
      "word.toggleRuler": () => setShowRuler((v) => !v),
      "word.showStats": () => setStatsModalOpen(true),
    });

    return () => {
      setWordFormatActions({});
      setEditorActions({});
      setEditorState({});
    };
  }, [
    editor,
    wordBody,
    painterStyle,
    footnoteCounter,
    setWordFormatActions,
    setEditorActions,
    setEditorState,
    setParagraphDirection,
    handleFindText,
    updateActiveBody,
    addToast,
  ]);

  const handleImageFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !editor) return;
    if (file.size > 5 * 1024 * 1024) {
      addToast("error", "Image size must be 5 MB or less.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : null;
      if (dataUrl && dataUrl.startsWith("data:image/")) {
        editor.chain().focus().setImage({ src: dataUrl, alt: file.name }).run();
      }
    };
    reader.readAsDataURL(file);
  };

  const headingsOutline = useMemo(() => {
    const items: { idx: number; level: number; text: string }[] = [];
    wordBody.blocks.forEach((b, idx) => {
      if (b.kind === "paragraph" && b.heading_level && b.heading_level >= 1) {
        const txt = b.runs.map((r) => r.text).join("").trim();
        if (txt) items.push({ idx, level: b.heading_level, text: txt });
      }
    });
    return items;
  }, [wordBody.blocks]);

  const rawSourceText = useMemo(
    () =>
      wordBody.blocks
        .map((b) => (b.kind === "paragraph" ? b.runs.map((r) => r.text).join("") : "---"))
        .join("\n"),
    [wordBody.blocks],
  );

  const stats = useMemo(() => countStats(wordBody.blocks), [wordBody.blocks]);
  const scaledWidthPx = Math.round(pageWidthPx * scale);
  const scaledHeightPx = Math.round(Math.max(pageHeightPx, measuredPaperHeight) * scale);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg-canvas)]">
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        onChange={handleImageFileSelected}
        className="hidden"
      />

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

      {headerFooterOpen && (
        <div className="no-print flex flex-wrap items-center gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs">
          <label className="flex flex-1 items-center gap-2">
            <span className="font-medium text-[var(--text-secondary)]">Header:</span>
            <input
              type="text"
              value={wordBody.headers[0] ?? ""}
              onChange={(e) =>
                updateActiveBody({ ...wordBody, headers: [e.target.value] }, true)
              }
              placeholder="Document header text..."
              className="flex-1 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1 text-xs"
            />
          </label>
          <label className="flex flex-1 items-center gap-2">
            <span className="font-medium text-[var(--text-secondary)]">Footer:</span>
            <input
              type="text"
              value={wordBody.footers[0] ?? ""}
              onChange={(e) =>
                updateActiveBody({ ...wordBody, footers: [e.target.value] }, true)
              }
              placeholder="Document footer text..."
              className="flex-1 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1 text-xs"
            />
          </label>
          <button
            type="button"
            onClick={() => setHeaderFooterOpen(false)}
            className="rounded border border-[var(--border-subtle)] px-2.5 py-1 text-xs hover:bg-[var(--bg-hover)]"
          >
            Done
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {outlineOpen && (
          <aside className="no-print flex w-56 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 overflow-y-auto">
            <div className="mb-2 flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <ListTree className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                Document Outline
              </span>
              <button type="button" onClick={() => setOutlineOpen(false)}>
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {headingsOutline.length === 0 ? (
              <div className="text-[11px] text-[var(--text-muted)]">
                Add H1, H2, or H3 headings to populate navigation outline.
              </div>
            ) : (
              <ul className="space-y-1">
                {headingsOutline.map((h) => (
                  <li
                    key={h.idx}
                    style={{ paddingLeft: `${(h.level - 1) * 10}px` }}
                    className="truncate rounded px-1.5 py-1 text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    {h.text}
                  </li>
                ))}
              </ul>
            )}
          </aside>
        )}

        {sourceMode ? (
          <div className="flex flex-1 flex-col p-4 overflow-hidden">
            <div className="mb-2 text-xs font-medium text-[var(--text-secondary)]">
              Raw Plain-Text / Markup Source Editor ({doc.format.toUpperCase()})
            </div>
            <textarea
              readOnly={doc.protection.is_read_only}
              value={rawSourceText}
              onChange={(e) => {
                const lines = e.target.value.split("\n");
                const nextBlocks: WordBlock[] = lines.map((line) => ({
                  kind: "paragraph",
                  origin_path: null,
                  dirty: true,
                  style_id: null,
                  heading_level: null,
                  alignment: null,
                  direction: "auto",
                  line_spacing: { line_multiple: 1.15, exact_pt: null },
                  space_before_pt: null,
                  space_after_pt: 4,
                  indent_left_pt: null,
                  indent_right_pt: null,
                  indent_first_line_pt: null,
                  list_info: null,
                  runs: [{ text: line, style: defaultRunStyle() }],
                }));
                updateActiveBody({ ...wordBody, blocks: nextBlocks }, true);
              }}
              className="flex-1 resize-none rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 font-mono text-xs leading-relaxed text-[var(--text-primary)] outline-none"
            />
          </div>
        ) : (
          <div className="print-canvas flex-1 overflow-auto px-8 py-6">
            {showRuler && (
              <HorizontalRuler
                widthMm={pageWidthMm}
                marginLeftMm={margins.left}
                marginRightMm={margins.right}
                scale={scale}
              />
            )}

            <div
              className="mx-auto"
              style={{
                width: `${scaledWidthPx}px`,
                minHeight: `${scaledHeightPx}px`,
              }}
            >
              <div
                ref={paperRef}
                className={`print-paper relative flex flex-col text-[#1d1d1f] ${
                  showMarks ? "word-show-marks" : ""
                }`}
                style={{
                  width: `${pageWidthPx}px`,
                  minHeight: `${pageHeightPx}px`,
                  transform: `scale(${scale})`,
                  transformOrigin: "top left",
                  boxShadow: "var(--shadow-paper)",
                  backgroundColor: wordBody.page_setup.page_color || "var(--bg-paper)",
                  paddingTop: `${margins.top * MM_TO_PX}px`,
                  paddingBottom: `${margins.bottom * MM_TO_PX}px`,
                  paddingLeft: `${margins.left * MM_TO_PX}px`,
                  paddingRight: `${margins.right * MM_TO_PX}px`,
                }}
              >
                {showMarks && (
                  <style>{`.word-show-marks .ProseMirror p::after { content: " \\00B6"; color: #94a3b8; font-size: 0.85em; }`}</style>
                )}

                {wordBody.page_setup.watermark_text && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden select-none">
                    <span className="-rotate-35 text-5xl font-bold tracking-widest text-slate-400/20 uppercase">
                      {wordBody.page_setup.watermark_text}
                    </span>
                  </div>
                )}

                {wordBody.headers.length > 0 && wordBody.headers.some((h) => h.trim()) && (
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

                <div
                  className="relative z-10 flex-1"
                  style={
                    wordBody.page_setup.columns > 1
                      ? {
                          columnCount: wordBody.page_setup.columns,
                          columnGap: "24pt",
                        }
                      : undefined
                  }
                >
                  <EditorContent editor={editor} />
                </div>

                {wordBody.footers.length > 0 && wordBody.footers.some((f) => f.trim()) && (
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
        )}
      </div>

      {statsModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Document Statistics"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="w-80 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-popover)]">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Word Count & Statistics</h3>
              <button type="button" onClick={() => setStatsModalOpen(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="grid grid-cols-2 gap-y-2 text-xs">
              <dt className="text-[var(--text-muted)]">Words</dt>
              <dd className="tabular-nums text-right font-semibold">{stats.words}</dd>
              <dt className="text-[var(--text-muted)]">Characters (with spaces)</dt>
              <dd className="tabular-nums text-right font-semibold">{stats.chars}</dd>
              <dt className="text-[var(--text-muted)]">Characters (no spaces)</dt>
              <dd className="tabular-nums text-right font-semibold">{stats.charsNoSpace}</dd>
              <dt className="text-[var(--text-muted)]">Paragraphs</dt>
              <dd className="tabular-nums text-right font-semibold">{stats.paragraphs}</dd>
              <dt className="text-[var(--text-muted)]">Estimated Reading Time</dt>
              <dd className="tabular-nums text-right font-semibold">{stats.readingMins} min</dd>
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}
