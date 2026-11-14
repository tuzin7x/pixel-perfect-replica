"""Contextual / Critical / Final hypothesis (re-audit item 20, 2026-11-14) - a SHADOW research model.

base    the champion Elo (`champion_elo`, exact twin of elo-series-v1/k24), frozen before kickoff.
context dated pre-kickoff facts of BOTH teams already built with the 24 h embargo (form, recent load,
        rest, Valve rank, map win rate, map-pool edge): each enters as a difference A - B.
critic  reasons to doubt the base, for both sides: thin samples and roster changes shrink the base
        towards 50 % (base logit x a symmetric doubt), plus the roster asymmetry B - A. No term favours the
        underdog by construction: every input is antisymmetric, the data decides the sign.
final   logit p = logit(base) + w . z with z antisymmetric, NO intercept, L2 penalty and |w . z| <= CAP,
        so P(B, A) = 1 - P(A, B) exactly and a neutral context leaves the base unchanged. A 70 % only moves
        through this fitted, calibrated correction, never by a hand-set "minus 15 %".
Evaluation only: never a pick, a gate or a vote (R34/R41); promotion is the owner's decision. The study
(`study`) follows the pre-registration in docs/research/contextual-critic-preregistro.md.
"""
from __future__ import annotations

import math

import numpy as np

from .features import EMBARGO, FEATURE_NAMES, build, champion_elo
from .models import paired_bootstrap

VERSION = "contextual-critic-v1"
#: Largest correction of the base, in logit units (about +-23 points at 50 %).
CAP = 1.0
LAMBDAS = (0.3, 1.0, 3.0, 10.0, 30.0, 100.0)
CONTEXT_NAMES = ["d_form", "d_recent", "d_rest", "d_rank", "d_map", "d_pool"]
CRITIC_NAMES = ["shrink_thin", "shrink_roster", "d_roster"]
VARIANTS = {"base": [], "context": CONTEXT_NAMES, "critic": CRITIC_NAMES, "both": CONTEXT_NAMES + CRITIC_NAMES}
EPS = 1e-6
_C = {n: i for i, n in enumerate(FEATURE_NAMES)}


def _logit(p: float) -> float:
    p = min(1 - EPS, max(EPS, p))
    return math.log(p / (1 - p))


def design(row: list[float] | np.ndarray, base_logit: float) -> dict[str, float]:
    """Antisymmetric inputs of one fixture (A - B), from a FEATURE_NAMES row. Swapping the teams flips the
    sign of every value (and of `base_logit`), so the correction flips too."""
    g = lambda n: float(row[_C[n]])
    ranked = g("vrs_known") > 0.5
    maps_known = g("log_maps_a") > 0 and g("log_maps_b") > 0
    ra, rb = g("roster_changes_a"), g("roster_changes_b")
    roster_known = ra >= 0 and rb >= 0
    thin = 1 / math.sqrt(1 + g("recent90_a")) + 1 / math.sqrt(1 + g("recent90_b"))  # symmetric doubt
    changed = (max(ra, 0) + max(rb, 0)) / 5 if roster_known else 0.0                # symmetric doubt
    return {
        "d_form": g("form10_a") - g("form10_b"),
        "d_recent": math.log1p(g("recent90_a")) - math.log1p(g("recent90_b")),
        "d_rest": (min(g("rest_days_a"), 30) - min(g("rest_days_b"), 30)) / 30,
        "d_rank": (g("vrs_log_rank_b") - g("vrs_log_rank_a")) if ranked else 0.0,
        "d_map": (g("map_wr_a") - g("map_wr_b")) if maps_known else 0.0,
        "d_pool": g("map_pool_edge") if maps_known else 0.0,
        "shrink_thin": base_logit * thin,
        "shrink_roster": base_logit * changed,
        "d_roster": ((rb - ra) / 5) if roster_known else 0.0,
    }


def fit_correction(base: np.ndarray, Z: np.ndarray, y: np.ndarray, lam: float, iters: int = 60) -> np.ndarray:
    """L2-penalised logistic correction with the base logit as offset and NO intercept, fitted on both
    orientations ((z, y) and (-z, 1-y)) so the fit itself is symmetric. Newton steps."""
    if Z.shape[1] == 0:
        return np.zeros(0)
    b = np.concatenate([base, -base])
    X = np.vstack([Z, -Z])
    t = np.concatenate([y, 1 - y])
    w = np.zeros(Z.shape[1])
    for _ in range(iters):
        q = 1 / (1 + np.exp(-(b + X @ w)))
        g = X.T @ (q - t) + lam * w
        H = (X * (q * (1 - q))[:, None]).T @ X + lam * np.eye(len(w))
        step = np.linalg.solve(H, g)
        w = w - step
        if np.max(np.abs(step)) < 1e-10:
            break
    return w


