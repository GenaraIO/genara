import { HELPERS } from '@genara-io/plugin-sdk';

/**
 * `src/app.module.ts` -- aus dem eingefrorenen nestjs-prisma-Template uebernommen,
 * in der Fassung NACH dem Beschnitt. Das Template rendert das Modul MIT
 * `PrismaService` in `providers` und dem zugehoerigen Import; `stripPrismaFromModule`
 * nahm beides wieder heraus, weil io.genara.prisma es anschliessend per
 * `applyModuleRegistration` selbst hineinsetzt. Dieses Modul schreibt direkt das
 * Ergebnis, damit der Beschnitt verschwinden kann.
 *
 * Gemessen am 2026-08-26: 287 Bytes fuer MINI_SPEC, sha1
 * c793d5173751... Vollstaendig durch den Servicenamen bestimmt -- ein zweiter
 * Render mit `order-flow` unterschied sich nur in den drei Namen.
 *
 * Die Einrueckung ist FLACH (`imports: []` steht auf Spalte 0), so wie genarajs'
 * dedent sie rendert. Kein Versehen und hier nicht repariert: der
 * Paritaetsbeweis normalisiert TS-Dateien ueber Importe und Leerzeilen, aber
 * NICHT ueber die Einrueckung. Einrueckung ist eine Frage fuer alle portierten
 * Dateien zusammen.
 */
export const appModuleTs = (serviceName: string): string => {
  const pascal = HELPERS.pascal(serviceName);
  const kebab = HELPERS.kebab(serviceName);

  return `import { Module } from '@nestjs/common';
import { ${pascal}Controller } from './${kebab}.controller';
import { ${pascal}Service } from './${kebab}.service';

@Module({
imports: [],
controllers: [${pascal}Controller],
providers: [${pascal}Service],
})
export class AppModule {}
`;
};
