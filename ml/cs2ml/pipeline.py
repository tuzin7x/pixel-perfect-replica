"""Training, prospective prediction and champion/challenger evaluation.

Protocol (no future information):
- Features are walk-forward with a 24h embargo (features.py).
- Scored rows start at SCORED_FROM (Valve VRS archive era); earlier rows are warm-up.
- Chronological split 60/20/20: train / validation (hyperparameters, calibration) /
  test (read once, reported). The test is retrospective: it never promotes a model.
- Promotion uses ONLY prospective forecasts recorded before kickoff (shadow_forecasts).
"""
from __future__ import annotations

import datetime as dt
import time

import numpy as np

from . import data as D
from .features import EMBARGO, FEATURE_NAMES, build
from .models import Calibrator, make, metrics, paired_bootstrap

SCORED_FROM = D.ts("2024-08-07T00:00:00Z")
FAMILIES_TRAINED = ("logreg", "lgbm", "logreg_v2", "lgbm_v2")
PROMOTE_MIN_N = 150
DEGRADE_MIN_N = 100


def _matrix(payload: dict):
    hist = D.finished(payload)
    X, y, ids, times, *_ = build(hist, vrs=D.vrs(payload), maps=D.maps(payload))
    X, y, t = np.array(X, dtype=float), np.array(y, dtype=float), np.array(times)
    keep = t >= SCORED_FROM
    return hist, X[keep], y[keep], np.array(ids)[keep], t[keep]


def _split(t: np.ndarray):
    n = len(t)
    return int(n * 0.6), int(n * 0.8)


def _tune_lgbm(Xtr, ytr, Xva, yva, budget_s: float, trials: int, family: str = "lgbm") -> dict:
    import optuna
    optuna.logging.set_verbosity(optuna.logging.WARNING)

    def obj(trial):
        p = {"learning_rate": trial.suggest_float("learning_rate", 0.01, 0.15, log=True),
             "num_leaves": trial.suggest_int("num_leaves", 4, 31),
             "min_data_in_leaf": trial.suggest_int("min_data_in_leaf", 20, 200),
             "feature_fraction": trial.suggest_float("feature_fraction", 0.5, 1.0),
             "lambda_l2": trial.suggest_float("lambda_l2", 1e-3, 10, log=True),
             "num_boost_round": trial.suggest_int("num_boost_round", 80, 600)}
        m = make(family, p).fit(Xtr, ytr)
        pv = np.clip(m.predict(Xva), 1e-6, 1 - 1e-6)
        return float(-np.mean(yva * np.log(pv) + (1 - yva) * np.log(1 - pv)))

    st = optuna.create_study(direction="minimize", sampler=optuna.samplers.TPESampler(seed=11))
    st.optimize(obj, n_trials=trials, timeout=budget_s)
    return dict(st.best_params)


