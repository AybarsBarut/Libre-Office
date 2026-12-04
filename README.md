# Libre-Office

**If it is defined as a document, it means we support it.**

Libre-Office is a security-first, layout-preserving universal desktop office suite built with **Tauri v2 (Rust backend + native WebView)** and **React 19 + TypeScript**. It combines Microsoft Office ribbon familiarity with a clean, Apple-inspired workspace while enforcing strict process-level document isolation and surgical XML round-trip preservation.

## Core Capabilities

- **Universal Format & Version Coverage**:
  - **Word & Text**: `.docx` (Word 2007 Compat 12, Word 2010 Compat 14, Word 2013-2019 Compat 15, Word 2021/365 `w16`, OOXML Strict), `.docm`, `.dotx`, `.doc` (Word 97-2003 OLE2 FIB/Piece Table), `.odt` (ODF 1.1 / 1.2 / 1.3), `.rtf` (RTF 1.9 Unicode + codepages), `.md` (CommonMark), `.html`, `.txt` (UTF-8, UTF-16LE/BE, Windows-1254/1252 auto-detection), and `.epub`. Contextual Word Ribbon covers full typography (font family, numeric size, colors, highlights, subscript/superscript, change case, format painter), lists, indentation, multi-column layout, page color/watermarks, headers/footers, inline image resize, hyperlinks, tables, auto TOC, citations, outline navigation, and raw source mode.
  - **Spreadsheets (Extreme Engine)**: `.xlsx` (Excel 2007 / 2013-365 / OOXML Strict), `.xlsm`, `.xls` (BIFF), `.xlsb`, `.ods` (ODF 1.2 / 1.3), `.csv` (RFC 4180 + delimiter sniffer), and `.tsv`, backed by a **70+ Excel formula engine** (`VLOOKUP`, `XLOOKUP`, `INDEX`, `MATCH`, `SUMIFS`, `COUNTIFS`, `AVERAGEIFS`, `PMT`, `NPV`, `IRR`, `MEDIAN`, `STDEV`, `IFS`, `SWITCH`, `IFERROR`, `TEXTJOIN`, cross-sheet `Sheet2!A1` refs, Named Ranges), Pivot Table builder, Conditional Formatting (rules, data bars, color scales), SVG Charts, Sparklines, Data Validation, AutoFilter, Goal Seek, and Analyze Data.
  - **Presentations & Vector Draw**: `.pptx` (PowerPoint 2007 / 2013-365 / OOXML Strict), `.pptm`, `.ppt` (PowerPoint 97-2003 OLE2 record walker), `.odp`, `.odg` (OpenDocument Drawing), and `.svg` (sanitized XML vector graphics), with interactive canvas drag/resize/rotate, z-ordering, grid snap, 26-shape SVG catalog & Shapes/Connectors Dock, theme presets, layouts, transitions, speaker notes, and fullscreen presentation (`F5`).
  - **Fixed-Layout PDF & Accessibility**: PDF 1.0 - 2.0 viewing via hardened `pdfjs-dist` (`isEvalSupported: false`, `enableScripting: false`), Acrobat-style Markup (`FreeText`, Highlight, Underline, Strikeout, Shapes, Arrows, Freehand Ink, Stamps, Redaction, Safe Links), page rotation/insert/delete, left navigation (`Pages`, `Outline`, `Notes`, `Accessibility Tags` tree), right Accessibility panel (`Autotag Document`, 6-point `Accessibility Check`, Alt Text, Reading Order overlay), and Unicode TrueType PDF generation (`CIDFontType2` + `Identity-H` + `/ToUnicode` CMap).
- **Surgical Round-Trip Layout Preservation**:
  - Every paragraph, table, sheet cell, and slide in `core-model` tracks its `origin_path` and `dirty` state.
  - Modifying an existing `.docx`, `.odt`, `.xlsx`, or `.pptx` clones untouched archive entries (`styles.xml`, `numbering.xml`, `theme/`, `media/`, `headers/`, `footers/`, `[Content_Types].xml`) verbatim and patches only modified XML nodes.
- **Read-Only Unlock**:
  - Detects and cleanly strips OS read-only permissions, OOXML `w:documentProtection` / `w:writeProtection` / `w:readOnlyRecommended`, Excel `sheetProtection` / `workbookProtection` / `fileSharing`, PowerPoint `p:modifyVerifier`, ODF `LoadReadonly` / protected attributes, and PDF owner permission flags (refusing stream-encrypted PDFs that require a user open password).
