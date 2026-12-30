import json
import math
from pathlib import Path

import pytest

import harbor


def write_trial(root: Path, name: str, result_file: str = "result.json", rewards=None, trajectory=None,
                stdout: str | None = None, meta: dict | None = None) -> Path:
    trial = root / name
    (trial / "agent").mkdir(parents=True)
    (trial / "verifier").mkdir()
    result = {
        "trial_name": name, "task_name": "library",
        "agent_info": {"name": "opencode", "version": "1.2.0", "model_info": {"name": "qwen3.6:35b-a3b-coding", "provider": "ollama"}},
        "agent_result": {"n_input_tokens": 1000, "n_cache_tokens": 400, "n_output_tokens": 50, "cost_usd": None},
        "verifier_result": {"rewards": rewards if rewards is not None else {"reward": 1}},
        "agent_execution": {"started_at": "2026-12-10T10:00:00Z", "finished_at": "2026-12-10T10:02:30Z"},
        "exception_info": None,
    }
    (trial / result_file).write_text(json.dumps(result))
    if trajectory is not None:
        (trial / "agent" / "trajectory.json").write_text(json.dumps(trajectory))
    if stdout is not None:
        (trial / "verifier" / "test-stdout.txt").write_text(stdout)
    if meta is not None:
        (trial / "meta.json").write_text(json.dumps(meta))
    return trial


TRAJECTORY = {
    "schema_version": "ATIF-v1.7",
    "steps": [
        {"step_id": 1, "source": "user", "message": "task"},
        {"step_id": 2, "source": "agent", "reasoning_content": "think", "metrics": {"prompt_tokens": 600, "completion_tokens": 20, "cached_tokens": 100},
         "tool_calls": [{"tool_call_id": "a", "function_name": "bash", "arguments": {}},
                        {"tool_call_id": "b", "function_name": "mcp__genara__create_table", "arguments": {}}]},
        {"step_id": 3, "source": "agent", "metrics": {"prompt_tokens": 400, "completion_tokens": 30}},
    ],
    "final_metrics": {"total_prompt_tokens": 1000, "total_completion_tokens": 50},
}


def test_trial_row_reads_result_trajectory_verifier_and_meta(tmp_path):
    trial = write_trial(tmp_path, "t1", trajectory=TRAJECTORY, stdout="(pass) a\n 29 pass\n 1 fail\n",
                        meta={"arm": "genara", "seed": 2, "host": "mac", "tokensProxy": 1100})
    row = harbor.build_trial_row(trial)
    assert row["run"] == "t1" and row["agent"] == "opencode" and row["model"] == "qwen3.6:35b-a3b-coding"
    assert row["solved"] and row["reward"] == 1.0
    assert (row["pass"], row["total"]) == (29, 30)
    assert (row["promptTokens"], row["cachedTokens"], row["completionTokens"], row["tokens"]) == (1000, 400, 50, 1050)
    assert math.isnan(row["costUsd"]) and row["agentSeconds"] == 150.0
    assert (row["atif"], row["agentSteps"], row["toolCalls"], row["mcpCalls"]) == ("ATIF-v1.7", 2, 2, 1)
    assert (row["stepPromptTokens"], row["stepCompletionTokens"], row["stepCachedTokens"]) == (1000, 50, 100)
    assert (row["finalPromptTokens"], row["finalCompletionTokens"], row["reasoningChars"]) == (1000, 50, 5)
    assert (row["arm"], row["seed"], row["host"], row["tokensProxy"], row["reasoningTokens"]) == ("genara", 2, "mac", 1100, None)
    assert (row["sampling"], row["thinking"]) == ("unbekannt", "unbekannt")


def test_trial_without_trajectory_tokens_or_tests(tmp_path):
    trial = write_trial(tmp_path, "t2", result_file="results.json", rewards={"reward": 0})
    result = json.loads((trial / "results.json").read_text())
    result["agent_result"] = {}
    result["agent_execution"] = None
    (trial / "results.json").write_text(json.dumps(result))
    row = harbor.build_trial_row(trial)
    assert not row["solved"] and (row["pass"], row["total"]) == (0, 0)
    assert math.isnan(row["tokens"]) and math.isnan(row["promptTokens"]) and math.isnan(row["agentSeconds"])
    assert row["atif"] is None and row["agentSteps"] == 0 and math.isnan(row["finalPromptTokens"])


@pytest.mark.parametrize("rewards, expected", [({"reward": 0.5}, 0.5), ({"score": 1}, 1.0), ({"a": 1, "b": 0}, math.nan), ({}, math.nan), (None, math.nan)])
def test_pick_reward(rewards, expected):
    value = harbor.pick_reward(rewards)
    assert (math.isnan(value) and math.isnan(expected)) or value == expected


