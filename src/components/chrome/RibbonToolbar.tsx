import { useState, type FormEvent } from "react";
import {
  ArrowRightLeft,
  Eye,
  PanelRight,
  Printer,
  Save,
  SaveAll,
  Scissors,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Unlock,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { t } from "../../i18n";
import { isTauriRuntime, pickSaveFilePath } from "../../lib/ipc";
import {
  getRibbonTabsForKind,
  useWorkspaceStore,
  type RibbonTab,
} from "../../store/workspace";
import type { CanonicalDocument } from "../../types/document";
import { getRiskMeta } from "../overlays/SecurityDrawer";
import { getFormatExtension } from "../welcome/NewDocumentModal";
import { RibbonButton, RibbonDivider, RibbonSection } from "./ribbon/primitives";
import { WordRibbon } from "./ribbon/WordRibbon";
import { SpreadsheetRibbon } from "./ribbon/SpreadsheetRibbon";
import { PresentationRibbon } from "./ribbon/PresentationRibbon";
import { PdfRibbon } from "./ribbon/PdfRibbon";

const TAB_I18N_KEY: Record<RibbonTab, string> = {
  home: "tabHome",
  insert: "tabInsert",
  draw: "tabDraw",
  design: "tabDesign",
  layout: "tabLayout",
  formulas: "tabFormulas",
  data: "tabData",
  references: "tabReferences",
  transitions: "tabTransitions",
  slideshow: "tabSlideshow",
  view: "tabView",
  markup: "tabMarkup",
  pages: "tabPages",
  accessibility: "tabAccessibility",
  security: "tabSecurity",
  export: "tabExport",
};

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
  const quarantineList = useWorkspaceStore((s) => s.quarantineList);
  const loading = useWorkspaceStore((s) => s.loading);
  const language = useWorkspaceStore((s) => s.language);

  const [saveAsPopover, setSaveAsPopover] = useState(false);
  const [saveAsPath, setSaveAsPath] = useState("");

  const activeDoc: CanonicalDocument | null =
    tabs.find((tab) => tab.id === activeTabId)?.doc ?? null;

  if (!activeDoc) return null;

  const visibleTabs = getRibbonTabsForKind(activeDoc.kind);
  const effectiveTab: RibbonTab = visibleTabs.includes(ribbonTab) ? ribbonTab : "home";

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

  const riskMeta = getRiskMeta(activeDoc.security.risk_level);

  return (
    <div className="glass-chrome no-print relative z-20 border-b border-[var(--border-subtle)] select-none">
      <div
        role="tablist"
        aria-label="Ribbon sections"
        className="flex items-center gap-0.5 overflow-x-auto border-b border-[var(--border-subtle)] px-3 pt-1"
      >
        {visibleTabs.map((tabId) => {
          const active = effectiveTab === tabId;
          return (
            <button
              key={tabId}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setRibbonTab(tabId)}
              className={`shrink-0 border-b-2 px-3 py-1.5 text-[12px] font-medium transition ${
                active
                  ? "border-[var(--accent-primary)] text-[var(--accent-primary)]"
                  : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {t(language, TAB_I18N_KEY[tabId])}
            </button>
          );
        })}
      </div>

      <div className="flex min-h-12 flex-wrap items-center gap-1.5 px-3 py-1.5">
        {effectiveTab === "home" && (
          <RibbonSection title="File">
            <div className="relative flex items-center gap-0.5">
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
          </RibbonSection>
        )}

        {activeDoc.body.type === "word" && <WordRibbon tab={effectiveTab} />}
        {activeDoc.body.type === "spreadsheet" && <SpreadsheetRibbon tab={effectiveTab} />}
        {activeDoc.body.type === "presentation" && <PresentationRibbon tab={effectiveTab} />}
        {activeDoc.body.type === "pdf" && <PdfRibbon tab={effectiveTab} />}

        {effectiveTab === "view" && (
          <RibbonSection title="Zoom & Panels">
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
              <RibbonDivider />
              <RibbonButton
                label={t(language, "inspector")}
                icon={<PanelRight size={14} strokeWidth={1.75} />}
                active={inspectorOpen}
                onClick={toggleInspector}
              />
            </div>
          </RibbonSection>
        )}

        {effectiveTab === "security" && (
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

        {effectiveTab === "export" && (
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
