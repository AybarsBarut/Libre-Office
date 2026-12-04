import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  BringToFront,
  Copy,
  FilePlus2,
  Grid,
  ImagePlus,
  Italic,
  LayoutTemplate,
  Link2,
  List,
  Palette,
  Play,
  Redo2,
  RotateCw,
  Ruler,
  SendToBack,
  Shapes,
  Sparkles,
  Strikethrough,
  Table2,
  Trash2,
  Type,
  Underline,
  Undo2,
} from "lucide-react";
import { useState } from "react";
import { useWorkspaceStore, type RibbonTab } from "../../../store/workspace";
import {
  RibbonButton,
  RibbonColor,
  RibbonPopoverButton,
  RibbonSection,
  RibbonSelect,
} from "./primitives";
import { SHAPE_CATALOG, ShapeSvg } from "../../editors/ShapeSvg";

export const DESIGN_THEMES = [
  { id: "classic", name: "Classic White", bg: "#ffffff", fg: "#1d1d1f", accent: "#0071e3" },
  { id: "navy", name: "Executive Navy", bg: "#0f172a", fg: "#f8fafc", accent: "#38bdf8" },
  { id: "slate", name: "Slate Dark", bg: "#1e293b", fg: "#e2e8f0", accent: "#a78bfa" },
  { id: "ocean", name: "Ocean Breeze", bg: "#f0f9ff", fg: "#0c4a6e", accent: "#0284c7" },
  { id: "emerald", name: "Emerald Studio", bg: "#ecfdf5", fg: "#064e3b", accent: "#059669" },
  { id: "warm", name: "Warm Editorial", bg: "#fffbeb", fg: "#451a03", accent: "#d97706" },
  { id: "crimson", name: "Crimson Bold", bg: "#450a0a", fg: "#fef2f2", accent: "#f87171" },
  { id: "mono", name: "Minimal Mono", bg: "#f4f4f5", fg: "#18181b", accent: "#52525b" },
];

const FONT_FAMILIES = [
  "Calibri",
  "Segoe UI",
  "Arial",
  "Georgia",
  "Verdana",
  "Consolas",
].map((f) => ({ value: f, label: f }));

const FONT_SIZES = [10, 12, 14, 16, 18, 20, 24, 28, 36, 48, 64].map((s) => ({
  value: String(s),
  label: `${s}`,
}));