def train(payload: dict, code_sha: str, budget_s: float = 240, trials: int = 40) -> dict:
    t0 = time.time()
    hist, X, y, ids, t = _matrix(payload)
    a, b = _split(t)
    Xtr, ytr, Xva, yva, Xte, yte = X[:a], y[:a], X[a:b], y[a:b], X[b:], y[b:]
    elo = make("elo")
    base_te = elo.predict(Xte)
    report = {"rows": int(len(y)), "periods": {
        "train": [_iso(t[0]), _iso(t[a - 1]), int(a)], "validation": [_iso(t[a]), _iso(t[b - 1]), int(b - a)],
        "test": [_iso(t[b]), _iso(t[-1]), int(len(y) - b)]},
        "testStatus": "retrospectivo (lido uma vez); nunca promove modelo",
        "models": {"elo": {"test": metrics(base_te, yte), "validation": metrics(elo.predict(Xva), yva)}}}
    candidates = []
    for fam in FAMILIES_TRAINED:
        if fam.startswith("logreg"):
            best = min(({"C": c} for c in (0.03, 0.1, 0.3, 1.0, 3.0)),
                       key=lambda p: _ll(make(fam, p).fit(Xtr, ytr).predict(Xva), yva))
        else:
            best = _tune_lgbm(Xtr, ytr, Xva, yva, budget_s=max(30.0, (budget_s - (time.time() - t0)) / 2), trials=trials, family=fam)
        # New versions predict with the out-of-fold calibrator (a new config -> a new version string).
        best = {**best, "calib": "oof"}
        # Validation: model fit on train, OOF calibrator fit on train only (no validation label used).
        cal_tr = fit_calibrator(fam, best, Xtr, ytr)[0]
        pva = cal_tr(make(fam, best).fit(Xtr, ytr).predict(Xva))
        # Test (read once, reported only): exactly what production does, i.e. a model fit on
        # train+validation with the OOF calibrator fit on train+validation (quant review round 4).
        cal = fit_calibrator(fam, best, X[:b], y[:b])[0]
        pte = cal(make(fam, best).fit(X[:b], y[:b]).predict(Xte))
        entry = {"params": best, "calibration": {"a": cal.a, "b": cal.b, "mode": "oof"}, "validation": metrics(pva, yva),
                 "vsEloValidation": paired_bootstrap(elo.predict(Xva), pva, yva),
                 "test": metrics(pte, yte), "vsEloTest": paired_bootstrap(base_te, pte, yte)}
        report["models"][fam] = entry
        version = f"{fam.replace('_', '-')}-{dt.datetime.now(dt.timezone.utc):%Y%m%d}-{make(fam, best).config_hash()}"
        candidates.append({"version": version, "family": fam, "params": best, "calibration": entry["calibration"],
                           "metrics": {"validation": entry["validation"], "vsEloValidation": entry["vsEloValidation"],
                                       "test": entry["test"], "vsEloTest": entry["vsEloTest"]},
                           # Registered as challenger only if it beats Elo on VALIDATION; the test set is
                           # reported, never used as a gate (it would be reused daily; quant review round 4).
                           "eligible": entry["vsEloValidation"]["mean"] is not None and entry["vsEloValidation"]["mean"] < 0})
    report["seconds"] = round(time.time() - t0, 1)
    return {"report": report, "candidates": candidates, "codeSha": code_sha, "dataHash": D.data_hash(hist),
            "dataCutoffAt": _iso(max(m.at for m in hist)), "featureNames": FEATURE_NAMES}


def predict(payload: dict, versions: list[dict], horizon_h: float = 26) -> list[dict]:
    """Fit each active version on all scored history (calibrator cross-fitted on
    the last 20%), then forecast upcoming fixtures not yet recorded for it."""
    now = time.time()
    hist = D.finished(payload)
    ups = [m for m in D.upcoming(payload) if now + 60 < m.at <= now + horizon_h * 3600]
    if not ups or not versions:
        return []
    vrs = D.vrs(payload)
    X, y, ids, times, tX, tids = build(hist, targets=ups, vrs=vrs, as_of=now, maps=D.maps(payload))
    X, y, times, tX = np.array(X, dtype=float), np.array(y, dtype=float), np.array(times), np.array(tX, dtype=float)
    # Fit only on fixtures that started at least EMBARGO before now, so data_cutoff_at
    # (recording time - 24h) is exactly what the model saw (quant review round 4).
    keep = (times >= SCORED_FROM) & (times <= now - EMBARGO)
    X, y = X[keep], y[keep]
    done = {(r["match_id"], r["model_version"]) for r in payload.get("recorded", [])}
    out = []
    for v in versions:
        todo = [i for i, mid in enumerate(tids) if (mid, v["version"]) not in done]
        if not todo:
            continue
        cal = fit_calibrator(v["family"], v.get("params"), X, y)[0]
        full = make(v["family"], v.get("params")).fit(X, y)
        p = cal(full.predict(tX[todo]))
        for j, i in enumerate(todo):
            out.append({"match_id": tids[i], "model_version": v["version"], "team1_prob": round(float(p[j]), 6),
                        "data_cutoff_at": _iso(now - EMBARGO), "features": {n: round(float(tX[i][k]), 5) for k, n in enumerate(FEATURE_NAMES)}})
    return out


