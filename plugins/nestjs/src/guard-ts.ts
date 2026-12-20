import { HELPERS } from '@genara-io/plugin-sdk';

/**
 * `src/<service>.guard.ts`, portiert aus dem eingefrorenen Template (2026-08-26).
 *
 * FLACH EINGERUECKT, UND DAS IST GEMESSEN, NICHT GESCHLAMPT: genarajs' dedent zieht im
 * Template-Render auch die verschachtelten Zeilen auf Spalte 0 (741 Bytes, sha1 a2a22a7922e2fabdc5cf398145f65d01571a8039).
 * Ein erster Versuch mit ordentlicher Einrueckung machte den Paritaetstest ROT --
 * `tidy(withImports(...))` normalisiert Importe und Leerzeilen, aber NICHT die Einrueckung.
 * Damit ist der flache Render die Vorgabe, nicht der Geschmack; das generierte Projekt raeumt
 * das beim ersten `bun run format` selbst auf (die Skripte dafuer liefert es mit).
 */
export const guardTs = (serviceName: string): string => {
  const Pascal = HELPERS.pascal(serviceName);
  const camel = HELPERS.camel(serviceName);
  const kebab = HELPERS.kebab(serviceName);
  return `import {
CanActivate,
ExecutionContext,
Injectable,
UnauthorizedException,
} from '@nestjs/common';
import { ${Pascal}Service } from './${kebab}.service';

@Injectable()
export class ${Pascal}Guard implements CanActivate {
constructor(private readonly ${camel}Service: ${Pascal}Service) {}

// Fail closed until implemented: a guard that returns true looks like authorization
// but grants everything. Implement it (see project-service/src/project.guard.ts for
// ownership checks, or utils/service-token.guard.ts for service-to-service calls)
// or remove it from the module — do not leave it passing.
async canActivate(context: ExecutionContext): Promise<boolean> {
  throw new UnauthorizedException('guard not implemented');
}
}`;
};
