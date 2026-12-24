# Benchmarks

Coding agents (Pi, Claude Code) build the same small backend with a local model.
One arm builds by hand, the other with Genara.
Every Genara run shows where the CLI or its skill confuses an agent.
Fix that in the CLI or the skill, rebuild the image, run again. Repeat until agents stop stumbling.

| Folder | Content |
| --- | --- |
| [genara-ollama/](genara-ollama/README.md) | Tasks, runner, analysis. Read its README, then [runner/README.md](genara-ollama/runner/README.md). |
| [agent-token-proxy/](agent-token-proxy/README.md) | Counts the tokens of every model call per trial. `bench.py` starts it. |

## Host requirements

- Docker.
- Ollama 0.40.25 on `127.0.0.1:11434`. Pull `qwen3.6:35b-a3b-coding`, then create the alias from `genara-ollama/runner/models/`.
- `bun` on `PATH`. The token proxy runs on it.
- Python 3.12 with `harbor==0.28.0`. Run `bench.py` with this Python.

## First steps for a fresh agent

1. Build the images in order: `images/base`, `images/bench`, `images/genara-cli`. See `runner/README.md`.
2. Pack the CLI from a clean checkout of this repo, best a fresh `git worktree`. A dirty tree marks the image label `-dirty`.
3. Run the oracle for all three tasks: `python bench.py <task> oracle`. Every step must give `reward` 1.
4. Run one short trial: `python bench.py library pi 1 --short --arm genara`. It takes about one hour.
5. Read the result (see below). Start a series only after a clean test trial.

## Reading a trial

All paths below are relative to `genara-ollama/runner/`.

- `jobs/<trial>/meta.json`: image, `genaraCommit`, tokens, `capped`, `error`.
- `jobs/<trial>/<task>__<id>/steps/<step>/verifier/reward.json`: points, `startScript`, `testScript`, `unitExit`.
- `jobs/<trial>/<task>__<id>/steps/<step>/agent/pi.txt`: every event of a Pi step as JSON lines.
- `python digest.py <trial>` in `genara-ollama/runner/` prints the tool calls of each step.
- `genara-ollama/runner/proxy.jsonl` holds every raw model call. Use it when a turn looks cut off.

Prove a cause in the trial before you report it. Example: who wrote `start.sh`, the agent or a plugin? Search `pi.txt`.

## Improving the CLI

1. Read the tool calls of the Genara arm. Look for refusals, misleading hints, detours and steps the agent repeats.
2. Compare with the plain arm of the same task and seed.
3. Fix the CLI (`packages/`, `services/`) or the skill (`skills/genara/SKILL.md`). `genara guide` prints the skill.
4. Build a new image tag. Never rebuild a tag that finished trials used.
5. Point `tasks/*/environment/Dockerfile` and the READMEs at the new tag. Run the oracle again.
6. Run the same trial again. `meta.json` names the OSS commit, so trials stay traceable.

## Traps that cost trials

- **Run one trial at a time.** The model is the bottleneck, and parallel trials distort both token counts.
- **Never change an image, task or script while a trial uses it.** Build a new tag instead.
- **Stop only your own processes.** Never stop Ollama during a trial. The agent in the container may run `pkill`;
  `bench_agents.py` protects Pi against that.
- **macOS has no `timeout`.** A command with it never runs.
- **`npx genara` runs a stranger's program.** The npm name `genara` belongs to another package. The CLI is
  `@genara-io/cli`. The skill warns about this; keep the warning.
- **Skill examples use placeholders, not names.** With `--name app` in the skill, agents named their service `app`.
  They took `services/app/` for the project root and put `start.sh` there. The task wants it in `./`, so the step got 0.
- **`startScript: 0` usually means a wrong place.** Check where the agent wrote `start.sh` before you look further.
- **Ollama 0.40 can end a turn early.** It answers with thinking only, or it reports a broken tool call as an error.
  The Pi extension `runner/images/bench/continue-empty-turn.ts` sends `Continue.` then, at most 3 times per step.
- **A locally packed CLI shows the version of its `package.json`.** npm sets the real version at publish time.
  Compare the code, not the version number.
- **`jobs/`, `trials/` and `*.jsonl` stay out of Git.** They hold full prompts and answers. This repo is public.
- **Short trials (`--short`) count in no result.** They only run `build` and `fix`.