def fit_calibrator(family: str, params: dict | None, X: np.ndarray, y: np.ndarray, folds: int = 4, start: float = 0.6):
    """Calibrator for a version, plus the (p, y) it was fitted on. Rows are chronological.
    holdout: a model fit on the first 80% predicts the last 20% (previous behaviour).
    oof: expanding window over the last 40% in `folds` blocks; each block is predicted by a
    model fit only on the rows before it, so every calibration point is out of fold and
    no future result informs the calibration (quant review 2026-11-09)."""
    mode = str((params or {}).get("calib", "holdout"))
    n = len(y)
    if mode != "oof":
        cut = int(n * 0.8)
        p = make(family, params).fit(X[:cut], y[:cut]).predict(X[cut:])
        return Calibrator().fit(p, y[cut:]), p, y[cut:]
    edges = [int(n * (start + (1 - start) * k / folds)) for k in range(folds + 1)]
    ps, ys = [], []
    for lo, hi in zip(edges[:-1], edges[1:]):
        if hi <= lo or lo < 10:
            continue
        ps.append(make(family, params).fit(X[:lo], y[:lo]).predict(X[lo:hi]))
        ys.append(y[lo:hi])
    p, yy = np.concatenate(ps), np.concatenate(ys)
    return Calibrator().fit(p, yy), p, yy


def evaluate(payload: dict) -> dict:
    """Prospective champion/challenger comparison on settled shadow forecasts.
    Promotion: same fixtures as the reference, n >= PROMOTE_MIN_N and the
    bootstrap 95% upper bound of the log-loss difference < 0.
    Degradation/rollback: a champion whose recent n >= DEGRADE_MIN_N is
    significantly WORSE than the reference (lower bound > 0).
    The same promotion rule is also applied per model family (see
    _evaluate_families), because daily retraining rotates version strings."""
    ref_version = payload.get("referenceVersion", "elo-series-v1/k24")
    rows = payload.get("settled", [])
    by: dict[str, dict[str, tuple[float, int]]] = {}
    for r in rows:
        by.setdefault(r["model_version"], {})[r["match_id"]] = (float(r["team1_prob"]), 1 if r["team1_won"] else 0)
    ref = by.get(ref_version, {})
    decisions, summary = [], {}
    for v in payload.get("versions", []):
        mine = by.get(v["version"], {})
        common = [k for k in mine if k in ref]
        if not common:
            summary[v["version"]] = {"n": 0}
            continue
        yv = np.array([mine[k][1] for k in common], dtype=float)
        pc = np.array([mine[k][0] for k in common])
        pb = np.array([ref[k][0] for k in common])
        bs = paired_bootstrap(pb, pc, yv)
        summary[v["version"]] = {"n": len(common), "model": metrics(pc, yv), "reference": metrics(pb, yv), "vsReference": bs}
        if v["status"] == "challenger" and bs["n"] >= PROMOTE_MIN_N and bs["hi95"] is not None and bs["hi95"] < 0:
            decisions.append({"version": v["version"], "to": "champion", "reason": f"prospectivo n={bs['n']}, Δlogloss {bs['mean']} (IC95 {bs['lo95']}..{bs['hi95']})"})
        if v["status"] == "champion" and bs["n"] >= DEGRADE_MIN_N and bs["lo95"] is not None and bs["lo95"] > 0:
            decisions.append({"version": v["version"], "to": "retired", "reason": f"degradação: pior que a referência, n={bs['n']}, Δlogloss {bs['mean']}"})
    family_summary, family_decisions = _evaluate_families(payload, rows, ref, any(v["status"] == "champion" for v in payload.get("versions", [])))
    if not any(d["to"] == "champion" for d in decisions):
        decisions.extend(family_decisions)
    return {"referenceVersion": ref_version, "summary": summary, "familySummary": family_summary, "decisions": decisions}


def _latest_rows(rows: list[dict], family_of: dict[str, str]) -> dict[tuple[str, str], dict]:
    best: dict[tuple[str, str], dict] = {}
    for r in rows:
        fam = family_of.get(r["model_version"])
        if not fam:
            continue
        key = (fam, r["match_id"])
        if key not in best or str(r.get("created_at") or "") > str(best[key].get("created_at") or ""):
            best[key] = r
    return best


