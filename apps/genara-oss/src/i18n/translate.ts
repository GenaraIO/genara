import { Fragment, createElement, type ReactNode } from "react";
import { DEFAULT_LOCALE, isLocale, type Locale } from "./locale";
import { MESSAGES, type Messages } from "./messages";

export type Namespace = keyof Messages;
type PluralSuffix = "zero" | "one" | "two" | "few" | "many" | "other";
type BaseKey<K> = K extends `${infer Base}_${PluralSuffix}` ? Base : K;
export type MessageKey<N extends Namespace> = BaseKey<keyof Messages[N] & string>;
export type MessageParams = Record<string, string | number | null | undefined>;
export type RichTags = Record<string, (chunks: ReactNode) => ReactNode>;

export type Translate<N extends Namespace> = {
  (key: MessageKey<N>, params?: MessageParams): string;
  rich: (key: MessageKey<N>, tags: RichTags, params?: MessageParams) => ReactNode;
};

const readHtmlLocale = (): Locale => {
  if (typeof document === "undefined") return DEFAULT_LOCALE;
  const lang = document.documentElement.lang;
  return isLocale(lang) ? lang : DEFAULT_LOCALE;
};

// The browser shows one language at a time; the server never reads this, it renders through useT().
let activeLocale: Locale = readHtmlLocale();

export const setActiveLocale = (locale: Locale) => {
  activeLocale = locale;
};

export const getActiveLocale = (): Locale => activeLocale;

const pluralRules = new Map<Locale, Intl.PluralRules>();
const pluralCategory = (locale: Locale, count: number) => {
  if (!pluralRules.has(locale)) pluralRules.set(locale, new Intl.PluralRules(locale));
  return pluralRules.get(locale)!.select(count);
};

const lookup = (locale: Locale, namespace: Namespace, key: string, count: unknown) => {
  const table = MESSAGES[locale][namespace] as Record<string, string> | undefined;
  if (!table) return undefined;
  if (typeof count === "number") {
    const plural = table[`${key}_${pluralCategory(locale, count)}`] ?? table[`${key}_other`];
    if (plural !== undefined) return plural;
  }
  return table[key];
};

export const hasMessage = (namespace: Namespace, key: string): boolean =>
  key in (MESSAGES[DEFAULT_LOCALE][namespace] ?? {});

/** The message in the given language, or the English one when that language lacks it. */
export const resolveMessage = (
  locale: Locale,
  namespace: Namespace,
  key: string,
  params?: MessageParams,
): string => {
  const message =
    lookup(locale, namespace, key, params?.count) ??
    lookup(DEFAULT_LOCALE, namespace, key, params?.count);
  if (message !== undefined) return message;
  if (process.env.NODE_ENV !== "production") {
    console.warn(`[i18n] No text for "${namespace}.${key}".`);
  }
  return key;
};

// Numbers stay unformatted: a port or a version must not gain a thousands separator.
export const interpolate = (text: string, params?: MessageParams): string =>
  // A placeholder such as {count} or {name}: word characters inside single braces.
  text.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params?.[name];
    return value === undefined || value === null ? match : String(value);
  });

// A tag pair such as <link>docs</link>, non-greedy so neighbouring tags stay apart.
const TAG_PATTERN = /<(\w+)>(.*?)<\/\1>/g;

const renderRich = (text: string, tags: RichTags): ReactNode => {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(TAG_PATTERN)) {
    const [whole, name, inner] = match;
    if (match.index > last) parts.push(text.slice(last, match.index));
    const render = tags[name];
    parts.push(
      createElement(Fragment, { key: parts.length }, render ? render(inner) : inner),
    );
    last = match.index + whole.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
};

export function createTranslator<N extends Namespace>(
  namespace: N,
  locale: Locale = activeLocale,
): Translate<N> {
  const t = (key: MessageKey<N>, params?: MessageParams) =>
    interpolate(resolveMessage(locale, namespace, key, params), params);
  t.rich = (key: MessageKey<N>, tags: RichTags, params?: MessageParams) =>
    renderRich(t(key, params), tags);
  return t;
}

/** Text for code outside a render — a toast, a store, a schema — in the language of this browser. */
export const translate = <N extends Namespace>(
  namespace: N,
  key: MessageKey<N>,
  params?: MessageParams,
): string => createTranslator(namespace, activeLocale)(key, params);

/** The BCP 47 tag the Intl formatters take for the given language. */
export const intlLocale = (locale: Locale = activeLocale): string =>
  locale === "de" ? "de-DE" : "en-GB";
