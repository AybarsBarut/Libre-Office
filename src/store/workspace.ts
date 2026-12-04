import { create } from "zustand";
import type {
  CanonicalDocument,
  DocumentBody,
  DocumentKind,
  FormatId,
  FormatSupportInfo,
  QuarantineEntry,
  SecurityReport,
  UpdateCheckResult,
  VersionProfile,
} from "../types/document";
import { getUiDirection, type UiLanguage } from "../i18n";
import { ipc, isTauriRuntime, pickOpenFilePath, pickSaveFilePath } from "../lib/ipc";

export type RibbonTab =
  | "home"
  | "insert"
  | "draw"
  | "design"
  | "layout"
  | "formulas"
  | "data"
  | "references"
  | "transitions"
  | "slideshow"
  | "view"
  | "markup"
  | "pages"
  | "accessibility"
  | "security"
  | "export";

export function getRibbonTabsForKind(kind: DocumentKind): RibbonTab[] {
  switch (kind) {
    case "spreadsheet":
      return ["home", "insert", "layout", "formulas", "data", "view", "security", "export"];
    case "presentation":
      return ["home", "insert", "draw", "design", "transitions", "slideshow", "view", "security", "export"];
    case "pdf":
      return ["home", "markup", "pages", "accessibility", "view", "security", "export"];
    case "word":
    case "plain_text":
    default:
      return ["home", "insert", "layout", "references", "view", "security", "export"];
  }
}

export interface OpenTab {
  id: string;
  doc: CanonicalDocument;
  dirty: boolean;
}

export interface ToastItem {
  id: string;
  kind: "info" | "success" | "warning" | "error";
  message: string;
}

interface WorkspaceState {
  tabs: OpenTab[];
  activeTabId: string | null;
  ribbonTab: RibbonTab;
  inspectorOpen: boolean;
  securityDrawerOpen: boolean;
  newDocModalOpen: boolean;
  quarantineModalOpen: boolean;
  convertModalOpen: boolean;
  printPreviewOpen: boolean;
  findBarOpen: boolean;
  presentMode: boolean;
  theme: "light" | "dark";
  language: UiLanguage;
  zoom: number;
  loading: boolean;
  formats: FormatSupportInfo[];
  quarantineList: QuarantineEntry[];
  toasts: ToastItem[];
  appVersion: string;
  updateModalOpen: boolean;
  updateChecking: boolean;
  updateInstalling: boolean;
  updateInfo: UpdateCheckResult | null;
  updateError: string | null;
  lastUpdateCheck: string | null;
  wordFormatActions: {
    toggleBold?: () => void;
    toggleItalic?: () => void;
    toggleUnderline?: () => void;
    toggleStrike?: () => void;
    setHeading?: (lvl: 1 | 2 | 3 | 0) => void;
    setAlign?: (align: "left" | "center" | "right" | "justify") => void;
    setDirection?: (dir: "ltr" | "rtl") => void;
    toggleBulletList?: () => void;
    toggleOrderedList?: () => void;
    insertTable?: () => void;
    insertHorizontalRule?: () => void;
    findText?: (query: string, replaceWith?: string, replaceAll?: boolean) => void;
  };

  setRibbonTab: (tab: RibbonTab) => void;
  toggleInspector: () => void;
  setSecurityDrawerOpen: (open: boolean) => void;
  setNewDocModalOpen: (open: boolean) => void;
  setQuarantineModalOpen: (open: boolean) => void;
  setConvertModalOpen: (open: boolean) => void;
  setPrintPreviewOpen: (open: boolean) => void;
  setFindBarOpen: (open: boolean) => void;
  setUpdateModalOpen: (open: boolean) => void;
  setPresentMode: (active: boolean) => void;
  toggleTheme: () => void;
  setLanguage: (lang: UiLanguage) => void;
  setZoom: (zoom: number) => void;
  setWordFormatActions: (actions: WorkspaceState["wordFormatActions"]) => void;
  /** Generic ribbon action registry. Editors register callbacks keyed like "sheet.bold". */
  editorActions: Record<string, (arg?: unknown) => void>;
  /** Generic ribbon state registry (active/selected values), keyed like "sheet.bold". */
  editorState: Record<string, unknown>;
  setEditorActions: (actions: Record<string, (arg?: unknown) => void>) => void;
  setEditorState: (state: Record<string, unknown>) => void;
  addToast: (kind: ToastItem["kind"], message: string) => void;
  dismissToast: (id: string) => void;

