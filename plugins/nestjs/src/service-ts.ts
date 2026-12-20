import { HELPERS } from '@genara-io/plugin-sdk';

/**
 * `src/<service>.service.ts` -- aus dem eingefrorenen nestjs-prisma-Template
 * uebernommen, in der Fassung NACH dem Beschnitt. Das Template rendert
 * `constructor(private readonly prisma: PrismaService) {}` samt Import;
 * `stripPrismaFromService` machte daraus wieder `constructor() {}`, weil
 * io.genara.prisma die Injektion anschliessend selbst zurueckschreibt. Dieses
 * Modul schreibt direkt das Ergebnis.
 *
 * Gemessen am 2026-08-26: 191 Bytes fuer MINI_SPEC, sha1 648c953ef916...
 *
 * ZWEI Eigenheiten sind ABSICHTLICH uebernommen, nicht uebersehen:
 *
 *  1. Das Leerzeichen hinter `constructor() {}`. Es stammt aus dem Template und
 *     der Paritaetsbeweis vergleicht Bytes -- `tidy` kollabiert nur Leerzeilen
 *     und schneidet das DATEIENDE, nicht Zeilenenden mitten im Text.
 *  2. `Logger` und `UnauthorizedException` werden importiert und nicht benutzt.
 *     Das ist Geruest fuer den Entwickler, der unter
 *     `//User Defined Code Section` weiterschreibt -- aber es ist offen, ob der
 *     ESLint des GENERIERTEN Projekts das als unbenutzt anmeckert. Das ist eine
 *     eigene, messbare Frage (io.genara.eslint schreibt die Config, niemand hat
 *     lint im generierten Projekt laufen lassen) und wird hier nicht beilaeufig
 *     mitentschieden.
 */
export const serviceTs = (serviceName: string): string => `import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';

@Injectable()
export class ${HELPERS.pascal(serviceName)}Service {
constructor() {} 
//User Defined Code Section, You can edit this
}
`;
