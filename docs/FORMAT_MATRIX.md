# Libre-Office Supported Format & Version Matrix

| Family | Extension | Read | Edit / Save | Create New | Target Versions | Protection Unlock | Format Conversion |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Word** | `.docx` | Full (Surgical XML) | Full (Surgical Patch) | Yes | Word 2007, 2010, 2013-2019, 2021/365, OOXML Strict | Yes (`w:documentProtection`, `w:writeProtection`) | DOCX, ODT, RTF, MD, HTML, TXT, PDF |
| **Word** | `.docm`, `.dotx` | Full (Macros Isolated) | Safe Copy to `.docx` | Via `.docx` | Word 2007-365 | Yes | DOCX, ODT, RTF, MD, HTML, TXT, PDF |
| **Word Legacy** | `.doc` (OLE2) | Full (FIB + Piece Table) | Export to `.docx`/`.odt`/`.pdf` | No (legacy binary) | Word 97-2003 (BIFF/FIB) | Yes (read-only export) | DOCX, ODT, RTF, MD, HTML, TXT, PDF |
| **Word ODF** | `.odt` | Full (Surgical XML) | Full (Surgical Patch) | Yes | ODF 1.1, 1.2, 1.3 | Yes | DOCX, ODT, RTF, MD, HTML, TXT, PDF |
| **Rich Text** | `.rtf` | Full (Codepage + Unicode) | Full | Yes | RTF 1.9 (Unicode `\uN`) | N/A | DOCX, ODT, RTF, MD, HTML, TXT, PDF |
| **Markup / Text** | `.md`, `.html`, `.txt`, `.epub` | Full (`encoding_rs`) | Full (`.md`, `.html`, `.txt`) | Yes | CommonMark, HTML5, UTF-8 | OS flag | DOCX, ODT, RTF, MD, HTML, TXT, PDF |
| **Spreadsheet** | `.xlsx`, `.xlsm` | Full (`calamine` + XML) | Full (Surgical Patch) | Yes | Excel 2007, 2013-365, OOXML Strict | Yes (`sheetProtection`, `workbookProtection`) | XLSX, ODS, CSV, TSV, HTML, PDF |
| **Spreadsheet Legacy** | `.xls`, `.xlsb` | Full (`calamine`) | Export to `.xlsx`/`.ods` | No (legacy binary) | Excel 97-2003 (BIFF2-8) | Yes | XLSX, ODS, CSV, TSV, HTML, PDF |
| **Spreadsheet ODF** | `.ods` | Full | Full | Yes | ODF 1.2, 1.3 | Yes | XLSX, ODS, CSV, TSV, HTML, PDF |
| **Delimited** | `.csv`, `.tsv` | Full (Encoding + Sniffer) | Full | Yes | RFC 4180 CSV / TSV | OS flag | XLSX, ODS, CSV, TSV, HTML, PDF |
| **Presentation** | `.pptx`, `.pptm` | Full | Full (Surgical Patch + 26 SVG Shapes) | Yes | PowerPoint 2007, 2013-365, OOXML Strict | Yes (`p:modifyVerifier`) | PPTX, ODP, ODG, SVG, HTML, PDF |
| **Presentation Legacy** | `.ppt` (OLE2) | Full (Slide/Text atoms) | Export to `.pptx`/`.odp`/`.pdf` | No (legacy binary) | PowerPoint 97-2003 | Yes | PPTX, ODP, ODG, SVG, HTML, PDF |
| **Presentation ODF** | `.odp` | Full | Full (Shapes, Transitions, Layouts) | Yes | ODF 1.2, 1.3 | Yes | PPTX, ODP, ODG, SVG, HTML, PDF |
| **Vector Draw** | `.odg` | Full (ODF XML) | Full (Surgical Patch + Shapes Dock) | Yes | ODF 1.2, 1.3 | Yes | PPTX, ODP, ODG, SVG, HTML, PDF |
| **Vector Graphics** | `.svg` | Full (Sanitized XML) | Full (Script/foreignObject Stripped) | Yes | SVG 1.1 | N/A | PPTX, ODP, ODG, SVG, HTML, PDF |
| **Fixed Layout** | `.pdf` | Full (`lopdf` + hardened `pdfjs-dist`) | Annotations (`FreeText`, Shapes, Ink, Stamps, Redact, Links) + Page Ops + Accessibility Tags | Yes (Unicode TTF) | PDF 1.4, 1.7, 2.0, PDF/A-2b | Yes (Owner `/P` restrictions) | Sanitized PDF, DOCX, ODT, MD, HTML, TXT |
