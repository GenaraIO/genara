/**
 * Die Schema-Validierungs-Pipe, aus dem eingefrorenen nestjs-prisma-Template uebernommen.
 *
 * Der Inhalt haengt an NICHTS aus dem Spec -- es ist ein statischer String, gemessene 780 Bytes,
 * sha1 3f0e0142ec9feec6bf492b5c0900d1e604c2868d. Bedingt ist nur, OB die Datei entsteht: das
 * Template rendert sie genau dann, wenn irgendein Datentyp des Service auf eine Deklaration mit
 * `validation: "schema"` aufloest (genaraentrypoint.ts). Diese Bedingung berechnet apply.ts
 * jetzt selbst aus den Manifesten -- ein styleloser Datentyp faellt auf den Default
 * `class-validator` zurueck, und der ist nie `schema`, deshalb muss die Bedingung den Default
 * nicht kennen.
 *
 * `ParsableSchema` ist strukturell und importiert bewusst kein zod: die Schema-Bibliothek kommt
 * ueber ein Plugin, und dieses Plugin darf nicht davon abhaengen.
 *
 * Die Einrueckung ist FLACH, so wie genarajs' dedent sie rendert. Kein Versehen, und hier nicht
 * repariert: der Paritaetsbeweis vergleicht TS-Dateien durch
 * tidy(withImports(mergeImports(readImports(...)))) -- das normalisiert Importe und Leerzeilen,
 * aber NICHT die Einrueckung (gemessen beim Guard). Einrueckung ist eine eigene Frage fuer alle
 * portierten Dateien zusammen, nicht eine pro Datei.
 */
export const SCHEMA_VALIDATION_PIPE = `import {
BadRequestException,
Injectable,
PipeTransform,
} from '@nestjs/common';

type SchemaIssue = { path: (string | number)[]; message: string };

type ParsableSchema = {
safeParse: (value: unknown) => {
  success: boolean;
  data?: unknown;
  error?: { issues: SchemaIssue[] };
};
};

@Injectable()
export class SchemaValidationPipe implements PipeTransform {
constructor(private readonly schema: ParsableSchema) {}

transform(value: unknown): unknown {
  const result = this.schema.safeParse(value);
  if (result.success) return result.data;

  const details = (result.error?.issues ?? []).map((issue) => ({
    field: issue.path.join('.'),
    message: issue.message,
  }));

  throw new BadRequestException(
    details.length > 0 ? details : 'Validation failed',
  );
}
}`;
