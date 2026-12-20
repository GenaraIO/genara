# io.genara.openbao — Konzept

> Herleitung des Plugins. Seit 2026-08-25 implementiert (src/ + tests/). Tier 5 (Infrastruktur).
> Quellen: `deployment-config/deployment-state/{openbao,service-secrets,oidc}.tf` und `secrets.md`.
> Anforderungsvertrag: [`plugins/META-TEMPLATE.md`](../META-TEMPLATE.md).

## Zweck

Das Plugin übersetzt Secret-Intents der Spec in ALLE Enden gleichzeitig: KV-Pfad, ESO-ExternalSecret, Lese-Policy und `service_secrets`-HCL.
META-TEMPLATE §2 misst:
- „Service X braucht ein Secret" = **3 Stellen, 2 Repos, Helm + HCL**.
- „Service X macht OIDC" = **8 Stellen, 4 Repos**.

§3 nennt den Kern der Fehlerfläche wörtlich (Kommentar in variables.tf):
„Der KV-Feldname MUSS = env-Var-Name = genara-argocd services[].secrets-Eintrag".
Das ist ein Dreifach-Namensmatch. Heute prüft ihn nichts. Er fällt als `CreateContainerConfigError` erst am lebenden Cluster auf.
Dieses Plugin erzeugt alle drei aus EINEM Schlüssel. Die Fehlerklasse verschwindet per Konstruktion.

## Beziehungen

- Harte Abhängigkeit auf `genara/monorepo-base` (Betreiber-Entscheidung 2026-09-27).
  Das Repo-Layout ist wieder ein Eltern-Plugin. Seine Pfade sind hier fest eingebaut.
- `extends: io.genara.helm` (weich) — trägt die ESO-/Secrets-Verkabelung in dessen Workloads ein.
- `extends: io.genara.opentofu` (weich) — legt die HCL-Seite in dessen Tofu-Baum. Sonst landet sie in einem eigenen `deployment-config/state/`-Baum.

## Schreibt / ändert

- Schreibt die Äquivalente von `deployment-config/state/{service-secrets.tf, oidc.tf}`:
  `random_password`, `vault_kv_secret_v2`, Lese-Policy pro Service und Policy an die K8s-Auth-Rolle.
- ÄNDERT (wenn helm-chart da ist) dessen `values.yaml`: `workloads[].secrets` mit `remoteKey`, aus demselben Schlüssel abgeleitet.
- Schreibt `deployment-config/state/GENESIS-CHECKLISTE.md`.

## Stateful (META-TEMPLATE §5.1) — die wichtigste Eigenschaft

KV-Pfade (`secret/backend/<X>`, `secret/oidc-clients/<X>`) adressieren ZUSTAND.
Fällt ein Service oder ein Secret-Intent aus der Spec, wird der KV-Pfad NIE implizit gelöscht.
Es gibt einen Orphan-Report mit explizitem Beschluss. Ein gelöschtes Secret ist nicht regenerierbar.

## Namens-Idempotenz (§5.2)

KV-Pfade und Policy-Namen tragen den stabilen Spec-Schlüssel.
Ein Umbenennen in der Spec erzeugt einen Migrations-Hinweis (alter Pfad, neuer Pfad, was verwaisen würde).
Es entsteht nicht still ein neues KV neben dem alten.

## Der imperative Rest (§5.3)

Das sind `bao operator init`, Shamir-Shares, Recovery-Keys und der Transit-Root-Token, die Genesis-Seeds aus `secrets.md`.
Die Checkliste benennt jeden von außen zuzuführenden Wert.
Zusätzlich gilt die Hausregel wörtlich: **`bao operator init`/Unseal nie unbeaufsichtigt**. Das gilt auch für generierten Code.
Das Plugin erzeugt die Anweisung an den Menschen, nie den Aufruf.

## Spec-Treiber

Secret-Deklarationen an Services/`variables`, OIDC-Intents, `plugins[]`.

## Pflicht-Tests

`assertDeterministic`, `assertAddRemoveStable`.
Zusätzlich prüft ein Property-Test den Dreifach-Namensmatch: Alle drei Enden aus demselben Lauf sind stringgleich.
