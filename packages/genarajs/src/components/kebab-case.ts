import type { ComponentResultBuilder } from "@/types/component-result-builder";
import { defineComponent } from "../component";
import { getUniqueGroupeName } from "../regex-group-name-generator";
/**
 * converts-a-string-to-kebab-case. Strings are normalized (é->e) and converted to lowercase.
 *
 * Akronym-Regel (Schritt 3) ergaenzt F-LIB-08: ohne sie verschmolz
 * `HTTPServer` zu `httpserver` statt `http-server`, weil nur die
 * camelCase-Grenze (Schritt 2), nicht aber die Akronym-Grenze erkannt wurde --
 * dieselbe Regel, die `snake-case.ts`/`screaming-snake-case.ts` schon mit dem
 * F-LIB-01-Fix bekommen haben.
 */
export const kebabCase: (string: string) => ComponentResultBuilder =
  defineComponent("kebabCase", (string: string) => {
    string = string // 1️⃣ Unicode-Normalisierung (z. B. é -> e)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      // 2️⃣ Von PascalCase oder camelCase in getrennte Wörter
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      // 3️⃣ Akronym-Grenze: HTTPServer -> HTTP Server
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
      // 4️⃣ Nicht-alphanumerische Zeichen (inkl. _ . - etc.) als Trenner
      .replace(/[^a-zA-Z0-9]+/g, "-")
      // 5️⃣ Alles in Kleinbuchstaben
      .toLowerCase()
      // 6️⃣ Mehrfache Bindestriche entfernen
      .replace(/-{2,}/g, "-")
      // 7️⃣ Bindestriche am Anfang/Ende entfernen
      .replace(/^-+|-+$/g, "");

    return () => {
      const id = getUniqueGroupeName("kebabCase");
      return {
        toString() {
          return string;
        },
        regex: new RegExp(`(?<${id}>[a-z][a-z0-9-]*)`),
        id,
      };
    };
  });
