# Auswertung der genara-ollama-Läufe

Dieser Ordner hält nur Auswertungscode für die Harbor-Läufe.
Er prüft die These: Genara senkt die Token-Kosten je Harness gegenüber `plain`.

**Paper, Texte, Interpretation und Grafiken liegen nicht im Repo** (2026-12-09).
Lege kein Paper, keinen Entwurf, kein Notebook und keine Grafik in diesen Ordner. `.gitignore` hält solche Dateien draußen.

## Starten

Du brauchst [uv](https://docs.astral.sh/uv/). uv holt Python 3.12 und die Pakete aus `uv.lock`.

```sh
cd benchmarks/genara-ollama/analysis
uv sync
uv run python export.py <jobs> <gueltige-trials.txt> --proxy <proxy.jsonl>
uv run --group dev pytest
```

`export.py` schreibt `harbor-runs.csv` und `harness-compare.csv` nach `out/`. `out/` ist nicht committet.
`gueltige-trials.txt` nennt je Zeile einen gültigen Job-Ordner. Die Liste kommt vom Besitzer des Runners.

## Dateien

| Datei | Inhalt |
| --- | --- |
| `harbor.py` | Liest Harbor-Trials: `result.json`, ATIF-Trajektorien, Schritte, `meta.json`, Proxy-Log. |
| `export.py` | Paart `genara` und `plain` je Harness und Seed. Schreibt die CSV-Tabellen. |
| `tests/` | Tests für `harbor.py` und `export.py`. |
| `pyproject.toml`, `uv.lock`, `.python-version` | Gepinnte Versionen. |

## Daten

- Arbeitsordner ist `../runner/` (oder `BENCH_DIR`). Ein Job-Ordner `jobs/<trial>/` hält `meta.json` und einen Harbor-Trial
  `<task>__<id>/`. Jeder Schritt hat `steps/<schritt>/verifier/reward.json`.
- Trial-Namen: `<task>-<harness>[-genara][-short]-s<seed>-<JJJJmmtt-HHMM>`. Kurzläufe (`short`) werden nie mit vollen Läufen gepaart.
- Sampling und `thinking` aus `meta.json` trennen Läufe ebenso: Paare und Mittelwerte gelten nur bei gleichen sechs Werten (`temperature`, `presence_penalty`, `repeat_penalty`, `top_k`, `top_p`, `min_p`). Fehlt das Feld, steht `unbekannt` da.
- Abgewiesene Proxy-Aufrufe (`refused`: `unknown` oder `closed`) zählen getrennt, nicht als Tokens.
- Die Schritte heißen `build`, `fix`, `change` und `change-fix`. Phase 1 gilt als gelöst, wenn `build` oder `fix` Belohnung 1 hat.
  Phase 2 gilt entsprechend mit `change` oder `change-fix`.
- Die Tokens kommen aus dem eigenen Proxy (`proxy.jsonl`, Feld `trial`). Harbors `agent_result` dient nur zur Gegenprobe.
- Gezählt wird gesamt mit Cache (`proxyTotal`) und ohne Cache-Treffer (`proxyUncached`).
- Run-Vertrag v2 (seit 2026-12-13): `reward.json` trägt `contract: 2`, `startScript` und `testScript`. Die Prüfung startet
  `start.sh` und `test.sh` des Agenten, das Layout ist frei. Gewertet wird nur v2, frühere Trials sind Pilot.
- `layoutConfounded` markiert Genara-Läufe nach Vertrag 1 ohne `verifier/appdir.log`. Die alte Prüfung baute nur die Wurzel.
  `genara render` schreibt aber nach `services/app/`. Solche Läufe werden wiederholt (2026-12-13).
- Kopiert eine Schritt-Trajektorie eine frühere Byte für Byte, steht `trajectoryCopy` und ihre Zählwerte bleiben leer.

## Methode

- Verhältnis = geometrisches Mittel von `genara / plain` über die Paare gleicher Harness und gleichen Seeds.
- Das 95-%-Intervall ist ein hierarchischer Bootstrap. Er zieht erst Harnesses, dann Seeds je Harness.
- Unter 3 Paaren gibt es kein Intervall.
