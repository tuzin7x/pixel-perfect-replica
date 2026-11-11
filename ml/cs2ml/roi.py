"""Out-of-sample betting simulation with real historical prices (research only; pre-registered
2026-11-11 in the diário). The forecasts come from the walk-forward (each fixture forecast by a
model that saw only earlier results); the prices are trades executed on Polymarket BEFORE the
kickoff, already linked to our fixtures and oriented to our team 1
(scripts/research/polymarket-link-fixtures.ts). Odds never reach a model: they are joined here,
after the forecasts exist.

Entry price = volume-weighted price of the trades in the 60 minutes before the start (>= 3
trades). Cost = Polymarket taker fee 0.05 * p * (1 - p) per share (engine/value-ledger.ts) plus
one cent of half spread. Flat stake of 1 unit. Nothing here authorises a real bet."""
from __future__ import annotations

import csv

import numpy as np

from .models import EPS, metrics

FEE_RATE = 0.05
HALF_SPREAD = 0.01
MIN_TRADES = 3
MIN_EDGE = 0.03          # the paper ledger's rule (R46)
PICK_CONFIDENCE = 0.60   # the bot's pick rule (R25)
ROI_B = 20_000
ROI_SEED = 20261111


def load_market(path: str, window: str = "60", min_trades: int = MIN_TRADES) -> dict[str, float]:
    """match_id -> pre-kickoff price of OUR team 1 (0..1). Rows without enough trades are dropped."""
    out: dict[str, float] = {}
    with open(path, encoding="utf-8", newline="") as fh:
        for r in csv.DictReader(fh):
            try:
                p, n = float(r["p" + window]), float(r["n" + window])
            except (KeyError, ValueError):
                continue
            if n >= min_trades and 0.02 <= p <= 0.98:
                out[r["match_id"]] = p
    return out


def net_price(p: float, fee: bool = True) -> float:
    """What one share of a side costs: the traded price, plus fee and half spread when `fee`."""
    return p + (FEE_RATE * p * (1 - p) + HALF_SPREAD if fee else 0.0)


def bet_value(q1: float, m1: float, fee: bool = True) -> tuple[int, float, float]:
    """Best side for a model probability q1 of team 1 at market price m1.
    Returns (side: 1 or 2, expected value per unit staked, price paid per share)."""
    c1, c2 = net_price(m1, fee), net_price(1 - m1, fee)
    ev1, ev2 = q1 / c1 - 1, (1 - q1) / c2 - 1
    return (1, ev1, c1) if ev1 >= ev2 else (2, ev2, c2)


