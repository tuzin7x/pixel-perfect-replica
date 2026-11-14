"""Is there a useful, sustainable segment with 85 % accuracy? (performance mission, 2026-11-14).

Pre-registered in docs/research/selecao-85-preregistro.md BEFORE any run: the selection threshold of each
candidate is chosen on VALIDATION only (smallest t with validation accuracy >= 85 % and coverage >= 5 %);
the test is read once. Prices are joined AFTER the forecasts and the selection (R04): they measure value,
they never choose. Research only: never a pick, a gate or a policy.
"""
from __future__ import annotations

import datetime as dt
import math

import numpy as np

from .contextual import VARIANTS, _split, design, fit_correction, predict_final
from .features import build, champion_elo

VERSION = "selecao-85-v1"
GRID = tuple(round(0.70 + 0.025 * k, 3) for k in range(11))   # 0.70 .. 0.95
TARGET = 0.85
MIN_COVERAGE = 0.05
LOWER_OK = 0.80
LAMBDA_BOTH = 100.0
B = 20_000
SEED = 20261114
EPS = 1e-6


def wilson(k: int, n: int, z: float = 1.96) -> tuple[float | None, float | None]:
    if n == 0:
        return None, None
    p = k / n
    d = 1 + z * z / n
    c = p + z * z / (2 * n)
    a = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return (c - a) / d, (c + a) / d


def _logit(p):
    p = np.clip(p, EPS, 1 - EPS)
    return np.log(p / (1 - p))


def choose_threshold(conf: np.ndarray, hit: np.ndarray) -> float | None:
    """Smallest grid threshold whose accuracy is >= TARGET with coverage >= MIN_COVERAGE (validation only)."""
    n = len(conf)
    for t in GRID:
        sel = conf >= t
        if n and sel.mean() >= MIN_COVERAGE and hit[sel].mean() >= TARGET:
            return t
    return None


def segment(conf: np.ndarray, hit: np.ndarray, t: float | None) -> dict:
    if t is None:
        return {"threshold": None, "n": 0, "coverage": 0.0, "accuracy": None, "lo95": None, "hi95": None}
    sel = conf >= t
    k, n = int(hit[sel].sum()), int(sel.sum())
    lo, hi = wilson(k, n)
    return {"threshold": t, "n": n, "wins": k, "coverage": round(float(sel.mean()), 4) if len(conf) else 0.0,
            "accuracy": round(k / n, 4) if n else None, "lo95": None if lo is None else round(lo, 4), "hi95": None if hi is None else round(hi, 4)}


def calibration(p: np.ndarray, y: np.ndarray) -> list[dict]:
    """Confidence of the favoured side vs how often it won, in bands."""
    conf, hit = np.maximum(p, 1 - p), (p >= 0.5) == (y == 1)
    out = []
    for lo_, hi_ in ((0.5, 0.6), (0.6, 0.7), (0.7, 0.8), (0.8, 0.85), (0.85, 0.9), (0.9, 1.01)):
        m = (conf >= lo_) & (conf < hi_)
        if m.any():
            k, n = int(hit[m].sum()), int(m.sum())
            lo, hi = wilson(k, n)
            out.append({"band": f"{lo_:.2f}-{min(hi_, 1):.2f}", "n": n, "meanConfidence": round(float(conf[m].mean()), 4),
                        "accuracy": round(k / n, 4), "lo95": round(lo, 4), "hi95": round(hi, 4)})
    return out


def value(sel_idx: np.ndarray, p_model: np.ndarray, y: np.ndarray, market: dict[str, float], ids: list[str]) -> dict:
    """Value of the selected fixtures that have a pre-kickoff price: the selected (model) side bought at the
    net price (fee + half spread). Also the market favourite's accuracy on the same fixtures."""
    from .roi import net_price
    rows = []
    for i in sel_idx:
        m1 = market.get(str(ids[i]))
        if m1 is None:
            continue
        side1 = p_model[i] >= 0.5
        price = net_price(m1 if side1 else 1 - m1)
        won = (y[i] == 1) == side1
        rows.append((price, won, (m1 if side1 else 1 - m1), (m1 >= 0.5) == (y[i] == 1)))
    if not rows:
        return {"priced": 0}
    price = np.array([r[0] for r in rows])
    won = np.array([r[1] for r in rows], dtype=float)
    profit = won / price - 1
    rng = np.random.default_rng(SEED)
    boot = profit[rng.integers(0, len(profit), (B, len(profit)))].mean(axis=1)
    return {"priced": len(rows), "accuracy": round(float(won.mean()), 4),
            "meanImplied": round(float(np.mean([r[2] for r in rows])), 4),
            "marketFavouriteAccuracy": round(float(np.mean([r[3] for r in rows])), 4),
            "roi": round(float(profit.mean()), 4), "roiLo95": round(float(np.quantile(boot, 0.025)), 4),
            "roiHi95": round(float(np.quantile(boot, 0.975)), 4)}


