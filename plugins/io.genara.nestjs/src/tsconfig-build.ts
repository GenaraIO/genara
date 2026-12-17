/**
 * tsconfig.build.json, portiert aus dem eingefrorenen Template (2026-08-26).
 *
 * Inhalt ist der gemessene Template-Render, nicht abgetippt: 96 Bytes, sha1
 * 34fcf9410eba8e6d84dc64e128ba4f3d93248214. Der Paritaetstest in code-generator-service vergleicht diese
 * Datei byteweise gegen den Template-Render -- ein Zeichen Unterschied macht ihn rot
 * (gegengeprueft an nest-cli.json).
 */
export const TSCONFIG_BUILD_JSON = `{
  "extends": "./tsconfig.json",
  "exclude": ["node_modules", "test", "dist", "**/*spec.ts"]
}`;
