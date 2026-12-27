# genara/k3s — Konzept

Maschinen und k3s-Cluster als OpenTofu-Root. Setzt `terraform-node` fort (1.12.0, dann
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
Das Plugin generiert den deklarativen Teil: den Tofu-Root. Die Schritte dazwischen stehen hier, nicht im Generat.
Das Generat enthielt bis 1.16.0 eine `GENESIS.md` und eine `terraform.tfvars.example`. Beide sind weg (Raphael, 2026-12-27).

## Reihenfolge beim Hochziehen (META-TEMPLATE §5.3)

Vorher liefert ein Mensch: SSH-Schlüsselpaar, Maschine und DNS der Basis-Domain.
Setze `server_ip` und `ssh_private_key_path` in `terraform.tfvars`, nur Pfade und Namen, nie Schlüssel oder Token.

1. **Host und Cluster:** Führe `tofu init` und `tofu apply` in `operator-config/remote-server/` aus.
   Die Kernel-Limits stehen vor dem ersten k3s-Start. Der Kubelet startet seinen CSI-Watcher genau einmal.
   Spätere Limits heilen einen laufenden Node nicht. Er braucht einen Neustart.
2. **Netz:** Der Cluster startet bewusst ohne CNI. Installiere es jetzt. Bis dahin bleiben die Nodes `NotReady`.
3. **Warten:** Nodes werden `Ready`, Zertifikate werden ausgestellt. Ohne diesen Schritt scheitert Schritt 4 mit einem Zertifikatsfehler.
4. **Secret-Store initialisieren und entsiegeln:** Das läuft nie unbeaufsichtigt, auch nicht in CI oder einem Provisioner.
   `operator init` zeigt Unseal-Shares und Recovery-Keys genau einmal. Ein Mensch bestätigt, dass sie gesichert sind.
   Behalte das Transit-Root-Token. Ohne es bleibt nur Break-Glass.
5. **Identity-Provider:** Lege den ersten Menschen an und gib ihm eine Gruppe. Ohne Gruppe hat ein Konto keine Rechte.
6. **GitOps:** Registriere das Repo und seine Credentials (`plugins/argocd/KONZEPT.md`, `plugins/opentofu/KONZEPT.md`).
7. **Prüfen:** Miss den Cluster, bevor du ihn für fertig erklärst.
   Ist der Secret-Store versiegelt, scheitert der Login mit einem scheinbaren Zertifikatsproblem. Entsiegle zuerst, urteile danach.

## Beziehungen

- Keine Abhängigkeit, kein `extends`: der Code liest kein anderes Plugin. Die Pfade sind fest eingebaut.
- `conflictsWith` die alte ID `genara/terraform-node` und künftige Cluster-Provisioning-Alternativen (es gilt genau eine).

## Schreibt / ändert

- Schreibt das Äquivalent von `operator-config/remote-server/`: nodes.tf, main.tf und sysctl-Provisioning.
  `*.auto.tfvars` mit echten Werten bleiben git-ignored (Hausregel).

## Namens-Idempotenz (§5.2)

`cluster_name` adressiert Zustand (kubeconfig-Einträge). Der Default ist der Slug des Projekts.
Das ist die Fehlerklasse aus known-gaps #17: Bei gleichem Namen verschwindet ein Eintrag lautlos.
Der Spec-Schlüssel ist stabil. Ein Umbenennen erzeugt einen Hinweis.

## Spec-Treiber

`name`/`slug`, `plugins[]` (Provider-Wahl, Node-Profil).

## Pflicht-Tests

`assertDeterministic`, `assertAddRemoveStable`; `tofu validate` auf dem generierten Root.
