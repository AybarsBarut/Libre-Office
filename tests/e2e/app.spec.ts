import path from "node:path";
import { expect, test } from "@playwright/test";

const ARTIFACT_DIR = process.env.QA_ARTIFACT_DIR || "test-results/qa-screenshots";

test("Libre-Office full E2E suite: Welcome, Word, Convert, Spreadsheet, Quarantine, Read-Only Unlock, Arabic RTL, Dark Mode, Print Preview", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  await page.goto("/");

  // 1. Welcome Hub renders
  await expect(page.getByText("Libre-Office", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/Word|DOCX/i).first()).toBeVisible();
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "qa_01_welcome_hub.png") });

  // 2. Create a new Word (.docx) document targeting Word 2010
  await page.getByRole("button", { name: /Yeni Belge|New Document/i }).first().click();
  await page.locator("#new-doc-title").fill("Q4 Security & Design Report");
  await page.locator("#new-doc-version").selectOption("word2010");
  await page.getByRole("button", { name: /Belge Oluştur|Create Document/i }).click();

  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible();
  await expect(page.getByLabel("Font Family")).toBeVisible();
  await prose.click();
  await prose.type("Libre-Office surgical round-trip preserves layout and Turkish characters: ğüşiöç.");
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "qa_02_word_editor.png") });

  // 3. Convert Word -> PDF via ConvertModal
  await page.getByRole("tab", { name: /Dönüştür ve Yazdır|Convert & Print/i }).click();
  await page.getByRole("button", { name: /Convert Format|Format Dönüştür/i }).first().click();
  await expect(page.locator("#convert-modal-title")).toBeVisible();
  const convertedPdfPath = path.resolve("tests/fixtures/e2e_converted.pdf");
  await page.locator("#convert-target-format").selectOption("pdf");
  await page.locator("#convert-dest-path").fill(convertedPdfPath);
  await page.getByRole("button", { name: /Convert Now|Şimdi Dönüştür/i }).click();
  await page.waitForTimeout(900);

  // 4. Create Spreadsheet and verify Extreme Excel Ribbon (Formulas & Data)
  await page.getByRole("button", { name: /Yeni Belge|New Document/i }).first().click();
  await page.locator("#new-doc-title").fill("Budget 2026");
  await page.getByRole("button", { name: "Spreadsheet", exact: true }).click();
  await page.getByRole("button", { name: /Belge Oluştur|Create Document/i }).click();
  await expect(page.getByText("fx").first()).toBeVisible();
  await page.getByRole("tab", { name: /Formüller|Formulas/i }).click();
  await expect(page.getByRole("button", { name: /Insert Function \(fx\)/i })).toBeVisible();
  await page.getByRole("tab", { name: /Veri|Data/i }).click();
  await expect(page.getByRole("button", { name: /Goal Seek/i })).toBeVisible();
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "qa_03_spreadsheet.png") });

  // 4b. Create Vector Draw (.odg) document and verify Draw Ribbon + Shapes Dock
  await page.getByRole("button", { name: /Yeni Belge|New Document/i }).first().click();
  await page.locator("#new-doc-title").fill("Architecture Diagram");
  await page.getByRole("button", { name: "Presentation & Draw", exact: true }).click();
  await page.locator("#new-doc-format").selectOption("odg");
  await page.getByRole("button", { name: /Belge Oluştur|Create Document/i }).click();
  await page.getByRole("tab", { name: /Çizim|Draw/i }).click();
  await expect(page.getByRole("button", { name: /Shapes & Connectors Dock/i })).toBeVisible();

  // 5. Open Locked DOCX and unlock Read-Only protection
  const lockedDocxPath = path.resolve("tests/fixtures/locked_contract.docx");
  await page.getByRole("button", { name: /Belge Aç|Open Document/i }).first().click();
  await page.locator("#titlebar-quick-open-path").fill(lockedDocxPath);
  await page.getByRole("button", { name: /^Open$/i }).click();
  await expect(page.getByText(/Salt Okunur|Read-Only/i).first()).toBeVisible({ timeout: 10000 });
  await page.getByRole("button", { name: /Salt Okunur Kilidini Kaldır|Unlock Read-Only/i }).first().click();
  await expect(page.getByText(/Düzenlenebilir|Editable/i).first()).toBeVisible({ timeout: 10000 });

  // 6. Open Malicious PDF fixture and verify Quarantine Alert + Sanitized Safe Copy
  const evilPdfPath = path.resolve("tests/fixtures/malicious_invoice.pdf");
  await page.getByRole("button", { name: /Belge Aç|Open Document/i }).first().click();
  await page.locator("#titlebar-quick-open-path").fill(evilPdfPath);
  await page.getByRole("button", { name: /^Open$/i }).click();

  await expect(page.getByRole("alert")).toBeVisible({ timeout: 10000 });
  await expect(page.getByText(/SEC-PDF-JS|JavaScript/i).first()).toBeVisible();
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "qa_04_quarantine_alert.png") });

  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Temizle ve Güvenli Kopya Aç|Sanitize & Open Safe Copy/i })
    .click();
  await page.waitForTimeout(1000);
  await expect(page.getByText(/Secure Sandbox|Protected Sandbox|Korumalı Kum Havuzu/i).first()).toBeVisible();
  await page.getByRole("tab", { name: /Erişilebilirlik|Accessibility/i }).click();
  await page.getByRole("button", { name: /Accessibility Check/i }).click();
  await expect(page.getByText(/Accessibility Check|Acrobat Accessibility/i).first()).toBeVisible();

  // 7. Toggle Dark Mode & Switch UI to Arabic (RTL)
  await page.getByRole("button", { name: /Tema|Theme/i }).first().click();
  await page.getByLabel("UI Language").selectOption("ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "qa_05_dark_rtl.png") });

  // Restore Turkish LTR Light Mode and verify Print Preview
  await page.getByLabel("UI Language").selectOption("tr");
  await page.getByRole("button", { name: /Tema|Theme/i }).first().click();
  await page.getByRole("tab", { name: /Dönüştür ve Yazdır|Convert & Print/i }).click();
  await page.getByRole("button", { name: /Baskı Önizleme|Print Preview/i }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "qa_06_print_preview.png") });

  expect(pageErrors).toEqual([]);
});
