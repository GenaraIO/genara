# io.genara.valibot — Konzept

> Herleitung des Plugins. Seit 2026-08-25 implementiert (src/ + tests/). Tier 3 (Strategie).
> Quelle: `poc/engine/src/plugins/catalog.ts` (Eintrag `VALIBOT`).

## Zweck — und warum es dieses Plugin gibt

Das Plugin ist die dritte Deklarations-Strategie neben zod und class-validator.
Jeder DataType mit `declarationStyle: "valibot"` wird als valibot-Schema plus abgeleitetem Typ generiert.
Der fachliche Nutzen ist klein. Der eigentliche Zweck ist die **Fremdautor-Gegenprobe**
(PLUGIN-SYSTEM-CHECKLIST.md §B: „Ein fremd gebautes Validator-Plugin als Gegenprobe").
Sie soll beweisen, dass die Kategorie offen ist.
Ein Dritter soll ohne Änderung an nestjs-service eine neue Strategie liefern können.
Beim Bau dieses Plugins darf deshalb NICHTS an `genara/nestjs-service` angefasst werden.
Gelingt das nicht, ist das ein Befund über das Modell, kein Arbeitsauftrag an dieses Plugin.

## Beziehungen

- `dependencies: io.genara.nestjs-service` — liefert die Services und rendert Referenzen auf Deklarationen anhand der statischen `contributes`-Daten.
- Es koexistiert mit zod/class-validator. `model-declaration` ist NICHT exklusiv.
  Der Dispatch läuft pro DataType über `DataType.declarationStyle`.

## Schreibt / ändert

- Schreibt pro DataType mit Stil `valibot`: `src/<type>/<type>.schema.ts`.
- Ändert `package.json` (mergeJson): `valibot`-Dependency.
- Statisch über `contributes` (beim Bau nachzutragen): `declarationStyles` (Badge, Preview) und `typeMappings` unter dem Selektor `typescript+valibot`.
  nestjs-service liest das beim Vokabular-Bau, ohne dieses Plugin zu kennen.

## Spec-Treiber

`dataTypes`, `fields` (isArray/isRequired), `declarationStyle` pro DataType.

## Pflicht-Tests

`assertDeterministic`, `assertAddRemoveStable` — Entfernen muss exakt die Schema-Dateien und die Dependency zurücknehmen.
