"""Heavy retrospective validation (phase 1, pre-registered 2026-11-11 in the diário).

Expanding-window walk-forward over the scored history: the first half only trains, the second
half is cut into consecutive blocks and each block is forecast by models that saw only earlier
rows (minus a 24 h label embargo before the block). Inside each training window the procedure is
the production one: hyperparameters chosen on an inner chronological split, out-of-fold
calibrator fitted on the training window only, final model on the whole window.

Read once, reported only: it never registers a version, never promotes, never feeds a pick.
Runs on the owner's self-hosted runner (hours of CPU are fine there)."""
from __future__ import annotations

import os
import time
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from .features import EMBARGO
from .models import PIPELINE_REV, make, metrics, paired_bootstrap
from .pipeline import FAMILIES_TRAINED, _iso, _ll, _matrix, _tune_lgbm, fit_calibrator

WF_START = 0.5          # share of the scored rows that only trains
WF_FOLDS = 10
WF_TRIALS = 60
WF_INNER = 0.75         # inner chronological split of each training window (fit / choose)
WF_B = 20_000
WF_SEED = 20261111
LOGREG_GRID = (0.03, 0.1, 0.3, 1.0, 3.0)


def fold_edges(n: int, start: float = WF_START, folds: int = WF_FOLDS) -> list[tuple[int, int]]:
    """Consecutive [lo, hi) blocks covering the rows after `start`; empty blocks are dropped."""
    edges = [int(n * (start + (1 - start) * k / folds)) for k in range(folds + 1)]
    edges[-1] = n
    return [(lo, hi) for lo, hi in zip(edges[:-1], edges[1:]) if hi > lo]


def train_rows(t: np.ndarray, lo: int, embargo: float = EMBARGO) -> int:
    """Rows usable to forecast the block starting at `lo`: strictly earlier AND more than the
    embargo before the block's first kickoff (their result was known a day ahead)."""
    return int(np.searchsorted(t[:lo], t[lo] - embargo, side="left"))


def _choose(family: str, Xtr, ytr, trials: int, budget_s: float) -> dict:
    cut = int(len(ytr) * WF_INNER)
    Xa, ya, Xb, yb = Xtr[:cut], ytr[:cut], Xtr[cut:], ytr[cut:]
    if family.startswith("logreg"):
        best = min(({"C": c} for c in LOGREG_GRID), key=lambda p: _ll(make(family, p).fit(Xa, ya).predict(Xb), yb))
    else:
        best = _tune_lgbm(Xa, ya, Xb, yb, budget_s=budget_s, trials=trials, family=family)
    return {**best, "calib": "oof", "rev": PIPELINE_REV}


def _one(args) -> dict:
    family, k, Xtr, ytr, Xte, trials, budget_s, ttr = args
    t0 = time.time()
    params = _choose(family, Xtr, ytr, trials, budget_s)
    cal = fit_calibrator(family, params, Xtr, ytr, times=ttr)[0]
    p = cal(make(family, params).fit(Xtr, ytr).predict(Xte))
    return {"family": family, "fold": k, "p": np.asarray(p, dtype=float), "params": params, "seconds": round(time.time() - t0, 1)}


