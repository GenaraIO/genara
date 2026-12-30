"""Read Harbor trial folders (result.json, agent/trajectory.json in ATIF, verifier/) into run rows."""

from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path

import pandas as pd


RESULT_FILES = ("result.json", "results.json")
# Matches the bun test summary lines " 30 pass" and " 2 fail"; rejects "(pass) name" lines, which have no leading count.
TEST_SUMMARY = re.compile(r"^\s*(\d+) (pass|fail)\s*$", re.MULTILINE)
# Ollama alias with baked-in context and temperature, e.g. qwen3-ctx65536-t0.2; the base model name stays.
MODEL_ALIAS = re.compile(r"-ctx\d+-t[\d.]+$")
# Strips one provider prefix such as "local/" (OpenCode); keeps names with two slashes like "hf.co/org/model".
PROVIDER_PREFIX = re.compile(r"^[^/]+/(?=[^/]+$)")
MODEL_PATHS = ("chat/completions", "/responses", "/messages")
# A change request and its fix round: change, change-fix, change-2, change-10-fix.
CHANGE_STEP = re.compile(r"^change(?:-(\d+))?(-fix)?$")
META_KEYS = ("trial", "arm", "seed", "host", "harness", "harnessVersion", "image", "genaraCommit", "cap", "capMode", "capped",
             "short", "freshSession", "numCtx", "ctxPassed", "error", "piMcp", "genaraSurface",
             "tokensPrompt", "tokensCacheRead", "tokensCompletion", "tokensSpent", "tokensProxy", "reasoningTokens")
SAMPLING_KEYS = ("temperature", "presence_penalty", "repeat_penalty", "top_k", "top_p", "min_p")
UNKNOWN = "unbekannt"
STEP_REWARD_KEYS = ("contract", "pass", "fail", "total", "build", "install", "startScript", "testScript", "serverUp", "unitExit", "cut",
                    "newPass", "newTotal", "oldPass", "oldTotal")


def order_step(name: str) -> tuple[int, bool, str]:
    """build and fix first, then the change requests by their number, each before its fix round."""
    change = CHANGE_STEP.match(name)
    if change:
        return int(change[1] or 1), bool(change[2]), name
    return (0, name == "fix", name) if name in ("build", "fix") else (sys.maxsize, False, name)


def read_json(path: Path):
    return json.loads(path.read_text()) if path.is_file() else None


def find_result_file(trial_dir: Path) -> Path | None:
    return next((trial_dir / name for name in RESULT_FILES if (trial_dir / name).is_file()), None)


def is_trial(path: Path) -> bool:
    return path.is_dir() and find_result_file(path) is not None


def parse_test_counts(text: str) -> tuple[int, int]:
    counts = {"pass": 0, "fail": 0}
    for number, kind in TEST_SUMMARY.findall(text):
        counts[kind] = int(number)
    return counts["pass"], counts["fail"]


def pick_reward(rewards: dict | None) -> float:
    """The single reward of reward.txt, or the `reward` key of reward.json; NaN when neither is there."""
    if not rewards:
        return math.nan
    if "reward" in rewards:
        return float(rewards["reward"])
    return float(next(iter(rewards.values()))) if len(rewards) == 1 else math.nan


def compute_seconds(timing: dict | None) -> float:
    if not timing or not timing.get("started_at") or not timing.get("finished_at"):
        return math.nan
    return (pd.Timestamp(timing["finished_at"]) - pd.Timestamp(timing["started_at"])).total_seconds()


def count_genara_calls(call: dict, genara_tools: frozenset[str] = frozenset()) -> int:
    """Attempted Genara MCP calls in one tool call (count_mcp_calls counts those that reached the server): mcp__genara__x or genara_x, Pi's `mcp` tool, Hermes' batched `tool_call`,
    or a bare tool name from `genara_tools` (Codex drops the server name)."""
    name = call.get("function_name") or ""
    arguments = call.get("arguments") if isinstance(call.get("arguments"), dict) else {}
    if name == "tool_call":
        return sum(count_genara_calls({"function_name": c.get("name"), "arguments": c.get("arguments")}, genara_tools)
                   for c in arguments.get("calls") or [] if isinstance(c, dict))
    if name == "mcp":
        tool = arguments.get("tool") or ""
        return int(arguments.get("server") == "genara" or "genara" in tool or tool in genara_tools)
    return int("genara" in name or name in genara_tools)


