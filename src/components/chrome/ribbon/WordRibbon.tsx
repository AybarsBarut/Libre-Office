import { useState } from "react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDownAZ,
  ArrowUpZA,
  Bold,
  BookOpen,
  CalendarClock,
  CaseSensitive,
  ClipboardCopy,
  ClipboardPaste,
  Columns3,
  Eraser,
  FileCode2,
  FileText,
  Highlighter,
  ImagePlus,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  Link2Off,
  List,
  ListOrdered,
  ListTree,
  Minus,
  Paintbrush,
  PanelTop,
  Pilcrow,
  PilcrowLeft,
  PilcrowRight,
  Quote,
  Redo2,
  Ruler,
  Scissors,
  SeparatorHorizontal,
  Sigma,
  Strikethrough,
  Subscript,
  Superscript,
  Table2,
  Type,
  Underline,
  Undo2,
} from "lucide-react";
import { useWorkspaceStore, type RibbonTab } from "../../../store/workspace";
import {
  RibbonButton,
  RibbonColor,
  RibbonDivider,
  RibbonPopoverButton,
  RibbonSection,
  RibbonSelect,
} from "./primitives";
import type { WordBody } from "../../../types/document";

const FONT_FAMILIES = [
  "Calibri",
  "Segoe UI",
  "Arial",
  "Times New Roman",
  "Georgia",
  "Verdana",
  "Liberation Sans",
  "Tahoma",
  "Trebuchet MS",
  "Consolas",
  "Courier New",
].map((f) => ({ value: f, label: f }));

const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72].map((s) => ({
  value: String(s),
  label: `${s}`,
}));

const SPECIAL_SYMBOLS = [
  "§", "¶", "•", "–", "—", "©", "®", "™", "±", "≠", "≤", "≥", "×", "÷", "→", "←", "↔", "€", "₺", "£", "¥", "α", "β", "Δ", "π", "∑", "√", "∞",
];

type PagePreset = "A4" | "Letter" | "Legal" | "A3" | "A5";
const PAGE_DIMS: Record<PagePreset, { w: number; h: number }> = {
  A4: { w: 210, h: 297 },
  Letter: { w: 215.9, h: 279.4 },
  Legal: { w: 215.9, h: 355.6 },
  A3: { w: 297, h: 420 },
  A5: { w: 148, h: 210 },
};

function detectPagePreset(body: WordBody): PagePreset {
  const minD = Math.min(body.page_setup.width_mm, body.page_setup.height_mm);
  const maxD = Math.max(body.page_setup.width_mm, body.page_setup.height_mm);
  if (Math.abs(minD - 215.9) < 2 && Math.abs(maxD - 355.6) < 2) return "Legal";
  if (Math.abs(minD - 215.9) < 2) return "Letter";
  if (Math.abs(minD - 297) < 2) return "A3";
  if (Math.abs(minD - 148) < 2) return "A5";
  return "A4";
}

