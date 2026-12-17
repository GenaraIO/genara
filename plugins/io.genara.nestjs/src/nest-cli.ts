/**
 * `nest-cli.json`, portiert aus dem eingefrorenen Template (2026-08-26).
 *
 * Erste Datei der Reihe: dieses Plugin hat seinen Inhalt bisher NICHT besessen -- es rendert das
 * eingefrorene `nestjs-prisma`-Template in ein Temp-Verzeichnis und schreibt dessen Dateien ab.
 * Ansage des Nutzers: die beiden Templates sind eingefroren und sollen nicht benutzt werden.
 *
 * Byte-Treue ist die Bedingung, nicht die Absicht: der Paritaetstest in
 * services/code-generator-service/src/orchestrator/parity.spec.ts vergleicht Nicht-TS-Dateien
 * byteweise gegen den Template-Render. Deshalb steht hier kein abschliessender Zeilenumbruch --
 * das Template emittiert 170 Bytes ohne \n am Ende (gemessen, sha1
 * 0590d58c0d7de035ba00132352a9d14b2bb71ce4).
 */
export const NEST_CLI_JSON = `{
  "$schema": "https://json.schemastore.org/nest-cli",
  "collection": "@nestjs/schematics",
  "sourceRoot": "src",
  "compilerOptions": {
    "deleteOutDir": true
  }
}`;
