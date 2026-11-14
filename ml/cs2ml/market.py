"""Market-anchored forecast (research; pre-registered 2026-11-11 in the diário, owner decision of
the same day that the price MAY feed the bot).

Instead of forecasting from nothing, start from the pre-kickoff market price and learn only a
correction from what our models know:

    logit(p) = a * logit(market) + sum_k b_k * (logit(model_k) - logit(market))

No intercept and only antisymmetric terms, so swapping team 1 and team 2 mirrors the forecast.
`a` alone is the favourite/longshot recalibration; a `b_k` clearly above 0 means that model adds
information the price does not have.

Chronological on the fixtures with a real Polymarket price: the first 60% choose the
regularisation by expanding blocks, the last 40% are LOCKED and read once, with a 24 h label
embargo. The base model forecasts are themselves out of sample (walk-forward). Reported only:
nothing is registered, promoted or shown; nothing here authorises a real bet."""
from __future__ import annotations

import os
import time
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from sklearn.linear_model import LogisticRegression

from .features import EMBARGO
from .models import EPS, make, metrics, paired_bootstrap
from .pipeline import FAMILIES_TRAINED, _iso, _ll, _matrix
from .roi import MIN_EDGE, _roi, bet_value, load_market
from .walkforward import _one, train_rows

MK_LOCK = 0.40          # last share of the priced fixtures, read once
MK_DEV_BLOCKS = 4
MK_GRID = (0.01, 0.03, 0.1, 0.3, 1.0, 3.0, 10.0)
MK_B = 20_000
MK_SEED = 20261111
MK_FOLDS = 6
MK_TRIALS = 30
MIN_TRAIN = 2000


def _logit(p: np.ndarray) -> np.ndarray:
    p = np.clip(np.asarray(p, dtype=float), EPS, 1 - EPS)
    return np.log(p / (1 - p))


def design(m: np.ndarray, models: dict[str, np.ndarray], use: tuple[str, ...]) -> np.ndarray:
    z = _logit(m)
    return np.column_stack([z, *[_logit(models[k]) - z for k in use]])


def _fit(X: np.ndarray, y: np.ndarray, C: float) -> LogisticRegression:
    return LogisticRegression(fit_intercept=False, C=C, max_iter=2000).fit(X, y)


def _before(t: np.ndarray, lo: int) -> int:
    """Rows usable to forecast from row `lo` on: more than the label embargo before it."""
    return train_rows(t, lo, EMBARGO)


def _bets(p: np.ndarray, m: np.ndarray, y: np.ndarray, threshold: float) -> dict:
    """Flat 1-unit value bets at the market price (fee and half spread included), split by
    whether the side bought was the market favourite or the underdog."""
    groups: dict[str, tuple[list, list]] = {"todas": ([], []), "favorito": ([], []), "underdog": ([], [])}
    for pi, mi, yi in zip(p, m, y):
        side, ev, cost = bet_value(float(pi), float(mi))
        if ev < threshold:
            continue
        won = int((yi == 1) == (side == 1))
        profit = (1 / cost - 1) if won else -1.0
        price = float(mi) if side == 1 else 1 - float(mi)
        for g in ("todas", "favorito" if price >= 0.5 else "underdog"):
            groups[g][0].append(profit); groups[g][1].append(won)
    return {g: _roi(pr, w) for g, (pr, w) in groups.items()}


