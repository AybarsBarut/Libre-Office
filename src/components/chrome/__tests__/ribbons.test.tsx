import { describe, expect, it } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { RibbonToolbar } from "../RibbonToolbar";
import { getRibbonTabsForKind, useWorkspaceStore } from "../../../store/workspace";
import type { CanonicalDocument, DocumentBody, DocumentKind, FormatId, VersionProfile } from "../../../types/document";

function makeDoc(kind: DocumentKind, format: FormatId, detected_version: VersionProfile, body: DocumentBody): CanonicalDocument {
  return {
    id: `test-${kind}`,
    source_path: null,
    title: `Test ${kind}`,
    kind,
    format,
    detected_version,
    encoding: "UTF-8",
    metadata: {},
    protection: {
      is_read_only: false,
      os_read_only: false,
      format_protections: [],
      unlocked_by_user: false,
    },
    security: {
      sha256: "0".repeat(64),
      detected_mime: "application/octet-stream",
      extension_mismatch: false,
      risk_level: "safe",
      quarantined: false,
      code_execution_blocked: false,
      external_network_blocked: false,
      findings: [],
      sanitization_applied: false,
      sanitization_actions: [],
      scanned_at: "2026-12-04T00:00:00Z",
    },
    preservation_mode: "surgical_patch",
    body,
  };
}

function mountDoc(doc: CanonicalDocument) {
  useWorkspaceStore.setState({
    language: "en",
    ribbonTab: "home",
    tabs: [{ id: "tab-1", doc, dirty: false }],
    activeTabId: "tab-1",
    quarantineList: [],
    loading: false,
  });
}

describe("Contextual Office Ribbons", () => {
  it("renders all Word ribbon tabs without error", () => {
    const wordDoc = makeDoc("word", "docx", "word2021_365", {
      type: "word",
      page_setup: {
        width_mm: 210,
        height_mm: 297,
        orientation: "portrait",
        margins_mm: { top: 25.4, bottom: 25.4, left: 25.4, right: 25.4 },
        columns: 1,
      },
      headers: [],
      footers: [],
      blocks: [],
    });
    mountDoc(wordDoc);
    render(<RibbonToolbar />);

    for (const tabId of getRibbonTabsForKind("word")) {
      act(() => {
        useWorkspaceStore.getState().setRibbonTab(tabId);
      });
      expect(screen.getAllByRole("tab").length).toBe(getRibbonTabsForKind("word").length);
    }
    act(() => {
      useWorkspaceStore.getState().setRibbonTab("home");
    });
    expect(screen.getByLabelText("Font Family")).toBeTruthy();
    expect(screen.getByLabelText("Font Size")).toBeTruthy();
  });

  it("renders all Spreadsheet ribbon tabs and Extreme Excel actions", () => {
    const sheetDoc = makeDoc("spreadsheet", "xlsx", "excel2013_365", {
      type: "spreadsheet",
      active_sheet_index: 0,
      sheets: [
        {
          name: "Sheet1",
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
    mountDoc(sheetDoc);
    render(<RibbonToolbar />);

    for (const tabId of getRibbonTabsForKind("spreadsheet")) {
      act(() => {
        useWorkspaceStore.getState().setRibbonTab(tabId);
      });
    }
    act(() => {
      useWorkspaceStore.getState().setRibbonTab("formulas");
    });
    expect(screen.getByRole("button", { name: /Insert Function \(fx\)/i })).toBeTruthy();
    act(() => {
      useWorkspaceStore.getState().setRibbonTab("data");
    });
    expect(screen.getByRole("button", { name: /Goal Seek/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Analyze Data/i })).toBeTruthy();
  });

  it("renders Presentation and Vector Draw (.odg) ribbon tabs", () => {
    const drawDoc = makeDoc("presentation", "odg", "odf1_3", {
      type: "presentation",
      width_pt: 720,
      height_pt: 540,
      slides: [
        {
          index: 0,
          dirty: false,
          title: "Canvas 1",
          notes: "",
          elements: [],
        },
      ],
    });
    mountDoc(drawDoc);
    render(<RibbonToolbar />);

    for (const tabId of getRibbonTabsForKind("presentation")) {
      act(() => {
        useWorkspaceStore.getState().setRibbonTab(tabId);
      });
    }
    const drawTabBtn = screen.getByRole("tab", { name: /Draw/i });
    fireEvent.click(drawTabBtn);
    expect(screen.getByRole("button", { name: /Shapes & Connectors Dock/i })).toBeTruthy();
  });

  it("renders PDF Acrobat Markup and Accessibility ribbon tabs", () => {
    const pdfDoc = makeDoc("pdf", "pdf", "pdf1_7", {
      type: "pdf",
      pdf_version: "1.7",
      page_count: 1,
      pages: [
        {
          page_number: 1,
          width_pt: 612,
          height_pt: 792,
          rotation: 0,
          text_content: "Sample PDF",
        },
      ],
      annotations: [],
      outlines: [],
      can_extract_text: true,
      encrypted_restrictions: [],
    });
    mountDoc(pdfDoc);
    render(<RibbonToolbar />);

    for (const tabId of getRibbonTabsForKind("pdf")) {
      act(() => {
        useWorkspaceStore.getState().setRibbonTab(tabId);
      });
    }
    const accTab = screen.getByRole("tab", { name: /Accessibility/i });
    fireEvent.click(accTab);
    expect(screen.getByRole("button", { name: /Autotag Document/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Accessibility Check/i })).toBeTruthy();
  });
});
