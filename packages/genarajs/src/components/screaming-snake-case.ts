import type { ComponentResultBuilder } from "@/types/component-result-builder";
import { defineComponent } from "../component";
import { getUniqueGroupeName } from "../regex-group-name-generator";
/**
 * CONVERTS_A_STRING_TO_SCREAMING_SNAKE_CASE (auch CONSTANT_CASE/MACRO_CASE).
 * Strings werden normalisiert (é->e), an Wortgrenzen getrennt und
 * grossgeschrieben. Eine bereits grossgeschriebene Eingabe bleibt erhalten:
 * `DATABASE_URL` -> `DATABASE_URL`, nicht `D_A_T_A_B_A_S_E__U_R_L`.
 */
export const screamingSnakeCase: (string: string) => ComponentResultBuilder =
  defineComponent("screamingSnakeCase", (string: string) => {
    // WARUM diese Kette und nicht das fruehere `.split(/ |\B(?=[A-Z])/)`:
    // `\B(?=[A-Z])` trennt vor JEDEM Grossbuchstaben, der nicht am
    // Wortanfang steht — bei einer schon grossgeschriebenen Eingabe ist das
    // jeder Buchstabe ab dem zweiten. `DATABASE_URL` wurde so zu
    // `D_A_T_A_B_A_S_E__U_R_L` (gemessen 2026-08-08, bun 1.3.14). Das fiel
    // nie auf, weil beide Tests nur `hello world`/`helloWorld` einspeisten.
    // Der uebliche Weg ist ein Zwei-Regel-Tokenizer statt eines Lookaheads —
    // so machen es lodash (`_.snakeCase('--FOO-BAR--') === 'foo_bar'`,
    // https://lodash.info/doc/snakeCase) und change-case
    // (https://www.npmjs.com/package/change-case). Schritt 2+3 sind exakt
    // die Regeln der Schwester-Komponente `kebab-case.ts`; Schritt 3 kommt
    // hier dazu, weil `HTTPServer` sonst zu `HTTPSERVER` verschmilzt.
    string = string
      // 1️⃣ Unicode-Normalisierung (z. B. é -> e)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      // 2️⃣ Von PascalCase oder camelCase in getrennte Wörter
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      // 3️⃣ Akronym-Grenze: HTTPServer -> HTTP Server
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
      // 4️⃣ Nicht-alphanumerische Zeichen (inkl. _ . - etc.) als Trenner
      .replace(/[^a-zA-Z0-9]+/g, "_")
      // 5️⃣ Alles in Grossbuchstaben
      .toUpperCase()
      // 6️⃣ Mehrfache Unterstriche entfernen
      .replace(/_{2,}/g, "_")
      // 7️⃣ Unterstriche am Anfang/Ende entfernen
      .replace(/^_+|_+$/g, "");

    return () => {
      const id = getUniqueGroupeName("screamingSnakeCase");
      return {
        toString() {
          return string;
        },
        regex: new RegExp(`(?<${id}>[A-Z][A-Z0-9_]*)`),
        id,
      };
    };
  });
