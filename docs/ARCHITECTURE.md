# Libre-Office Architecture

Libre-Office is a universal, layout-preserving, security-hardened desktop office suite built on Tauri v2 (Rust backend + native WebView2/WebKit UI) and React 19 / TypeScript.

## System Topology

```mermaid
flowchart LR
    UI["React 19 + TypeScript UI (Strict CSP WebView)"] -->|Typed IPC| Tauri["Tauri v2 Host (src-tauri)"]
    Tauri -->|Spawns inside OS Job Object| Worker["sandbox-worker (libre-office-worker)"]
    Worker --> Sec["doc-security (Magic, ZIP/XXE Guard, Scanners, Sanitizer, Vault)"]
    Worker --> Fmt["doc-formats (OOXML, OLE2, ODF, RTF, PDF, CSV, MD, HTML, TXT, EPUB)"]
    Worker --> Conv["doc-convert (Cross-Format & Version Router)"]
    Sec --> Model["core-model (Canonical Document Model & Protection State)"]
    Fmt --> Model
    Conv --> Model
```

## Core Design Principles

1. **Process-Level Isolation**: Untrusted documents are never parsed in the UI process or Tauri host process directly. All parsing, scanning, and sanitization execute in `libre-office-worker`, constrained on Windows by a Job Object (memory cap, single-process limit, automatic termination on close) and strict execution timeout.
2. **Surgical Round-Trip Fidelity**: Every paragraph, table cell, and slide element in the Canonical Document Model (`core-model`) tracks its `origin_path` and `dirty` flag. When saving modified `.docx`, `.xlsx`, `.pptx`, or `.odt`/`.ods`/`.odp` packages, untouched XML parts, media, themes, headers, footers, charts, and version-specific compatibility namespaces (`w:compat`, `mc:AlternateContent`, `w14:`/`w15:`/`w16:`) are preserved verbatim.
3. **Zero Active Code Execution**: Macros (`vbaProject.bin`, XLM 4.0, StarBasic), DDE/DDEAUTO fields, external template fetches (such as `ms-msdt:` Follina), PDF `/JavaScript` / `/OpenAction` / `/Launch` / `/XFA` actions, XXE entities, and ZIP/XML bombs are detected prior to rendering, quarantined cleanly, and stripped on demand into a layout-preserving Safe Copy.
4. **Universal Format & Version Coverage**: Supports reading, editing, creating, and converting across Word (`.docx` 2007-365/Strict, `.docm`, `.dotx`, `.doc` OLE2, `.odt`, `.rtf`, `.md`, `.html`, `.txt`, `.epub`), Spreadsheets (`.xlsx`, `.xlsm`, `.xls`, `.xlsb`, `.ods`, `.csv`, `.tsv`), Presentations (`.pptx`, `.pptm`, `.ppt`, `.odp`), and Fixed-Layout PDF (`1.0`-`2.0`).
5. **Non-Destructive Read-Only Unlock**: Detects OS read-only file flags and format-level write restrictions (`w:documentProtection`, `w:writeProtection`, `sheetProtection`, `workbookProtection`, `p:modifyVerifier`, ODF edit protection, PDF owner `/P` permissions) and unlocks them transparently into an editable document.