def predict_final(base: np.ndarray, Z: np.ndarray, w: np.ndarray, cap: float = CAP) -> np.ndarray:
    corr = np.clip(Z @ w, -cap, cap) if len(w) else np.zeros(len(base))
    return 1 / (1 + np.exp(-(base + corr)))


def _ll(p: np.ndarray, y: np.ndarray) -> float:
    p = np.clip(p, EPS, 1 - EPS)
    return float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))


def _ece(p: np.ndarray, y: np.ndarray, bins: int = 10) -> float:
    idx = np.minimum((p * bins).astype(int), bins - 1)
    return float(sum(abs(p[idx == k].mean() - y[idx == k].mean()) * (idx == k).mean() for k in range(bins) if (idx == k).any()))


def matrix(payload: dict) -> tuple[np.ndarray, dict[str, np.ndarray], np.ndarray, np.ndarray, list[str]]:
    """(base logit, design per input name, labels, start times, ids) of every scored finished fixture."""
    from . import data as D
    hist = D.finished(payload)
    X, y, ids, times, *_ = build(hist, vrs=D.vrs(payload), maps=D.maps(payload))
    champ, _ = champion_elo(hist)
    base = np.array([_logit(champ[i]) for i in ids])
    rows = [design(X[k], base[k]) for k in range(len(ids))]
    cols = {n: np.array([r[n] for r in rows], dtype=float) for n in CONTEXT_NAMES + CRITIC_NAMES}
    return base, cols, np.array(y, dtype=float), np.array(times, dtype=float), list(ids)


def _split(times: np.ndarray, train: float = 0.6, val: float = 0.8) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Chronological 60/20/20 with a 24 h purge before validation and before test."""
    n = len(times)
    a, b = int(n * train), int(n * val)
    tr = np.arange(n) < a
    va = (np.arange(n) >= a) & (np.arange(n) < b) & (times >= times[a - 1] + EMBARGO)
    te = (np.arange(n) >= b) & (times >= times[b - 1] + EMBARGO)
    return tr, va, te


def study(payload: dict, B: int = 20000, seed: int = 20261114) -> dict:
    """The pre-registered ablation: base / context / critic / both, lambda chosen on validation, test read once."""
    base, cols, y, times, ids = matrix(payload)
    tr, va, te = _split(times)
    out = {"version": VERSION, "rows": int(len(y)), "train": int(tr.sum()), "validation": int(va.sum()), "test": int(te.sum()),
           "cap": CAP, "lambdas": list(LAMBDAS), "seed": seed, "B": B, "variants": {}}
    p_base_te = predict_final(base[te], np.zeros((int(te.sum()), 0)), np.zeros(0))
    out["base"] = {"test": {"logloss": _ll(p_base_te, y[te]), "brier": float(np.mean((p_base_te - y[te]) ** 2)), "ece": _ece(p_base_te, y[te])}}
    alpha_adj = 0.025 / 3  # three candidates against the base, one-sided
    for name, feats in VARIANTS.items():
        if not feats:
            continue
        Z = np.column_stack([cols[f] for f in feats])
        best = None
        for lam in LAMBDAS:
            w = fit_correction(base[tr], Z[tr], y[tr], lam)
            v = _ll(predict_final(base[va], Z[va], w), y[va])
            if best is None or v < best[0]:
                best = (v, lam, w)
        _, lam, w = best  # type: ignore[misc]
        # Final model of the variant: refit on train + validation (the test is read once, after).
        trva = tr | va
        w = fit_correction(base[trva], Z[trva], y[trva], lam)
        p = predict_final(base[te], Z[te], w)
        cmp_ = paired_bootstrap(p_base_te, p, y[te], B=B, seed=seed, alpha_adj=alpha_adj)
        ece = _ece(p, y[te])
        # Pre-registered rule: the corrected one-sided upper bound of the log-loss difference below 0 AND
        # calibration not worse than the base by more than 0.01 of ECE.
        passes = cmp_.get("hiAdj") is not None and cmp_["hiAdj"] < 0 and ece <= out["base"]["test"]["ece"] + 0.01
        out["variants"][name] = {"features": feats, "lambda": lam, "weights": {f: float(x) for f, x in zip(feats, w)},
                                 "test": {"logloss": _ll(p, y[te]), "brier": float(np.mean((p - y[te]) ** 2)), "ece": ece},
                                 "vsBase": cmp_, "passesPreregistered": bool(passes), "shadowVersion": f"{VERSION}/{name}-l{lam:g}"}
    winners = [n for n, v in out["variants"].items() if v["passesPreregistered"]]
    out["decision"] = ("gravar em sombra: " + ", ".join(winners)) if winners else "resultado negativo: nenhuma variante passou o critério pré-registrado"
    return out
