import type { ComponentResultBuilder } from "@/types/component-result-builder";
import { defineComponent } from "../component";
import { getUniqueGroupeName } from "../regex-group-name-generator";

/**
 * Transforms a String to camelCase: ex. thisGirlIsOnFire
 * The first letter will be lowercase. Use PascalCase to have TheFirstLetterInUpperCase.
 *
 * Zwei-Regel-Tokenizer wie in `screaming-snake-case.ts`/`snake-case.ts`
 * (F-LIB-01): Wortgrenzen werden VOR jeder Gross-/Kleinschreibungs-Aenderung
 * erkannt, nicht danach. Der fruehere Code rief `.toLowerCase()` auf den
 * ganzen String, bevor er ueberhaupt nach Grenzen suchte -- die einzige
 * Grenzinformation (der Grossbuchstabe) war damit schon weg, camelCase("HTTPServer")
 * ergab "httpserver" statt "httpServer" (F-LIB-08, gemessen 2026-08-08/-09/-11).
 */
export const camelCase: (string: string) => ComponentResultBuilder =
  defineComponent("camelCase", (string: string) => {
    const words = string
      // 1️⃣ Unicode-Normalisierung (z. B. é -> e)
      .normalize("NFD")
      .replace(new RegExp("[\\u0300-\\u036f]", "g"), "")
      // 2️⃣ Von PascalCase oder camelCase in getrennte Wörter
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      // 3️⃣ Akronym-Grenze: HTTPServer -> HTTP Server
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
      // 4️⃣ Nicht-alphanumerische Zeichen als Trenner
      .replace(/[^a-zA-Z0-9]+/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean);

    string = words
      .map((word, i) =>
        i === 0
          ? word.toLowerCase()
          : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase(),
      )
      .join("");

    return () => {
      const id = getUniqueGroupeName("camelCase");
      return {
        toString() {
          return string;
        },
        regex: new RegExp(`(?<${id}>[a-z][a-zA-Z0-9]*)`),
        id,
      };
    };
  });
