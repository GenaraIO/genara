"""Compare the Genara and plain arms of Harbor trials per harness."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

import harbor

OUT_DIR = Path(__file__).resolve().parent / "out"
# image: genara-bench:6 carries the Genara CLI, older images ran the MCP server; the two never pair (2026-12-21).
CONDITION = ("short", "sampling", "thinking", "image")


def read_condition(runs: pd.DataFrame) -> pd.DataFrame:
    """Short mode, sampling, thinking and image per run; tables and means never mix two conditions, a missing value stays unknown."""
    short = runs.get("short", pd.Series(False, index=runs.index)).fillna(False).astype(bool)
    known = {key: runs.get(key, pd.Series(harbor.UNKNOWN, index=runs.index)).fillna(harbor.UNKNOWN).astype(str) for key in CONDITION[1:]}
    return pd.DataFrame({"short": short, **known}, index=runs.index)


def load_harbor_runs(jobs_dir: Path, trials: list[str], proxy_log: Path | None = None) -> pd.DataFrame:
    """Rows of the listed job folders; the proxy log adds total and uncached tokens per trial."""
    runs = pd.concat([harbor.load_trials(jobs_dir / name) for name in trials], ignore_index=True)
    # contract 1 built only the root before appdir.log existed, while genara render writes services/app/; contract 2 runs the agent's start.sh
    checked = runs.get("appDirChecked", pd.Series(False, index=runs.index)).fillna(False).astype(bool)
    v2 = runs.get("contract", pd.Series(1, index=runs.index)).fillna(1) >= 2
    runs["layoutConfounded"] = (runs["arm"] == "genara") & ~checked & ~v2
    if proxy_log is None:
        return runs
    proxy = harbor.sum_tokens_by_trial(harbor.read_log_rows(proxy_log))
    proxy = proxy[["trial", "total", "uncached", "capped", "refused"]].rename(columns={
        "capped": "cappedRequests", "refused": "refusedRequests", "total": "proxyTotal", "uncached": "proxyUncached"})
    return runs.merge(proxy, on="trial", how="left")


def pair_arms(runs: pd.DataFrame, metric: str) -> pd.DataFrame:
    """One row per harness, condition and seed with the plain and the genara value; a seed missing either arm is left out."""
    cell = runs[runs["arm"].isin(["plain", "genara"])]
    cell = cell.reset_index(drop=True)
    cell = cell.drop(columns=[c for c in CONDITION if c in cell]).join(read_condition(cell))
    key = ["harness", *CONDITION, "seed"]
    if cell.duplicated([*key, "arm"]).any():
        raise ValueError("more than one trial per harness, condition, arm and seed: pass only the valid trials")
    wide = cell.pivot(index=key, columns="arm", values=metric).reset_index()
    wide = wide.reindex(columns=[*key, "plain", "genara"])
    return wide.dropna(subset=["plain", "genara"])


def compute_paired_ratio(pairs: pd.DataFrame, n: int = 4000, seed: int = 0) -> tuple[float, float, float]:
    """Geometric mean of genara/plain over the pairs, interval from resampling harnesses and then seeds within each."""
    pairs = pairs[(pairs["plain"] > 0) & (pairs["genara"] > 0)]
    if pairs.empty:
        return (np.nan, np.nan, np.nan)
    logs = [np.log(g["genara"].to_numpy(float) / g["plain"].to_numpy(float)) for _, g in pairs.groupby("harness")]
    point = float(np.exp(np.mean(np.concatenate(logs))))
    if len(pairs) < 3:
        return (point, np.nan, np.nan)
    rng = np.random.default_rng(seed)
    means = np.empty(n)
    for i in range(n):
        picked = [logs[j] for j in rng.integers(0, len(logs), len(logs))]
        means[i] = np.mean(np.concatenate([rng.choice(x, len(x)) for x in picked]))
    return (point, float(np.exp(np.quantile(means, 0.025))), float(np.exp(np.quantile(means, 0.975))))


def build_harness_comparison(runs: pd.DataFrame, metrics: tuple[str, ...] = ("proxyTotal", "proxyUncached")) -> pd.DataFrame:
    """Per condition, per harness and pooled: solved phases per arm, capped runs, and the paired genara/plain ratio of each metric."""
    rows = []
    condition = read_condition(runs)
    groups = [(values, harness, g) for values, mode in runs.groupby([condition[c] for c in CONDITION])
              for harness, g in [*mode.groupby("harness"), ("all", mode)]]
    for values, harness, g in groups:
        row = {**dict(zip(CONDITION, values)), "harness": harness,
               "genaraPhase1LayoutConfounded": bool(g.get("layoutConfounded", pd.Series(dtype=bool)).any())}
        for arm in ("plain", "genara"):
            a = g[g["arm"] == arm]
            row.update({f"{arm}Runs": len(a), f"{arm}Phase1": int(a["phase1Solved"].fillna(False).sum()),
                        f"{arm}Phase2": int(a["phase2Solved"].fillna(False).sum()), f"{arm}Capped": int(a["capped"].fillna(False).sum())})
        for metric in metrics:
            pairs = pair_arms(g, metric)
            row[f"{metric}Pairs"] = len(pairs)
            row[f"{metric}Ratio"], row[f"{metric}Lo"], row[f"{metric}Hi"] = compute_paired_ratio(pairs)
        rows.append(row)
    return pd.DataFrame(rows)


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("jobs", type=Path, help="folder holding one job folder per trial")
    parser.add_argument("trials", type=Path, help="text file, one valid job folder name per line")
    parser.add_argument("--proxy", type=Path, help="proxy.jsonl with a trial field per row")
    args = parser.parse_args()
    names = [line.strip() for line in args.trials.read_text().splitlines() if line.strip()]
    runs = load_harbor_runs(args.jobs, names, args.proxy)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    runs.to_csv(OUT_DIR / "harbor-runs.csv", index=False)
    build_harness_comparison(runs).to_csv(OUT_DIR / "harness-compare.csv", index=False)
    print("harbor-runs.csv\nharness-compare.csv")
