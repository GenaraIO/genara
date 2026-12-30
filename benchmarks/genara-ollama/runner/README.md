# Runner: widely used harnesses under Harbor

This runner runs real coding agents (Pi, Claude Code) through
[Harbor](https://github.com/laude-institute/harbor) 0.28.0 against a local Ollama model or a Claude model. Every call of a local model passes through
`../agent-token-proxy`, which counts tokens the same way for every harness.

## What one trial is

A trial is one Harbor task from `../tasks/<task>/` with four steps: `build`, `fix`, `change`, `change-fix`.

- Every step gets the same one-sentence prompt: ``Your task is in the folder `task/`.`` (run contract v3, 2026-12-15).
- `build` puts `TASK.md` and `FIX.md` into `task/`, and in the Genara arm the one sentence `USE-GENARA.md`. Harbor uploads them from
  `../tasks/<task>/steps/<step>/workdir/` and keeps the agent's session from step to step, unless the task says `freshSession = true`.
- After each step a hidden check runs `tests/test.sh`. It runs the agent's `start.sh`, then the pytest suite of the
  step over HTTP, then the agent's `test.sh`. Then it deletes `/tests`, so the next step cannot read the checks.
- `test.sh`, `report.py` and the HTTP helpers `checks.py` exist once in `../tasks/shared/tests/`. `bench.py` copies them
  into each task copy; a task's own `tests/` holds only its pytest files. Run a task only through `bench.py`.
- Run contract v2 (2026-12-13): the agent writes `start.sh` (install, build, migrate, start) and `test.sh` (its own tests)
  in the project root. Trials before v2 count as pilot runs.
- `fix` gets only the failed checks in `task/FEEDBACK.md`. This is the one feedback round.
- `FIX.md` says since 2026-12-24 that the check starts only after the agent's turn. Before that, agents of both arms waited for `FEEDBACK.md`, one of them for more than 15 minutes; do not compare the times of older trials.
- `change` adds `task/CHANGE.md` and removes the old `task/FEEDBACK.md`.
- `change` runs only if `fix` passed every check (`min_reward = 1.0`).
- `erp` has two more change requests since 2026-12-26: `change-2` and `change-3`, each with its `-fix` step. They show how the cost of a change develops
  as the project grows. The first four steps are unchanged, so older trials of `erp` compare up to `change-fix`.
- `library-chain` (since 2026-12-29) starts as `library` and then gets ten small change requests, `change-1` to `change-10`, without a fix round and without
  `FEEDBACK.md`: what a change breaks stays broken. Every step is a new session (`freshSession` in its `task.toml`, since 2026-12-30), so the agent has to find its
  way in the project again, and the prompt names the change request. The first two trials (2026-12-29) kept the session: do not compare them with later ones. `reward.json` counts the checks of the newest change (`newPass`, `newTotal`) apart from the older ones
  (`oldPass`, `oldTotal`); `digest.py` prints both per step. All ten levels live in `tests/chain_rules.py`, each check with the change it came in with.
- The token cap counts all tokens including cache hits: library 30M, library-chain 120M, clinic 60M, festival 120M.

## Files

| File | Role |
| --- | --- |
| `bench.py` | Runs one trial on Harbor's Python API and writes `jobs/<trial>/meta.json`. |
| `bench_agents.py` | Pi with a wrapper that an agent's `pkill -f node` cannot kill, and Claude Code with one budget per trial. |
| `tests/` | Tests of the runner: `python -m unittest discover -s tests`. |
| `desktop.sh` | Sets up a project folder with `task/` for a manual run, for example in Claude Code Desktop. |
| `digest.py` | Prints the tool calls of a trial, step by step. |
| `images/base`, `images/bench` | `genara-bench:15`: both harnesses in one image, plus a bun copy that only the check uses. |
| `images/genara-cli` | `genara-bench:oss-<commit>`: `genara-bench:15` plus the Genara CLI of one commit and its plugins under `/opt/genara`. `bench.py` builds it. |

## Run

Build the images first: `images/base` as `genara-bench-base:2`, then `images/bench` as `genara-bench:15`.
`bench.py` builds the CLI image itself: `genara-bench:oss-<commit>` from a clean worktree of this repo's `HEAD`.
`<commit>` is the last commit that changed Genara OSS outside `benchmarks/`, so other commits of a larger repository build no new image.
It writes that image into the `FROM` line of its task copy. The `FROM` line in `tasks/*/environment/Dockerfile` is only a default.
`--image <tag>` skips the build and runs on that image.
Create the model alias from `models/`: `ollama create qwen3.6:35b-a3b-coding-ctx65536-t1.0-pp1.5 -f models/qwen3.6-35b-a3b-coding-ctx65536-t1.0-pp1.5.Modelfile`.
It sets temperature 1.0 and presence_penalty 1.5, Qwen's thinking default. At 0.2 the model looped while thinking (2026-12-15).
Hermes left the benchmark on 2026-12-22; its trials stay in `jobs/`.
Run `bench.py` with the Python that has Harbor 0.28.0 installed.

```sh
python bench.py library claude-code 1
python bench.py library pi 1 --short
python bench.py library pi 1 --arm genara
python bench.py library oracle --short   # reference solution, checks the task
```

- Ollama listens on `127.0.0.1:11434`. `bench.py` starts the proxy on port 11435 when it is not running. It replaces an old token proxy there; any other process on the port stops the trial.
- Each trial gets its own random proxy key. The proxy refuses a model call with an unknown or closed key.
- `--short` runs only `build` and `fix`. Short trials count in no result.
- Claude Code and Pi get `num_ctx` from Ollama's `/api/show`.
- Ollama sometimes ends a turn with thinking only, and Pi then stops (ollama/ollama#18916). Since 0.40.25, Ollama reports a broken tool call as a stream error instead (`expected element type <function> but have <parameter>`), and Pi stops as well. The Pi extension `images/bench/continue-empty-turn.ts` sends `Continue.` after either turn, at most 3 times per step. `meta.json` records it as `piNudge`.
- The Genara arm mounts `../sandbox/genara` as `/usr/local/bin/genara`. The plain arm runs the same image without it.
- Harness versions live only in `images/bench/Dockerfile`. `bench.py` reads them and the OSS commit (`genaraCommit`) from the image labels; `meta.json` takes image and bun from the image too.
- `meta.json` records the sampling values of the model alias (`sampling`) from Ollama's `/api/show` at the start.
- Run trials one after another. The model is the bottleneck, not the ports.
- `BENCH_DIR` sets the work folder for `jobs/`, `trials/` and `proxy.jsonl`. The default is this folder.

## Run with a Claude model

A `MODEL` that starts with `claude-` runs Claude Code against Anthropic's API, without Ollama and without the proxy:

```sh
claude setup-token                       # prints a token; put it into ~/.genara-bench-claude-token
chmod 600 ~/.genara-bench-claude-token
MODEL=claude-opus-5-6 python bench.py festival claude-code 1 --arm genara --budget 20
```

- The trial uses the subscription of that token. `CLAUDE_TOKEN_FILE` names another file.
- `--budget` is the limit in USD at list price for the whole trial. `--max-budget-usd` of the CLI starts at zero in every step, so `ClaudeCodeBudget` in `bench_agents.py` passes on what is left, and only half of it: the CLI guessed Opus 5.6 at half the list price. `costUsd` is the list price.
- Tokens and cost in `meta.json` (`tokensSpent`, `costUsd`) are Claude Code's own numbers, cache hits included. Compare them between the arms of one model, not between models: each model splits text differently.
- The agent runs with the token in its environment. `bench.py` removes it from the files of the trial; revoke it when the series is done.
- Web search and web fetch are off, because Pi has neither. Claude Code's memory is off too, so nothing but the project and the session goes from step to step. Every trial starts in a fresh container.
- The tools that reach the account of the token (`RemoteTrigger`, `SendMessage`, `ListAgents`) are off.

## Where results land

| File | Content |
| --- | --- |
| `jobs/<trial>/meta.json` | Task, harness, arm, seed, model, image, tokens, cap, `numCtx`, `short`, `error`. |
| `jobs/<trial>/<task>__<id>/steps/<step>/verifier/reward.json` | `reward`, `passRate`, `pass`, `fail`, `total`, `serverUp`, `unitExit`. |
| `jobs/<trial>/<task>__<id>/steps/<step>/verifier/detail.json` | The same plus the names of the failed checks. |
| `proxy.jsonl` | One row per model call, with the trial name. |

## Genara arm: tool surface

The agent reaches Genara only through the shell command `genara`. No harness gets an MCP server, so all three see the
same surface. The how-to is the OSS Agent Skill `skills/genara` of the image: the Genara arm sets `skills_dir` in
`task.toml`, and Harbor copies the skill into the agent's skills. `genara guide` prints the same text. `USE-GENARA.md`
only says to use Genara and that the two are the same (since 2026-12-25; before, it named `genara guide` alone and Opus
read both). Task-specific GENARA.md files are gone since 2026-12-23.