def correction(at: np.ndarray, y: np.ndarray, m: np.ndarray, models: dict[str, np.ndarray], B: int = MK_B) -> dict:
    order = np.argsort(at, kind="stable")
    at, y, m = at[order], y[order].astype(float), m[order]
    models = {k: v[order] for k, v in models.items()}
    n = len(y)
    cut = int(n * (1 - MK_LOCK))
    names = list(models)
    best_ml = "lgbm" if "lgbm" in models else next((k for k in names if k != "elo"), names[0])
    candidates: dict[str, tuple[str, ...]] = {"mercado_recalibrado": (), "mercado+" + best_ml: (best_ml,), "mercado+todos": tuple(names)}
    edges = [int(cut * (0.4 + 0.6 * k / MK_DEV_BLOCKS)) for k in range(MK_DEV_BLOCKS + 1)]
    out = {"n": int(n), "dev": int(cut), "locked": int(n - cut), "from": _iso(at[0]), "lockedFrom": _iso(at[cut]), "to": _iso(at[-1]),
           "B": B, "seed": MK_SEED, "alphaAdj": 0.025 / len(candidates), "candidates": {},
           "status": "pesquisa (parte trancada lida uma vez); nunca registra, promove ou exibe"}
    yl, ml = y[cut:], m[cut:]
    out["market"] = {"locked": metrics(np.clip(ml, EPS, 1 - EPS), yl)}
    out["baseModels"] = {k: {"locked": metrics(np.clip(v[cut:], EPS, 1 - EPS), yl),
                             "vsMarket": paired_bootstrap(ml, v[cut:], yl, B=B, seed=MK_SEED)} for k, v in models.items()}
    for name, use in candidates.items():
        X = design(m, models, use)
        # Regularisation chosen on the dev part only, by expanding blocks (never the locked rows).
        score = {}
        for C in MK_GRID:
            parts = []
            for lo, hi in zip(edges[:-1], edges[1:]):
                tr = _before(at, lo)
                if tr < 50 or hi <= lo:
                    continue
                parts.append((_ll(_fit(X[:tr], y[:tr], C).predict_proba(X[lo:hi])[:, 1], y[lo:hi]), hi - lo))
            score[C] = float(sum(a * b for a, b in parts) / max(1, sum(b for _, b in parts))) if parts else float("inf")
        C = min(score, key=score.get)
        tr = _before(at, cut)
        model = _fit(X[:tr], y[:tr], C)
        p = model.predict_proba(X[cut:])[:, 1]
        vs = paired_bootstrap(ml, p, yl, B=B, seed=MK_SEED, alpha_adj=out["alphaAdj"])
        out["candidates"][name] = {
            "terms": ["logit(mercado)", *[f"logit({k}) - logit(mercado)" for k in use]],
            "coef": [round(float(c), 4) for c in model.coef_[0]], "C": C, "trainRows": int(tr),
            "devLogloss": round(score[C], 6), "devMarketLogloss": round(float(_ll(np.clip(m[edges[0]:cut], EPS, 1 - EPS), y[edges[0]:cut])), 6),
            "locked": metrics(p, yl), "vsMarket": vs,
            "value3": _bets(p, ml, yl, MIN_EDGE), "value0": _bets(p, ml, yl, 0.0), "value5": _bets(p, ml, yl, 0.05),
            # Pre-registered: better than the market on the locked part, corrected one-sided bound below 0.
            "passes": bool(vs["mean"] is not None and vs["mean"] < 0 and vs["hiAdj"] < 0),
        }
    return out