def test_parse_test_counts_ignores_named_lines():
    assert harbor.parse_test_counts("(pass) books > 1 pass\n 30 pass\n 0 fail\n") == (30, 0)


def test_load_trials_skips_job_result_and_needs_a_trial(tmp_path):
    job = tmp_path / "job"
    job.mkdir()
    (job / "result.json").write_text(json.dumps({"n_total_trials": 2}))
    write_trial(job, "a", trajectory=TRAJECTORY)
    write_trial(job, "b")
    assert list(harbor.load_trials(job)["run"]) == ["a", "b"]
    with pytest.raises(FileNotFoundError):
        harbor.load_trials(tmp_path / "job" / "a" / "verifier")


def test_pi_generic_mcp_tool_alias_and_reward_valid(tmp_path):
    trajectory = {"schema_version": "ATIF-v1.7", "steps": [
        {"step_id": 1, "source": "agent", "tool_calls": [
            {"tool_call_id": "a", "function_name": "mcp", "arguments": {"server": "genara", "tool": "list_projects"}},
            {"tool_call_id": "b", "function_name": "mcp", "arguments": {"server": "other"}},
            {"tool_call_id": "c", "function_name": "write", "arguments": "raw"}]}]}
    trial = write_trial(tmp_path, "pi", trajectory=trajectory)
    result = json.loads((trial / "result.json").read_text())
    result["agent_info"]["model_info"]["name"] = "qwen3.6:35b-a3b-coding-ctx65536-t0.2"
    result["reward_valid"] = True
    result["verifier_result"]["rewards"] = {"reward": 1, "hello": 1, "mcp": 1}
    (trial / "result.json").write_text(json.dumps(result))
    row = harbor.build_trial_row(trial)
    assert (row["model"], row["modelAlias"]) == ("qwen3.6:35b-a3b-coding", "qwen3.6:35b-a3b-coding-ctx65536-t0.2")
    assert row["rewardValid"] is True and row["reward"] == 1.0
    assert (row["toolCalls"], row["mcpCalls"]) == (3, 1)


def sse(*usages) -> str:
    chunks = [{"choices": [{"delta": {"content": "x"}}]}] + [{"choices": [], "usage": u} for u in usages]
    return "\n\n".join(f"data: {json.dumps(c)}" for c in chunks) + "\n\ndata: [DONE]\n"


def test_read_proxy_tokens_sums_streamed_and_plain_chat_completions(tmp_path):
    log = tmp_path / "proxy.jsonl"
    rows = [
        {"path": "/api/version", "response": '{"version":"0.40.0"}'},
        {"path": "/v1/chat/completions", "response": sse({"prompt_tokens": 2684, "prompt_tokens_details": {"cached_tokens": 0}, "completion_tokens": 147})},
        {"path": "/v1/chat/completions", "response": json.dumps({"usage": {"prompt_tokens": 100, "completion_tokens": 5, "prompt_tokens_details": {"cached_tokens": 90}}})},
        {"path": "/v1/chat/completions", "response": {"usage": {"prompt_tokens": 10, "completion_tokens": 1}}},
        {"path": "/v1/chat/completions", "response": ""},
        {"path": "/v1/chat/completions", "response": sse()},
    ]
    log.write_text("\n".join(json.dumps(r) for r in rows) + "\n")
    assert harbor.read_proxy_tokens(log) == {"proxyRequests": 3, "proxyRefused": 0, "proxyPromptTokens": 2794,
                                             "proxyCompletionTokens": 153, "proxyCachedTokens": 90, "proxyReasoningTokens": 0}
    assert harbor.read_proxy_tokens(log, 2, 3)["proxyPromptTokens"] == 100


def stream(*events) -> str:
    return "".join(f"event: {e.get('type', 'x')}\ndata: {json.dumps(e)}\n\n" for e in events)


def test_proxy_tokens_of_responses_and_messages_apis_and_refused_calls():
    rows = [
        {"path": "/v1/responses", "status": "405", "response": "Method Not Allowed"},
        {"path": "/v1/responses", "status": "200", "response": stream(
            {"type": "response.created", "response": {"usage": None}},
            {"type": "response.completed", "response": {"usage": {"input_tokens": 23262, "input_tokens_details": {"cached_tokens": 22976},
                                                                  "output_tokens": 67, "output_tokens_details": {"reasoning_tokens": 4}}}})},
        {"path": "/v1/messages", "status": "200", "response": stream(
            {"type": "message_start", "message": {"usage": {"input_tokens": 13044, "output_tokens": 0}}},
            {"type": "message_delta", "usage": {"input_tokens": 41, "cache_read_input_tokens": 15150, "output_tokens": 73}})},
        {"path": "/v1/messages", "status": "200", "response": {"type": "message", "usage": {"input_tokens": 10, "cache_creation_input_tokens": 5, "output_tokens": 2}}},
        {"path": "/api/show", "status": "200", "response": "{}"},
    ]
    assert harbor.sum_proxy_tokens(rows) == {"proxyRequests": 3, "proxyRefused": 1, "proxyPromptTokens": 23262 + 15191 + 15,
                                             "proxyCompletionTokens": 142, "proxyCachedTokens": 22976 + 15150, "proxyReasoningTokens": 4}