- **Active Threat Isolation & Zero Code Execution**:
  - All document parsing and scanning runs inside an isolated `libre-office-worker` process constrained on Windows by a fail-closed Job Object (1 active process, 512 MiB memory ceiling, kill-on-close, 30s timeout).
  - Detects and quarantines disguised executables/polyglots (`MagicSniffer`), ZIP bombs & Zip Slip (`ArchiveGuard` with bounded decompression), XXE / Billion Laughs (`XmlGuard`), PDF `/JavaScript` / `/JS` / `#XX` hex-obfuscated names / `/OpenAction` / `/AA` / `/Launch` / `/XFA` / `/RichMedia` / `/EmbeddedFile` / unsafe `/URI` schemes, OOXML VBA macros / ActiveX / XLM 4.0 / DDE / `ms-msdt:` Follina relationships, OLE2 VBA / Equation.3 CLSID, ODF script libraries, RTF `\object`/`\objdata`, SVG `<script>` / `<foreignObject>` / event handlers, and HTML/EPUB script vectors.
  - Produces layout-preserving **Safe Copies** stripping active payloads on demand.
- **Multilingual & Bidirectional UI**:
  - Full Unicode and RTL/LTR document direction support (`tr`, `en`, `ar` with mirrored RTL interface, `de`, `fr`, `es`, `ja`, `zh`, `ru`), plus paginated print preview and `@media print` styling.

## Architecture

```mermaid
flowchart LR
    UI["React 19 + TypeScript UI (Strict CSP WebView)"] -->|Typed IPC| Tauri["Tauri v2 Host (src-tauri)"]
    Tauri -->|Fail-Closed Windows Job Object| Worker["sandbox-worker (libre-office-worker)"]
    Worker --> Sec["doc-security (Scanners, Bounded Guards, Safe-Copy Sanitizer, Vault)"]
    Worker --> Fmt["doc-formats (OOXML, OLE2, ODF, RTF, PDF, CSV, MD, HTML, TXT, EPUB)"]
    Worker --> Conv["doc-convert (Cross-Format & Version Router)"]
    Sec --> Model["core-model (Canonical Document Model & Protection State)"]
    Fmt --> Model
    Conv --> Model
```

Further technical documentation:
- [Architecture Overview](docs/ARCHITECTURE.md)
- [Security Architecture](docs/SECURITY.md)
- [Supported Format Matrix](docs/FORMAT_MATRIX.md)
- [ADR 0001: Tauri v2 + Rust Sandbox Worker](docs/ADR/0001-tauri-rust-sandbox-architecture.md)
- [ADR 0002: Surgical OOXML & ODF Round-Trip](docs/ADR/0002-surgical-ooxml-odf-roundtrip.md)

## Development & Verification

Prerequisites: Rust (`rustc` / `cargo`), Node.js (`npm`), and Windows Edge WebView2 (or platform WebKitGTK).

```bash
# Install frontend dependencies
npm install

# Build isolated Rust parser/scanner worker & standalone Windows release binary
npm run build:windows

# Run standalone Windows desktop app directly (no localhost / dev server required)
.\target\release\libre-office.exe

# Run all Rust workspace tests & Clippy lints
cargo test --workspace --exclude libre-office
cargo clippy --workspace --all-targets

# Run frontend TypeScript check, Vitest unit tests, and production bundle
npm run typecheck
npm run test
npm run build
```

## Windows File Associations ("Birlikte Ac" & Default Apps)

Libre-Office registers per-user Windows Explorer associations under `HKCU` (requiring no administrator privileges) for all **31 supported extensions** (`.docx`, `.docm`, `.dotx`, `.doc`, `.odt`, `.rtf`, `.md`, `.markdown`, `.html`, `.htm`, `.txt`, `.log`, `.json`, `.xml`, `.yaml`, `.yml`, `.epub`, `.xlsx`, `.xlsm`, `.xls`, `.xlsb`, `.ods`, `.csv`, `.tsv`, `.pptx`, `.pptm`, `.ppt`, `.odp`, `.odg`, `.svg`, `.pdf`):

- **Automatic on Launch**: Running `libre-office.exe` automatically registers `HKCU\Software\Classes\LibreOffice.Document`, `Applications\libre-office.exe\SupportedTypes`, `OpenWithProgids`, and `RegisteredApplications` so Libre-Office appears in Windows Explorer **"Birlikte ac"** and Windows Settings **Default Apps**.
- **Single-Instance Tab Forwarding**: Double-clicking additional documents while Libre-Office is open focuses the existing window and opens each document as a new tab without WebView2 lock conflicts.
- **Manual / CLI Registration**: You can also trigger registration from the Welcome Hub or via PowerShell:
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\register-windows-associations.ps1
  ```

## Built-in GitHub Release Updater

Libre-Office includes a built-in version checker and SHA-256 verified Windows updater backed by GitHub Releases (`AybarsBarut/Libre-Office`):

- Checks `https://api.github.com/repos/AybarsBarut/Libre-Office/releases/latest` on desktop startup or via the TitleBar version badge (`v0.3.0`) and Welcome Hub action bar.
- Strictly restricts downloads to `https://github.com/AybarsBarut/Libre-Office/` and GitHub release asset CDN hosts, enforces a 150 MB payload cap, verifies `SHA256SUMS.txt` checksums before extraction, and performs an atomic background executable swap and relaunch on Windows.