def family_series(rows: list[dict], family_of: dict[str, str]) -> dict[str, dict[str, tuple[float, int]]]:
    """One prospective forecast per (family, match): the most recently recorded
    one (every row is pre-kickoff, enforced by the shadow_forecasts trigger).
    Outcome-blind, so a family's record is what it actually showed."""
    out: dict[str, dict[str, tuple[float, int]]] = {}
    for (fam, mid), r in _latest_rows(rows, family_of).items():
        out.setdefault(fam, {})[mid] = (float(r["team1_prob"]), 1 if r["team1_won"] else 0)
    return out


def vs_market(series: dict[str, tuple[float, int]], team1_of: dict[str, str], market: dict) -> dict:
    """EVALUATION ONLY (quant review 2026-11-09): log-loss difference of a model vs the
    no-margin Polymarket kickoff price on the same settled fixtures (negative = model
    better), paired bootstrap IC95. Market prices never reach train or predict."""
    ks, pc, pm, yv = [], [], [], []
    for mid, (p, y) in series.items():
        mk = market.get(mid)
        t1 = team1_of.get(mid)
        if not mk or not t1 or mk.get("p1") is None:
            continue
        if t1 == mk.get("team1_id"):
            q = float(mk["p1"])
        elif t1 == mk.get("team2_id"):
            q = 1 - float(mk["p1"])
        else:
            continue
        ks.append(mid); pc.append(p); pm.append(min(max(q, 0.01), 0.99)); yv.append(y)
    if not ks:
        return {"n": 0}
    return paired_bootstrap(np.array(pm), np.array(pc), np.array(yv, dtype=float))


def _evaluate_families(payload: dict, rows: list[dict], ref: dict, has_champion: bool):
    """Daily retraining rotates version strings (2 challengers kept per family),
    so no single version ever reaches PROMOTE_MIN_N. The same prospective rule
    is applied to the family record instead; the family's newest active
    challenger is the one promoted. Only when there is no champion yet."""
    registry = payload.get("mlVersions", [])
    family_of = {v["version"]: v["family"] for v in registry}
    series = family_series(rows, family_of)
    latest = _latest_rows(rows, family_of)
    market = payload.get("marketClose") or {}
    summary, decisions = {}, []
    active = sorted((v for v in payload.get("versions", []) if v.get("status") == "challenger"),
                    key=lambda v: str(v.get("created_at") or ""), reverse=True)
    ranked = []
    for fam, mine in sorted(series.items()):
        common = [k for k in mine if k in ref]
        if not common:
            summary[fam] = {"n": 0}
            continue
        yv = np.array([mine[k][1] for k in common], dtype=float)
        pc = np.array([mine[k][0] for k in common])
        pb = np.array([ref[k][0] for k in common])
        bs = paired_bootstrap(pb, pc, yv)
        team1_of = {mid: str(latest[(fam, mid)].get("team1_id") or "") for mid in mine}
        summary[fam] = {"n": len(common), "model": metrics(pc, yv), "reference": metrics(pb, yv), "vsReference": bs,
                        "vsMarket": vs_market(mine, team1_of, market)}
        if bs["n"] >= PROMOTE_MIN_N and bs["hi95"] is not None and bs["hi95"] < 0:
            ranked.append((bs["mean"], fam, bs))
    if not has_champion and ranked:
        _, fam, bs = min(ranked)
        newest = next((v for v in active if v.get("family") == fam), None)
        if newest:
            decisions.append({"version": newest["version"], "family": fam, "to": "champion",
                              "reason": f"família {fam}, prospectivo n={bs['n']}, Δlogloss {bs['mean']} (IC95 {bs['lo95']}..{bs['hi95']})"})
    return summary, decisions


def _ll(p, y):
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))


def _iso(t: float) -> str:
    return dt.datetime.fromtimestamp(float(t), dt.timezone.utc).isoformat().replace("+00:00", "Z")