def test_count_mcp_calls_reads_tools_call_requests():
    rows = [{"request": json.dumps({"method": "tools/list"})}, {"status": "405"},
            {"request": json.dumps({"method": "tools/call", "params": {"name": "list_projects"}})},
            {"request": {"method": "tools/call", "params": {"name": "create_table"}}}]
    assert harbor.count_mcp_calls(rows) == {"mcpProxyCalls": 2, "mcpProxyTools": "create_table,list_projects"}


def test_hermes_zero_tokens_codex_bare_names_and_opencode_prefix(tmp_path):
    trajectory = {"steps": [{"source": "agent", "tool_calls": [
        {"function_name": "tool_call", "arguments": {"calls": [{"name": "mcp__genara__list_projects"}, {"name": "list_projects"}, "x"]}},
        {"function_name": "tool_search", "arguments": {"queries": ["genara list_projects"]}},
        {"function_name": "list_projects", "arguments": {}},
        {"function_name": "mcp", "arguments": {"tool": "list_projects"}},
        {"function_name": "genara_list_projects", "arguments": {}}]}]}
    trial = write_trial(tmp_path, "h", trajectory=trajectory)
    result = json.loads((trial / "result.json").read_text())
    result["agent_result"] = {"n_input_tokens": 0, "n_cache_tokens": None, "n_output_tokens": 0}
    result["agent_info"]["model_info"]["name"] = "local/qwen3.6:35b-a3b-coding-ctx65536-t0.2"
    (trial / "result.json").write_text(json.dumps(result))
    row = harbor.build_trial_row(trial, frozenset({"list_projects"}))
    assert math.isnan(row["promptTokens"]) and math.isnan(row["tokens"]) and math.isnan(row["cachedTokens"])
    assert row["model"] == "qwen3.6:35b-a3b-coding" and row["mcpCalls"] == 5
    assert harbor.build_trial_row(trial)["mcpCalls"] == 2
    assert harbor.PROVIDER_PREFIX.sub("", "hf.co/org/model") == "hf.co/org/model"


def write_step(trial: Path, name: str, verdict: dict | None, tokens: tuple = (100, 80, 10), steps: int = 1) -> dict:
    (trial / "steps" / name / "agent").mkdir(parents=True)
    if verdict is not None:
        (trial / "steps" / name / "verifier").mkdir()
        (trial / "steps" / name / "verifier" / "reward.json").write_text(json.dumps(verdict))
    (trial / "steps" / name / "agent" / "trajectory.json").write_text(json.dumps({"steps": [{"source": "agent"}] * steps}))
    return {"step_name": name, "agent_result": dict(zip(("n_input_tokens", "n_cache_tokens", "n_output_tokens"), tokens)),
            "agent_execution": {"started_at": "2026-12-11T10:00:00Z", "finished_at": "2026-12-11T10:01:00Z"},
            "exception_info": {"exception_type": "AgentTimeoutError"} if name == "change-fix" else None}


def test_multi_step_trial_reads_steps_phases_and_job_level_meta(tmp_path):
    job = tmp_path / "library-cc-s1"
    job.mkdir()
    (job / "result.json").write_text(json.dumps({"n_total_trials": 1}))
    (job / "meta.json").write_text(json.dumps({"trial": "library-cc-s1", "harness": "claude-code", "arm": "plain", "seed": 1,
                                               "tokensPrompt": 400, "tokensCacheRead": 320, "tokensCompletion": 40, "tokensSpent": 120, "capped": False}))
    trial = job / "library-cc__x"
    trial.mkdir()
    green = {"reward": 1, "passRate": 1.0, "pass": 30, "fail": 0, "total": 30, "build": 0, "serverUp": 1, "unitExit": 0}
    red = {"reward": 0, "passRate": 0.9552, "pass": 64, "fail": 3, "total": 67, "build": 0, "serverUp": 1, "unitExit": 0}
    steps = [write_step(trial, "build", {**green, "reward": 0, "pass": 29, "fail": 1}), write_step(trial, "fix", green),
             write_step(trial, "change", red, steps=3), write_step(trial, "change-fix", red, tokens=(0, 0, 0))]
    (trial / "result.json").write_text(json.dumps({"trial_name": "library-cc__x", "agent_info": {"name": "claude-code"},
                                                    "agent_result": None, "verifier_result": {"rewards": red}, "step_results": steps}))
    rows = harbor.build_step_rows(trial)
    assert [r["step"] for r in rows] == ["build", "fix", "change", "change-fix"]
    assert rows[0]["trial"] == "library-cc-s1" and (rows[0]["pass"], rows[0]["total"], rows[0]["reward"]) == (29, 30, 0.0)
    assert rows[2]["agentSteps"] == 3 and rows[2]["agentSeconds"] == 60.0
    assert math.isnan(rows[3]["promptTokens"]) and rows[3]["exception"] == "AgentTimeoutError"
    row = harbor.load_trials(job).iloc[0]
    assert (row["phase1Solved"], row["phase2Solved"], row["lastStep"], row["lastPass"], row["lastTotal"]) == (True, False, "change-fix", 64, 67)
    assert (row["promptTokens"], row["cachedTokens"], row["completionTokens"]) == (300, 240, 30)
    assert (row["harness"], row["tokensSpent"], row["capped"]) == ("claude-code", 120, False)


