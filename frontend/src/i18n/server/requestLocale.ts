import { cookies, headers } from "next/headers";
import { LOCALE_COOKIE, pickLocale, type Locale } from "../locale";
import { createErrorText } from "../errorText";
import { createTranslator, type Namespace, type Translate } from "../translate";

/** The language of this request: the settings choice from the cookie, else the browser's Accept-Language. */
export async function readRequestLocale(): Promise<Locale> {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()]);
  return pickLocale(cookieStore.get(LOCALE_COOKIE)?.value, headerList.get("accept-language"));
}

/** Texts for a server component or generateMetadata, in the language of this request. */
export async function getServerT<N extends Namespace>(namespace: N): Promise<Translate<N>> {
  return createTranslator(namespace, await readRequestLocale());
}

export async function getServerErrorText() {
  return createErrorText(await readRequestLocale());
}
