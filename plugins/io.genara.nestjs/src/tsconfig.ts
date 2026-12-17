/**
 * tsconfig.json, portiert aus dem eingefrorenen Template (2026-08-26).
 *
 * Inhalt ist der gemessene Template-Render, nicht abgetippt: 772 Bytes, sha1
 * d977f2606ccbe9dace1356057a87d44e5ec6b088. Der Paritaetstest in code-generator-service vergleicht diese
 * Datei byteweise gegen den Template-Render -- ein Zeichen Unterschied macht ihn rot
 * (gegengeprueft an nest-cli.json).
 */
export const TSCONFIG_JSON = `{
  "compilerOptions": {
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "resolvePackageJsonExports": true,
    "esModuleInterop": true,
    "isolatedModules": true,
    "declaration": true,
    "removeComments": true,
    "emitDecoratorMetadata": true,
    "experimentalDecorators": true,
    "allowSyntheticDefaultImports": true,
    "target": "ES2023",
    "sourceMap": true,
    "outDir": "./dist",
    "rootDir": "./",
    "incremental": true,
    "skipLibCheck": true,
    "strictNullChecks": true,
    "forceConsistentCasingInFileNames": true,
    "noImplicitAny": false,
    "strictBindCallApply": false,
    "noFallthroughCasesInSwitch": false,
    "strictPropertyInitialization": false,
    "types": ["node", "bun", "bun-types/test-globals"],
    "paths": {
      "@/*": ["./*"]
    }
  }
}`;