def read_trajectory_stats(trajectory: dict | None, genara_tools: frozenset[str] = frozenset()) -> dict:
    """Per-step sums of an ATIF trajectory; the final_metrics totals are kept apart to compare both sources."""
    stats = {"atif": None, "agentSteps": 0, "toolCalls": 0, "mcpCalls": 0, "stepPromptTokens": 0,
             "stepCompletionTokens": 0, "stepCachedTokens": 0, "reasoningChars": 0,
             "finalPromptTokens": math.nan, "finalCompletionTokens": math.nan}
    if not trajectory:
        return stats
    stats["atif"] = trajectory.get("schema_version")
    for step in trajectory.get("steps") or []:
        if step.get("source") != "agent":
            continue
        stats["agentSteps"] += 1
        calls = step.get("tool_calls") or []
        stats["toolCalls"] += len(calls)
        stats["mcpCalls"] += sum(count_genara_calls(c, genara_tools) for c in calls)
        metrics = step.get("metrics") or {}
        stats["stepPromptTokens"] += metrics.get("prompt_tokens") or 0
        stats["stepCompletionTokens"] += metrics.get("completion_tokens") or 0
        stats["stepCachedTokens"] += metrics.get("cached_tokens") or 0
        stats["reasoningChars"] += len(step.get("reasoning_content") or "")
    final = trajectory.get("final_metrics") or {}
    if final.get("total_prompt_tokens") is not None:
        stats["finalPromptTokens"] = final["total_prompt_tokens"]
    if final.get("total_completion_tokens") is not None:
        stats["finalCompletionTokens"] = final["total_completion_tokens"]
    return stats


def read_harbor_tokens(context: dict) -> tuple:
    """Prompt, cached and completion tokens; Harbor's 0/0 for an agent it cannot count (Hermes) becomes NaN."""
    prompt, cached, output = (context.get(k) for k in ("n_input_tokens", "n_cache_tokens", "n_output_tokens"))
    if not prompt and not output:
        return math.nan, math.nan, math.nan
    return (prompt if prompt is not None else math.nan, cached if cached is not None else math.nan,
            output if output is not None else math.nan)


def read_meta(trial_dir: Path) -> dict:
    """The runner's meta.json: next to result.json, or one level up beside the job (runner v1)."""
    return read_json(trial_dir / "meta.json") or read_json(trial_dir.parent / "meta.json") or {}


def sum_step_tokens(step_results: list[dict]) -> dict:
    """Harbor's agent_result summed over the steps of a multi-step trial, whose top-level agent_result stays empty."""
    total = {"n_input_tokens": 0, "n_cache_tokens": 0, "n_output_tokens": 0}
    for step in step_results:
        for key in total:
            total[key] += (step.get("agent_result") or {}).get(key) or 0
    return total


def build_step_rows(trial_dir: Path, genara_tools: frozenset[str] = frozenset()) -> list[dict]:
    """One row per step (build, fix, change, change-fix, change-2 …) from steps/<name>/ and result.json's step_results."""
    result = read_json(find_result_file(trial_dir)) or {}
    meta = read_meta(trial_dir)
    harbor_steps = {s.get("step_name"): s for s in result.get("step_results") or []}
    rows, seen = [], set()
    for name in sorted((d.name for d in (trial_dir / "steps").iterdir() if d.is_dir()) if (trial_dir / "steps").is_dir() else [],
                       key=order_step):
        step = harbor_steps.get(name) or {}
        verdict = read_json(trial_dir / "steps" / name / "verifier" / "reward.json")
        prompt, cached, output = read_harbor_tokens(step.get("agent_result") or {})
        row = {"trial": meta.get("trial") or trial_dir.parent.name, "step": name, "ran": verdict is not None,
               "reward": pick_reward(verdict), "passRate": (verdict or {}).get("passRate", math.nan),
               "promptTokens": prompt, "cachedTokens": cached, "completionTokens": output,
               "agentSeconds": compute_seconds(step.get("agent_execution")),
               "exception": (step.get("exception_info") or {}).get("exception_type")}
        row.update({key: (verdict or {}).get(key) for key in STEP_REWARD_KEYS})
        appdir = trial_dir / "steps" / name / "verifier" / "appdir.log"
        row["appDir"] = (appdir.read_text().strip() or "/") if appdir.is_file() else None
        path = trial_dir / "steps" / name / "agent" / "trajectory.json"
        body = path.read_bytes() if path.is_file() else None
        stats = read_trajectory_stats(json.loads(body) if body else None, genara_tools)
        row["trajectoryCopy"] = body is not None and body in seen
        if row["trajectoryCopy"]:
            stats = {key: math.nan if key != "atif" else value for key, value in stats.items()}
        seen.add(body)
        row.update(stats)
        rows.append(row)
    return rows


