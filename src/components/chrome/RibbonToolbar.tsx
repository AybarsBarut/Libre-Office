import { useState, type FormEvent, type ReactNode } from "react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowRightLeft,
  Bold,
  Eye,
  FilePlus2,
  FileSpreadsheet,
  Italic,
  List,
  ListOrdered,
  Minus,
  PanelRight,
  PilcrowLeft,
  PilcrowRight,
  Printer,
  Save,
  SaveAll,
  Scissors,
  Search,
  SeparatorHorizontal,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Strikethrough,
  Table2,
  Underline,
  Unlock,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { t } from "../../i18n";
import { isTauriRuntime, pickSaveFilePath } from "../../lib/ipc";
import { useWorkspaceStore, type RibbonTab } from "../../store/workspace";
import type { CanonicalDocument, WordBody } from "../../types/document";
import { getRiskMeta } from "../overlays/SecurityDrawer";
import { getFormatExtension } from "../welcome/NewDocumentModal";

interface RibbonButtonProps {
  label: string;
  icon?: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  active?: boolean;
  tone?: "default" | "accent" | "danger" | "warning";
  iconOnly?: boolean;
}

function RibbonButton({
  label,
  icon,
  onClick,
  disabled,
  active,
  tone = "default",
  iconOnly,
}: RibbonButtonProps) {
  const toneClasses =
    tone === "accent"
      ? "bg-[var(--accent-primary)] text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] border-transparent"
      : tone === "danger"
        ? "border-[var(--status-danger)] text-[var(--status-danger)] bg-[var(--status-danger-bg)] hover:opacity-90"
        : tone === "warning"
          ? "border-[var(--status-warning)] text-[var(--status-warning)] bg-[var(--status-warning-bg)] hover:opacity-90"
          : active
            ? "border-[var(--accent-primary)] bg-[var(--bg-active)] text-[var(--accent-primary)]"
            : "border-transparent text-[var(--text-primary)] hover:bg-[var(--bg-hover)]";

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={iconOnly ? label : undefined}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] border px-2 py-1 text-[12px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${toneClasses}`}
    >
      {icon}
      {!iconOnly && <span>{label}</span>}
    </button>
  );
}

function RibbonDivider() {
  return <div className="mx-1 h-5 w-px shrink-0 bg-[var(--border-subtle)]" />;
}

type PagePreset = "A4" | "Letter" | "A3";
type MarginPreset = "normal" | "narrow" | "wide";

const PAGE_DIMS: Record<PagePreset, { w: number; h: number }> = {
  A4: { w: 210, h: 297 },
  Letter: { w: 215.9, h: 279.4 },
  A3: { w: 297, h: 420 },
};

function detectPagePreset(body: WordBody): PagePreset {
  const minDim = Math.min(body.page_setup.width_mm, body.page_setup.height_mm);
  if (Math.abs(minDim - 215.9) < 2) return "Letter";
  if (Math.abs(minDim - 297) < 2) return "A3";
  return "A4";
}

export function RibbonToolbar() {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const ribbonTab = useWorkspaceStore((s) => s.ribbonTab);
  const setRibbonTab = useWorkspaceStore((s) => s.setRibbonTab);
  const inspectorOpen = useWorkspaceStore((s) => s.inspectorOpen);
  const toggleInspector = useWorkspaceStore((s) => s.toggleInspector);
  const findBarOpen = useWorkspaceStore((s) => s.findBarOpen);
  const setFindBarOpen = useWorkspaceStore((s) => s.setFindBarOpen);
  const setSecurityDrawerOpen = useWorkspaceStore((s) => s.setSecurityDrawerOpen);
  const setQuarantineModalOpen = useWorkspaceStore((s) => s.setQuarantineModalOpen);
  const setConvertModalOpen = useWorkspaceStore((s) => s.setConvertModalOpen);
  const setPrintPreviewOpen = useWorkspaceStore((s) => s.setPrintPreviewOpen);
  const zoom = useWorkspaceStore((s) => s.zoom);
  const setZoom = useWorkspaceStore((s) => s.setZoom);
  const saveActive = useWorkspaceStore((s) => s.saveActive);
  const unlockActive = useWorkspaceStore((s) => s.unlockActive);
  const openSanitizedCopy = useWorkspaceStore((s) => s.openSanitizedCopy);
  const runSelfTest = useWorkspaceStore((s) => s.runSelfTest);
  const updateActiveBody = useWorkspaceStore((s) => s.updateActiveBody);
  const wordFormatActions = useWorkspaceStore((s) => s.wordFormatActions);
  const quarantineList = useWorkspaceStore((s) => s.quarantineList);
  const loading = useWorkspaceStore((s) => s.loading);
  const language = useWorkspaceStore((s) => s.language);

  const [saveAsPopover, setSaveAsPopover] = useState(false);
  const [saveAsPath, setSaveAsPath] = useState("");

  const activeDoc: CanonicalDocument | null =
    tabs.find((tab) => tab.id === activeTabId)?.doc ?? null;

  if (!activeDoc) return null;

  const isWordLike = activeDoc.body.type === "word";
  const isSpreadsheet = activeDoc.body.type === "spreadsheet";
  const isPresentation = activeDoc.body.type === "presentation";

  const ribbonTabs: { id: RibbonTab; label: string }[] = [
    { id: "home", label: t(language, "tabHome") },
    { id: "insert", label: t(language, "tabInsert") },
    { id: "layout", label: t(language, "tabLayout") },
    { id: "security", label: t(language, "tabSecurity") },
    { id: "export", label: t(language, "tabExport") },
  ];

  const handleSaveAs = async () => {
    const ext = getFormatExtension(activeDoc.format);
    if (isTauriRuntime()) {
      const target = await pickSaveFilePath(`${activeDoc.title}.${ext}`, ext);
      if (target) await saveActive(target);
    } else {
      setSaveAsPath(
        activeDoc.source_path
          ? activeDoc.source_path.replace(/\.([^.\\/]+)$/, `.copy.${ext}`)
          : `${activeDoc.title}.${ext}`,
      );
      setSaveAsPopover((prev) => !prev);
    }
  };

  const handleSaveAsSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!saveAsPath.trim()) return;
    setSaveAsPopover(false);
    await saveActive(saveAsPath.trim());
  };

  const handleInsertPageBreak = () => {
    if (activeDoc.body.type !== "word") return;
    updateActiveBody({
      ...activeDoc.body,
      blocks: [...activeDoc.body.blocks, { kind: "page_break" }],
    });
  };

  const handleAddSlide = () => {
    if (activeDoc.body.type !== "presentation") return;
    const nextIdx = activeDoc.body.slides.length;
    updateActiveBody({
      ...activeDoc.body,
      slides: [
        ...activeDoc.body.slides,
        {
          index: nextIdx,
          dirty: true,
          title: `Slide ${nextIdx + 1}`,
          notes: "",
          elements: [],
        },
      ],
    });
  };

  const handleAddSheet = () => {
    if (activeDoc.body.type !== "spreadsheet") return;
    const nextIdx = activeDoc.body.sheets.length;
    updateActiveBody({
      ...activeDoc.body,
      active_sheet_index: nextIdx,
      sheets: [
        ...activeDoc.body.sheets,
        {
          name: `Sheet${nextIdx + 1}`,
          frozen_rows: 0,
          frozen_cols: 0,
          col_widths: [],
          row_heights: [],
          merged_ranges: [],
          protected: false,
          cells: [],
        },
      ],
    });
  };

  const handlePageSize = (preset: PagePreset) => {
    if (activeDoc.body.type !== "word") return;
    const dims = PAGE_DIMS[preset];
    const isLandscape = activeDoc.body.page_setup.orientation === "landscape";
    updateActiveBody({
      ...activeDoc.body,
      page_setup: {
        ...activeDoc.body.page_setup,
        width_mm: isLandscape ? dims.h : dims.w,
        height_mm: isLandscape ? dims.w : dims.h,
      },
    });
  };

  const handleOrientation = (orientation: "portrait" | "landscape") => {
    if (activeDoc.body.type !== "word") return;
    const { width_mm, height_mm } = activeDoc.body.page_setup;
    const minD = Math.min(width_mm, height_mm);
    const maxD = Math.max(width_mm, height_mm);
    updateActiveBody({
      ...activeDoc.body,
      page_setup: {
        ...activeDoc.body.page_setup,
        orientation,
        width_mm: orientation === "landscape" ? maxD : minD,
        height_mm: orientation === "landscape" ? minD : maxD,
      },
    });
  };

  const handleMarginsPreset = (preset: MarginPreset) => {
    if (activeDoc.body.type !== "word") return;
    const margins =
      preset === "narrow"
        ? { top: 12.7, bottom: 12.7, left: 12.7, right: 12.7 }
        : preset === "wide"
          ? { top: 25.4, bottom: 25.4, left: 50.8, right: 50.8 }
          : { top: 25.4, bottom: 25.4, left: 25.4, right: 25.4 };
    updateActiveBody({
      ...activeDoc.body,
      page_setup: {
        ...activeDoc.body.page_setup,
        margins_mm: margins,
      },
    });
  };

  const riskMeta = getRiskMeta(activeDoc.security.risk_level);

  return (
    <div className="glass-chrome no-print relative z-20 border-b border-[var(--border-subtle)] select-none">
      <div
        role="tablist"
        aria-label="Ribbon sections"
        className="flex items-center gap-1 border-b border-[var(--border-subtle)] px-3 pt-1"
      >
        {ribbonTabs.map((tab) => {
          const active = ribbonTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setRibbonTab(tab.id)}
              className={`border-b-2 px-3 py-1.5 text-[12px] font-medium transition ${
                active
                  ? "border-[var(--accent-primary)] text-[var(--accent-primary)]"
                  : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="flex min-h-10 flex-wrap items-center gap-1 px-3 py-1.5">
        {ribbonTab === "home" && (
          <>
            <div className="relative flex items-center gap-1">
              <RibbonButton
                label={t(language, "save")}
                icon={<Save size={14} strokeWidth={1.75} />}
                onClick={() => void saveActive()}
                disabled={loading}
              />
              <RibbonButton
                label={t(language, "saveAs")}
                icon={<SaveAll size={14} strokeWidth={1.75} />}
                onClick={() => void handleSaveAs()}
                disabled={loading}
              />
              {saveAsPopover && (
                <div className="glass-chrome absolute left-0 top-full z-50 mt-2 w-80 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 shadow-[var(--shadow-popover)]">
                  <form onSubmit={(e) => void handleSaveAsSubmit(e)} className="space-y-2">
                    <label
                      htmlFor="ribbon-save-as-path"
                      className="block text-[11px] font-medium text-[var(--text-secondary)]"
                    >
                      Save As Local Path
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        id="ribbon-save-as-path"
                        type="text"
                        value={saveAsPath}
                        onChange={(e) => setSaveAsPath(e.target.value)}
                        autoFocus
                        className="min-w-0 flex-1 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[12px] text-[var(--text-primary)]"
                      />
                      <button
                        type="submit"
                        className="rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-on-accent)]"
                      >
                        Save
                      </button>
                    </div>
                  </form>
                </div>
              )}
              <RibbonButton
                label={t(language, "print")}
                icon={<Printer size={14} strokeWidth={1.75} />}
                onClick={() => window.print()}
              />
              <RibbonButton
                label={t(language, "findReplace")}
                icon={<Search size={14} strokeWidth={1.75} />}
                active={findBarOpen}
                onClick={() => setFindBarOpen(!findBarOpen)}
              />
            </div>

            {isWordLike && (
              <>
                <RibbonDivider />
                <div className="flex items-center gap-0.5">
                  <RibbonButton
                    label="Bold"
                    iconOnly
                    icon={<Bold size={14} strokeWidth={1.75} />}
                    onClick={() => wordFormatActions.toggleBold?.()}
                  />
                  <RibbonButton
                    label="Italic"
                    iconOnly
                    icon={<Italic size={14} strokeWidth={1.75} />}
                    onClick={() => wordFormatActions.toggleItalic?.()}
                  />
                  <RibbonButton
                    label="Underline"
                    iconOnly
                    icon={<Underline size={14} strokeWidth={1.75} />}
                    onClick={() => wordFormatActions.toggleUnderline?.()}
                  />
                  <RibbonButton
                    label="Strikethrough"
                    iconOnly
                    icon={<Strikethrough size={14} strokeWidth={1.75} />}
                    onClick={() => wordFormatActions.toggleStrike?.()}
                  />
                </div>

                <RibbonDivider />
                <div className="flex items-center gap-0.5">
                  <RibbonButton label="H1" onClick={() => wordFormatActions.setHeading?.(1)} />
                  <RibbonButton label="H2" onClick={() => wordFormatActions.setHeading?.(2)} />
                  <RibbonButton label="H3" onClick={() => wordFormatActions.setHeading?.(3)} />
                  <RibbonButton label="Body" onClick={() => wordFormatActions.setHeading?.(0)} />
                </div>

                <RibbonDivider />
                <div className="flex items-center gap-0.5">
                  <RibbonButton
                    label="Align Left"
                    iconOnly
                    icon={<AlignLeft size={14} strokeWidth={1.75} />}
                    onClick={() => wordFormatActions.setAlign?.("left")}
                  />
                  <RibbonButton
                    label="Align Center"
                    iconOnly
                    icon={<AlignCenter size={14} strokeWidth={1.75} />}
                    onClick={() => wordFormatActions.setAlign?.("center")}
                  />
                  <RibbonButton
                    label="Align Right"
                    iconOnly
                    icon={<AlignRight size={14} strokeWidth={1.75} />}
                    onClick={() => wordFormatActions.setAlign?.("right")}
                  />
                  <RibbonButton
                    label="Justify"
                    iconOnly
                    icon={<AlignJustify size={14} strokeWidth={1.75} />}
                    onClick={() => wordFormatActions.setAlign?.("justify")}
                  />
                </div>

                <RibbonDivider />
                <div className="flex items-center gap-0.5">
                  <RibbonButton
                    label="LTR"
                    icon={<PilcrowRight size={14} strokeWidth={1.75} />}
                    onClick={() => wordFormatActions.setDirection?.("ltr")}
                  />
                  <RibbonButton
                    label="RTL"
                    icon={<PilcrowLeft size={14} strokeWidth={1.75} />}
                    onClick={() => wordFormatActions.setDirection?.("rtl")}
                  />
                </div>

                <RibbonDivider />
                <div className="flex items-center gap-0.5">
                  <RibbonButton
                    label="Bullet List"
                    iconOnly
                    icon={<List size={14} strokeWidth={1.75} />}
                    onClick={() => wordFormatActions.toggleBulletList?.()}
                  />
                  <RibbonButton
                    label="Numbered List"
                    iconOnly
                    icon={<ListOrdered size={14} strokeWidth={1.75} />}
                    onClick={() => wordFormatActions.toggleOrderedList?.()}
                  />
                </div>
              </>
            )}
          </>
        )}

        {ribbonTab === "insert" && (
          <>
            <RibbonButton
              label="Insert Table"
              icon={<Table2 size={14} strokeWidth={1.75} />}
              disabled={!isWordLike}
              onClick={() => wordFormatActions.insertTable?.()}
            />
            <RibbonButton
              label="Horizontal Rule"
              icon={<Minus size={14} strokeWidth={1.75} />}
              disabled={!isWordLike}
              onClick={() => wordFormatActions.insertHorizontalRule?.()}
            />
            <RibbonButton
              label="Page Break"
              icon={<SeparatorHorizontal size={14} strokeWidth={1.75} />}
              disabled={!isWordLike}
              onClick={handleInsertPageBreak}
            />
            <RibbonDivider />
            <RibbonButton
              label="New Slide"
              icon={<FilePlus2 size={14} strokeWidth={1.75} />}
              disabled={!isPresentation}
              onClick={handleAddSlide}
            />
            <RibbonButton
              label="New Sheet"
              icon={<FileSpreadsheet size={14} strokeWidth={1.75} />}
              disabled={!isSpreadsheet}
              onClick={handleAddSheet}
            />
          </>
        )}

        {ribbonTab === "layout" && (
          <>
            {activeDoc.body.type === "word" && (
              <>
                <div className="flex items-center gap-1">
                  <span className="px-1 text-[11px] text-[var(--text-muted)]">Size:</span>
                  {(["A4", "Letter", "A3"] as PagePreset[]).map((preset) => (
                    <RibbonButton
                      key={preset}
                      label={preset}
                      active={detectPagePreset(activeDoc.body as WordBody) === preset}
                      onClick={() => handlePageSize(preset)}
                    />
                  ))}
                </div>
                <RibbonDivider />
                <div className="flex items-center gap-1">
                  <span className="px-1 text-[11px] text-[var(--text-muted)]">Orientation:</span>
                  <RibbonButton
                    label="Portrait"
                    active={activeDoc.body.page_setup.orientation === "portrait"}
                    onClick={() => handleOrientation("portrait")}
                  />
                  <RibbonButton
                    label="Landscape"
                    active={activeDoc.body.page_setup.orientation === "landscape"}
                    onClick={() => handleOrientation("landscape")}
                  />
                </div>
                <RibbonDivider />
                <div className="flex items-center gap-1">
                  <span className="px-1 text-[11px] text-[var(--text-muted)]">Margins:</span>
                  <RibbonButton label="Normal" onClick={() => handleMarginsPreset("normal")} />
                  <RibbonButton label="Narrow" onClick={() => handleMarginsPreset("narrow")} />
                  <RibbonButton label="Wide" onClick={() => handleMarginsPreset("wide")} />
                </div>
                <RibbonDivider />
              </>
            )}

            <div className="flex items-center gap-1">
              <RibbonButton
                label="Zoom Out"
                iconOnly
                icon={<ZoomOut size={14} strokeWidth={1.75} />}
                onClick={() => setZoom(zoom - 10)}
              />
              <button
                type="button"
                onClick={() => setZoom(100)}
                title="Reset Zoom to 100%"
                className="tabular-nums rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)]"
              >
                {zoom}%
              </button>
              <RibbonButton
                label="Zoom In"
                iconOnly
                icon={<ZoomIn size={14} strokeWidth={1.75} />}
                onClick={() => setZoom(zoom + 10)}
              />
            </div>

            <RibbonDivider />
            <RibbonButton
              label={t(language, "inspector")}
              icon={<PanelRight size={14} strokeWidth={1.75} />}
              active={inspectorOpen}
              onClick={toggleInspector}
            />
          </>
        )}

        {ribbonTab === "security" && (
          <>
            <RibbonButton
              label={`Security Shield (${riskMeta.label})`}
              icon={
                activeDoc.security.quarantined ? (
                  <ShieldAlert size={14} strokeWidth={1.75} />
                ) : (
                  <ShieldCheck size={14} strokeWidth={1.75} />
                )
              }
              tone={activeDoc.security.quarantined ? "danger" : "default"}
              onClick={() => setSecurityDrawerOpen(true)}
            />
            {activeDoc.protection.is_read_only && (
              <RibbonButton
                label={t(language, "unlockAction")}
                icon={<Unlock size={14} strokeWidth={1.75} />}
                tone="warning"
                disabled={loading || !activeDoc.source_path}
                onClick={() => void unlockActive()}
              />
            )}
            <RibbonButton
              label={t(language, "sanitizeOpenAction")}
              icon={<Sparkles size={14} strokeWidth={1.75} />}
              disabled={loading || !activeDoc.source_path}
              onClick={() => activeDoc.source_path && void openSanitizedCopy(activeDoc.source_path)}
            />
            <RibbonDivider />
            <RibbonButton
              label={t(language, "securitySelfTest")}
              icon={<Scissors size={14} strokeWidth={1.75} />}
              onClick={() => void runSelfTest()}
            />
            <RibbonButton
              label={`${t(language, "quarantineVault")} (${quarantineList.length})`}
              icon={<ShieldAlert size={14} strokeWidth={1.75} />}
              onClick={() => setQuarantineModalOpen(true)}
            />
          </>
        )}

        {ribbonTab === "export" && (
          <>
            <RibbonButton
              label={t(language, "convertFiles")}
              icon={<ArrowRightLeft size={14} strokeWidth={1.75} />}
              tone="accent"
              onClick={() => setConvertModalOpen(true)}
            />
            <RibbonButton
              label={t(language, "printPreview")}
              icon={<Eye size={14} strokeWidth={1.75} />}
              onClick={() => setPrintPreviewOpen(true)}
            />
            <RibbonButton
              label="Print Now"
              icon={<Printer size={14} strokeWidth={1.75} />}
              onClick={() => window.print()}
            />
          </>
        )}
      </div>
    </div>
  );
}
