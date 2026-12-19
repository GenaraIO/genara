export const LOCALES = ["en", "de"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "genara-locale";
const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export const LOCALE_NAMES: Record<Locale, string> = { en: "English", de: "Deutsch" };

export const isLocale = (value: unknown): value is Locale =>
  typeof value === "string" && (LOCALES as readonly string[]).includes(value);

const languageOf = (tag: string): string => tag.trim().toLowerCase().split("-")[0];

/** The first supported language in the browser's order of preference ("de-DE,de;q=0.9,en;q=0.8"). */
export function negotiateLocale(acceptLanguage: string | null | undefined): Locale {
  const ranked = (acceptLanguage ?? "")
    .split(",")
    .map((part, index) => {
      const [tag, ...options] = part.split(";");
      // Matches the quality weight of one entry, e.g. "q=0.8".
      const weight = options.map((option) => /^\s*q=([0-9.]+)\s*$/.exec(option)?.[1]).find(Boolean);
      return { language: languageOf(tag), quality: weight ? Number(weight) : 1, index };
    })
    .filter((entry) => entry.language && entry.quality > 0)
    .sort((a, b) => b.quality - a.quality || a.index - b.index);
  return ranked.map((entry) => entry.language).find(isLocale) ?? DEFAULT_LOCALE;
}

/** An explicit choice in the settings wins; without one the browser's language decides. */
export const pickLocale = (
  chosen: string | null | undefined,
  acceptLanguage: string | null | undefined,
): Locale => (isLocale(chosen) ? chosen : negotiateLocale(acceptLanguage));

/** The choice from the settings, or null when the browser's language decides. */
export function readChosenLocale(): Locale | null {
  if (typeof document === "undefined") return null;
  const value = document.cookie
    .split(";")
    .map((entry) => entry.trim().split("="))
    .find(([name]) => name === LOCALE_COOKIE)?.[1];
  return isLocale(value) ? value : null;
}

/** Stores the choice for this browser; null hands the decision back to the browser's language. */
export function writeChosenLocale(locale: Locale | null): void {
  const value = locale ?? "";
  const maxAge = locale ? LOCALE_COOKIE_MAX_AGE : 0;
  document.cookie = `${LOCALE_COOKIE}=${value}; path=/; max-age=${maxAge}; samesite=lax`;
}

export const LOCALE_SWITCH_KEY = "genara-locale-switch";
const LOCALE_SWITCH_FADE_MS = 220;

/** Covers the page, then reloads it so every text renders anew; LocaleSwitchScript fades the cover out again. */
export function reloadInNewLocale(): void {
  try {
    sessionStorage.setItem(LOCALE_SWITCH_KEY, "1");
  } catch {
    // Storage blocked: the page still reloads, only without the fade-in.
  }
  document.documentElement.setAttribute("data-locale-switch", "");
  window.setTimeout(() => window.location.reload(), LOCALE_SWITCH_FADE_MS);
}
