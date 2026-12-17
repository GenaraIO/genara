# io.genara.helm — Konzept

> Herleitung des Plugins. Seit 2026-08-25 implementiert (src/ + tests/). Tier 5 (Infrastruktur).
> Quelle: `deployment-config/app-argocd/` (values.yaml `workloads[]`, templates/
> workloads, identity, secrets, httproutes, postgres-app, migration-jobs).
> Anforderungsvertrag: [`plugins/META-TEMPLATE.md`](../META-TEMPLATE.md).

## Zweck

Das Plugin erzeugt aus der Spec das Deployment-Chart des GENERIERTEN Monorepos.
Es ist das Äquivalent zu `deployment-config/app-argocd/` dieses Repos.
META-TEMPLATE §1 beweist, dass die Ableitung trägt. EIN Feld (`db: authdb`) erzeugt heute fünf Artefakte, ohne dass ein Name doppelt getippt wird:
- CNPG `managed.role`,
- `Database`-CR,
- `pg_hba`-CN-Match,
- CNP-Kante mit `authentication.mode: required`,
- `ClusterSPIFFEID`.

Dieses Plugin macht daraus Compiler-Output.

## Beziehungen

- Harte Abhängigkeit auf `genara/monorepo-base` (2026-09-27). Der `deployment-config/`-Anker kommt aus dem Eltern-Plugin.
- `extends` (weich):
  - `nestjs-service` (Workload pro Service),
  - `prisma` (`capability:database` → Postgres-Artefakte),
  - `dockerfile` (Image-Referenzen),
  - `gitlab-ci` (trägt den Deploy-Job in die Service-CI-Dateien nach; der image-digests-Commit ist der Rollout).
- `conflictsWith: io.genara.docker-compose` — es gibt genau ein Deployment-Backend pro Projekt.

## Schreibt / ändert

- Schreibt `deployment-config/app/{Chart.yaml, values.yaml, templates/*}`:
  `workloads[]` aus der Spec (name/port/replicas/calls/exposedAt/db), Namespace, Identity (ClusterSPIFFEID),
  ESO-Secrets-Verkabelung, HTTPRoutes, Postgres-Apps und Migration-Jobs.
- ÄNDERT (wenn gitlab-ci da ist): `services/<name>/.gitlab-ci.yml` um den Deploy-Job.

## Spec-Treiber

`services`, `endpoints` (exposedAt-Ableitung), `variables`/Secrets-Deklarationen, `plugins[]`,
Capabilities früherer Plugins (`capability:database`).

## META-TEMPLATE-Tracing (Pflichtteil dieses Konzepts)

- **Intent-Matrix (§2):** Das Plugin deckt ab: „Postgres" (`db:`), „ruft Y" (`calls:`), „öffentlich" (`exposedAt:`),
  „Secret" (Helm-Hälfte) und „gescrapt" (Helm-Hälfte).
- **Namens-Idempotenz (§5.2):** Der **erste DNS-Name der ClusterSPIFFEID ist das CN und damit der DB-User**.
  Diese Kette wird aus EINEM stabilen Spec-Schlüssel abgeleitet. Sie darf bei Regenerierung nie kippen.
  Ein Umbenennen in der Spec erzeugt einen Orphan-Report, keine stille neue Identität.
- **Stateful (§5.1):** Zustandsbehaftet sind CNPG-Cluster und `Database`-CRs und PVCs.
  Fällt ein `db:`-Service aus der Spec, wird das zugehörige Manifest NICHT gelöscht.
  Das Plugin meldet „diese Ressource wäre verwaist" und verlangt einen expliziten Beschluss.
  Stateless (Routes, CNP-Kanten, Deployments) wird normal entfernt.
- **Garantie-Tabelle (§6):** Jede Garantie (`calls`, `db`, `exposedAt`, `mutualAuth`, default-deny, PSS, SVID) steht EXPLIZIT im Output-Kommentar des Charts.
  So weiß das Gegenstück `compose-backend`, was es erfüllen oder laut ablehnen muss.
- **Spec-Hygiene (§4):** Dieses Plugin führt KEINE k3s-Begriffe in die Spec ein.
  Was es braucht und die Spec nicht hergibt, wird als Feld-Vorschlag VORGELEGT und gegen den compose-Test geprüft. Es wird nicht still ergänzt
  (Lehrbeispiel: `needsAuthentikHostAlias` war ein Leak).

## Verifikation (beim Bau)

- `helm template` und `helm lint` laufen auf dem generierten Chart.
- kubeconform läuft gegen GEPINNTE CRD-Schemata (nicht upstream-latest). Die installierte CRD entscheidet (`.claude/rules/alternativen-sind-recherche.md`).
- Orphan-Report-Test: Wer einen `db:`-Service entfernt, bekommt einen Report statt eines gelöschten Manifests.
- Dazu kommen die zwei Pflicht-Tests.

**Stand 2026-08-25 — was davon läuft und was nicht:**

- `helm lint` und `helm template` laufen im Test gegen das echte Binary (helm v4.2.2). ✅
  Dazu gehört die Gegenprobe: Ein leeres `domain` BRICHT den Render ab, statt eine Route ins Nichts zu erzeugen.
- Die zwei Pflicht-Tests. ✅
- **kubeconform: zurückgestellt** (auf Ansage). Es ist nicht installiert.
  Die Schemata müssten vom laufenden Cluster kommen. Sonst prüft man gegen die dokumentierte statt die installierte CRD.
  Das ist genau der Fehler, den die Regel meint.
  Herleitung und was dafür fehlt: `plugins/README.md` (Abschnitt Verifikation).
- **Orphan-Report: bewusst ANDERS gelöst, nicht ausgelassen.**
  Ein Plugin kann keinen Bericht gegen den VORIGEN Stand schreiben.
  `ctx.workspace` zeigt auf einen frischen Scratch-Baum. Den vorigen Stand kennt nur der Sync-Kernel.
  Statt eines Berichts, der nichts vergleichen kann, tragen die zustandsbehafteten Objekte `helm.sh/resource-policy: keep`.
  Helm löscht sie dann nicht mit. Sie werden zu Waisen, und ein Mensch entscheidet.
  `STATEFUL.md` benennt das samt der Kehrseite: Helm verwaltet sie danach gar nicht mehr.
  Das ist die Antwort auf „was bietet die Komponente selbst dafür an". Es ist ein Feld, kein Eigenbau.