def summarize_phases(steps: list[dict]) -> dict:
    """Phase 1 = build plus its fix round, phase 2 = change plus its fix round; solved when either step has reward 1."""
    by_name = {s["step"]: s for s in steps}
    solved = {phase: any(by_name.get(n, {}).get("reward") == 1 for n in names)
              for phase, names in (("phase1", ("build", "fix")), ("phase2", ("change", "change-fix")))}
    last = next((by_name[n] for n in sorted(by_name, key=order_step, reverse=True) if by_name[n].get("ran")), {})
    return {"phase1Solved": solved["phase1"], "phase2Solved": solved["phase2"],
            "lastStep": last.get("step"), "lastPass": last.get("pass"), "lastTotal": last.get("total")}


def format_sampling(sampling) -> str:
    """One label for the six sampling values of meta.json, so runs group only with identical sampling; none recorded is unknown."""
    if not isinstance(sampling, dict) or not sampling:
        return UNKNOWN
    return " ".join(f"{key}={sampling[key]:g}" if isinstance(sampling.get(key), (int, float)) else f"{key}=?" for key in SAMPLING_KEYS)


def build_trial_row(trial_dir: Path, genara_tools: frozenset[str] = frozenset()) -> dict:
    """One row per trial; the runner's meta.json adds the pair key, steps/ the phase outcome."""
    result = read_json(find_result_file(trial_dir)) or {}
    agent_info = result.get("agent_info") or {}
    context = result.get("agent_result") or {}
    exception = result.get("exception_info") or {}
    meta = read_meta(trial_dir)
    if result.get("step_results") and not context:
        context = sum_step_tokens(result["step_results"])
    stdout = trial_dir / "verifier" / "test-stdout.txt"
    passed, failed = parse_test_counts(stdout.read_text()) if stdout.is_file() else (0, 0)
    reward = pick_reward((result.get("verifier_result") or {}).get("rewards"))
    prompt, cached, output = read_harbor_tokens(context)
    model = (agent_info.get("model_info") or {}).get("name")
    row = {
        "run": result.get("trial_name") or trial_dir.name,
        "task": result.get("task_name"),
        "agent": agent_info.get("name"),
        "agentVersion": agent_info.get("version"),
        "model": MODEL_ALIAS.sub("", PROVIDER_PREFIX.sub("", model)) if model else None,
        "modelAlias": model,
        "reward": reward,
        "solved": reward == 1,
        "rewardValid": result.get("reward_valid"),
        "pass": passed,
        "total": passed + failed,
        "promptTokens": prompt,
        "cachedTokens": cached,
        "completionTokens": output,
        "tokens": prompt + output,
        "costUsd": context.get("cost_usd") if context.get("cost_usd") is not None else math.nan,
        "agentSeconds": compute_seconds(result.get("agent_execution")),
        "exception": exception.get("exception_type"),
        "steps": len(result.get("step_results") or []),
    }
    row.update(read_trajectory_stats(read_json(trial_dir / "agent" / "trajectory.json"), genara_tools))
    for key in META_KEYS:
        row[key] = meta.get(key)
    row["sampling"] = format_sampling(meta.get("sampling"))
    row["thinking"] = meta.get("thinking") or UNKNOWN
    row["samplingSource"] = meta.get("samplingSource")
    if (trial_dir / "steps").is_dir():
        steps = build_step_rows(trial_dir, genara_tools)
        row.update(summarize_phases(steps))
        row["appDirChecked"] = any(s["appDir"] is not None for s in steps)
        row["contract"] = max((s["contract"] for s in steps if s.get("contract") is not None), default=1)
    return row


def load_trials(job_dir: Path, genara_tools: frozenset[str] = frozenset()) -> pd.DataFrame:
    """Every trial folder below `job_dir`, at any depth; a job holds its trials one level down."""
    trials = sorted({p.parent for name in RESULT_FILES for p in job_dir.rglob(name) if is_trial(p.parent)
                     and ((p.parent / "agent").is_dir() or (p.parent / "steps").is_dir())})
    if not trials:
        raise FileNotFoundError(f"no Harbor trial in {job_dir}")
    return pd.DataFrame([build_trial_row(t, genara_tools) for t in trials])


def parse_events(body) -> list[dict]:
    """The JSON objects of one response body: the `data: {…}` lines of a stream, or the body itself."""
    if isinstance(body, dict):
        return [body]
    if not body or not body.strip():
        return []
    if not body.lstrip().startswith(("data:", "event:")):
        return [json.loads(body)]
    chunks = (line[len("data:"):].strip() for line in body.splitlines() if line.startswith("data:"))
    return [json.loads(c) for c in chunks if c and c != "[DONE]"]