  bootstrap: () => Promise<void>;
  openFile: (path?: string) => Promise<void>;
  openSanitizedCopy: (sourcePath: string, destPath?: string) => Promise<void>;
  createNew: (
    kind: DocumentKind,
    format: FormatId,
    version: VersionProfile,
    title: string,
    language?: string,
  ) => Promise<void>;
  saveActive: (asNewPath?: string) => Promise<void>;
  unlockActive: () => Promise<void>;
  convertActive: (
    targetFormat: FormatId,
    targetVersion: VersionProfile | null,
    destPath: string,
  ) => Promise<void>;
  refreshQuarantine: () => Promise<void>;
  deleteQuarantine: (id: string) => Promise<void>;
  sanitizeFromQuarantine: (id: string, destPath: string) => Promise<void>;
  runSelfTest: () => Promise<SecurityReport[]>;
  checkForUpdates: (silent?: boolean) => Promise<void>;
  installUpdate: () => Promise<void>;

  setActiveTab: (id: string) => void;
  closeTab: (id: string) => void;
  updateActiveBody: (body: DocumentBody, markDirty?: boolean) => void;
  updateActiveDocument: (updater: (doc: CanonicalDocument) => CanonicalDocument) => void;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  tabs: [],
  activeTabId: null,
  ribbonTab: "home",
  inspectorOpen: true,
  securityDrawerOpen: false,
  newDocModalOpen: false,
  quarantineModalOpen: false,
  convertModalOpen: false,
  printPreviewOpen: false,
  findBarOpen: false,
  presentMode: false,
  theme: "light",
  language: "tr",
  zoom: 100,
  loading: false,
  formats: [],
  quarantineList: [],
  toasts: [],
  appVersion: "0.3.0",
  updateModalOpen: false,
  updateChecking: false,
  updateInstalling: false,
  updateInfo: null,
  updateError: null,
  lastUpdateCheck: null,
  wordFormatActions: {},
  editorActions: {},
  editorState: {},

  setRibbonTab: (ribbonTab) => set({ ribbonTab }),
  toggleInspector: () => set((s) => ({ inspectorOpen: !s.inspectorOpen })),
  setSecurityDrawerOpen: (securityDrawerOpen) => set({ securityDrawerOpen }),
  setNewDocModalOpen: (newDocModalOpen) => set({ newDocModalOpen }),
  setQuarantineModalOpen: (quarantineModalOpen) => set({ quarantineModalOpen }),
  setConvertModalOpen: (convertModalOpen) => set({ convertModalOpen }),
  setPrintPreviewOpen: (printPreviewOpen) => set({ printPreviewOpen }),
  setFindBarOpen: (findBarOpen) => set({ findBarOpen }),
  setUpdateModalOpen: (updateModalOpen) => set({ updateModalOpen }),
  setPresentMode: (presentMode) => set({ presentMode }),
  toggleTheme: () =>
    set((s) => {
      const next = s.theme === "light" ? "dark" : "light";
      if (typeof document !== "undefined") {
        document.documentElement.setAttribute("data-theme", next);
      }
      return { theme: next };
    }),
  setLanguage: (language) => {
    if (typeof document !== "undefined") {
      document.documentElement.dir = getUiDirection(language);
      document.documentElement.lang = language;
    }
    set({ language });
  },
  setZoom: (zoom) => set({ zoom: Math.max(50, Math.min(200, zoom)) }),
  setWordFormatActions: (wordFormatActions) => set({ wordFormatActions }),
  setEditorActions: (editorActions) => set({ editorActions }),
  setEditorState: (editorState) => set({ editorState }),