def _roi(profits: list[float], wins: list[int]) -> dict:
    n = len(profits)
    if n == 0:
        return {"bets": 0, "roi": None, "lo95": None, "hi95": None, "hitRate": None, "profit": 0.0}
    d = np.asarray(profits, dtype=float)
    rng = np.random.default_rng(ROI_SEED)
    means = np.empty(ROI_B)
    step = max(1, min(ROI_B, 2_000_000 // n))
    for lo in range(0, ROI_B, step):
        hi = min(ROI_B, lo + step)
        means[lo:hi] = d[rng.integers(0, n, (hi - lo, n))].mean(axis=1)
    return {"bets": n, "roi": round(float(d.mean()), 5), "lo95": round(float(np.quantile(means, 0.025)), 5),
            "hi95": round(float(np.quantile(means, 0.975)), 5), "hitRate": round(float(np.mean(wins)), 4), "profit": round(float(d.sum()), 3)}


def simulate(q: np.ndarray, m: np.ndarray, y: np.ndarray, rule: str, threshold: float, fee: bool = True) -> dict:
    """Flat 1-unit stakes. rule "value": bet the best side when its expected value >= threshold.
    rule "pick": bet the side the model gives >= threshold, at the market price."""
    profits, wins = [], []
    for qi, mi, yi in zip(q, m, y):
        if rule == "value":
            side, ev, cost = bet_value(float(qi), float(mi), fee)
            if ev < threshold:
                continue
        else:
            if max(qi, 1 - qi) < threshold:
                continue
            side = 1 if qi >= 0.5 else 2
            cost = net_price(float(mi) if side == 1 else 1 - float(mi), fee)
        won = int((yi == 1) == (side == 1))
        profits.append((1 / cost - 1) if won else -1.0)
        wins.append(won)
    return _roi(profits, wins)


def roi_report(rows: list[dict], market: dict[str, float], models: list[str]) -> dict:
    """`rows` = out-of-sample forecasts ({id, at, y, <model>: P(team 1)}). Only fixtures with a
    usable pre-kickoff price enter; every model is scored on the SAME fixtures."""
    use = [r for r in rows if r["id"] in market]
    if not use:
        return {"n": 0}
    y = np.array([r["y"] for r in use], dtype=float)
    m = np.array([market[r["id"]] for r in use], dtype=float)
    ats = [r["at"] for r in use]
    out = {"n": len(use), "from": min(ats), "to": max(ats),
           "entry": "preço médio dos negócios nos 60 min antes do início (>= 3 negócios)",
           "cost": f"taxa {FEE_RATE} x p x (1-p) por share + {HALF_SPREAD} de meio spread",
           "market": {"metrics": {k: v for k, v in metrics(np.clip(m, EPS, 1 - EPS), y).items() if k in ("n", "logloss", "brier", "accuracy")}},
           "models": {}}
    for name in models:
        q = np.clip(np.array([r[name] for r in use], dtype=float), EPS, 1 - EPS)
        out["models"][name] = {
            "metrics": {k: v for k, v in metrics(q, y).items() if k in ("n", "logloss", "brier", "accuracy")},
            "value3": simulate(q, m, y, "value", MIN_EDGE), "value3Gross": simulate(q, m, y, "value", MIN_EDGE, fee=False),
            "pick60": simulate(q, m, y, "pick", PICK_CONFIDENCE), "pick60Gross": simulate(q, m, y, "pick", PICK_CONFIDENCE, fee=False),
            "sensitivity": {"value0": simulate(q, m, y, "value", 0.0), "value5": simulate(q, m, y, "value", 0.05)},
            # Pre-registered decision: net ROI > 0 on the main rule with the 95% lower bound above 0.
            "passes": False,
        }
        v = out["models"][name]["value3"]
        out["models"][name]["passes"] = bool(v["roi"] is not None and v["roi"] > 0 and v["lo95"] > 0)
    return out


def roi_summary(rep: dict) -> str:
    if not rep or not rep.get("n"):
        return "ROI: nenhum jogo fora da amostra com preço histórico"
    pct = lambda v: "   n/d" if v is None else f"{100 * v:+6.2f}%"
    mk = rep["market"]["metrics"]
    lines = [f"ROI fora da amostra: {rep['n']} jogos com preço real da Polymarket ({rep['entry']}; {rep['cost']})",
             f"{'mercado':<9} acerto {mk['accuracy']:.4f}  brier {mk['brier']:.5f}  logloss {mk['logloss']:.5f}"]
    for name, r in rep["models"].items():
        mt, v, vg, p, pg = r["metrics"], r["value3"], r["value3Gross"], r["pick60"], r["pick60Gross"]
        lines.append(f"{name:<9} acerto {mt['accuracy']:.4f}  brier {mt['brier']:.5f}  logloss {mt['logloss']:.5f}")
        lines.append(f"          valor>=3%: {v['bets']} apostas, acerto {v['hitRate']}, ROI liquido {pct(v['roi'])} [IC95 {pct(v['lo95'])}; {pct(v['hi95'])}], bruto {pct(vg['roi'])}  {'PASSA' if r['passes'] else 'nao passa'}")
        lines.append(f"          palpite>=60%: {p['bets']} apostas, acerto {p['hitRate']}, ROI liquido {pct(p['roi'])} [IC95 {pct(p['lo95'])}; {pct(p['hi95'])}], bruto {pct(pg['roi'])}")
        s = r["sensitivity"]
        lines.append(f"          sensibilidade: valor>=0% {s['value0']['bets']} apostas ROI {pct(s['value0']['roi'])}; valor>=5% {s['value5']['bets']} apostas ROI {pct(s['value5']['roi'])}")
    return "\n".join(lines)
