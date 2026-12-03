# ADR 0001: Tauri v2 + Rust Sandbox Worker Architecture

## Status
Accepted

## Context
Opening untrusted office and PDF documents in a desktop editor carries high risk: native C/C++ parser memory corruption, embedded macros, PDF JavaScript/Launch exploits, external template fetches, and decompression bombs. At the same time, the application must feel responsive, stay lightweight on system RAM and CPU, and present a modern Apple-meets-Microsoft desktop UI.

## Decision
1. Use **Tauri v2** with native WebView2/WebKit and a **React 19 + TypeScript** UI under a strict Content Security Policy (`script-src 'self'`, `object-src 'none'`, `frame-src 'none'`).
2. Implement all parsing, threat scanning, sanitization, protection unlocking, and format conversion in **pure Rust** workspace crates (`core-model`, `doc-security`, `doc-formats`, `doc-convert`).
3. Isolate document ingestion and transformation inside a dedicated **`sandbox-worker`** binary (`libre-office-worker`) supervised on Windows by a **Windows Job Object** (single active process, 512 MiB memory cap, kill-on-close) and bounded timeout.

## Consequences
- Zero native C/C++ office parser memory vulnerabilities in the core ingestion path.
- Significantly lower idle and active RAM usage compared to Electron-based suites.
- Clear trust boundary between untrusted document bytes (worker) and interactive UI state (WebView).