export function PresentationRibbon({ tab }: { tab: RibbonTab }) {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const editorActions = useWorkspaceStore((s) => s.editorActions);
  const editorState = useWorkspaceStore((s) => s.editorState);

  const [linkUrl, setLinkUrl] = useState("https://");

  const activeDoc = tabs.find((x) => x.id === activeTabId)?.doc ?? null;
  if (!activeDoc || activeDoc.body.type !== "presentation") return null;

  const readOnly = activeDoc.protection.is_read_only;
  const run = (key: string, arg?: unknown) => editorActions[key]?.(arg);
  const boolState = (key: string) => Boolean(editorState[key]);
  const strState = (key: string, fallback: string) =>
    typeof editorState[key] === "string" && editorState[key] ? String(editorState[key]) : fallback;
  const hasSelection = boolState("pres.hasSelection");

  if (tab === "home") {
    return (
      <>
        <RibbonSection title="Slides & History">
          <RibbonButton label="Undo" iconOnly compact icon={<Undo2 size={13} />} disabled={readOnly} onClick={() => run("pres.undo")} />
          <RibbonButton label="Redo" iconOnly compact icon={<Redo2 size={13} />} disabled={readOnly} onClick={() => run("pres.redo")} />
          <RibbonButton label="New Slide" icon={<FilePlus2 size={13} />} disabled={readOnly} onClick={() => run("pres.newSlide")} />
          <RibbonPopoverButton label="Layout" icon={<LayoutTemplate size={13} />} disabled={readOnly}>
            {(close) => (
              <div className="flex flex-col gap-1 text-[11px] w-44">
                {[
                  { id: "title", label: "Title Slide" },
                  { id: "title_content", label: "Title & Content" },
                  { id: "two_col", label: "Two Columns" },
                  { id: "diagram", label: "Diagram Canvas" },
                  { id: "blank", label: "Blank Canvas" },
                ].map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => {
                      run("pres.applyLayout", l.id);
                      close();
                    }}
                    className="rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)]"
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            )}
          </RibbonPopoverButton>
          <RibbonButton label="Duplicate" iconOnly compact icon={<Copy size={13} />} disabled={readOnly} onClick={() => run("pres.dupSlide")} />
          <RibbonButton label="Delete" iconOnly compact icon={<Trash2 size={13} />} disabled={readOnly} onClick={() => run("pres.delSlide")} />
        </RibbonSection>

        <RibbonSection title="Font & Paragraph">
          <RibbonSelect
            label="Font"
            value={strState("pres.fontFamily", "Segoe UI")}
            options={FONT_FAMILIES}
            width="92px"
            disabled={readOnly || !hasSelection}
            onChange={(v) => run("pres.fontFamily", v)}
          />
          <RibbonSelect
            label="Size"
            value={strState("pres.fontSize", "18")}
            options={FONT_SIZES}
            width="48px"
            disabled={readOnly || !hasSelection}
            onChange={(v) => run("pres.fontSize", Number(v))}
          />
          <RibbonButton label="Bold" iconOnly compact icon={<Bold size={13} />} active={boolState("pres.bold")} disabled={readOnly || !hasSelection} onClick={() => run("pres.bold")} />
          <RibbonButton label="Italic" iconOnly compact icon={<Italic size={13} />} active={boolState("pres.italic")} disabled={readOnly || !hasSelection} onClick={() => run("pres.italic")} />
          <RibbonButton label="Underline" iconOnly compact icon={<Underline size={13} />} active={boolState("pres.underline")} disabled={readOnly || !hasSelection} onClick={() => run("pres.underline")} />
          <RibbonButton label="Strike" iconOnly compact icon={<Strikethrough size={13} />} active={boolState("pres.strike")} disabled={readOnly || !hasSelection} onClick={() => run("pres.strike")} />
          <RibbonColor label="Text" compact value={strState("pres.textColor", "#1d1d1f")} disabled={readOnly || !hasSelection} onChange={(c) => run("pres.textColor", c)} />
          <RibbonButton label="Left" iconOnly compact icon={<AlignLeft size={13} />} disabled={readOnly || !hasSelection} onClick={() => run("pres.align", "left")} />
          <RibbonButton label="Center" iconOnly compact icon={<AlignCenter size={13} />} disabled={readOnly || !hasSelection} onClick={() => run("pres.align", "center")} />
          <RibbonButton label="Right" iconOnly compact icon={<AlignRight size={13} />} disabled={readOnly || !hasSelection} onClick={() => run("pres.align", "right")} />
          <RibbonButton label="Bullet" iconOnly compact icon={<List size={13} />} disabled={readOnly || !hasSelection} onClick={() => run("pres.toggleBullet")} />
        </RibbonSection>

        <RibbonSection title="Quick Insert & Shape">
          <RibbonButton label="Text Box" compact icon={<Type size={13} />} disabled={readOnly} onClick={() => run("pres.addTextBox")} />
          <RibbonColor label="Fill" compact value={strState("pres.fillColor", "#dbeafe")} disabled={readOnly || !hasSelection} onChange={(c) => run("pres.fillColor", c)} />
          <RibbonColor label="Line" compact value={strState("pres.strokeColor", "#0071e3")} disabled={readOnly || !hasSelection} onChange={(c) => run("pres.strokeColor", c)} />
          <RibbonButton label="Shapes Dock" compact icon={<Shapes size={13} />} active={boolState("pres.shapesOpen")} onClick={() => run("pres.toggleShapesDock")} />
        </RibbonSection>
      </>
    );
  }

  if (tab === "insert") {
    return (
      <>
        <RibbonSection title="Objects & Media">
          <RibbonButton label="Text Box" icon={<Type size={13} />} disabled={readOnly} onClick={() => run("pres.addTextBox")} />
          <RibbonButton label="Insert Image" icon={<ImagePlus size={13} />} disabled={readOnly} onClick={() => run("pres.pickImage")} />
          <RibbonButton label="Insert Table (3x3)" icon={<Table2 size={13} />} disabled={readOnly} onClick={() => run("pres.addTable")} />
          <RibbonPopoverButton label="Hyperlink" icon={<Link2 size={13} />} disabled={readOnly || !hasSelection}>
            {(close) => (
              <div className="space-y-2 text-[11px] w-56">
                <input type="url" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1" />
                <button type="button" onClick={() => { run("pres.setLink", linkUrl); close(); }} className="w-full rounded bg-[var(--accent-primary)] py-1 text-white">Apply Element Link</button>
              </div>
            )}
          </RibbonPopoverButton>
        </RibbonSection>
        <RibbonSection title="Quick Shapes">
          {SHAPE_CATALOG.slice(0, 8).map((sh) => (
            <button
              key={sh.type}
              type="button"
              disabled={readOnly}
              onClick={() => run("pres.addShape", sh.type)}
              title={sh.label}
              className="h-7 w-7 rounded border border-[var(--border-subtle)] p-1 hover:bg-[var(--bg-hover)] disabled:opacity-40"
            >
              <ShapeSvg shapeType={sh.type} />
            </button>
          ))}
        </RibbonSection>
      </>
    );
  }

  if (tab === "draw") {
    return (
      <>
        <RibbonSection title="Vector Tools">
          <RibbonButton label="Shapes & Connectors Dock" icon={<Shapes size={13} />} active={boolState("pres.shapesOpen")} onClick={() => run("pres.toggleShapesDock")} />
          <RibbonColor label="Fill Color" value={strState("pres.fillColor", "#dbeafe")} disabled={readOnly || !hasSelection} onChange={(c) => run("pres.fillColor", c)} />
          <RibbonColor label="Stroke Color" value={strState("pres.strokeColor", "#0071e3")} disabled={readOnly || !hasSelection} onChange={(c) => run("pres.strokeColor", c)} />
          <RibbonSelect
            label="Line Width"
            value={strState("pres.strokeWidth", "1.5")}
            options={[
              { value: "1", label: "1 pt" },
              { value: "1.5", label: "1.5 pt" },
              { value: "3", label: "3 pt" },
              { value: "5", label: "5 pt" },
            ]}
            width="64px"
            disabled={readOnly || !hasSelection}
            onChange={(v) => run("pres.strokeWidth", Number(v))}
          />
          <RibbonSelect
            label="Dash"
            value={strState("pres.strokeDash", "solid")}
            options={[
              { value: "solid", label: "Solid" },
              { value: "dashed", label: "Dashed" },
              { value: "dotted", label: "Dotted" },
            ]}
            width="74px"
            disabled={readOnly || !hasSelection}
            onChange={(v) => run("pres.strokeDash", v)}
          />
        </RibbonSection>
        <RibbonSection title="Arrange">
          <RibbonButton label="Front" iconOnly compact icon={<BringToFront size={13} />} disabled={readOnly || !hasSelection} onClick={() => run("pres.zOrder", "front")} />
          <RibbonButton label="Back" iconOnly compact icon={<SendToBack size={13} />} disabled={readOnly || !hasSelection} onClick={() => run("pres.zOrder", "back")} />
          <RibbonButton label="Rotate 45" compact icon={<RotateCw size={13} />} disabled={readOnly || !hasSelection} onClick={() => run("pres.rotate", 45)} />
          <RibbonButton label="Center H" compact disabled={readOnly || !hasSelection} onClick={() => run("pres.alignStage", "centerX")} />
          <RibbonButton label="Center V" compact disabled={readOnly || !hasSelection} onClick={() => run("pres.alignStage", "centerY")} />
          <RibbonButton label="Delete" compact tone="danger" icon={<Trash2 size={13} />} disabled={readOnly || !hasSelection} onClick={() => run("pres.deleteEl")} />
        </RibbonSection>
      </>
    );
  }

  if (tab === "design") {
    return (
      <>
        <RibbonSection title="Themes">
          {DESIGN_THEMES.map((th) => (
            <button
              key={th.id}
              type="button"
              disabled={readOnly}
              onClick={() => run("pres.applyTheme", th)}
              title={th.name}
              className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-2 py-1 text-[11px] hover:bg-[var(--bg-hover)] disabled:opacity-40"
            >
              <span className="h-3 w-3 rounded-full border border-black/20" style={{ backgroundColor: th.bg }} />
              <span>{th.name}</span>
            </button>
          ))}
        </RibbonSection>
        <RibbonSection title="Canvas Size & Background">
          <RibbonSelect
            label="Slide Size"
            value={strState("pres.sizePreset", "16:9")}
            options={[
              { value: "16:9", label: "16:9 Widescreen" },
              { value: "4:3", label: "4:3 Standard" },
              { value: "a4_land", label: "A4 Landscape" },
              { value: "a4_port", label: "A4 Portrait" },
            ]}
            width="118px"
            disabled={readOnly}
            onChange={(v) => run("pres.setCanvasSize", v)}
          />
          <RibbonColor
            label="Slide BG"
            value={strState("pres.slideBg", "#ffffff")}
            disabled={readOnly}
            onChange={(c) => run("pres.slideBg", c)}
          />
        </RibbonSection>
      </>
    );
  }

  if (tab === "transitions") {
    return (
      <>
        <RibbonSection title="Slide Transition">
          <RibbonSelect
            label="Transition"
            value={strState("pres.transition", "none")}
            options={[
              { value: "none", label: "None" },
              { value: "fade", label: "Fade" },
              { value: "slide", label: "Slide" },
              { value: "zoom", label: "Zoom" },
            ]}
            width="92px"
            disabled={readOnly}
            onChange={(v) => run("pres.transition", v)}
          />
          <RibbonButton label="Apply to All" icon={<Palette size={13} />} disabled={readOnly} onClick={() => run("pres.transitionAll")} />
        </RibbonSection>
        <RibbonSection title="Element Entrance Animation">
          <RibbonSelect
            label="Animation"
            value={strState("pres.animation", "none")}
            options={[
              { value: "none", label: "None" },
              { value: "fade-in", label: "Fade In" },
              { value: "rise-up", label: "Rise Up" },
              { value: "zoom-in", label: "Zoom In" },
            ]}
            width="96px"
            disabled={readOnly || !hasSelection}
            onChange={(v) => run("pres.animation", v)}
          />
          <RibbonButton label="Preview" icon={<Sparkles size={13} />} onClick={() => run("pres.presentFromCurrent")} />
        </RibbonSection>
      </>
    );
  }

  if (tab === "slideshow") {
    return (
      <RibbonSection title="Start Slide Show">
        <RibbonButton label="From Beginning (F5)" icon={<Play size={13} />} tone="accent" onClick={() => run("pres.presentFromStart")} />
        <RibbonButton label="From Current Slide (Shift+F5)" icon={<Play size={13} />} onClick={() => run("pres.presentFromCurrent")} />
      </RibbonSection>
    );
  }

  if (tab === "view") {
    return (
      <RibbonSection title="Canvas Guides">
        <RibbonButton label="Grid & Snap" icon={<Grid size={13} />} active={boolState("pres.gridSnap")} onClick={() => run("pres.toggleGridSnap")} />
        <RibbonButton label="Rulers" icon={<Ruler size={13} />} active={boolState("pres.showRuler")} onClick={() => run("pres.toggleRuler")} />
        <RibbonButton label="Shapes Dock" icon={<Shapes size={13} />} active={boolState("pres.shapesOpen")} onClick={() => run("pres.toggleShapesDock")} />
      </RibbonSection>
    );
  }

  return null;
}
