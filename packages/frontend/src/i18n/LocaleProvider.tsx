"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { DEFAULT_LOCALE, type Locale } from "./locale";
import { createErrorText } from "./errorText";
import { createTranslator, setActiveLocale, type Namespace, type Translate } from "./translate";

const LocaleContext = createContext<Locale>(DEFAULT_LOCALE);

export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  // Set during render, not in an effect: toasts and stores fired by the first click must already speak it.
  if (typeof window !== "undefined") setActiveLocale(locale);
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export const useLocale = (): Locale => useContext(LocaleContext);

/** Texts of one namespace in the language the page was rendered in. */
export function useT<N extends Namespace>(namespace: N): Translate<N> {
  const locale = useLocale();
  return useMemo(() => createTranslator(namespace, locale), [namespace, locale]);
}

/** errorText for a render: the same language on the server and in the browser. */
export function useErrorText() {
  const locale = useLocale();
  return useMemo(() => createErrorText(locale), [locale]);
}
