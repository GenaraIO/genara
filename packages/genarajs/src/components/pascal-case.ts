import type { ComponentResultBuilder } from "@/types/component-result-builder";
import { defineComponent } from "../component";
import { getUniqueGroupeName } from "../regex-group-name-generator";
/**
 * Transforms a String to PascalCase: ex. ThisGirlIsOnFire
 * Every word, including the first, starts with an uppercase letter. Use
 * camelCase to have theFirstLetterInLowerCase.
 *
 * Zwei-Regel-Tokenizer wie in `screaming-snake-case.ts`/`snake-case.ts`
 * (F-LIB-01): Wortgrenzen werden VOR jeder Gross-/Kleinschreibungs-Aenderung
 * erkannt. Der fruehere Code trennte nur an Nicht-Alphanumerischem und erkannte
 * eine camelCase-Grenze nie -- pascalCase("HTTPServer") ergab "Httpserver"
 * statt "HttpServer" (F-LIB-08, gemessen 2026-08-08/-09/-11).
 */
export const pascalCase: (string: string) => ComponentResultBuilder =
  defineComponent("pascalCase", (string: string) => {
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
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()) // Jeden Teil kapitalisieren
      .join("");

    return () => {
      // Tippfehler "pasacalCase" korrigiert (F-LIB-08-Nebenbefund) -- er stand
      // in jedem generierten Regex-Gruppennamen. Ein bestehendes generiertes
      // Projekt, dessen .regex-Datei "pasacalCase" enthaelt, findet seine
      // Gruppe nach diesem Fix nicht mehr; das ist Teil derselben, per Q9
      // genehmigten Vokabular-Aenderung.
      const id = getUniqueGroupeName("pascalCase");

      return {
        toString() {
          return string;
        },
        regex: new RegExp(`(?<${id}>[A-Z][a-zA-Z0-9]*)`),
        id,
      };
    };
  });