def normalize_usage(event: dict) -> dict | None:
    """Prompt (cache included), cached, completion and reasoning tokens of one final usage block, in any of the
    three APIs: Chat Completions `usage`, Responses `response.completed`, Anthropic Messages `message_delta` or body."""
    if event.get("type") == "response.completed" or (event.get("object") == "response" and event.get("usage")):
        usage = (event.get("response") or event).get("usage") or {}
        return {"prompt": usage.get("input_tokens") or 0, "completion": usage.get("output_tokens") or 0,
                "cached": (usage.get("input_tokens_details") or {}).get("cached_tokens") or 0,
                "reasoning": (usage.get("output_tokens_details") or {}).get("reasoning_tokens") or 0}
    if event.get("type") in ("message_delta", "message") and event.get("usage"):
        usage = event["usage"]
        cached = usage.get("cache_read_input_tokens") or 0
        return {"prompt": (usage.get("input_tokens") or 0) + cached + (usage.get("cache_creation_input_tokens") or 0),
                "completion": usage.get("output_tokens") or 0, "cached": cached, "reasoning": 0}
    usage = event.get("usage")
    if not usage or "prompt_tokens" not in usage:
        return None
    return {"prompt": usage.get("prompt_tokens") or 0, "completion": usage.get("completion_tokens") or 0,
            "cached": (usage.get("prompt_tokens_details") or {}).get("cached_tokens") or 0,
            "reasoning": (usage.get("completion_tokens_details") or {}).get("reasoning_tokens") or 0}


def read_log_rows(log: Path, start: int = 0, end: int | None = None) -> list[dict]:
    """Rows `start` to `end` (0-based, end exclusive) of a JSONL proxy log, the slice of one trial."""
    return [json.loads(line) for line in log.read_text().splitlines()[start:end] if line.strip()]


def sum_proxy_tokens(rows: list[dict]) -> dict:
    """Token sums of the model requests in front of Ollama, the second source next to the harness; refused requests
    (Codex' 405s) count apart."""
    sums = {"proxyRequests": 0, "proxyRefused": 0, "proxyPromptTokens": 0, "proxyCompletionTokens": 0,
            "proxyCachedTokens": 0, "proxyReasoningTokens": 0}
    for row in rows:
        if not any(p in (row.get("path") or "") for p in MODEL_PATHS):
            continue
        if str(row.get("status") or "200")[0] != "2":
            sums["proxyRefused"] += 1
            continue
        for usage in filter(None, map(normalize_usage, parse_events(row.get("response")))):
            sums["proxyRequests"] += 1
            for key in ("prompt", "completion", "cached", "reasoning"):
                sums[f"proxy{key.capitalize()}Tokens"] += usage[key]
    return sums


def read_proxy_tokens(proxy_log: Path, start: int = 0, end: int | None = None) -> dict:
    return sum_proxy_tokens(read_log_rows(proxy_log, start, end))


def sum_tokens_by_trial(rows: list[dict]) -> pd.DataFrame:
    """Proxy rows carry `trial` and a parsed `usage` {prompt, completion, cacheRead}; capped and refused calls count apart."""
    sums: dict[str, dict] = {}
    for row in rows:
        usage = row.get("usage") if isinstance(row.get("usage"), dict) else {}
        entry = sums.setdefault(row.get("trial") or "", {"requests": 0, "capped": 0, "refused": 0, "prompt": 0, "completion": 0, "cacheRead": 0})
        if row.get("capped") or row.get("refused"):
            entry["capped" if row.get("capped") else "refused"] += 1
            continue
        if usage.get("prompt") or usage.get("completion"):
            entry["requests"] += 1
        for key in ("prompt", "completion", "cacheRead"):
            entry[key] += usage.get(key) or 0
    table = pd.DataFrame.from_dict(sums, orient="index").rename_axis("trial").reset_index()
    table["total"] = table["prompt"] + table["completion"]
    table["uncached"] = table["total"] - table["cacheRead"]
    return table


def count_mcp_calls(rows: list[dict]) -> dict:
    """`tools/call` requests in the MCP proxy log: the count that holds whatever name the agent gives the tool."""
    calls = []
    for row in rows:
        request = row.get("request")
        body = json.loads(request) if isinstance(request, str) and request.strip() else request or {}
        if body.get("method") == "tools/call":
            calls.append((body.get("params") or {}).get("name"))
    return {"mcpProxyCalls": len(calls), "mcpProxyTools": ",".join(sorted(set(filter(None, calls))))}
