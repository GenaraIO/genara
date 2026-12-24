import json
import math
import sys
from pathlib import Path

import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import export  # noqa: E402


def build_harbor_frame(rows):
    keys = ("harness", "arm", "seed", "proxyTotal", "proxyUncached", "phase1Solved", "phase2Solved", "capped")
    return pd.DataFrame([dict(zip(keys, r)) for r in rows])


def test_paired_ratio_is_the_geometric_mean_and_needs_three_pairs_for_an_interval():
    pairs = pd.DataFrame({"harness": ["pi", "pi", "cc"], "seed": [1, 2, 1], "plain": [100, 100, 100], "genara": [50, 200, 100]})
    point, lo, hi = export.compute_paired_ratio(pairs)
    assert math.isclose(point, 1.0) and lo <= point <= hi
    point, lo, hi = export.compute_paired_ratio(pairs.iloc[:2])
    assert math.isclose(point, 1.0) and math.isnan(lo) and math.isnan(hi)
    assert all(math.isnan(v) for v in export.compute_paired_ratio(pairs.iloc[0:0]))


def test_pair_arms_drops_unpaired_seeds_and_refuses_duplicates():
    runs = build_harbor_frame([("pi", "plain", 1, 10, 1, True, False, False), ("pi", "genara", 1, 5, 1, True, True, False),
                               ("pi", "plain", 2, 10, 1, False, False, False)])
    assert export.pair_arms(runs, "proxyTotal")[["seed", "plain", "genara"]].values.tolist() == [[1, 10, 5]]
    assert list(export.pair_arms(runs[runs["arm"] == "plain"], "proxyTotal").columns) == ["harness", "short", "sampling", "thinking", "image", "seed", "plain", "genara"]
    alone = export.build_harness_comparison(runs[runs["arm"] == "genara"]).iloc[0]
    assert alone["proxyTotalPairs"] == 0 and math.isnan(alone["proxyTotalRatio"])
    with pytest.raises(ValueError):
        export.pair_arms(pd.concat([runs, runs.iloc[[0]]]), "proxyTotal")


def test_harness_comparison_counts_phases_and_capped_runs_per_arm_and_pooled():
    runs = build_harbor_frame([(h, arm, s, t, u, p1, p2, cap) for h in ("pi", "cc") for s in (1, 2, 3)
                               for arm, t, u, p1, p2, cap in (("plain", 100, 10, True, False, False),
                                                              ("genara", 50, 5, True, s == 1, s == 3))])
    table = export.build_harness_comparison(runs).set_index("harness")
    assert table.loc["pi", ["plainRuns", "plainPhase1", "genaraPhase2", "genaraCapped"]].tolist() == [3, 3, 1, 1]
    assert table.loc["all", ["genaraRuns", "proxyTotalPairs"]].tolist() == [6, 6]
    assert math.isclose(table.loc["all", "proxyTotalRatio"], 0.5) and math.isclose(table.loc["cc", "proxyUncachedHi"], 0.5)


def test_load_harbor_runs_joins_proxy_sums_by_trial(tmp_path):
    job = tmp_path / "library-pi-s1"
    trial = job / "library-pi__x"
    (trial / "agent").mkdir(parents=True)
    (job / "meta.json").write_text(json.dumps({"trial": "library-pi-s1", "harness": "pi", "arm": "plain", "seed": 1}))
    (trial / "result.json").write_text(json.dumps({"trial_name": "library-pi__x", "agent_info": {"name": "pi"},
                                                    "agent_result": {"n_input_tokens": 100, "n_output_tokens": 10}}))
    log = tmp_path / "proxy.jsonl"
    log.write_text(json.dumps({"trial": "library-pi-s1", "usage": {"prompt": 100, "completion": 10, "cacheRead": 60}}) + "\n")
    row = export.load_harbor_runs(tmp_path, ["library-pi-s1"], log).iloc[0]
    assert (row["trial"], row["proxyTotal"], row["proxyUncached"], row["cappedRequests"]) == ("library-pi-s1", 110, 50, 0)
    assert "proxyTotal" not in export.load_harbor_runs(tmp_path, ["library-pi-s1"])
    assert not row["layoutConfounded"]
    meta = json.loads((job / "meta.json").read_text())
    (job / "meta.json").write_text(json.dumps({**meta, "arm": "genara"}))
    (trial / "steps" / "build" / "verifier").mkdir(parents=True)
    assert export.load_harbor_runs(tmp_path, ["library-pi-s1"]).iloc[0]["layoutConfounded"]
    (trial / "steps" / "build" / "verifier" / "appdir.log").write_text("\n")
    assert not export.load_harbor_runs(tmp_path, ["library-pi-s1"]).iloc[0]["layoutConfounded"]
    (trial / "steps" / "build" / "verifier" / "appdir.log").unlink()
    (trial / "steps" / "build" / "verifier" / "reward.json").write_text(json.dumps({"contract": 2, "reward": 1, "startScript": 1}))
    row = export.load_harbor_runs(tmp_path, ["library-pi-s1"]).iloc[0]
    assert row["contract"] == 2 and not row["layoutConfounded"]


