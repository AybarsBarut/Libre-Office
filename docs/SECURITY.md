# Libre-Office Security Architecture

Libre-Office treats every inbound document as untrusted input. Security enforcement occurs across four independent defense layers.

## Defense-in-Depth Pipeline

```mermaid
sequenceDiagram
    participant User
    participant UI as WebView UI (CSP Locked)
    participant Host as Tauri Host
    participant Worker as sandbox-worker (Job Object)
    participant Vault as Quarantine Vault

    User->>UI: Open Document
    UI->>Host: open_document(path)
    Host->>Worker: Scan & Parse (Memory + Timeout Bounded)
    Worker->>Worker: MagicSniffer + ArchiveGuard + XmlGuard + Format Scanners
    alt Threat Detected (High / Critical)
        Worker->>Vault: Store Isolated Copy + Audit Ledger
        Worker-->>Host: Quarantined SecurityReport (No Active Payloads)
        Host-->>UI: Display Quarantine Banner & Threat Details
        User->>UI: Request Safe Copy
        UI->>Host: open_sanitized_copy(path, dest)
        Host->>Worker: Strip Active Vectors & Rebuild Clean Package
        Worker-->>UI: Open Sanitized CanonicalDocument
    else Clean or Low Informational
        Worker-->>UI: Return CanonicalDocument + SecurityReport
    end
```

## Threat Coverage Matrix

| Format Family | Blocked / Detected Attack Vectors | Sanitization Action |
| :--- | :--- | :--- |
| **PDF (1.0 - 2.0)** | `/JavaScript`, `/JS`, `/OpenAction`, `/AA`, `/Launch`, `/GoToR`, `/GoToE`, `/SubmitForm`, `/ImportData`, `/RichMedia`, `/EmbeddedFile`, `/Filespec`, `/XFA`, dangerous `/URI` (`cmd:`, `file:`, `ms-msdt:`, `javascript:`, `powershell:`), page-count bombs (>10,000), polyglots | Strip active action dictionaries and embedded files via `lopdf` across catalog, pages, and annotations while preserving content streams, fonts, and layout |
| **OOXML (DOCX/XLSX/PPTX/M)** | `vbaProject.bin`, `vbaData.xml`, `activeX/`, `embeddings/`, `macrosheets/` (XLM 4.0), `DDE`/`DDEAUTO`/`INCLUDEPICTURE` field codes, `TargetMode="External"` (`attachedTemplate` / Follina `ms-msdt:`, tracking beacons), `customUI` hooks, XXE `<!ENTITY>`, ZIP bombs, `../` Zip Slip | Repack OPC archive excluding macro/ActiveX/embedding/external parts, remove DDE fields and XXE declarations, update `[Content_Types].xml` cleanly |
| **OLE2 Legacy (DOC/XLS/PPT)** | `Macros`, `VBA`, `_VBA_PROJECT`, `_VBA_PROJECT_CUR`, `ObjectPool`, `Ole10Native` PE/ELF/LNK payloads, Equation.3 CLSID (`0002CE02-0000-0000-C000-000000000046`), DDE strings | Quarantine raw binary and extract/export strictly text and layout into a clean script-free format (`.docx` / `.pdf` / `.odt`) |
| **ODF (ODT/ODS/ODP)** | `Basic/`, `Scripts/`, `<office:scripts>`, `<script:event-listener>`, `javascript:`/`file:` `xlink:href`, SVG `<script>`, XXE, ZIP bombs | Repack ODF archive stripping script directories, XML script/event nodes, and dangerous external links |
| **RTF** | `\object`, `\objdata`, `\objautlink`, `\objclass` (Equation.3, Package), `\field` DDE/INCLUDEPICTURE, embedded hex PE headers | Strip embedded objects and dangerous field directives while preserving text, font table, color table, and paragraph/table formatting |
| **HTML** | `<script>`, `on*=` event handlers, `<iframe>`, `<object>`, `<embed>`, `javascript:`/`vbscript:`/`data:text/html` URIs, CSS `expression()` | Allowlist sanitization removing executable tags, attributes, frames, and unsafe URIs |

## WebView & Runtime Isolation

- **Strict CSP**: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ipc: http://ipc.localhost; object-src 'none'; frame-src 'none'; base-uri 'none'`
- **PDF.js Hardening**: Local worker only, `isEvalSupported: false`, `enableScripting: false`, zero remote range requests.
- **Process Limits**: `sandbox-worker` runs inside a Windows Job Object with `ActiveProcessLimit = 1`, `ProcessMemoryLimit = 512 MiB`, `KILL_ON_JOB_CLOSE`, and a 30-second execution ceiling.