def base_forecasts(payload: dict, wanted: set, folds: int = MK_FOLDS, trials: int = MK_TRIALS, workers: int | None = None,
                   families: tuple[str, ...] = FAMILIES_TRAINED, budget_s: float = 600.0):
    """Out-of-sample forecasts (Elo + trained families) for the scored rows from the first wanted
    fixture on: each block forecast by models that saw only earlier rows (24 h label embargo).
    Returns (indexes of the wanted rows, t, y, ids, {model: probabilities from row lo0 on}, lo0)."""
    _, X, y, ids, t = _matrix(payload)
    idx = [i for i, mid in enumerate(ids) if str(mid) in wanted]
    if not idx:
        return idx, t, y, ids, {}, 0
    # A model needs history: the first forecast row is the first wanted row that has at least
    # MIN_TRAIN earlier rows outside the embargo (earlier wanted rows are left out, not guessed).
    n = len(y)
    need = min(MIN_TRAIN, n // 5)
    first = next((i for i in range(n) if train_rows(t, i) >= need), n)
    lo0 = max(min(idx), first)
    idx = [i for i in idx if i >= lo0]
    if not idx:
        return idx, t, y, ids, {}, 0
    edges = [lo0 + (n - lo0) * k // folds for k in range(folds + 1)]
    blocks = [(lo, hi) for lo, hi in zip(edges[:-1], edges[1:]) if hi > lo]
    jobs = [(fam, k, X[:train_rows(t, lo)], y[:train_rows(t, lo)], X[lo:hi], trials, budget_s, t[:train_rows(t, lo)])
            for k, (lo, hi) in enumerate(blocks) for fam in families]
    # Re-audit item 18: processes x LightGBM threads within the machine's budget (runtime.py; WF_WORKERS overrides).
    from .runtime import walkforward_workers
    workers = workers or int(os.environ.get("WF_WORKERS") or walkforward_workers())
    if workers <= 1:
        done = [_one(j) for j in jobs]
    else:
        with ProcessPoolExecutor(max_workers=workers) as pool:
            done = list(pool.map(_one, jobs))
    probs = {"elo": np.asarray(make("elo").predict(X[lo0:]), dtype=float)}
    for fam in families:
        probs[fam] = np.concatenate([d["p"] for d in sorted((d for d in done if d["family"] == fam), key=lambda d: d["fold"])])
    return idx, t, y, ids, probs, lo0


def run(payload: dict, market_path: str, folds: int = MK_FOLDS, trials: int = MK_TRIALS, workers: int | None = None,
        families: tuple[str, ...] = FAMILIES_TRAINED, budget_s: float = 600.0, B: int = MK_B) -> dict:
    t0 = time.time()
    market = load_market(market_path)
    priced, t, y, ids, probs, lo0 = base_forecasts(payload, set(market), folds, trials, workers, families, budget_s)
    if len(priced) < 300:
        return {"n": len(priced), "status": "poucos jogos com preço para o teste"}
    rel = np.array([i - lo0 for i in priced])
    out = correction(np.asarray(t, dtype=float)[priced], np.asarray(y, dtype=float)[priced], np.array([market[str(ids[i])] for i in priced]),
                     {k: v[rel] for k, v in probs.items()}, B=B)
    out.update({"baseFolds": folds, "trials": trials, "seconds": round(time.time() - t0, 1),
                "entry": "preço médio dos negócios nos 60 min antes do início (>= 3 negócios)"})
    return out


def summary(rep: dict) -> str:
    if "candidates" not in rep:
        return "mercado+modelo: " + str(rep.get("status"))
    pct = lambda v: "  n/d" if v is None else f"{100 * v:+.2f}%"
    mk = rep["market"]["locked"]
    lines = [f"mercado+modelo: {rep['n']} jogos com preço, {rep['locked']} trancados (de {rep['lockedFrom']} a {rep['to']})",
             f"{'mercado':<22} logloss {mk['logloss']:.5f}  acerto {mk['accuracy']:.4f}"]
    for k, b in rep["baseModels"].items():
        v = b["vsMarket"]
        lines.append(f"{k:<22} logloss {b['locked']['logloss']:.5f}  acerto {b['locked']['accuracy']:.4f}  vs mercado {v['mean']:+.5f} [IC95 {v['lo95']:+.5f}; {v['hi95']:+.5f}]")
    for k, c in rep["candidates"].items():
        v, r = c["vsMarket"], c["value3"]
        lines.append(f"{k:<22} logloss {c['locked']['logloss']:.5f}  acerto {c['locked']['accuracy']:.4f}  vs mercado {v['mean']:+.5f} "
                     f"[IC95 {v['lo95']:+.5f}; {v['hi95']:+.5f}] limite corrigido {v['hiAdj']:+.5f}  coef {c['coef']}  {'PASSA' if c['passes'] else 'nao passa'}")
        for g in ("todas", "favorito", "underdog"):
            lines.append(f"    valor>=3% {g:<9} {r[g]['bets']} apostas  ROI {pct(r[g]['roi'])} [IC95 {pct(r[g]['lo95'])}; {pct(r[g]['hi95'])}]")
    return "\n".join(lines)