def test_comparison_flags_the_genara_phase1_as_layout_confounded():
    runs = build_harbor_frame([("pi", "genara", 1, 5, 1, False, False, False)]).assign(layoutConfounded=True)
    assert export.build_harness_comparison(runs).iloc[0]["genaraPhase1LayoutConfounded"]
    assert not export.build_harness_comparison(runs.drop(columns="layoutConfounded")).iloc[0]["genaraPhase1LayoutConfounded"]


def test_short_runs_are_paired_and_pooled_apart_from_full_runs():
    rows = [(h, arm, 1, t, t, True, False, False) for h in ("pi", "cc") for arm, t in (("plain", 100), ("genara", 50))]
    runs = build_harbor_frame(rows).assign(short=False)
    runs = pd.concat([runs, build_harbor_frame(rows).assign(short=True, proxyTotal=lambda r: r["proxyTotal"] * (r["arm"] == "genara") + 100)])
    table = export.build_harness_comparison(runs).set_index(["short", "harness"])
    assert math.isclose(table.loc[(False, "all"), "proxyTotalRatio"], 0.5) and math.isclose(table.loc[(True, "all"), "proxyTotalRatio"], 1.5)
    assert table.loc[(True, "pi"), "plainRuns"] == 1 and len(table) == 6


def test_runs_with_different_sampling_or_thinking_never_pair_or_pool():
    rows = [("pi", "plain", 1, 100, 100, True, False, False), ("pi", "genara", 1, 50, 50, True, False, False)]
    cold = build_harbor_frame(rows).assign(sampling="temperature=0.2", thinking="on")
    hot = build_harbor_frame(rows).assign(sampling="temperature=1", thinking="on", proxyTotal=[100, 200])
    off = build_harbor_frame(rows).assign(sampling="temperature=0.2", thinking="off", proxyTotal=[100, 400])
    table = export.build_harness_comparison(pd.concat([cold, hot, off])).set_index(["sampling", "thinking", "harness"])
    assert len(table) == 6 and (table["proxyTotalPairs"] == 1).all()
    assert table.loc[("temperature=0.2", "on", "all"), "proxyTotalRatio"] == pytest.approx(0.5)
    assert table.loc[("temperature=1", "on", "all"), "proxyTotalRatio"] == pytest.approx(2)
    assert table.loc[("temperature=0.2", "off", "all"), "proxyTotalRatio"] == pytest.approx(4)
    mixed = pd.concat([cold.iloc[[0]], hot.iloc[[1]]])
    assert export.pair_arms(mixed, "proxyTotal").empty
    unknown = export.build_harness_comparison(build_harbor_frame(rows)).iloc[0]
    assert unknown["sampling"] == "unbekannt" and unknown["thinking"] == "unbekannt"


def test_cli_image_never_pairs_with_the_mcp_image():
    rows = [("pi", "plain", 1, 100, 100, True, False, False), ("pi", "genara", 1, 50, 50, True, False, False)]
    mixed = pd.concat([build_harbor_frame(rows[:1]).assign(image="genara-bench:5"), build_harbor_frame(rows[1:]).assign(image="genara-bench:6")])
    assert export.pair_arms(mixed, "proxyTotal").empty
    same = build_harbor_frame(rows).assign(image="genara-bench:6")
    assert export.pair_arms(same, "proxyTotal")[["plain", "genara"]].values.tolist() == [[100, 50]]


def test_refused_calls_count_apart_from_tokens():
    import harbor
    rows = [{"trial": "a", "usage": {"prompt": 10, "completion": 1}}, {"trial": "a", "status": 403, "refused": "closed"}]
    assert harbor.sum_tokens_by_trial(rows).iloc[0][["requests", "refused", "total"]].tolist() == [1, 1, 11]

