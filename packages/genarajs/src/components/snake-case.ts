import type { ComponentResultBuilder } from "@/types/component-result-builder";
import { defineComponent } from "../component";
import { getUniqueGroupeName } from "../regex-group-name-generator";
/**
 * converts_a_string_to_snake_case. Strings werden normalisiert (é->e), an
 * Wortgrenzen getrennt und kleingeschrieben. Eine grossgeschriebene Eingabe
 * wird zu einem Wort pro Wort: `DATABASE_URL` -> `database_url`, nicht
 * `d_a_t_a_b_a_s_e__u_r_l`.
 */
export const snakeCase: (string: string) => ComponentResultBuilder =
  defineComponent("snakeCase", (string: string) => {
    // Identischer Defekt wie in `screaming-snake-case.ts` (F-LIB-01): das
    // fruehere `.split(/ |\B(?=[A-Z])/)` trennte vor jedem Grossbuchstaben ab
    // dem zweiten und zerlegte damit jede grossgeschriebene Eingabe
    // buchstabenweise. Dieselbe Kette wie dort — bewusst Zeichen fuer Zeichen
    // gleich, damit die beiden Komponenten nicht auseinanderlaufen; sie
    // unterscheiden sich nur in `toLowerCase()` statt `toUpperCase()`.
    // Beleg fuer die Zwei-Regel-Tokenisierung: lodash
    // (`_.snakeCase('--FOO-BAR--') === 'foo_bar'`,
    // https://lodash.info/doc/snakeCase).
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
      // 5️⃣ Alles in Kleinbuchstaben
      .toLowerCase()
      // 6️⃣ Mehrfache Unterstriche entfernen
      .replace(/_{2,}/g, "_")
      // 7️⃣ Unterstriche am Anfang/Ende entfernen
      .replace(/^_+|_+$/g, "");
    return () => {
      const id = getUniqueGroupeName("snakeCase");
      return {
        toString() {
          return string;
        },
        regex: new RegExp(`(?<${id}>[a-z][a-z0-9_]*)`),
        id,
      };
    };
  });