def walkforward(payload: dict, folds: int = WF_FOLDS, trials: int = WF_TRIALS, workers: int | None = None,
                families: tuple[str, ...] = FAMILIES_TRAINED, B: int = WF_B, budget_s: float = 900.0,
                market_path: str | None = None) -> dict:
    t0 = time.time()
    hist, X, y, ids, t = _matrix(payload)
    n = len(y)
    blocks = fold_edges(n, WF_START, folds)
    jobs, spans = [], []
    for k, (lo, hi) in enumerate(blocks):
        tr = train_rows(t, lo)
        spans.append({"fold": k, "train": tr, "test": hi - lo, "from": _iso(t[lo]), "to": _iso(t[hi - 1])})
        for fam in families:
            jobs.append((fam, k, X[:tr], y[:tr], X[lo:hi], trials, budget_s, t[:tr]))
    # Re-audit item 18: processes x LightGBM threads within the machine's budget (runtime.py; WF_WORKERS overrides).
    from .runtime import walkforward_workers
    workers = workers or int(os.environ.get("WF_WORKERS") or walkforward_workers())
    if workers <= 1:
        done = [_one(j) for j in jobs]
    else:
        with ProcessPoolExecutor(max_workers=workers) as pool:
            done = list(pool.map(_one, jobs))
    lo0 = blocks[0][0]
    yte = y[lo0:]
    # Reference = the official champion elo-series-v1/k24 (audit A6), not the map-converted `elo_p`
    # feature that this report used to call "elo".
    from .features import champion_elo
    champ = champion_elo(hist)[0]
    elo = np.array([champ[str(i)] for i in ids[lo0:]], dtype=float)
    alpha = 0.025 / max(1, len(families))
    out = {"rows": int(n), "scoredFrom": _iso(t[0]), "outOfSample": int(len(yte)), "folds": spans, "trials": trials,
           "pipelineRev": PIPELINE_REV, "B": B, "seed": WF_SEED, "alphaAdj": alpha,
           "status": "retrospectivo (lido uma vez); nunca registra nem promove modelo",
           "models": {"elo": {"pooled": metrics(elo, yte)}}}
    # One row per out-of-sample fixture (forecast by a model that never saw it), for the ROI simulation.
    preds = [{"id": str(ids[lo0 + i]), "at": float(t[lo0 + i]), "y": int(yte[i]), "elo": float(elo[i])} for i in range(len(yte))]
    for fam in families:
        parts = sorted((d for d in done if d["family"] == fam), key=lambda d: d["fold"])
        p = np.concatenate([d["p"] for d in parts])
        for row, pi in zip(preds, p):
            row[fam] = float(pi)
        vs = paired_bootstrap(elo, p, yte, B=B, seed=WF_SEED, alpha_adj=alpha)
        per_fold = []
        for d, (lo, hi) in zip(parts, blocks):
            a, b = lo - lo0, hi - lo0
            diff = float(_ll(d["p"], yte[a:b]) - _ll(elo[a:b], yte[a:b]))
            per_fold.append({"fold": d["fold"], "n": int(b - a), "vsElo": round(diff, 6), "params": d["params"], "seconds": d["seconds"]})
        out["models"][fam] = {"pooled": metrics(p, yte), "vsElo": vs,
                              "foldsBetterThanElo": int(sum(1 for f in per_fold if f["vsElo"] < 0)), "perFold": per_fold,
                              # The pre-registered decision: mean < 0 AND the corrected one-sided upper bound < 0.
                              "passes": bool(vs["mean"] is not None and vs["mean"] < 0 and vs.get("hiAdj") is not None and vs["hiAdj"] < 0)}
    # Map and roster features against the same model without them (pre-registered 2026-11-11):
    # each *_v2 family paired with its v1 on the same out-of-sample rows.
    v2 = [f for f in families if f.endswith("_v2") and f[:-3] in families]
    for fam in v2:
        vs = paired_bootstrap(np.array([r[fam[:-3]] for r in preds]), np.array([r[fam] for r in preds]), yte, B=B, seed=WF_SEED,
                              alpha_adj=0.025 / max(1, len(v2)))
        out["models"][fam]["vsV1"] = vs
        out["models"][fam]["passesVsV1"] = bool(vs["mean"] is not None and vs["mean"] < 0 and vs["hiAdj"] < 0)
    out["maps"] = {"rows": len(payload.get("maps") or []), "from": min((r["played_at"] for r in payload.get("maps") or [] if r.get("played_at")), default=None)}
    out["predictions"] = preds
    if market_path:
        # Real pre-kickoff prices, joined only now that every forecast exists (odds never reach a model).
        from .roi import load_market, roi_report
        out["market"] = roi_report(preds, load_market(market_path), ["elo", *families])
    out["seconds"] = round(time.time() - t0, 1)
    return out


def summary(report: dict) -> str:
    """Short text for the job log (the full report is the JSON artifact)."""
    lines = [f"walk-forward: {report['outOfSample']} partidas fora da amostra em {len(report['folds'])} blocos, "
             f"{report['trials']} tentativas, {report['seconds']} s"]
    e = report["models"]["elo"]["pooled"]
    lines.append(f"elo       logloss {e['logloss']:.5f}  brier {e['brier']:.5f}  acerto {e['accuracy']:.4f}")
    for fam, m in report["models"].items():
        if fam == "elo":
            continue
        v, pm = m["vsElo"], m["pooled"]
        lines.append(f"{fam:<9} logloss {pm['logloss']:.5f}  brier {pm['brier']:.5f}  acerto {pm['accuracy']:.4f}  "
                     f"vs elo {v['mean']:+.6f} [IC95 {v['lo95']:+.6f}; {v['hi95']:+.6f}] limite corrigido {v.get('hiAdj', float('nan')):+.6f}  "
                     f"blocos melhores {m['foldsBetterThanElo']}/{len(m['perFold'])}  {'PASSA' if m['passes'] else 'nao passa'}")
    for fam, m in report["models"].items():
        if "vsV1" in m:
            v = m["vsV1"]
            lines.append(f"{fam:<9} vs {fam[:-3]} {v['mean']:+.6f} [IC95 {v['lo95']:+.6f}; {v['hi95']:+.6f}] limite corrigido {v['hiAdj']:+.6f}  "
                         f"{'PASSA' if m['passesVsV1'] else 'nao passa'}")
    if report.get("maps"):
        lines.append(f"mapas no conjunto: {report['maps']['rows']} linhas desde {report['maps']['from']}")
    if "market" in report:
        from .roi import roi_summary
        lines.append(roi_summary(report["market"]))
    return "\n".join(lines)
