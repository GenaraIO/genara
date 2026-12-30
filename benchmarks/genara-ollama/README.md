# Benchmark: a local model builds the same backend with and without Genara

Widely used coding agents (Pi, Claude Code) build a small HTTP backend from a task text.
A local Ollama model does the work. The `plain` arm builds by hand. The `genara` arm models the system with
Genara OSS and renders the code. The benchmark compares tokens and acceptance results of both arms.

| Task | Resources | Endpoints | Checks | Change request | Change checks |
| --- | --- | --- | --- | --- | --- |
| [hello](tasks/hello/steps/build/workdir/task/TASK.md) | 0 | 2 | 10 | none | |
| [notes](tasks/notes/steps/build/workdir/task/TASK.md) | 1 | 5 | 15 | none | |
| [library](tasks/library/steps/build/workdir/task/TASK.md) | 3 | 9 | 30 | [branches](tasks/library/steps/change/workdir/task/CHANGE.md) | 67 |
| [library-chain](tasks/library-chain/steps/build/workdir/task/TASK.md) | 3 | 9 | 30 | ten small ones, [member kinds](tasks/library-chain/steps/change-1/workdir/task/CHANGE-1.md) to [kinds as data](tasks/library-chain/steps/change-10/workdir/task/CHANGE-10.md) | 34 to 89 |
| [clinic](tasks/clinic/steps/build/workdir/task/TASK.md) | 6 | 18 | 60 | [sites and shifts](tasks/clinic/steps/change/workdir/task/CHANGE.md) | 85 |
| [festival](tasks/festival/steps/build/workdir/task/TASK.md) | 12 | 36 | 111 | [festival days](tasks/festival/steps/change/workdir/task/CHANGE.md) | 80 |
| [erp](tasks/erp/steps/build/workdir/task/TASK.md) | 39 | 221 | 650 | [batches, approvals, reminders](tasks/erp/steps/change/workdir/task/CHANGE.md), [delivery, supplier invoices](tasks/erp/steps/change-2/workdir/task/CHANGE-2.md), [agreements, project bills](tasks/erp/steps/change-3/workdir/task/CHANGE-3.md) | 683, 730, 758 |

## Folders

| Folder | Content |
| --- | --- |
| [runner/](runner/README.md) | Runs one trial on Harbor's Python API. Start here. |
| `tasks/` | Harbor tasks: step texts, hidden pytest checks, reference servers for the oracle. The agent reads them from `task/` in its project (run contract v3). The Genara arm adds `USE-GENARA.md` and the OSS skill `genara`. `tasks/shared/tests/` holds the check script, its report and the HTTP helpers of all tasks. |
| `sandbox/` | `genara`: the command of the Genara arm. It starts the Genara CLI of the image. |
| `analysis/` | Evaluation code. |
| `results/` | Results of the first harness. They are kept as they are. |

## Run contract

The agent writes `start.sh` and `test.sh` in the project root. The check runs only these two scripts and the
HTTP checks. It installs, builds and migrates nothing itself. The stack stays fixed: TypeScript, NestJS, Bun, SQLite.
This contract holds since 2026-12-13. Earlier trials count as pilot runs.

Run contract v3 (2026-12-15): the prompt of every step is one sentence: ``Your task is in the folder `task/`.``
The agent finds the texts there itself. `build` puts `TASK.md` and `FIX.md` there, and `USE-GENARA.md` in the Genara arm.
The check writes `FEEDBACK.md` there. `change` adds `CHANGE.md` and removes the old `FEEDBACK.md`.
Reading these files now counts towards the tokens. Trials under v2 are not directly comparable with v3.
For a manual run, `runner/desktop.sh` sets up such a folder.

## Genara OSS

Since 2026-12-21 the Genara arm uses the Genara CLI instead of the MCP server (the CLI is lighter).
The image `genara-bench:oss-<commit>` carries the CLI of this repo's `HEAD` under `/opt/genara`, built by `bench.py` with
[runner/images/genara-cli/pack.sh](runner/images/genara-cli/pack.sh). The plugins come from the same checkout, from disk.
The registry stays off. The agent models, renders and runs `genara init` itself, all inside the container.
Trials with the MCP server (before 2026-12-21) are not comparable with CLI trials.

The first harness (own agent loop, `bench.sh`, `harness/`) was removed on 2026-12-14. Git history keeps it.
