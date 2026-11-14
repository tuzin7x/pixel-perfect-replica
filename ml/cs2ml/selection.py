"""Is there a useful, sustainable segment with 85 % accuracy? (performance mission, 2026-11-14).

Pre-registered in docs/research/selecao-85-preregistro.md BEFORE any run: the selection threshold of each
candidate is chosen on VALIDATION only (smallest t with validation accuracy >= 85 % and coverage >= 5 %);
the test is read once. Prices are joined AFTER the forecasts and the selection (R04): they measure value,
they never choose. Research only: never a pick, a gate or a policy.

Labels (amendment 2, 2026-11-14): meeting the accuracy criterion (observed >= 85 %, Wilson lower bound >= 80 %,
coverage >= 5 %) does NOT show a sustained true rate >= 85 % (the bound admits a true rate down to 80 %); only a
prospective confirmation speaks to that. The ROI is SIMULATED at a historical price (mean of the trades in the
60 min before the start, >= 3 trades) plus estimated costs: not a real execution, not the price at pick time.
v1.1 (amendment 2, before any new confirmation): a profit verdict needs enough priced fixtures that represent
the selected segment (`profit_status`); otherwise it is "insufficient", never "approved".
"""
from __future__ import annotations

import datetime as dt
import math

import numpy as np

from .contextual import VARIANTS, _split, design, fit_correction, predict_final
from .features import build, champion_elo

VERSION = "selecao-85-v1.1"
#: Profit gate v1.1 (amendment 2, 2026-11-14, pre-registered before any new confirmation; the v1 gate accepted
#: a single priced winner: 1 price at 0,85 -> ROI +15,4 % with a degenerate interval -> "lucrativo").
#: At the favourite prices of these segments (~0,80-0,90) one unit bet has a profit SD of ~0,40-0,45, so
#: n = 100 priced fixtures give a 95 % half-width of ~+-8-9 pp: below that a ROI interval separates nothing
#: from the fee. A priced share below 50 % of the selected test fixtures means the priced ones (linked markets
#: with >= 3 trades, mostly higher tiers) are a minority of the segment and the ROI speaks only for them.
MIN_PRICED = 100
MIN_PRICED_SHARE = 0.5
PROFIT_STATES = ("nao_avaliado", "amostra_insuficiente", "cobertura_insuficiente", "inconclusivo", "reprovado", "aprovado")
ROI_KIND = ("simulado: preço médio dos negócios nos 60 min antes do início (>= 3 negócios) + taxa estimada "
            "0,05·p·(1−p) + meio spread 0,01; não é execução real nem o preço no instante do palpite")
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
    """SIMULATED value of the selected fixtures that have a pre-kickoff price (ROI_KIND): the selected (model)
    side bought at the net price (fee + half spread). Also the market favourite's accuracy on the same fixtures
    and how many of the selected fixtures have a price (representativeness, v1.1)."""
    from .roi import net_price
    selected = int(len(sel_idx))
    rows = []
    for i in sel_idx:
        m1 = market.get(str(ids[i]))
        if m1 is None:
            continue
        side1 = p_model[i] >= 0.5
        price = net_price(m1 if side1 else 1 - m1)
        won = (y[i] == 1) == side1
        rows.append((price, won, (m1 if side1 else 1 - m1), (m1 >= 0.5) == (y[i] == 1)))
    base = {"selected": selected, "pricedShare": 0.0, "roiKind": ROI_KIND}
    if not rows:
        return {"priced": 0, **base}
    price = np.array([r[0] for r in rows])
    won = np.array([r[1] for r in rows], dtype=float)
    profit = won / price - 1
    rng = np.random.default_rng(SEED)
    boot = profit[rng.integers(0, len(profit), (B, len(profit)))].mean(axis=1)
    b_lo, b_hi = float(np.quantile(boot, 0.025)), float(np.quantile(boot, 0.975))
    # When every priced fixture has the same outcome the bootstrap collapses to a point (one priced winner gave
    # [+15,4 %, +15,4 %]); the Wilson interval of the win rate times the mean payout per win never collapses.
    k, n = int(won.sum()), len(won)
    w_lo, w_hi = wilson(k, n)
    payout = float(np.mean(1 / price))
    wl, wh = w_lo * payout - 1, w_hi * payout - 1
    return {"priced": n, **base, "pricedShare": round(n / selected, 4) if selected else 0.0, "wins": k,
            "accuracy": round(float(won.mean()), 4), "sameOutcomeEverywhere": bool(k in (0, n)),
            "meanImplied": round(float(np.mean([r[2] for r in rows])), 4),
            "marketFavouriteAccuracy": round(float(np.mean([r[3] for r in rows])), 4),
            "roi": round(float(profit.mean()), 4), "roiLo95": round(b_lo, 4), "roiHi95": round(b_hi, 4),
            "roiLo95Wilson": round(wl, 4), "roiHi95Wilson": round(wh, 4),
            # Decision interval (v1.1): the wider of the two, so neither a collapsed bootstrap nor the
            # independence approximation of the Wilson version can approve on its own.
            "roiLo95Gate": round(min(b_lo, wl), 4), "roiHi95Gate": round(max(b_hi, wh), 4)}


