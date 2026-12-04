import { useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownAZ,
  ArrowUpZA,
  BarChart3,
  Bold,
  Bookmark,
  Calculator,
  CheckSquare,
  ClipboardCopy,
  ClipboardPaste,
  Columns,
  DollarSign,
  Eraser,
  Eye,
  FileSpreadsheet,
  Filter,
  GitBranch,
  Grid,
  Hash,
  Italic,
  Layers,
  Link2,
  Merge,
  MessageSquarePlus,
  Paintbrush,
  PanelTop,
  Percent,
  Plus,
  Redo2,
  Rows,
  Scissors,
  ShieldCheck,
  Sigma,
  Sparkles,
  Strikethrough,
  Table2,
  Target,
  Trash2,
  TrendingUp,
  Underline,
  Undo2,
  WrapText,
} from "lucide-react";
import { useWorkspaceStore, type RibbonTab } from "../../../store/workspace";
import {
  RibbonButton,
  RibbonColor,
  RibbonPopoverButton,
  RibbonSection,
  RibbonSelect,
} from "./primitives";

const FONT_FAMILIES = [
  "Calibri",
  "Segoe UI",
  "Arial",
  "Consolas",
  "Times New Roman",
  "Verdana",
].map((f) => ({ value: f, label: f }));

const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24].map((s) => ({
  value: String(s),
  label: `${s}`,
}));

