import en from "./messages/errors.en.json";
import de from "./messages/errors.de.json";
import { DEFAULT_LOCALE, type Locale } from "./locale";
import { getActiveLocale } from "./translate";

/** Every text the UI may show — a code that is not in the catalog does not compile. */
export type ErrorCode = keyof typeof en.messages;

export type ErrorCatalog = {
  meta: {
    placeholderDefaults: Record<string, string>;
    fieldLabels: Record<string, string>;
  };
  messages: Record<string, string>;
};

// A language may lack a text; the English one stands in for it, message by message.
const CATALOGS: Record<Locale, ErrorCatalog> = { en: en as ErrorCatalog, de: de as ErrorCatalog };

export const FALLBACK_ERROR_CODE = "ERR_CLIENT_UNEXPECTED";
export const FALLBACK_FIELD_ERROR_CODE = "ERR_CLIENT_FIELD_INVALID";

const englishCatalog = CATALOGS[DEFAULT_LOCALE];

const messageOf = (locale: Locale, code: string): string | undefined =>
  CATALOGS[locale].messages[code] ?? englishCatalog.messages[code];

export const hasErrorText = (code: string): boolean => code in englishCatalog.messages;

const fieldLabel = (locale: Locale, field: string): string =>
  CATALOGS[locale].meta.fieldLabels[field] ??
  englishCatalog.meta.fieldLabels[field] ??
  // Splits a camelCase name into words: "firstName" becomes "first name".
  field.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();

const placeholderDefault = (locale: Locale, key: string): string =>
  CATALOGS[locale].meta.placeholderDefaults[key] ??
  englishCatalog.meta.placeholderDefaults[key] ??
  "";

const interpolate = (locale: Locale, text: string, params?: Record<string, unknown>): string =>
  // A placeholder such as {field} or {max}: word characters inside single braces.
  text.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = params?.[key];
    if (value === undefined || value === null || value === "") {
      return placeholderDefault(locale, key);
    }
    return key === "field" ? fieldLabel(locale, String(value)) : String(value);
  });

const resolveIn = (
  locale: Locale,
  code: string | undefined,
  params: Record<string, unknown> | undefined,
  fallbackCode: ErrorCode,
): string => {
  const known = code ? messageOf(locale, code) : undefined;
  if (known !== undefined) return interpolate(locale, known, params);
  if (code && process.env.NODE_ENV !== "production") {
    console.warn(`[i18n] No error text for code "${code}" — showing a generic message.`);
  }
  const fallback = messageOf(locale, fallbackCode) ?? messageOf(locale, FALLBACK_ERROR_CODE)!;
  return interpolate(locale, fallback, params);
};

/** Resolves a code of unknown origin (backend body, zod issue); unknown codes never reach the UI. */
export const resolveErrorText = (
  code: string | undefined,
  params?: Record<string, unknown>,
  fallbackCode: ErrorCode = FALLBACK_ERROR_CODE,
): string => resolveIn(getActiveLocale(), code, params, fallbackCode);

/** The text of a catalog code the frontend owns — the only way a message reaches the UI. */
export const errorText = (code: ErrorCode, params?: Record<string, unknown>): string =>
  resolveErrorText(code, params);

/** errorText bound to one language, for a render on the server or through useErrorText(). */
export const createErrorText =
  (locale: Locale) =>
  (code: ErrorCode, params?: Record<string, unknown>): string =>
    resolveIn(locale, code, params, FALLBACK_ERROR_CODE);
