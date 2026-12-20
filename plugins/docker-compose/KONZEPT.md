# io.genara.docker-compose — Konzept

> Herleitung des Plugins. Seit 2026-08-25 implementiert (src/ + tests/). Tier 5 (Infrastruktur).
> Quelle: [`plugins/META-TEMPLATE.md`](../META-TEMPLATE.md) §6.
> Dieses Plugin IST der dort beschriebene Lackmustest, institutionalisiert.

Vormals `compose-backend`; seit 2026-12-09 schreibt es auch die Werkzeuge (vormals `compose-tools`).
Valkey- und pgvector-Tools landen in einer eigenen `docker-compose.tools.yaml` (`src/tools.ts`).

## Zweck

Das Plugin ist das zweite Deployment-Backend: docker compose statt k3s.
Sein fachlicher Wert ist lokales Entwickeln und kleine Deployments.
Sein SYSTEMISCHER Wert ist größer: **Seine Existenz erzwingt die Spec-Hygiene für alle anderen Plugins.**
Jedes Spec-Feld muss den §4-Test bestehen („kann compose das erfüllen — oder begründet ablehnen?").
Ein Feld wie `needsAuthentikHostAlias` (belegter Leak, k3s-DNS-Detail) fällt hier sofort auf.

## Beziehungen

- Harte Abhängigkeit auf `genara/monorepo-base` (Betreiber-Entscheidung 2026-09-27).
  Das Repo-Layout ist wieder ein Eltern-Plugin. Seine Pfade sind hier fest eingebaut.
- `extends` (weich): `nestjs-service`, `prisma` (Container und Volume je `capability:database`).
- `conflictsWith: io.genara.helm` — es gibt genau ein Deployment-Backend.

## Die Garantie-Tabelle IST das Konzept (META-TEMPLATE §6)

| Garantie aus der Spec | compose-Verhalten dieses Plugins |
| --- | --- |
| Service-zu-Service (`calls`) | Netzwerk-Segmente — **erfüllt** |
| Relationale DB (`db`) | Container + Volume — **erfüllt** |
| OIDC-Login | dasselbe authentik als Container — **erfüllt** |
| Öffentliche Route (`exposedAt`) | Reverse-Proxy — **erfüllt** |
| **mTLS (`mutualAuth`)** | kein Äquivalent — **VERWEIGERT den Export** (oder verlangt explizites Downgrade-Flag im Aufruf, das im Output dokumentiert wird) |
| **default-deny** | kein Äquivalent — **verweigert/warnt laut** |
| **Pod Security Standards** | kein Äquivalent — **verweigert/warnt laut** |
| **Workload-Identität (SVID)** | kein Äquivalent — **verweigert/warnt laut** |

Das Abnahmekriterium steht wörtlich in §6:
Ein Backend, das eine Garantie nicht erfüllen kann, **lehnt ab oder warnt laut. Es degradiert nie still.**
„Ein compose-Output, der `mutualAuth: true` kommentarlos ignoriert, ist schlimmer als kein compose-Output."
Die stille Variante ist exakt die Fehlerklasse der stillen CNP-Drops (#22/#4), nur auf der anderen Seite.

## Schreibt / ändert

- Schreibt `deployment-config/compose/{docker-compose.yaml, .env.example, README.md}`.
  Das README listet erfüllte UND abgelehnte Garantien.

## Spec-Treiber

`services`, `calls`, `exposedAt`, `capability:database`/`redis`, deklarierte Garantien (`mutualAuth`, …).

## Pflicht-Tests

`assertDeterministic`, `assertAddRemoveStable`. Dazu kommt der Verweigerungs-Test:
Ein Stack mit `mutualAuth: true` MUSS im Test die Ablehnung produzieren, nicht eine Warnung im Log (der Test erwartet den Fehler).