export function SpreadsheetRibbon({ tab }: { tab: RibbonTab }) {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const editorActions = useWorkspaceStore((s) => s.editorActions);
  const editorState = useWorkspaceStore((s) => s.editorState);

  const [linkUrl, setLinkUrl] = useState("https://");
  const [commentText, setCommentText] = useState("");

  const activeDoc = tabs.find((x) => x.id === activeTabId)?.doc ?? null;
  if (!activeDoc || activeDoc.body.type !== "spreadsheet") return null;

  const readOnly = activeDoc.protection.is_read_only;
  const run = (key: string, arg?: unknown) => editorActions[key]?.(arg);
  const boolState = (key: string) => Boolean(editorState[key]);
  const strState = (key: string, fallback: string) =>
    typeof editorState[key] === "string" && editorState[key] ? String(editorState[key]) : fallback;

  if (tab === "home") {
    return (
      <>
        <RibbonSection title="Clipboard">
          <RibbonButton label="Undo" iconOnly compact icon={<Undo2 size={13} />} disabled={readOnly} onClick={() => run("sheet.undo")} />
          <RibbonButton label="Redo" iconOnly compact icon={<Redo2 size={13} />} disabled={readOnly} onClick={() => run("sheet.redo")} />
          <RibbonButton label="Cut" iconOnly compact icon={<Scissors size={13} />} disabled={readOnly} onClick={() => run("sheet.cut")} />
          <RibbonButton label="Copy" iconOnly compact icon={<ClipboardCopy size={13} />} onClick={() => run("sheet.copy")} />
          <RibbonButton label="Paste" iconOnly compact icon={<ClipboardPaste size={13} />} disabled={readOnly} onClick={() => run("sheet.paste")} />
          <RibbonButton label="Paste Values" compact disabled={readOnly} onClick={() => run("sheet.pasteValues")} />
          <RibbonButton
            label="Painter"
            compact
            icon={<Paintbrush size={13} />}
            active={boolState("sheet.formatPainter")}
            disabled={readOnly}
            onClick={() => run("sheet.formatPainter")}
          />
        </RibbonSection>

        <RibbonSection title="Font & Borders">
          <RibbonSelect
            label="Font"
            value={strState("sheet.fontFamily", "Calibri")}
            options={FONT_FAMILIES}
            width="92px"
            disabled={readOnly}
            onChange={(v) => run("sheet.fontFamily", v)}
          />
          <RibbonSelect
            label="Size"
            value={strState("sheet.fontSize", "11")}
            options={FONT_SIZES}
            width="48px"
            disabled={readOnly}
            onChange={(v) => run("sheet.fontSize", Number(v))}
          />
          <RibbonButton label="Bold" iconOnly compact icon={<Bold size={13} />} active={boolState("sheet.bold")} disabled={readOnly} onClick={() => run("sheet.bold")} />
          <RibbonButton label="Italic" iconOnly compact icon={<Italic size={13} />} active={boolState("sheet.italic")} disabled={readOnly} onClick={() => run("sheet.italic")} />
          <RibbonButton label="Underline" iconOnly compact icon={<Underline size={13} />} active={boolState("sheet.underline")} disabled={readOnly} onClick={() => run("sheet.underline")} />
          <RibbonButton label="Strike" iconOnly compact icon={<Strikethrough size={13} />} active={boolState("sheet.strike")} disabled={readOnly} onClick={() => run("sheet.strike")} />
          <RibbonColor label="Fill" compact value={strState("sheet.bgColor", "#ffffff")} disabled={readOnly} onChange={(c) => run("sheet.bgColor", c)} />
          <RibbonColor label="Text" compact value={strState("sheet.textColor", "#1d1d1f")} disabled={readOnly} onChange={(c) => run("sheet.textColor", c)} />
          <RibbonSelect
            label="Borders"
            value={strState("sheet.border", "none")}
            options={[
              { value: "none", label: "No Border" },
              { value: "all", label: "All Borders" },
              { value: "outside", label: "Outside" },
              { value: "thick", label: "Thick Box" },
              { value: "bottom", label: "Bottom" },
              { value: "top_bottom", label: "Total Double" },
            ]}
            width="96px"
            disabled={readOnly}
            onChange={(v) => run("sheet.border", v)}
          />
        </RibbonSection>

        <RibbonSection title="Alignment">
          <RibbonButton label="Left" iconOnly compact icon={<AlignLeft size={13} />} active={strState("sheet.align", "left") === "left"} disabled={readOnly} onClick={() => run("sheet.align", "left")} />
          <RibbonButton label="Center" iconOnly compact icon={<AlignCenter size={13} />} active={strState("sheet.align", "left") === "center"} disabled={readOnly} onClick={() => run("sheet.align", "center")} />
          <RibbonButton label="Right" iconOnly compact icon={<AlignRight size={13} />} active={strState("sheet.align", "left") === "right"} disabled={readOnly} onClick={() => run("sheet.align", "right")} />
          <RibbonButton label="Wrap" iconOnly compact icon={<WrapText size={13} />} active={boolState("sheet.wrapText")} disabled={readOnly} onClick={() => run("sheet.wrapText")} />
          <RibbonButton label="Merge" compact icon={<Merge size={13} />} disabled={readOnly} onClick={() => run("sheet.mergeToggle")} />
        </RibbonSection>

        <RibbonSection title="Number">
          <RibbonSelect
            label="Number Format"
            value={strState("sheet.numFmt", "general")}
            options={[
              { value: "general", label: "General" },
              { value: "number", label: "Number (1,234.00)" },
              { value: "currency_try", label: "Currency (TRY)" },
              { value: "currency_usd", label: "Currency ($)" },
              { value: "currency_eur", label: "Currency (€)" },
              { value: "accounting", label: "Accounting" },
              { value: "percent", label: "Percent (%)" },
              { value: "scientific", label: "Scientific" },
              { value: "date", label: "Date (ISO)" },
            ]}
            width="116px"
            disabled={readOnly}
            onChange={(v) => run("sheet.numFmt", v)}
          />
          <RibbonButton label="Currency" iconOnly compact icon={<DollarSign size={13} />} disabled={readOnly} onClick={() => run("sheet.numFmt", "currency_usd")} />
          <RibbonButton label="Percent" iconOnly compact icon={<Percent size={13} />} disabled={readOnly} onClick={() => run("sheet.numFmt", "percent")} />
          <RibbonButton label="Comma" iconOnly compact icon={<Hash size={13} />} disabled={readOnly} onClick={() => run("sheet.numFmt", "number")} />
          <RibbonButton label=".00+" compact disabled={readOnly} onClick={() => run("sheet.decimals", 1)} />
          <RibbonButton label=".0-" compact disabled={readOnly} onClick={() => run("sheet.decimals", -1)} />
        </RibbonSection>

        <RibbonSection title="Styles & Cells">
          <RibbonButton label="Cond. Format" compact icon={<Sparkles size={13} />} disabled={readOnly} onClick={() => run("sheet.openModal", "cond")} />
          <RibbonPopoverButton label="Format Table" icon={<Table2 size={13} />} disabled={readOnly}>
            {(close) => (
              <div className="flex flex-col gap-1 text-[11px] w-44">
                <button type="button" onClick={() => { run("sheet.formatAsTable", "ocean"); close(); }} className="rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)]">Ocean Blue Banded</button>
                <button type="button" onClick={() => { run("sheet.formatAsTable", "emerald"); close(); }} className="rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)]">Emerald Green Banded</button>
                <button type="button" onClick={() => { run("sheet.formatAsTable", "slate"); close(); }} className="rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)]">Slate Mono Banded</button>
              </div>
            )}
          </RibbonPopoverButton>
          <RibbonPopoverButton label="Cell Styles" icon={<Layers size={13} />} disabled={readOnly}>
            {(close) => (
              <div className="grid grid-cols-2 gap-1 text-[11px] w-48">
                {[
                  { id: "good", label: "Good", cls: "bg-emerald-100 text-emerald-800" },
                  { id: "bad", label: "Bad", cls: "bg-rose-100 text-rose-800" },
                  { id: "neutral", label: "Neutral", cls: "bg-amber-100 text-amber-800" },
                  { id: "heading", label: "Heading", cls: "bg-slate-800 text-white" },
                  { id: "total", label: "Total", cls: "bg-slate-100 font-bold" },
                  { id: "calc", label: "Calculation", cls: "bg-blue-50 text-blue-700" },
                ].map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      run("sheet.cellStylePreset", st.id);
                      close();
                    }}
                    className={`rounded px-2 py-1 text-left ${st.cls}`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            )}
          </RibbonPopoverButton>
          <RibbonButton label="+Row" compact icon={<Rows size={12} />} disabled={readOnly} onClick={() => run("sheet.insertRow")} />
          <RibbonButton label="-Row" compact disabled={readOnly} onClick={() => run("sheet.deleteRow")} />
          <RibbonButton label="+Col" compact icon={<Columns size={12} />} disabled={readOnly} onClick={() => run("sheet.insertCol")} />
          <RibbonButton label="-Col" compact disabled={readOnly} onClick={() => run("sheet.deleteCol")} />
          <RibbonButton label="AutoSum" compact icon={<Sigma size={13} />} disabled={readOnly} onClick={() => run("sheet.quickSum")} />
          <RibbonButton label="Fill Down" compact disabled={readOnly} onClick={() => run("sheet.fillDown")} />
          <RibbonButton label="Clear" iconOnly compact icon={<Eraser size={13} />} disabled={readOnly} onClick={() => run("sheet.clearRange")} />
        </RibbonSection>
      </>
    );
  }

  if (tab === "insert") {
    return (
      <>
        <RibbonSection title="Tables & Pivots">
          <RibbonButton label="New Sheet" icon={<FileSpreadsheet size={13} />} disabled={readOnly} onClick={() => run("sheet.addSheet")} />
          <RibbonButton label="Pivot Table" icon={<Table2 size={13} />} disabled={readOnly} onClick={() => run("sheet.openModal", "pivot")} />
        </RibbonSection>
        <RibbonSection title="Charts & Sparklines">
          <RibbonButton label="Insert Chart" icon={<BarChart3 size={13} />} disabled={readOnly} onClick={() => run("sheet.openModal", "chart")} />
          <RibbonButton label="Sparkline" icon={<TrendingUp size={13} />} disabled={readOnly} onClick={() => run("sheet.insertSparkline")} />
        </RibbonSection>
        <RibbonSection title="Links & Comments">
          <RibbonPopoverButton label="Cell Link" icon={<Link2 size={13} />} disabled={readOnly}>
            {(close) => (
              <div className="space-y-2 text-[11px] w-56">
                <input type="url" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://..." className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1" />
                <button type="button" onClick={() => { run("sheet.setLink", linkUrl); close(); }} className="w-full rounded bg-[var(--accent-primary)] py-1 text-white">Attach Link</button>
              </div>
            )}
          </RibbonPopoverButton>
          <RibbonPopoverButton label="Cell Note" icon={<MessageSquarePlus size={13} />} disabled={readOnly}>
            {(close) => (
              <div className="space-y-2 text-[11px] w-56">
                <textarea rows={2} value={commentText} onChange={(e) => setCommentText(e.target.value)} placeholder="Add cell note..." className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1" />
                <button type="button" onClick={() => { run("sheet.setComment", commentText); close(); }} className="w-full rounded bg-[var(--accent-primary)] py-1 text-white">Save Note</button>
              </div>
            )}
          </RibbonPopoverButton>
        </RibbonSection>
      </>
    );
  }

  if (tab === "layout") {
    return (
      <RibbonSection title="Sheet Layout & Panes">
        <RibbonButton label="Freeze Top Row" icon={<PanelTop size={13} />} onClick={() => run("sheet.freeze", "top_row")} />
        <RibbonButton label="Freeze First Col" icon={<Columns size={13} />} onClick={() => run("sheet.freeze", "first_col")} />
        <RibbonButton label="Freeze at Selection" icon={<Plus size={13} />} onClick={() => run("sheet.freeze", "selection")} />
        <RibbonButton label="Unfreeze" onClick={() => run("sheet.freeze", "none")} />
        <RibbonButton label="AutoFit Cols" onClick={() => run("sheet.autoFitCols")} />
      </RibbonSection>
    );
  }

  if (tab === "formulas") {
    return (
      <>
        <RibbonSection title="Function Library">
          <RibbonButton label="Insert Function (fx)" icon={<Calculator size={13} />} disabled={readOnly} onClick={() => run("sheet.openModal", "fx")} />
          <RibbonButton label="AutoSum" icon={<Sigma size={13} />} disabled={readOnly} onClick={() => run("sheet.quickSum")} />
          <RibbonButton label="Named Ranges" icon={<Bookmark size={13} />} disabled={readOnly} onClick={() => run("sheet.openModal", "names")} />
        </RibbonSection>
        <RibbonSection title="Formula Auditing">
          <RibbonButton label="Show Formulas" icon={<Eye size={13} />} active={boolState("sheet.showFormulas")} onClick={() => run("sheet.toggleShowFormulas")} />
          <RibbonButton label="Trace Precedents" icon={<GitBranch size={13} />} active={boolState("sheet.tracePrecedents")} onClick={() => run("sheet.togglePrecedents")} />
          <RibbonButton label="Trace Dependents" icon={<GitBranch size={13} />} active={boolState("sheet.traceDependents")} onClick={() => run("sheet.toggleDependents")} />
          <RibbonButton label="Recalculate" onClick={() => run("sheet.recalc")} />
        </RibbonSection>
      </>
    );
  }

  if (tab === "data") {
    return (
      <>
        <RibbonSection title="Sort & Filter">
          <RibbonButton label="Sort A-Z" icon={<ArrowDownAZ size={13} />} disabled={readOnly} onClick={() => run("sheet.sort", "asc")} />
          <RibbonButton label="Sort Z-A" icon={<ArrowUpZA size={13} />} disabled={readOnly} onClick={() => run("sheet.sort", "desc")} />
          <RibbonButton label="AutoFilter" icon={<Filter size={13} />} active={boolState("sheet.autoFilter")} onClick={() => run("sheet.toggleAutoFilter")} />
        </RibbonSection>
        <RibbonSection title="Data Tools">
          <RibbonButton label="Text to Columns" icon={<Columns size={13} />} disabled={readOnly} onClick={() => run("sheet.textToCols")} />
          <RibbonButton label="Remove Duplicates" icon={<Trash2 size={13} />} disabled={readOnly} onClick={() => run("sheet.removeDuplicates")} />
          <RibbonButton label="Data Validation" icon={<CheckSquare size={13} />} disabled={readOnly} onClick={() => run("sheet.openModal", "validation")} />
        </RibbonSection>
        <RibbonSection title="Forecast & Analysis">
          <RibbonButton label="Goal Seek" icon={<Target size={13} />} disabled={readOnly} onClick={() => run("sheet.openModal", "goalseek")} />
          <RibbonButton label="Analyze Data" icon={<BarChart3 size={13} />} onClick={() => run("sheet.openModal", "analyze")} />
        </RibbonSection>
      </>
    );
  }

  if (tab === "view") {
    return (
      <RibbonSection title="Grid View">
        <RibbonButton label="Gridlines" icon={<Grid size={13} />} active={boolState("sheet.showGridlines")} onClick={() => run("sheet.toggleGridlines")} />
        <RibbonButton label="Headers" active={boolState("sheet.showHeaders")} onClick={() => run("sheet.toggleHeaders")} />
        <RibbonButton label="Formula Bar" active={boolState("sheet.showFxBar")} onClick={() => run("sheet.toggleFxBar")} />
        <RibbonButton label="Sheet Protection" icon={<ShieldCheck size={13} />} active={boolState("sheet.protected")} onClick={() => run("sheet.toggleProtect")} />
      </RibbonSection>
    );
  }

  return null;
}