def profit_status(passes85: bool, val: dict) -> str:
    """Profit verdict v1.1 (amendment 2). Only a segment that met the accuracy criterion is evaluated; then the
    priced sample must be large enough (MIN_PRICED) and represent the segment (MIN_PRICED_SHARE) before its
    interval decides: lower bound >= 0 -> "aprovado", upper bound < 0 -> "reprovado", else "inconclusivo".
    A v1 output (no gate interval) is read with its bootstrap interval only after the same sample checks."""
    if not passes85:
        return "nao_avaliado"
    n = int(val.get("priced") or 0)
    if n < MIN_PRICED:
        return "amostra_insuficiente"
    share = val.get("pricedShare")
    if share is None and val.get("selected"):
        share = n / int(val["selected"])
    if share is None or float(share) < MIN_PRICED_SHARE:
        return "cobertura_insuficiente"
    lo = val.get("roiLo95Gate", val.get("roiLo95"))
    hi = val.get("roiHi95Gate", val.get("roiHi95"))
    if lo is None or hi is None:
        return "amostra_insuficiente"
    if lo >= 0:
        return "aprovado"
    if hi < 0:
        return "reprovado"
    return "inconclusivo"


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
        # `passes85` = the pre-registered ACCURACY criterion was met on the test (observed >= 85 %, Wilson lower
        # bound >= 80 %, coverage >= 5 %). It is not proof of a sustained true rate >= 85 % (amendment 2).
        passes85 = bool(test["n"] and test["accuracy"] >= TARGET and (test["lo95"] or 0) >= LOWER_OK and test["coverage"] >= MIN_COVERAGE)
        val = value(sel_te, p, y, market, ids) if t is not None else {"priced": 0, "selected": 0, "pricedShare": 0.0, "roiKind": ROI_KIND}
        status = profit_status(passes85, val)
        out["candidates"][name] = {"validation": segment(conf[va], hit[va], t), "test": test, "testByFormat": by_fmt,
                                   "testValue": val, "passes85": passes85, "profitStatus": status,
                                   "passesProfit": status == "aprovado"}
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
    out["decision"] = decision(out["candidates"])
    return out


def decision(candidates: dict) -> str:
    """Wording of the verdict (amendment 2): the accuracy criterion and the profit state, never "85 % proven"."""
    winners = [n for n, c in candidates.items() if c.get("passes85")]
    if not winners:
        return ("resultado negativo: nenhum candidato atendeu o critério de acerto no teste "
                "(acerto observado >= 85%, limite inferior de Wilson >= 80%, cobertura >= 5%)")
    profit = ", ".join(f"{n}: lucro {candidates[n].get('profitStatus') or profit_status(True, candidates[n].get('testValue') or {})}" for n in winners)
    return ("critério de acerto atendido no teste por " + ", ".join(winners) + " (acerto observado >= 85%, limite inferior >= 80%); "
            "isso não demonstra taxa verdadeira sustentada >= 85% (só a confirmação prospectiva); " + profit)


def reclassify(stored: dict) -> dict:
    """Read a stored v1 output with the v1.1 labels and profit gate, without recomputing anything: the accuracy
    verdict (`passes85`) is kept as recorded; only the profit state and the wording are added."""
    cands = {}
    for name, c in (stored.get("candidates") or {}).items():
        val = dict(c.get("testValue") or {})
        if "selected" not in val:
            val["selected"] = int((c.get("test") or {}).get("n") or 0)
        status = profit_status(bool(c.get("passes85")), val)
        cands[name] = {**c, "testValue": val, "profitStatus": status, "passesProfit": status == "aprovado"}
    return {"version": stored.get("version"), "readAs": VERSION, "candidates": cands, "decision": decision(cands)}
