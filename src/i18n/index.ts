import { TRANSLATIONS, UI_LANGUAGES, type UiLanguage } from "./translations";

export function t(lang: UiLanguage, key: string): string {
  return TRANSLATIONS[lang]?.[key] ?? TRANSLATIONS.en[key] ?? key;
}

export function getUiDirection(lang: UiLanguage): "ltr" | "rtl" {
  return UI_LANGUAGES.find((l) => l.code === lang)?.dir ?? "ltr";
}

export { UI_LANGUAGES, type UiLanguage };