def test_chain_of_changes_is_read_in_its_own_order(tmp_path):
    trial = tmp_path / "t"
    trial.mkdir()
    verdict = {"reward": 0, "pass": 85, "total": 89, "newPass": 7, "newTotal": 7, "oldPass": 78, "oldTotal": 82}
    names = ["build", "fix", "change-1", "change-2", "change-2-fix", "change-9", "change-10"]
    for name in sorted(names):
        write_step(trial, name, verdict)
    (trial / "result.json").write_text(json.dumps({"step_results": []}))
    rows = harbor.build_step_rows(trial)
    assert [r["step"] for r in rows] == names and harbor.summarize_phases(rows)["lastStep"] == "change-10"
    assert (rows[-1]["newPass"], rows[-1]["oldPass"], rows[-1]["oldTotal"]) == (7, 78, 82)


def test_step_without_verdict_counts_as_not_run(tmp_path):
    trial = tmp_path / "t"
    trial.mkdir()
    write_step(trial, "build", {"reward": 0, "pass": 0, "total": 30})
    write_step(trial, "fix", None)
    (trial / "result.json").write_text(json.dumps({"step_results": []}))
    (trial / "steps" / "build" / "verifier" / "appdir.log").write_text("/services/app\n")
    rows = harbor.build_step_rows(trial)
    assert [r["ran"] for r in rows] == [True, False] and math.isnan(rows[1]["reward"])
    assert [r["appDir"] for r in rows] == ["/services/app", None]
    assert harbor.summarize_phases(rows)["lastStep"] == "build"


def test_step_whose_trajectory_copies_an_earlier_one_has_no_trajectory_stats(tmp_path):
    trial = tmp_path / "t"
    trial.mkdir()
    write_step(trial, "build", {"reward": 0, "pass": 0, "total": 30}, steps=4)
    write_step(trial, "fix", {"reward": 0, "pass": 0, "total": 30}, steps=4)
    write_step(trial, "change", {"reward": 0, "pass": 0, "total": 30}, steps=2)
    (trial / "result.json").write_text(json.dumps({"step_results": []}))
    rows = harbor.build_step_rows(trial)
    assert [r["trajectoryCopy"] for r in rows] == [False, True, False]
    assert rows[0]["agentSteps"] == 4 and math.isnan(rows[1]["agentSteps"]) and rows[2]["agentSteps"] == 2


def test_sum_tokens_by_trial_counts_capped_refusals_apart():
    rows = [{"trial": "a", "usage": {"prompt": 100, "completion": 10, "cacheRead": 90}},
            {"trial": "a", "usage": {"prompt": 0, "completion": 0, "cacheRead": 0}, "path": "/api/version"},
            {"trial": "a", "capped": True, "status": 400},
            {"trial": "b", "usage": {"prompt": 5, "completion": 1}}]
    table = harbor.sum_tokens_by_trial(rows).set_index("trial")
    assert table.loc["a", ["requests", "capped", "total", "uncached"]].tolist() == [1, 1, 110, 20]
    assert table.loc["b", "cacheRead"] == 0


def test_sampling_label_keeps_all_six_values_and_marks_missing_ones():
    values = {"temperature": 0.2, "presence_penalty": 0.0, "repeat_penalty": 1.0, "top_k": 20.0, "top_p": 0.95, "min_p": 0.0}
    assert harbor.format_sampling(values) == "temperature=0.2 presence_penalty=0 repeat_penalty=1 top_k=20 top_p=0.95 min_p=0"
    assert "presence_penalty=?" in harbor.format_sampling({"temperature": 1.0})
    assert harbor.format_sampling(None) == harbor.format_sampling({}) == "unbekannt"