export function WordRibbon({ tab }: { tab: RibbonTab }) {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const updateActiveBody = useWorkspaceStore((s) => s.updateActiveBody);
  const editorActions = useWorkspaceStore((s) => s.editorActions);
  const editorState = useWorkspaceStore((s) => s.editorState);

  const [linkUrl, setLinkUrl] = useState("https://");
  const [linkText, setLinkText] = useState("");
  const [tableRows, setTableRows] = useState(3);
  const [tableCols, setTableCols] = useState(3);
  const [watermarkInput, setWatermarkInput] = useState("");
  const [citeAuthor, setCiteAuthor] = useState("Author (2026)");
  const [citeTitle, setCiteTitle] = useState("Reference Title");

  const activeDoc = tabs.find((x) => x.id === activeTabId)?.doc ?? null;
  if (!activeDoc || activeDoc.body.type !== "word") return null;

  const wordBody = activeDoc.body;
  const readOnly = activeDoc.protection.is_read_only;
  const run = (key: string, arg?: unknown) => editorActions[key]?.(arg);
  const boolState = (key: string) => Boolean(editorState[key]);
  const strState = (key: string, fallback: string) =>
    typeof editorState[key] === "string" && editorState[key] ? String(editorState[key]) : fallback;

  const currentFont = strState("word.fontFamily", "Calibri");
  const currentSize = strState("word.fontSize", "11");
  const currentColor = strState("word.color", "#1d1d1f");
  const currentHighlight = strState("word.highlight", "#fde047");
  const inTable = boolState("word.inTable");
  const hasImage = boolState("word.hasImage");

  const handlePageSize = (preset: PagePreset) => {
    const dims = PAGE_DIMS[preset];
    const isLand = wordBody.page_setup.orientation === "landscape";
    updateActiveBody({
      ...wordBody,
      page_setup: {
        ...wordBody.page_setup,
        width_mm: isLand ? dims.h : dims.w,
        height_mm: isLand ? dims.w : dims.h,
      },
    });
  };

  const handleOrientation = (orientation: "portrait" | "landscape") => {
    const minD = Math.min(wordBody.page_setup.width_mm, wordBody.page_setup.height_mm);
    const maxD = Math.max(wordBody.page_setup.width_mm, wordBody.page_setup.height_mm);
    updateActiveBody({
      ...wordBody,
      page_setup: {
        ...wordBody.page_setup,
        orientation,
        width_mm: orientation === "landscape" ? maxD : minD,
        height_mm: orientation === "landscape" ? minD : maxD,
      },
    });
  };

  const handleMargins = (preset: "normal" | "narrow" | "moderate" | "wide") => {
    const margins =
      preset === "narrow"
        ? { top: 12.7, bottom: 12.7, left: 12.7, right: 12.7 }
        : preset === "moderate"
          ? { top: 25.4, bottom: 25.4, left: 19.1, right: 19.1 }
          : preset === "wide"
            ? { top: 25.4, bottom: 25.4, left: 50.8, right: 50.8 }
            : { top: 25.4, bottom: 25.4, left: 25.4, right: 25.4 };
    updateActiveBody({
      ...wordBody,
      page_setup: { ...wordBody.page_setup, margins_mm: margins },
    });
  };

  if (tab === "home") {
    return (
      <>
        <RibbonSection title="Clipboard">
          <RibbonButton label="Undo" iconOnly compact icon={<Undo2 size={13} />} disabled={readOnly} onClick={() => run("word.undo")} />
          <RibbonButton label="Redo" iconOnly compact icon={<Redo2 size={13} />} disabled={readOnly} onClick={() => run("word.redo")} />
          <RibbonButton label="Cut" iconOnly compact icon={<Scissors size={13} />} disabled={readOnly} onClick={() => run("word.cut")} />
          <RibbonButton label="Copy" iconOnly compact icon={<ClipboardCopy size={13} />} onClick={() => run("word.copy")} />
          <RibbonButton label="Paste Plain" iconOnly compact icon={<ClipboardPaste size={13} />} disabled={readOnly} onClick={() => run("word.pastePlain")} />
          <RibbonButton
            label="Format Painter"
            compact
            icon={<Paintbrush size={13} />}
            active={boolState("word.formatPainter")}
            disabled={readOnly}
            onClick={() => run("word.formatPainter")}
          />
        </RibbonSection>

        <RibbonSection title="Font">
          <RibbonSelect
            label="Font Family"
            value={currentFont}
            options={FONT_FAMILIES}
            width="112px"
            disabled={readOnly}
            onChange={(v) => run("word.fontFamily", v)}
          />
          <RibbonSelect
            label="Font Size"
            value={currentSize}
            options={FONT_SIZES}
            width="52px"
            disabled={readOnly}
            onChange={(v) => run("word.fontSize", Number(v))}
          />
          <RibbonButton label="Grow Font" compact icon={<span className="text-[11px] font-bold">A+</span>} disabled={readOnly} onClick={() => run("word.growFont")} />
          <RibbonButton label="Shrink Font" compact icon={<span className="text-[11px] font-bold">A-</span>} disabled={readOnly} onClick={() => run("word.shrinkFont")} />
          <RibbonButton label="Bold" iconOnly compact icon={<Bold size={13} />} active={boolState("word.bold")} disabled={readOnly} onClick={() => run("word.bold")} />
          <RibbonButton label="Italic" iconOnly compact icon={<Italic size={13} />} active={boolState("word.italic")} disabled={readOnly} onClick={() => run("word.italic")} />
          <RibbonButton label="Underline" iconOnly compact icon={<Underline size={13} />} active={boolState("word.underline")} disabled={readOnly} onClick={() => run("word.underline")} />
          <RibbonButton label="Strikethrough" iconOnly compact icon={<Strikethrough size={13} />} active={boolState("word.strike")} disabled={readOnly} onClick={() => run("word.strike")} />
          <RibbonButton label="Subscript" iconOnly compact icon={<Subscript size={13} />} active={boolState("word.subscript")} disabled={readOnly} onClick={() => run("word.subscript")} />
          <RibbonButton label="Superscript" iconOnly compact icon={<Superscript size={13} />} active={boolState("word.superscript")} disabled={readOnly} onClick={() => run("word.superscript")} />
          <RibbonColor label="Text Color" compact value={currentColor} disabled={readOnly} onChange={(c) => run("word.color", c)} />
          <RibbonColor label="Highlight" compact value={currentHighlight} disabled={readOnly} onChange={(c) => run("word.highlight", c)} />
          <RibbonPopoverButton label="Aa" icon={<CaseSensitive size={13} />} disabled={readOnly}>
            {(close) => (
              <div className="flex flex-col gap-1 text-[11px]">
                <div className="font-semibold text-[var(--text-muted)] mb-1">Change Case</div>
                {[
                  { id: "upper", label: "UPPERCASE" },
                  { id: "lower", label: "lowercase" },
                  { id: "title", label: "Title Case" },
                  { id: "sentence", label: "Sentence case" },
                ].map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      run("word.changeCase", c.id);
                      close();
                    }}
                    className="rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            )}
          </RibbonPopoverButton>
          <RibbonButton label="Clear Formatting" iconOnly compact icon={<Eraser size={13} />} disabled={readOnly} onClick={() => run("word.clearFormatting")} />
        </RibbonSection>

        <RibbonSection title="Paragraph">
          <RibbonButton label="Bullet List" iconOnly compact icon={<List size={13} />} active={boolState("word.bulletList")} disabled={readOnly} onClick={() => run("word.bulletList")} />
          <RibbonButton label="Numbered List" iconOnly compact icon={<ListOrdered size={13} />} active={boolState("word.orderedList")} disabled={readOnly} onClick={() => run("word.orderedList")} />
          <RibbonButton label="Decrease Indent" iconOnly compact icon={<IndentDecrease size={13} />} disabled={readOnly} onClick={() => run("word.outdent")} />
          <RibbonButton label="Increase Indent" iconOnly compact icon={<IndentIncrease size={13} />} disabled={readOnly} onClick={() => run("word.indent")} />
          <RibbonButton label="Align Left" iconOnly compact icon={<AlignLeft size={13} />} active={strState("word.align", "left") === "left"} disabled={readOnly} onClick={() => run("word.align", "left")} />
          <RibbonButton label="Align Center" iconOnly compact icon={<AlignCenter size={13} />} active={strState("word.align", "left") === "center"} disabled={readOnly} onClick={() => run("word.align", "center")} />
          <RibbonButton label="Align Right" iconOnly compact icon={<AlignRight size={13} />} active={strState("word.align", "left") === "right"} disabled={readOnly} onClick={() => run("word.align", "right")} />
          <RibbonButton label="Justify" iconOnly compact icon={<AlignJustify size={13} />} active={strState("word.align", "left") === "justify"} disabled={readOnly} onClick={() => run("word.align", "justify")} />
          <RibbonSelect
            label="Line Spacing"
            value={strState("word.lineSpacing", "1.15")}
            options={[
              { value: "1", label: "1.0x" },
              { value: "1.15", label: "1.15x" },
              { value: "1.5", label: "1.5x" },
              { value: "2", label: "2.0x" },
            ]}
            width="58px"
            disabled={readOnly}
            onChange={(v) => run("word.lineSpacing", Number(v))}
          />
          <RibbonButton label="LTR" iconOnly compact icon={<PilcrowRight size={13} />} disabled={readOnly} onClick={() => run("word.dir", "ltr")} />
          <RibbonButton label="RTL" iconOnly compact icon={<PilcrowLeft size={13} />} disabled={readOnly} onClick={() => run("word.dir", "rtl")} />
          <RibbonButton label="Sort A-Z" iconOnly compact icon={<ArrowDownAZ size={13} />} disabled={readOnly} onClick={() => run("word.sortParas", "asc")} />
          <RibbonButton label="Sort Z-A" iconOnly compact icon={<ArrowUpZA size={13} />} disabled={readOnly} onClick={() => run("word.sortParas", "desc")} />
          <RibbonButton label="Formatting Marks" iconOnly compact icon={<Pilcrow size={13} />} active={boolState("word.showMarks")} onClick={() => run("word.toggleMarks")} />
        </RibbonSection>

        <RibbonSection title="Styles">
          <RibbonButton label="Body" compact active={!boolState("word.h1") && !boolState("word.h2") && !boolState("word.h3")} disabled={readOnly} onClick={() => run("word.heading", 0)} />
          <RibbonButton label="H1" compact active={boolState("word.h1")} disabled={readOnly} onClick={() => run("word.heading", 1)} />
          <RibbonButton label="H2" compact active={boolState("word.h2")} disabled={readOnly} onClick={() => run("word.heading", 2)} />
          <RibbonButton label="H3" compact active={boolState("word.h3")} disabled={readOnly} onClick={() => run("word.heading", 3)} />
          <RibbonButton label="Quote" iconOnly compact icon={<Quote size={13} />} active={boolState("word.blockquote")} disabled={readOnly} onClick={() => run("word.blockquote")} />
          <RibbonButton label="Code" iconOnly compact icon={<FileCode2 size={13} />} active={boolState("word.codeBlock")} disabled={readOnly} onClick={() => run("word.codeBlock")} />
        </RibbonSection>

        <RibbonSection title="Text Tools">
          <RibbonButton
            label={boolState("word.sourceMode") ? "Rich View" : "Raw Source"}
            compact
            icon={<FileText size={13} />}
            active={boolState("word.sourceMode")}
            onClick={() => run("word.toggleSourceMode")}
          />
          <RibbonPopoverButton label="Clean Text" icon={<Highlighter size={13} />} disabled={readOnly}>
            {(close) => (
              <div className="flex flex-col gap-1 text-[11px]">
                <button type="button" onClick={() => { run("word.textTransform", "trim"); close(); }} className="rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)]">Trim Line Whitespace</button>
                <button type="button" onClick={() => { run("word.textTransform", "remove_empty"); close(); }} className="rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)]">Remove Empty Lines</button>
                <button type="button" onClick={() => { run("word.textTransform", "dedupe"); close(); }} className="rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)]">Remove Duplicate Lines</button>
                <button type="button" onClick={() => { run("word.textTransform", "pretty_json"); close(); }} className="rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)]">Pretty-Print JSON</button>
                <button type="button" onClick={() => { run("word.textTransform", "minify_json"); close(); }} className="rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)]">Minify JSON</button>
              </div>
            )}
          </RibbonPopoverButton>
        </RibbonSection>
      </>
    );
  }

  if (tab === "insert") {
    return (
      <>
        <RibbonSection title="Tables">
          <RibbonPopoverButton label="Insert Table" icon={<Table2 size={13} />} disabled={readOnly}>
            {(close) => (
              <div className="space-y-2 text-[11px]">
                <div className="font-semibold text-[var(--text-primary)]">Table Dimensions</div>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1">
                    <span>Rows</span>
                    <input type="number" min={1} max={20} value={tableRows} onChange={(e) => setTableRows(Math.max(1, Number(e.target.value) || 1))} className="w-14 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-1.5 py-0.5" />
                  </label>
                  <label className="flex items-center gap-1">
                    <span>Cols</span>
                    <input type="number" min={1} max={12} value={tableCols} onChange={(e) => setTableCols(Math.max(1, Number(e.target.value) || 1))} className="w-14 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-1.5 py-0.5" />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    run("word.insertTable", { rows: tableRows, cols: tableCols });
                    close();
                  }}
                  className="w-full rounded bg-[var(--accent-primary)] py-1 text-white font-medium"
                >
                  Insert {tableRows} x {tableCols} Table
                </button>
              </div>
            )}
          </RibbonPopoverButton>

          {inTable && (
            <>
              <RibbonButton label="+Row" compact disabled={readOnly} onClick={() => run("word.tableOp", "addRowAfter")} />
              <RibbonButton label="-Row" compact disabled={readOnly} onClick={() => run("word.tableOp", "deleteRow")} />
              <RibbonButton label="+Col" compact disabled={readOnly} onClick={() => run("word.tableOp", "addColAfter")} />
              <RibbonButton label="-Col" compact disabled={readOnly} onClick={() => run("word.tableOp", "deleteCol")} />
              <RibbonButton label="Merge" compact disabled={readOnly} onClick={() => run("word.tableOp", "mergeCells")} />
              <RibbonButton label="Split" compact disabled={readOnly} onClick={() => run("word.tableOp", "splitCell")} />
              <RibbonColor label="Cell Fill" compact value="#f1f5f9" disabled={readOnly} onChange={(c) => run("word.tableCellBg", c)} />
              <RibbonButton label="Delete Table" compact tone="danger" disabled={readOnly} onClick={() => run("word.tableOp", "deleteTable")} />
            </>
          )}
        </RibbonSection>

        <RibbonSection title="Media & Links">
          <RibbonButton label="Insert Image" icon={<ImagePlus size={13} />} disabled={readOnly} onClick={() => run("word.pickImage")} />
          {hasImage && (
            <RibbonSelect
              label="Image Width"
              value="50"
              options={[
                { value: "25", label: "Img 25%" },
                { value: "50", label: "Img 50%" },
                { value: "75", label: "Img 75%" },
                { value: "100", label: "Img 100%" },
              ]}
              width="78px"
              disabled={readOnly}
              onChange={(w) => run("word.resizeImage", Number(w))}
            />
          )}
          <RibbonPopoverButton label="Hyperlink" icon={<Link2 size={13} />} disabled={readOnly}>
            {(close) => (
              <div className="space-y-2 text-[11px] w-64">
                <div className="font-semibold text-[var(--text-primary)]">Insert / Edit Hyperlink</div>
                <input
                  type="text"
                  value={linkText}
                  onChange={(e) => setLinkText(e.target.value)}
                  placeholder="Display text (optional if selected)"
                  className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1"
                />
                <input
                  type="url"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://example.com"
                  className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1"
                />
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      run("word.setLink", { url: linkUrl, text: linkText });
                      close();
                    }}
                    className="flex-1 rounded bg-[var(--accent-primary)] py-1 text-white font-medium"
                  >
                    Apply Link
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      run("word.unsetLink");
                      close();
                    }}
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-strong)] px-2 py-1"
                  >
                    <Link2Off size={12} /> Remove
                  </button>
                </div>
              </div>
            )}
          </RibbonPopoverButton>
        </RibbonSection>

        <RibbonSection title="Breaks & Header/Footer">
          <RibbonButton label="Header & Footer" icon={<PanelTop size={13} />} disabled={readOnly} onClick={() => run("word.toggleHeaderFooter")} />
          <RibbonButton label="Page Break" icon={<SeparatorHorizontal size={13} />} disabled={readOnly} onClick={() => run("word.pageBreak")} />
          <RibbonButton label="Horizontal Rule" icon={<Minus size={13} />} disabled={readOnly} onClick={() => run("word.hr")} />
        </RibbonSection>

        <RibbonSection title="Text & Symbols">
          <RibbonButton label="Date/Time" icon={<CalendarClock size={13} />} disabled={readOnly} onClick={() => run("word.insertDateTime")} />
          <RibbonPopoverButton label="Symbols" icon={<Sigma size={13} />} disabled={readOnly}>
            {(close) => (
              <div className="grid grid-cols-7 gap-1 w-56">
                {SPECIAL_SYMBOLS.map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => {
                      run("word.insertText", sym);
                      close();
                    }}
                    className="rounded border border-[var(--border-subtle)] py-1 text-center text-[13px] hover:bg-[var(--bg-hover)]"
                  >
                    {sym}
                  </button>
                ))}
              </div>
            )}
          </RibbonPopoverButton>
        </RibbonSection>
      </>
    );
  }

  if (tab === "layout") {
    return (
      <>
        <RibbonSection title="Page Setup">
          <RibbonSelect
            label="Page Size"
            value={detectPagePreset(wordBody)}
            options={["A4", "Letter", "Legal", "A3", "A5"].map((p) => ({ value: p, label: p }))}
            width="76px"
            disabled={readOnly}
            onChange={(v) => handlePageSize(v as PagePreset)}
          />
          <RibbonButton label="Portrait" compact active={wordBody.page_setup.orientation === "portrait"} disabled={readOnly} onClick={() => handleOrientation("portrait")} />
          <RibbonButton label="Landscape" compact active={wordBody.page_setup.orientation === "landscape"} disabled={readOnly} onClick={() => handleOrientation("landscape")} />
          <RibbonSelect
            label="Margins"
            value="normal"
            options={[
              { value: "normal", label: "Margins: Normal" },
              { value: "narrow", label: "Margins: Narrow" },
              { value: "moderate", label: "Margins: Moderate" },
              { value: "wide", label: "Margins: Wide" },
            ]}
            width="124px"
            disabled={readOnly}
            onChange={(v) => handleMargins(v as "normal" | "narrow" | "moderate" | "wide")}
          />
          <RibbonSelect
            label="Columns"
            value={String(wordBody.page_setup.columns || 1)}
            options={[
              { value: "1", label: "1 Column" },
              { value: "2", label: "2 Columns" },
              { value: "3", label: "3 Columns" },
            ]}
            width="92px"
            disabled={readOnly}
            onChange={(v) =>
              updateActiveBody({
                ...wordBody,
                page_setup: { ...wordBody.page_setup, columns: Number(v) || 1 },
              })
            }
          />
        </RibbonSection>

        <RibbonSection title="Page Background">
          <RibbonColor
            label="Page Color"
            value={wordBody.page_setup.page_color || "#ffffff"}
            disabled={readOnly}
            onChange={(c) =>
              updateActiveBody({
                ...wordBody,
                page_setup: { ...wordBody.page_setup, page_color: c },
              })
            }
          />
          <RibbonPopoverButton label="Watermark" icon={<Columns3 size={13} />} disabled={readOnly}>
            {(close) => (
              <div className="space-y-2 text-[11px] w-56">
                <div className="font-semibold">Page Watermark</div>
                <div className="flex flex-wrap gap-1">
                  {["CONFIDENTIAL", "DRAFT", "INTERNAL", ""].map((preset) => (
                    <button
                      key={preset || "none"}
                      type="button"
                      onClick={() => {
                        updateActiveBody({
                          ...wordBody,
                          page_setup: { ...wordBody.page_setup, watermark_text: preset || null },
                        });
                        close();
                      }}
                      className="rounded border border-[var(--border-subtle)] px-2 py-0.5 hover:bg-[var(--bg-hover)]"
                    >
                      {preset || "Remove"}
                    </button>
                  ))}
                </div>
                <div className="flex gap-1">
                  <input
                    type="text"
                    value={watermarkInput}
                    onChange={(e) => setWatermarkInput(e.target.value)}
                    placeholder="Custom watermark..."
                    className="min-w-0 flex-1 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      updateActiveBody({
                        ...wordBody,
                        page_setup: { ...wordBody.page_setup, watermark_text: watermarkInput.trim() || null },
                      });
                      close();
                    }}
                    className="rounded bg-[var(--accent-primary)] px-2 py-1 text-white"
                  >
                    Set
                  </button>
                </div>
              </div>
            )}
          </RibbonPopoverButton>
        </RibbonSection>
      </>
    );
  }

  if (tab === "references") {
    return (
      <>
        <RibbonSection title="Table of Contents">
          <RibbonButton
            label="Insert Auto TOC"
            icon={<ListTree size={13} />}
            disabled={readOnly}
            onClick={() => run("word.insertToc")}
          />
        </RibbonSection>
        <RibbonSection title="Footnotes & Citations">
          <RibbonButton
            label="Insert Footnote"
            icon={<Type size={13} />}
            disabled={readOnly}
            onClick={() => run("word.insertFootnote")}
          />
          <RibbonPopoverButton label="Insert Citation" icon={<BookOpen size={13} />} disabled={readOnly}>
            {(close) => (
              <div className="space-y-2 text-[11px] w-60">
                <div className="font-semibold">APA / ISO Citation</div>
                <input
                  type="text"
                  value={citeAuthor}
                  onChange={(e) => setCiteAuthor(e.target.value)}
                  placeholder="Author (Year)"
                  className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1"
                />
                <input
                  type="text"
                  value={citeTitle}
                  onChange={(e) => setCiteTitle(e.target.value)}
                  placeholder="Source title"
                  className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1"
                />
                <button
                  type="button"
                  onClick={() => {
                    run("word.insertCitation", { author: citeAuthor, title: citeTitle });
                    close();
                  }}
                  className="w-full rounded bg-[var(--accent-primary)] py-1 text-white font-medium"
                >
                  Insert Citation
                </button>
              </div>
            )}
          </RibbonPopoverButton>
        </RibbonSection>
      </>
    );
  }

  if (tab === "view") {
    return (
      <RibbonSection title="Document Views">
        <RibbonButton
          label="Navigation Outline"
          icon={<ListTree size={13} />}
          active={boolState("word.outlineOpen")}
          onClick={() => run("word.toggleOutline")}
        />
        <RibbonButton
          label="Ruler"
          icon={<Ruler size={13} />}
          active={boolState("word.showRuler")}
          onClick={() => run("word.toggleRuler")}
        />
        <RibbonButton
          label="Formatting Marks"
          icon={<Pilcrow size={13} />}
          active={boolState("word.showMarks")}
          onClick={() => run("word.toggleMarks")}
        />
        <RibbonButton
          label="Raw Source Mode"
          icon={<FileCode2 size={13} />}
          active={boolState("word.sourceMode")}
          onClick={() => run("word.toggleSourceMode")}
        />
        <RibbonDivider />
        <RibbonButton
          label="Word Count & Stats"
          icon={<FileText size={13} />}
          onClick={() => run("word.showStats")}
        />
      </RibbonSection>
    );
  }

  return null;
}