def study(payload: dict, market_path: str | None = None) -> dict:
    from . import data as D
    from .pipeline import SCORED_FROM
    hist = D.finished(payload)
    X, y, ids, times, *_ = build(hist, vrs=D.vrs(payload), maps=D.maps(payload))
    champ, _ = champion_elo(hist)
    X, y, times = np.asarray(X, dtype=float), np.asarray(y, dtype=float), np.asarray(times, dtype=float)
    keep = times >= SCORED_FROM
    X, y, times, ids = X[keep], y[keep], times[keep], [i for i, k in zip(ids, keep) if k]
    p_elo = np.array([champ[i] for i in ids])
    base = _logit(p_elo)
    Z = np.array([[d[f] for f in VARIANTS["both"]] for d in (design(X[k], base[k]) for k in range(len(ids)))], dtype=float)
    tr, va, te = _split(times)
    w = fit_correction(base[tr], Z[tr], y[tr], LAMBDA_BOTH)          # train only
    p_ctx = predict_final(base, Z, w)
    cands = {
        "elo": p_elo,
        "contextual_both": p_ctx,
        "agreement": np.where((p_elo >= 0.5) == (p_ctx >= 0.5), np.where(p_elo >= 0.5, np.minimum(p_elo, p_ctx), np.maximum(p_elo, p_ctx)), 0.5),
    }
    market = {}
    if market_path:
        from .roi import load_market
        market = load_market(market_path)
    iso = lambda x: dt.datetime.fromtimestamp(float(x), dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    out = {"version": VERSION, "rows": int(len(y)), "train": int(tr.sum()), "validation": int(va.sum()), "test": int(te.sum()),
           "grid": list(GRID), "target": TARGET, "minCoverage": MIN_COVERAGE, "lowerOk": LOWER_OK, "priced": len(market),
           # Windows made visible (amendment 2026-11-14: run 1 read a truncated history and no test fixture had a price).
           "lastFinishedAt": iso(max(m.at for m in hist)), "testFrom": iso(times[te].min()), "testTo": iso(times[te].max()),
           "candidates": {}}
    fmt = np.array([m.fmt for m in sorted(hist, key=lambda m: (m.at, m.id))])[keep]
    for name, p in cands.items():
        conf, hit = np.maximum(p, 1 - p), ((p >= 0.5) == (y == 1)).astype(float)
        hit[p == 0.5] = 0.0                                          # no side = never a hit
        t = choose_threshold(conf[va], hit[va])
        test = segment(conf[te], hit[te], t)
        idx_te = np.where(te)[0]
        sel_te = idx_te[conf[te] >= t] if t is not None else np.array([], dtype=int)
        by_fmt = {f: segment(conf[te & (fmt == f)], hit[te & (fmt == f)], t) for f in ("BO1", "BO3", "BO5")}
        passes85 = bool(test["n"] and test["accuracy"] >= TARGET and (test["lo95"] or 0) >= LOWER_OK and test["coverage"] >= MIN_COVERAGE)
        val = value(sel_te, p, y, market, ids) if t is not None else {"priced": 0}
        out["candidates"][name] = {"validation": segment(conf[va], hit[va], t), "test": test, "testByFormat": by_fmt,
                                   "testValue": val, "passes85": passes85,
                                   "passesProfit": bool(passes85 and val.get("priced", 0) and val.get("roiLo95", -1) >= 0)}
    out["eloCalibrationTest"] = calibration(p_elo[te], y[te])
    out["contextualCalibrationTest"] = calibration(p_ctx[te], y[te])
    # Exploratory market reference (descriptive; never a policy without a pre-registered market-anchored model).
    te_ids = [ids[i] for i in np.where(te)[0]]
    mk = [(market[str(i)], y[j]) for j, i in zip(np.where(te)[0], te_ids) if str(i) in market]
    out["pricedTest"] = len(mk)
    if mk:
        m1, yy = np.array([a for a, _ in mk]), np.array([b for _, b in mk])
        fav = np.maximum(m1, 1 - m1)
        out["marketReferenceTest"] = [{"minImplied": t, **segment(fav, ((m1 >= 0.5) == (yy == 1)).astype(float), t)} for t in (0.7, 0.75, 0.8, 0.85, 0.9)]
    winners = [n for n, c in out["candidates"].items() if c["passes85"]]
    out["decision"] = ("recorte de 85% comprovado fora da amostra: " + ", ".join(winners)) if winners else \
        "resultado negativo: nenhum candidato teve >= 85% com limite inferior >= 80% e cobertura >= 5% no teste"
    return out
