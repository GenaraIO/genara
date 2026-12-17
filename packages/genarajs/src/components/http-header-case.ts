import type { ComponentResultBuilder } from "@/types/component-result-builder";
import { defineComponent } from "../component";
import { getUniqueGroupeName } from "../regex-group-name-generator";

/**
 * RFC 7230 "tchar" set — the characters allowed in an HTTP header field name.
 * Mirrors the grammar: ^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$
 *
 * `_` is part of `tchar` (RFC 7230 3.2.6 / RFC 9110 5.6.2) and is therefore
 * deliberately NOT treated as a word separator here, unlike in
 * `snake-case.ts`/`kebab-case.ts`. Consequence, documented per F-LIB-08:
 * `httpHeaderCase("DATABASE_URL")` stays `"DATABASE_URL"` (it is already a
 * single valid header token), and `httpHeaderCase("HTTPServer")` stays
 * `"HTTPServer"` for the same reason — the acronym/camelCase boundary rules
 * that `kebabCase`/`snakeCase`/`screamingSnakeCase` use only fire on
 * `[a-z0-9][A-Z]` transitions, and this component's own step 2 mirrors that,
 * but an already-valid all-uppercase token has no such transition to split
 * on. This is intentional, not a bug — callers who want header names split on
 * `_` should convert with `kebabCase`/`snakeCase` first.
 */
const HEADER_TOKEN = /[!#$%&'*+\-.^_`|~0-9A-Za-z]/;
const HEADER_TOKEN_CLASS = HEADER_TOKEN.source.slice(1, -1);
const NON_HEADER_TOKEN = new RegExp(`[^${HEADER_TOKEN_CLASS}]+`, "g");
export const httpHeaderCase: (string: string) => ComponentResultBuilder =
  defineComponent("httpHeaderCase", (string: string) => {
    const header = string
      // 1) Unicode-Normalisierung, Diakritika entfernen
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      // 2) Von PascalCase oder camelCase in getrennte Woerter
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      // 3) Ungueltige Zeichen (inkl. Whitespace) als Trenner behandeln
      .replace(NON_HEADER_TOKEN, "-")
      // 4) Mehrfache Bindestriche entfernen
      .replace(/-{2,}/g, "-")
      // 5) Bindestriche am Anfang/Ende entfernen
      .replace(/^-+|-+$/g, "")
      // 6) Train-Case: jedes Wort grossschreiben (Content-Type)
      .replace(
        /(^|-)([a-z])/g,
        (_, sep: string, char: string) => sep + char.toUpperCase(),
      );

    return () => {
      const id = getUniqueGroupeName("httpHeaderCase");
      return {
        toString() {
          return header;
        },
        regex: new RegExp(`(?<${id}>[${HEADER_TOKEN_CLASS}]+)`),
        id,
      };
    };
  });
