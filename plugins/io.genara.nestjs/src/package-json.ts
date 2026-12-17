/**
 * `package.json` des generierten Service -- aus dem eingefrorenen
 * nestjs-prisma-Template uebernommen, und zwar in der Fassung NACH dem
 * Beschnitt: `stripForeignFromPackageJson` warf bisher heraus, was
 * io.genara.prisma, io.genara.eslint und io.genara.prettier anschliessend selbst
 * wieder hineinmergen. Dieses Modul schreibt direkt das Ergebnis, damit der
 * Beschnitt und die beiden FOREIGN_*-Listen verschwinden koennen.
 *
 * Gemessen am 2026-08-26: 1933 Bytes fuer MINI_SPEC, sha1 adcdd946f36ec8a7334966039a363ffe4842d39a, und die EINZIGEN
 * vom Spec abhaengigen Stellen sind `name` und `description`.
 *
 * REPARIERT dabei einen Absturz: das Template schreibt
 * `"description": ${JSON.stringify(service.description)}`. Fehlt die
 * Beschreibung -- im Spec ist sie optional --, steht dort das nackte Wort
 * `undefined`, und das ist kein gueltiges JSON. Gemessen faellt der Render sogar
 * schon davor aus: `TypeError: undefined is not an object (evaluating
 * 'value.toString')`. Nicht die Datei fehlt dann, sondern der ganze Export
 * scheitert. Hier wird daraus ein leerer String.
 *
 * Die Schluessel-Reihenfolge ist die des Templates, nicht alphabetisch, und das
 * ist Absicht: io.genara.prisma merged per `mergeJson` in genau diese Struktur
 * hinein, und der Pflicht-Test `assertDeterministic` vergleicht BYTES.
 */

/** Alles, was NICHT vom Spec abhaengt -- in der Reihenfolge des Templates. */
const FIXED = {
  "version": "1.0.0",
  "author": "",
  "private": true,
  "license": "UNLICENSED",
  "scripts": {
    "build": "nest build",
    "start": "nest start",
    "start:dev": "nest start --watch",
    "start:debug": "nest start --debug --watch",
    "start:prod": "node dist/src/main",
    "test": "bun test src",
    "test:watch": "bun test --watch src",
    "test:cov": "bun test --coverage src",
  },
  "dependencies": {
    "@nestjs/common": "^12.0.1",
    "@nestjs/core": "^12.0.1",
    "@nestjs/platform-express": "^12.0.1",
    "class-transformer": "^0.5.1",
    "class-validator": "^0.15.1",
    "dotenv": "^17.2.2",
    "reflect-metadata": "^0.2.2",
    "rxjs": "^7.8.1",
  },
  "devDependencies": {
    "@nestjs/cli": "^12.0.0",
    "@nestjs/schematics": "^12.0.1",
    "@nestjs/testing": "^12.0.1",
    "@types/bun": "^1.4.2",
    "@types/express": "^5.0.0",
    "@types/node": "^22.10.7",
    "ts-loader": "^9.5.2",
    "ts-node": "^10.9.2",
    "tsconfig-paths": "^4.2.0",
    "typescript": "^6.0.3",
  },
};

export const packageJson = (name: string, description?: string): string => {
  const pkg = {
    name,
    version: FIXED.version,
    description: description ?? '',
    author: FIXED.author,
    private: FIXED.private,
    license: FIXED.license,
    scripts: FIXED.scripts,
    dependencies: FIXED.dependencies,
    devDependencies: FIXED.devDependencies,
  };
  return `${JSON.stringify(pkg, null, 2)}\n`;
};
