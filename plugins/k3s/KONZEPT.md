# io.genara.k3s — Konzept

Maschinen und k3s-Cluster als OpenTofu-Root plus Genesis-Checkliste. Setzt `terraform-node` fort (1.12.0, dann
kurz Teil `cluster` von `opentofu`). Eigenes Plugin seit 2026-12-10 (Raphael: „k3s gehört nicht in opentofu“).

> Herleitung des Plugins. Seit 2026-08-25 implementiert (src/ + tests/). Tier 5 (Infrastruktur).
> Quellen: `operator-config/remote-server/` (nodes, bootstrap, sysctl, binfmt) und
> die Bootstrap-Skripte `0-`–`7-` im Repo-Root (`3-` fehlt bewusst, Schritt 3 ist Warten).
> Anforderungsvertrag: [`plugins/META-TEMPLATE.md`](../META-TEMPLATE.md).

## Zweck

Das Plugin erzeugt den OpenTofu-Root für Maschine und Cluster des generierten Projekts.
Die wichtigste Erkenntnis der Quelle gehört gleich dazu:
Die Bootstrap-Sequenz dieses Repos ist bewusst eine geordnete Folge von SKRIPTEN MIT MENSCH IN DER SCHLEIFE.
Sie ist kein durchlaufender Apply.
Das Plugin generiert deshalb zwei Dinge verschiedener Natur:

1. den Tofu-Root (deklarativ, applybar),
2. **eine geordnete Genesis-CHECKLISTE als Dokument**. Sie ist das Äquivalent der Skripte 0–7.
   Sie nennt auch, was zwischen den Schritten von außen kommen muss.

## Der imperative Rest ist nicht generierbar (META-TEMPLATE §5.3)

Das sind die Genesis-Seeds: `bao operator init`, Shamir-Shares, ACME-Account-Key, GitLab-PATs und arm64-Image-Builds.
Die Checkliste benennt sie („diese N Werte musst du von außen zuführen"). Code erzeugt sie nicht.
Die Hausregeln gelten im Generat weiter: Unseal nie unbeaufsichtigt, auch nicht in CI oder einem Provisioner.

## Beziehungen

- Keine Abhängigkeit, kein `extends`: der Code liest kein anderes Plugin. Die Pfade sind fest eingebaut.
- `conflictsWith` die alte ID `genara/terraform-node` und künftige Cluster-Provisioning-Alternativen (es gilt genau eine).

## Schreibt / ändert

- Schreibt das Äquivalent von `operator-config/remote-server/`: nodes.tf, bootstrap.tf, sysctl/binfmt-Provisioning
  und ein `terraform.tfvars`-GERÜST (Pfade und Namen, **niemals Werte**).
  `*.auto.tfvars` mit echten Werten bleiben git-ignored (Hausregel).
- Schreibt `GENESIS.md` an der Repo-Wurzel mit der Schrittfolge, inklusive der Warteschritte.

## Namens-Idempotenz (§5.2)

`cluster_name` adressiert Zustand (kubeconfig-Einträge).
Das ist die Fehlerklasse aus known-gaps #17: Bei gleichem Namen verschwindet ein Eintrag lautlos.
Der Spec-Schlüssel ist stabil. Ein Umbenennen erzeugt einen Hinweis.

## Spec-Treiber

`name`/`slug`, `plugins[]` (Provider-Wahl, Node-Profil).

## Pflicht-Tests

`assertDeterministic`, `assertAddRemoveStable`; `tofu validate` auf dem generierten Root.
