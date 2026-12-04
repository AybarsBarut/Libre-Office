import { useState } from "react";
import {
  Accessibility,
  ArrowUpRight,
  CheckCircle2,
  Circle,
  Eraser,
  FilePlus2,
  Hand,
  Highlighter,
  Layers,
  Link2,
  ListOrdered,
  MessageSquarePlus,
  MousePointer,
  PenTool,
  RotateCcw,
  RotateCw,
  Square,
  Stamp,
  Strikethrough,
  Tag,
  Trash2,
  Type,
  Underline,
} from "lucide-react";
import { useWorkspaceStore, type RibbonTab } from "../../../store/workspace";
import {
  RibbonButton,
  RibbonColor,
  RibbonPopoverButton,
  RibbonSection,
  RibbonSelect,
} from "./primitives";

export function PdfRibbon({ tab }: { tab: RibbonTab }) {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const editorActions = useWorkspaceStore((s) => s.editorActions);
  const editorState = useWorkspaceStore((s) => s.editorState);

  const [linkUrl, setLinkUrl] = useState("https://");
  const [linkAlt, setLinkAlt] = useState("");
  const [bookmarkTitle, setBookmarkTitle] = useState("");

  const activeDoc = tabs.find((x) => x.id === activeTabId)?.doc ?? null;
  if (!activeDoc || activeDoc.body.type !== "pdf") return null;

  const readOnly = activeDoc.protection.is_read_only;
  const run = (key: string, arg?: unknown) => editorActions[key]?.(arg);
  const boolState = (key: string) => Boolean(editorState[key]);
  const strState = (key: string, fallback: string) =>
    typeof editorState[key] === "string" && editorState[key] ? String(editorState[key]) : fallback;

  const tool = strState("pdf.tool", "select");

  if (tab === "home") {
    return (
      <>
        <RibbonSection title="Navigation & Cursor">
          <RibbonButton label="Select" icon={<MousePointer size={13} />} active={tool === "select"} onClick={() => run("pdf.setTool", "select")} />
          <RibbonButton label="Hand / Pan" icon={<Hand size={13} />} active={tool === "hand"} onClick={() => run("pdf.setTool", "hand")} />
          <RibbonButton label="Thumbnails" icon={<Layers size={13} />} active={boolState("pdf.sidebarOpen")} onClick={() => run("pdf.toggleSidebar")} />
        </RibbonSection>
        <RibbonSection title="Quick Markup">
          <RibbonButton label="Sticky Note" icon={<MessageSquarePlus size={13} />} active={tool === "note"} disabled={readOnly} onClick={() => run("pdf.setTool", "note")} />
          <RibbonButton label="Highlight" icon={<Highlighter size={13} />} active={tool === "highlight"} disabled={readOnly} onClick={() => run("pdf.setTool", "highlight")} />
          <RibbonButton label="Add Text" icon={<Type size={13} />} active={tool === "freetext"} disabled={readOnly} onClick={() => run("pdf.setTool", "freetext")} />
          <RibbonColor label="Color" compact value={strState("pdf.color", "#fde047")} onChange={(c) => run("pdf.setColor", c)} />
        </RibbonSection>
      </>
    );
  }

  if (tab === "markup") {
    return (
      <>
        <RibbonSection title="Text Markup">
          <RibbonButton label="Note" icon={<MessageSquarePlus size={13} />} active={tool === "note"} disabled={readOnly} onClick={() => run("pdf.setTool", "note")} />
          <RibbonButton label="Highlight" icon={<Highlighter size={13} />} active={tool === "highlight"} disabled={readOnly} onClick={() => run("pdf.setTool", "highlight")} />
          <RibbonButton label="Underline" icon={<Underline size={13} />} active={tool === "underline"} disabled={readOnly} onClick={() => run("pdf.setTool", "underline")} />
          <RibbonButton label="Strikeout" icon={<Strikethrough size={13} />} active={tool === "strikeout"} disabled={readOnly} onClick={() => run("pdf.setTool", "strikeout")} />
          <RibbonButton label="Add Text" icon={<Type size={13} />} active={tool === "freetext"} disabled={readOnly} onClick={() => run("pdf.setTool", "freetext")} />
        </RibbonSection>

        <RibbonSection title="Drawing & Stamps">
          <RibbonButton label="Rectangle" icon={<Square size={13} />} active={tool === "rect"} disabled={readOnly} onClick={() => run("pdf.setTool", "rect")} />
          <RibbonButton label="Ellipse" icon={<Circle size={13} />} active={tool === "ellipse"} disabled={readOnly} onClick={() => run("pdf.setTool", "ellipse")} />
          <RibbonButton label="Arrow" icon={<ArrowUpRight size={13} />} active={tool === "arrow"} disabled={readOnly} onClick={() => run("pdf.setTool", "arrow")} />
          <RibbonButton label="Freehand Ink" icon={<PenTool size={13} />} active={tool === "ink"} disabled={readOnly} onClick={() => run("pdf.setTool", "ink")} />
          <RibbonPopoverButton label="Stamp" icon={<Stamp size={13} />} disabled={readOnly}>
            {(close) => (
              <div className="flex flex-col gap-1 text-[11px] w-40">
                {["APPROVED", "CONFIDENTIAL", "DRAFT", "FINAL", "FOR REVIEW"].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      run("pdf.setStamp", st);
                      close();
                    }}
                    className="rounded px-2 py-1 text-left font-semibold hover:bg-[var(--bg-hover)]"
                  >
                    {st}
                  </button>
                ))}
              </div>
            )}
          </RibbonPopoverButton>
          <RibbonButton label="Redact" icon={<Eraser size={13} />} active={tool === "redact"} disabled={readOnly} onClick={() => run("pdf.setTool", "redact")} />
        </RibbonSection>

        <RibbonSection title="Links & Styling">
          <RibbonPopoverButton label="Add Link" icon={<Link2 size={13} />} disabled={readOnly}>
            {(close) => (
              <div className="space-y-2 text-[11px] w-60">
                <input type="url" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://..." className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1" />
                <input type="text" value={linkAlt} onChange={(e) => setLinkAlt(e.target.value)} placeholder="Accessible Alt Text..." className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1" />
                <button
                  type="button"
                  onClick={() => {
                    run("pdf.prepareLink", { url: linkUrl, alt: linkAlt });
                    close();
                  }}
                  className="w-full rounded bg-[var(--accent-primary)] py-1 text-white"
                >
                  Place Link on Page
                </button>
              </div>
            )}
          </RibbonPopoverButton>
          <RibbonColor label="Color" value={strState("pdf.color", "#fde047")} onChange={(c) => run("pdf.setColor", c)} />
          <RibbonSelect
            label="Text Size"
            value={strState("pdf.fontSize", "12")}
            options={[10, 12, 14, 16, 20, 24].map((s) => ({ value: String(s), label: `${s} pt` }))}
            width="64px"
            onChange={(v) => run("pdf.setFontSize", Number(v))}
          />
        </RibbonSection>
      </>
    );
  }

  if (tab === "pages") {
    return (
      <>
        <RibbonSection title="Page Organization">
          <RibbonButton label="Rotate -90" icon={<RotateCcw size={13} />} onClick={() => run("pdf.rotate", -90)} />
          <RibbonButton label="Rotate +90" icon={<RotateCw size={13} />} onClick={() => run("pdf.rotate", 90)} />
          <RibbonButton label="Insert Blank Page" icon={<FilePlus2 size={13} />} disabled={readOnly} onClick={() => run("pdf.insertBlankPage")} />
          <RibbonButton label="Delete Page" tone="danger" icon={<Trash2 size={13} />} disabled={readOnly} onClick={() => run("pdf.deletePage")} />
        </RibbonSection>
        <RibbonSection title="Bookmarks">
          <RibbonPopoverButton label="Add Bookmark" icon={<Tag size={13} />} disabled={readOnly}>
            {(close) => (
              <div className="space-y-2 text-[11px] w-56">
                <input type="text" value={bookmarkTitle} onChange={(e) => setBookmarkTitle(e.target.value)} placeholder="Bookmark title..." className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1" />
                <button
                  type="button"
                  onClick={() => {
                    run("pdf.addBookmark", bookmarkTitle);
                    setBookmarkTitle("");
                    close();
                  }}
                  className="w-full rounded bg-[var(--accent-primary)] py-1 text-white"
                >
                  Add to Outline
                </button>
              </div>
            )}
          </RibbonPopoverButton>
        </RibbonSection>
      </>
    );
  }

  if (tab === "accessibility") {
    return (
      <RibbonSection title="Acrobat Accessibility & PDF/UA">
        <RibbonButton label="Autotag Document" icon={<Tag size={13} />} onClick={() => run("pdf.autotag")} />
        <RibbonButton label="Accessibility Check" icon={<CheckCircle2 size={13} />} onClick={() => run("pdf.runA11yCheck")} />
        <RibbonButton label="Accessibility Panel" icon={<Accessibility size={13} />} active={boolState("pdf.a11yOpen")} onClick={() => run("pdf.toggleA11yPanel")} />
        <RibbonButton label="Reading Order" icon={<ListOrdered size={13} />} active={boolState("pdf.readingOrder")} onClick={() => run("pdf.toggleReadingOrder")} />
      </RibbonSection>
    );
  }

  if (tab === "view") {
    return (
      <RibbonSection title="PDF Display">
        <RibbonButton label="Sidebar" icon={<Layers size={13} />} active={boolState("pdf.sidebarOpen")} onClick={() => run("pdf.toggleSidebar")} />
        <RibbonButton label="Accessibility Panel" icon={<Accessibility size={13} />} active={boolState("pdf.a11yOpen")} onClick={() => run("pdf.toggleA11yPanel")} />
        <RibbonButton label="Fit Width" onClick={() => run("pdf.fitWidth")} />
      </RibbonSection>
    );
  }

  return null;
}
