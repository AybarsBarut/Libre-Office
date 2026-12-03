# ADR 0002: Surgical OOXML and ODF Round-Trip Patching

## Status
Accepted

## Context
Conventional office converters parse a `.docx`, `.xlsx`, `.pptx`, or `.odt` file into a simplified intermediate representation and re-serialize the entire archive on save. This destroys untouched headers, footers, styles, numbering definitions, themes, charts, embedded drawings, line-spacing details, and version-specific compatibility namespaces (`w:compatSetting`, `mc:AlternateContent`, `w14:`/`w15:`/`w16:`).

## Decision
Every block and element in `core-model` (`WordBlock`, `Sheet` cell, `SlideElement`) carries an optional `origin_path` and a `dirty` boolean flag:
1. On load, `origin_path` records the exact structural coordinate (e.g., `p[3]`, `tbl[0]/tr[1]/tc[2]/p[0]`) and compatibility version (`Word2007` through `Word2021_365` / `OoxmlStrict` / `Odf1_1`..`1_3`).
2. On save in `SurgicalPatch` mode, the original ZIP archive is cloned entry-by-entry verbatim for all unmodified parts (`styles.xml`, `numbering.xml`, `theme/`, `media/`, `headers/footers`, `charts/`, `[Content_Types].xml`, `_rels/`).
3. Only XML nodes corresponding to modified (`dirty == true`), inserted, or removed blocks are patched in `word/document.xml`, `xl/worksheets/sheetN.xml`, `ppt/slides/slideN.xml`, or ODF `content.xml`, keeping untouched `w:pPr`, `w:rPr`, `w:sectPr`, and XML namespaces intact.

## Consequences
- Existing corporate templates, multi-version Word/Excel/PowerPoint files, and complex layouts survive edits without line-shift or style loss.
- Creating new documents explicitly targets the user-selected historical or modern version profile.
