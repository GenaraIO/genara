// @ts-check
import tseslint from "typescript-eslint";

// EIN Zweck, und der Umfang ist Absicht: diese Datei sperrt die stille No-Op-Testform,
// sie fuehrt KEIN allgemeines Lint-Regelwerk ein. Ein 'recommended' hier haette auf
// bestehendem Code Befunde geworfen, die niemand angesehen hat -- eine Regel, die man
// gleich wieder ausschaltet, schuetzt nichts.
//
// WARUM DIE REGEL: bun test awaitet einen zurueckgegebenen Thenable NICHT, nur ein echtes
// Promise (gemessen 2026-08-25 an bun 1.3.14 mit einem Minimalfall; die Doku nennt
// ausschliesslich async und done, https://bun.com/docs/test/writing-tests). Ein Test der
// Form `it('x', () => irgendwas.expect(200))` laeuft damit nie und ist trotzdem gruen. So
// standen 28 stille No-Op-Tests in diesem Repo, zwei davon verdeckten echte Fehler in
// session-service, dazu eine Integrations-Suite, die seit 2026-08-04 gar nicht lief.
//
// WARUM NICHT eslint-plugin-jest: dessen no-test-return-statement faengt nur ein
// explizites `return` und erlaubt den knappen Pfeil ausdruecklich (Rule-Doku, gelesen
// 2026-08-25). Es bleibt die Kern-Regel no-restricted-syntax mit AST-Selektor, also kein
// zusaetzliches Plugin.
//
// WEN SIE AUSSCHLIESST: jeden knappen Test-Rumpf, auch den harmlosen
// `it('x', () => expect(1).toBe(1))`. Hier steht heute keiner -- gemessen, 0 Treffer.
export default tseslint.config(
  { ignores: ["dist/**", "coverage/**", "node_modules/**"] },
  {
    files: [
      "**/*.spec.ts",
      "**/*.test.ts",
      "test/**/*.ts",
      "tests/**/*.ts",
      "e2e/**/*.ts",
    ],
    languageOptions: { parser: tseslint.parser },
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.name=/^(it|test|fit|xit)$/] > ArrowFunctionExpression:not([body.type='BlockStatement'])",
          message:
            "bun test does not await a returned thenable: use async/await in the test body.",
        },
      ],
    },
  },
);
