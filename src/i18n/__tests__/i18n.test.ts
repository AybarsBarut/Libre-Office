import { describe, expect, it } from "vitest";
import { getUiDirection, t, UI_LANGUAGES } from "../index";

describe("Multilingual UI i18n", () => {
  it("supports all 9 languages including RTL Arabic", () => {
    expect(UI_LANGUAGES.length).toBeGreaterThanOrEqual(9);
    expect(getUiDirection("ar")).toBe("rtl");
    expect(getUiDirection("tr")).toBe("ltr");
    expect(t("tr", "openFile")).toBe("Belge Aç");
    expect(t("en", "openFile")).toBe("Open Document");
    expect(t("ar", "openFile")).toBe("فتح مستند");
  });
});
