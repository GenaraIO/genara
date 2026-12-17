# io.genara.swagger — Konzept

> Herleitung des Plugins. Seit 2026-08-25 implementiert (src/ + tests/). Tier 4 (querschneidend).
> **Gate erfüllt** (gemessen 2026-08-25): PLUGIN-SYSTEM-CHECKLIST.md §D sperrt Tier 4, „bis A steht".
> A ist der Round-Trip. Er steht. `generateStack` (`plugin-sdk/src/kernel/apply.ts`) tut Folgendes:
> - Es rendert frisch und leitet Löschungen ab.
> - Es mergt per Element/Member in den Zielbaum.
> - Es **bricht bei Konflikten ab statt zu überschreiben**.
> - Es schreibt das Sync-Manifest.
>
> Test-Harness UND `code-generator-service/src/orchestrator/orchestrate.ts` gehen durch dieselbe Funktion.
> Der §A5-Befund „Merge-Kern fertig und tot" ist damit erledigt.
> Quelle: `poc/engine/src/plugins/catalog.ts` (Eintrag `SWAGGER`).
>
> Beim Bau gefunden und behoben: Der Entfernungs-Pfad ließ pro gelöschtem Element eine Leerzeile zurück.
> Dadurch schlug `assertAddRemoveStable` für JEDES Tier-4-Plugin fehl. Der Bug saß direkt auf dem Gate.
> Fix und Regressionstest stehen in `plugin-sdk` 0.1.1 (`kernel/sync/apply.ts`, `tests/element-removal.test.ts`).

## Zweck

Das Plugin erzeugt ein OpenAPI-Dokument und die Swagger-UI für einen generierten NestJS-Service.
Es ist Tier 4, weil es sich in eine GETEILTE Datei webt.
`src/main.ts` gehört `genara/nestjs-service`, und der Nutzer editiert sie ebenfalls.

## Beziehungen

- `dependencies: io.genara.nestjs-service` — dessen `main.ts` ist der Anker.

## Schreibt / ändert

- Schreibt `src/swagger.ts` (Setup-Funktion, eigene Datei, unkritisch).
- ÄNDERT `src/main.ts` mit dem SDK-AST-Helfer `applyBootstrap`. Er fügt den `setupSwagger(app)`-Aufruf VOR `app.listen(...)` ein.
  Der Anker ist der `app.listen()`-Call selbst, kein Kommentar-Marker.
  Einen Marker kann der Nutzer versehentlich löschen (Begründung im Kopf von `poc/engine/src/ast/seams.ts`).
  Der Helfer ist idempotent: Existiert der Aufruf, passiert nichts.
- Ändert `package.json` (mergeJson): `@nestjs/swagger`.
- ÄNDERT seit 1.16.0 die Controller einer einzelnen App mit `applyDecorators` (wie `io.genara.auth-guard`).
  Jede Route bekommt `@ApiOperation({ operationId })` und je Status ein `@ApiResponse`.
  Das Plugin importiert die genannten DTOs. Gruppen-Apps lässt es aus.
  `io.genara.nestjs` schreibt seit 0.4.0 kein `@nestjs/swagger` mehr.
  Ohne dieses Plugin liest der Spec-Importer keine Endpunktnamen und keine Antworten zurück.

## Spec-Treiber

`endpoints` (Methoden, Pfade, Parameter-DataTypes), `services`, `endpointResponseDataTypeAssociations` für Response-Schemas.

## Warum das Gate nicht verhandelbar ist

`applyBootstrap` ist idempotent.
Erst der Sync-Merge (Element-/Member-Ebene) garantiert aber, dass eine Nutzer-Änderung in `main.ts` eine Regenerierung überlebt.
Ohne ihn überschreibt der nächste Export die Datei.
Dieses Plugin wäre dann der Grund, warum jemand Handarbeit verliert.

## Pflicht-Tests

`assertDeterministic`, `assertAddRemoveStable`.
Entfernen muss den Bootstrap-Aufruf UND `src/swagger.ts` UND die Dependency zurücknehmen.
`main.ts` muss danach byte-identisch zum Stand ohne dieses Plugin sein.