  addToast: (kind, message) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts, { id, kind, message }] }));
    setTimeout(() => get().dismissToast(id), 5000);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  bootstrap: async () => {
    try {
      const [formats, quarantineList, appVersion] = await Promise.all([
        ipc.listSupportedFormats(),
        ipc.listQuarantineVault(),
        ipc.getAppVersion().catch(() => "0.3.0"),
      ]);
      set({ formats, quarantineList, appVersion });
      if (isTauriRuntime()) {
        void get().checkForUpdates(true);
      }
    } catch {
      // Offline / static unit test fallback
    }
  },

  openFile: async (explicitPath) => {
    const path = explicitPath ?? (await pickOpenFilePath());
    if (!path) return;
    set({ loading: true });
    try {
      const doc = await ipc.openDocument(path);
      const tabId = doc.id;
      set((s) => {
        const validTabs = getRibbonTabsForKind(doc.kind);
        return {
          tabs: [...s.tabs, { id: tabId, doc, dirty: false }],
          activeTabId: tabId,
          ribbonTab: validTabs.includes(s.ribbonTab) ? s.ribbonTab : "home",
          loading: false,
          securityDrawerOpen: doc.security.quarantined,
        };
      });
      if (doc.security.quarantined) {
        get().addToast("error", `Security alert: ${doc.title} was quarantined (${doc.security.findings.length} threats blocked).`);
        await get().refreshQuarantine();
      } else if (doc.protection.is_read_only) {
        get().addToast("warning", `${doc.title} is read-only protected. You can unlock editing from the banner.`);
      } else {
        get().addToast("success", `Opened ${doc.title}`);
      }
    } catch (err) {
      set({ loading: false });
      get().addToast("error", err instanceof Error ? err.message : String(err));
    }
  },

  openSanitizedCopy: async (sourcePath, explicitDest) => {
    const ext = sourcePath.split(".").pop() || "docx";
    const safeExt = ext === "docm" ? "docx" : ext === "xlsm" ? "xlsx" : ext === "pptm" ? "pptx" : ext;
    const dest =
      explicitDest ??
      (await pickSaveFilePath(`safe_${sourcePath.split(/[\\/]/).pop() ?? "document"}`, safeExt)) ??
      sourcePath.replace(/\.([^.]+)$/, `.safe.${safeExt}`);
    set({ loading: true });
    try {
      const cleanDoc = await ipc.openSanitizedCopy(sourcePath, dest);
      set((s) => ({
        tabs: [...s.tabs, { id: cleanDoc.id, doc: cleanDoc, dirty: false }],
        activeTabId: cleanDoc.id,
        loading: false,
        securityDrawerOpen: false,
      }));
      get().addToast("success", `Opened sanitized Safe Copy: ${cleanDoc.title}`);
    } catch (err) {
      set({ loading: false });
      get().addToast("error", err instanceof Error ? err.message : String(err));
    }
  },

  createNew: async (kind, format, version, title, language) => {
    set({ loading: true });
    try {
      const doc = await ipc.createNewDocument(kind, format, version, title, language);
      set((s) => {
        const validTabs = getRibbonTabsForKind(doc.kind);
        return {
          tabs: [...s.tabs, { id: doc.id, doc, dirty: true }],
          activeTabId: doc.id,
          ribbonTab: validTabs.includes(s.ribbonTab) ? s.ribbonTab : "home",
          newDocModalOpen: false,
          loading: false,
        };
      });
      get().addToast("success", `Created ${doc.title}.${doc.format}`);
    } catch (err) {
      set({ loading: false });
      get().addToast("error", err instanceof Error ? err.message : String(err));
    }
  },

  saveActive: async (asNewPath) => {
    const active = get().tabs.find((t) => t.id === get().activeTabId);
    if (!active) return;
    const ext = active.doc.format;
    const targetPath =
      asNewPath ??
      active.doc.source_path ??
      (await pickSaveFilePath(`${active.doc.title}.${ext}`, ext));
    if (!targetPath) return;

    set({ loading: true });
    try {
      const surgical = active.doc.preservation_mode === "surgical_patch" && !asNewPath;
      const saved = await ipc.saveDocument(active.doc, targetPath, surgical);
      set((s) => ({
        tabs: s.tabs.map((t) => (t.id === active.id ? { ...t, doc: saved, dirty: false } : t)),
        loading: false,
      }));
      get().addToast("success", `Saved ${saved.title}`);
    } catch (err) {
      set({ loading: false });
      get().addToast("error", err instanceof Error ? err.message : String(err));
    }
  },

  unlockActive: async () => {
    const active = get().tabs.find((t) => t.id === get().activeTabId);
    if (!active || !active.doc.source_path) return;
    set({ loading: true });
    try {
      const unlocked = await ipc.unlockProtection(active.doc.source_path, null, true);
      set((s) => ({
        tabs: s.tabs.map((t) => (t.id === active.id ? { ...t, doc: unlocked } : t)),
        loading: false,
      }));
      get().addToast("success", `Read-only protection removed from ${unlocked.title}`);
    } catch (err) {
      set({ loading: false });
      get().addToast("error", err instanceof Error ? err.message : String(err));
    }
  },

  convertActive: async (targetFormat, targetVersion, destPath) => {
    const active = get().tabs.find((t) => t.id === get().activeTabId);
    if (!active) return;
    set({ loading: true });
    try {
      const converted = await ipc.convertInMemory(active.doc, targetFormat, targetVersion, destPath);
      set((s) => ({
        tabs: [...s.tabs, { id: converted.id, doc: converted, dirty: false }],
        activeTabId: converted.id,
        convertModalOpen: false,
        loading: false,
      }));
      get().addToast("success", `Converted to ${converted.title}.${converted.format}`);
    } catch (err) {
      set({ loading: false });
      get().addToast("error", err instanceof Error ? err.message : String(err));
    }
  },

  refreshQuarantine: async () => {
    try {
      const list = await ipc.listQuarantineVault();
      set({ quarantineList: list });
    } catch {
      // Ignore
    }
  },

  deleteQuarantine: async (id) => {
    try {
      await ipc.deleteQuarantineEntry(id);
      await get().refreshQuarantine();
      get().addToast("info", "Deleted entry from Quarantine Vault");
    } catch (err) {
      get().addToast("error", err instanceof Error ? err.message : String(err));
    }
  },

  sanitizeFromQuarantine: async (id, destPath) => {
    set({ loading: true });
    try {
      const cleanDoc = await ipc.sanitizeQuarantineEntry(id, destPath);
      set((s) => ({
        tabs: [...s.tabs, { id: cleanDoc.id, doc: cleanDoc, dirty: false }],
        activeTabId: cleanDoc.id,
        quarantineModalOpen: false,
        loading: false,
      }));
      get().addToast("success", `Sanitized and opened ${cleanDoc.title}`);
    } catch (err) {
      set({ loading: false });
      get().addToast("error", err instanceof Error ? err.message : String(err));
    }
  },

  runSelfTest: async () => {
    const reports = await ipc.runSecuritySelfTest();
    get().addToast("success", `Security self-test passed (${reports.length} threat probes verified).`);
    return reports;
  },

  checkForUpdates: async (silent = false) => {
    set({ updateChecking: true, updateError: null });
    try {
      const info = await ipc.checkForUpdates();
      set({
        updateChecking: false,
        updateInfo: info,
        appVersion: info.current_version || get().appVersion,
        lastUpdateCheck: new Date().toISOString(),
        updateError: null,
      });
      if (!silent) {
        if (info.update_available) {
          get().addToast("info", `Yeni surum mevcut: v${info.latest_version}`);
        } else {
          get().addToast("success", `Libre-Office guncel (v${info.current_version}).`);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({ updateChecking: false, updateError: msg });
      if (!silent) {
        get().addToast("error", msg);
      }
    }
  },

  installUpdate: async () => {
    const info = get().updateInfo;
    if (!info) return;
    set({ updateInstalling: true, updateError: null });
    try {
      const res = await ipc.installGithubUpdate(info);
      get().addToast(
        "success",
        res.sha256_verified
          ? `${res.message} (SHA-256 verified)`
          : res.message,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({ updateInstalling: false, updateError: msg });
      get().addToast("error", msg);
    }
  },

  setActiveTab: (activeTabId) =>
    set((s) => {
      const target = s.tabs.find((t) => t.id === activeTabId);
      if (!target) return { activeTabId };
      const validTabs = getRibbonTabsForKind(target.doc.kind);
      return {
        activeTabId,
        ribbonTab: validTabs.includes(s.ribbonTab) ? s.ribbonTab : "home",
      };
    }),
  closeTab: (id) =>
    set((s) => {
      const next = s.tabs.filter((t) => t.id !== id);
      const nextActive =
        s.activeTabId === id ? (next[next.length - 1]?.id ?? null) : s.activeTabId;
      return { tabs: next, activeTabId: nextActive };
    }),

  updateActiveBody: (body, markDirty = true) =>
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === s.activeTabId
          ? { ...t, dirty: markDirty ? true : t.dirty, doc: { ...t.doc, body } }
          : t,
      ),
    })),

  updateActiveDocument: (updater) =>
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === s.activeTabId ? { ...t, dirty: true, doc: updater(t.doc) } : t,
      ),
    })),
}));
