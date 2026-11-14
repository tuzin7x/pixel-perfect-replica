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
from .models import PIPELINE_REV, Calibrator, make, metrics, paired_bootstrap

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
        best = {**best, "calib": "oof", "rev": PIPELINE_REV}
        # Validation: model fit on train, OOF calibrator fit on train only (no validation label used).
        cal_tr = fit_calibrator(fam, best, Xtr, ytr, times=t[:a])[0]
        pva = cal_tr(make(fam, best).fit(Xtr, ytr).predict(Xva))
        # Test (read once, reported only): exactly what production does, i.e. a model fit on
        # train+validation with the OOF calibrator fit on train+validation (quant review round 4).
        cal = fit_calibrator(fam, best, X[:b], y[:b], times=t[:b])[0]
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
    # Re-audit item 18: what this run needs to be replayed (versions, seeds, threads); the data digest
    # and cutoff travel with every registered version (data_hash, data_cutoff_at) and code_sha.
    from .runtime import repro
    report["repro"] = repro()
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
    by_id = {m.id: m for m in ups}
    vrs = D.vrs(payload)
    X, y, ids, times, tX, tids = build(hist, targets=ups, vrs=vrs, as_of=now, maps=D.maps(payload))
    X, y, times, tX = np.array(X, dtype=float), np.array(y, dtype=float), np.array(times), np.array(tX, dtype=float)
    # Fit only on fixtures that started at least EMBARGO before now, so data_cutoff_at
    # (recording time - 24h) is exactly what the model saw (quant review round 4).
    keep = fit_mask(times, now)
    X, y = X[keep], y[keep]
    done = {(r["match_id"], r["model_version"]) for r in payload.get("recorded", [])}
    out = []
    for v in versions:
        # A version predicts only with the pipeline revision it was trained under: after a
        # PIPELINE_REV bump older versions stop recording instead of forecasting with new
        # behaviour under their old name (quant review round 6).
        if not version_current(v):
            continue
        todo = [i for i, mid in enumerate(tids) if (mid, v["version"]) not in done]
        if not todo:
            continue
        cal = fit_calibrator(v["family"], v.get("params"), X, y, times=times[keep])[0]
        full = make(v["family"], v.get("params")).fit(X, y)
        p = cal(full.predict(tX[todo]))
        for j, i in enumerate(todo):
            out.append({"match_id": tids[i], "model_version": v["version"], "team1_prob": round(float(p[j]), 6),
                        "data_cutoff_at": _iso(now - EMBARGO), "snapshot": snapshot(by_id[tids[i]], now),
                        "features": {n: round(float(tX[i][k]), 5) for k, n in enumerate(FEATURE_NAMES)}})
    return out


def snapshot(m, now: float) -> dict:
    """Identity the probability was computed for (audit A2): team1_prob is P(team1_id wins).
    The server records it only for this pair/format/kickoff and orients only a swap of the same teams."""
    return {"team1_id": m.a, "team2_id": m.b, "format": m.fmt, "scheduled_at": _iso(m.at), "computed_at": _iso(now)}


def version_current(v: dict) -> bool:
    return (v.get("params") or {}).get("rev") == PIPELINE_REV


def skip_reason(registry: list[dict]) -> str | None:
    """Why the family evaluation cannot count anything (fail closed), else None."""
    if not registry:
        return "registro vazio"
    if not any((v.get("params") or {}).get("rev") for v in registry):
        return "registro sem params.rev"
    if not any(version_current(v) for v in registry):
        return f"nenhuma versão da revisão {PIPELINE_REV}"
    return None


#: Family promotion gate (pre-registered 2026-11-09, quant review round 6): 4 families are
#: compared and the record is looked at repeatedly, so a decision is taken only at the
#: chronological checkpoints below, on exactly the first `c` paired fixtures, and needs the
#: one-sided bound at alpha 0.025 / (families x checkpoints) below zero (Bonferroni).
FAMILY_LOOKS = (150, 300, 450)
FAMILY_COUNT = 4
FAMILY_ALPHA = 0.025 / (FAMILY_COUNT * len(FAMILY_LOOKS))
#: Resamples of the corrected bound (quant review round 2): the one-sided quantile sits at
#: 1 - 0.000521, so 2 000 resamples left ~1 draw beyond it; 20 000 leave ~10 and make the
#: decision stable across seeds (tested). Mirrored by PROMOTION_MIN_B in ml-platform.server.ts.
FAMILY_B = 20_000
FAMILY_SEED = 20261105


def family_gate(pairs: list[tuple[float, int, float]], B: int = FAMILY_B, seed: int = FAMILY_SEED) -> dict | None:
    """Pairs in chronological order. Returns the passing checkpoint's bootstrap or None."""
    for c in FAMILY_LOOKS:
        if len(pairs) < c:
            break
        sub = pairs[:c]
        bs = paired_bootstrap(np.array([q for _, _, q in sub]), np.array([p for p, _, _ in sub]),
                              np.array([y for _, y, _ in sub], dtype=float), B=B, seed=seed, alpha_adj=FAMILY_ALPHA)
        if bs["hiAdj"] < 0:
            return {**bs, "look": c, "alpha": FAMILY_ALPHA, "B": B, "seed": seed, "rev": PIPELINE_REV}
    return None


def fit_mask(times: np.ndarray, now: float) -> np.ndarray:
    """Rows a prospective fit may use: scored history that started at least EMBARGO before
    `now`, so data_cutoff_at (now - 24h) is exactly what the model saw."""
    return (times >= SCORED_FROM) & (times <= now - EMBARGO)


def fit_calibrator(family: str, params: dict | None, X: np.ndarray, y: np.ndarray, folds: int = 4, start: float = 0.6,
                   times: np.ndarray | None = None):
    """Calibrator for a version, plus the (p, y) it was fitted on. Rows are chronological.
    holdout: a model fit on the first 80% predicts the last 20% (previous behaviour).
    oof: expanding window over the last 40% in `folds` blocks; each block is predicted by a
    model fit only on the rows before it, so every calibration point is out of fold and
    no future result informs the calibration (quant review 2026-11-09).
    Purge (re-audit F05, 2026-11-14, PIPELINE_REV r5): with `times` (every production call passes
    them) a block's model is fit only on rows that started at least EMBARGO before the block's first
    kickoff, the same 24 h gap every real forecast has (`fit_mask`). Before, the rows just before a
    block were hours old, so the calibration points were better informed than any production forecast."""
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
        fit_hi = lo if times is None else int(np.searchsorted(times[:lo], times[lo] - EMBARGO, side="right"))
        if fit_hi < 10:
            continue
        ps.append(make(family, params).fit(X[:fit_hi], y[:fit_hi]).predict(X[lo:hi]))
        ys.append(y[lo:hi])
    p, yy = np.concatenate(ps), np.concatenate(ys)
    return Calibrator().fit(p, yy), p, yy


def evaluate(payload: dict) -> dict:
    """Prospective champion/challenger comparison on settled shadow forecasts.
    Promotion happens ONLY per model family (_evaluate_families; quant review round 2):
    same fixtures as the reference, only forecasts of the current PIPELINE_REV, decided
    only at the checkpoints FAMILY_LOOKS on the first c paired fixtures, with the
    Bonferroni-corrected one-sided bootstrap bound of the log-loss difference < 0
    (family_gate), and only while there is no champion (never champion -> champion).
    Per-version records are reported, never promote (a second, uncorrected look).
    Degradation/rollback: a champion whose n >= DEGRADE_MIN_N is significantly WORSE
    than the reference (lower bound > 0)."""
    ref_version = payload.get("referenceVersion", "elo-series-v1/k24")
    rows = payload.get("settled", [])
    by_row: dict[str, dict[str, dict]] = {}
    for r in rows:
        by_row.setdefault(r["model_version"], {})[r["match_id"]] = r
    ref_rows = by_row.get(ref_version, {})
    decisions, summary = [], {}
    for v in payload.get("versions", []):
        mine_rows = by_row.get(v["version"], {})
        pairs = paired_rows(mine_rows, ref_rows)
        if not pairs:
            summary[v["version"]] = {"n": 0}
            continue
        yv = np.array([y for _, y, _ in pairs], dtype=float)
        pc = np.array([p for p, _, _ in pairs])
        pb = np.array([q for _, _, q in pairs])
        bs = paired_bootstrap(pb, pc, yv)
        summary[v["version"]] = {"n": len(pairs), "model": metrics(pc, yv), "reference": metrics(pb, yv), "vsReference": bs,
                                 "promotion": "desligada por versão: só a família promove"}
        if v["status"] == "champion" and bs["n"] >= DEGRADE_MIN_N and bs["lo95"] is not None and bs["lo95"] > 0:
            decisions.append({"version": v["version"], "to": "retired", "reason": f"degradação: pior que a referência, n={bs['n']}, Δlogloss {bs['mean']}"})
    family_summary, family_decisions = _evaluate_families(payload, rows, any(v["status"] == "champion" for v in payload.get("versions", [])))
    decisions.extend(family_decisions)
    return {"referenceVersion": ref_version, "summary": summary, "familySummary": family_summary, "decisions": decisions}


def _first_rows(rows: list[dict], family_of: dict[str, str]) -> dict[tuple[str, str], dict]:
    """Per (family, match), the FIRST forecast recorded (the one the ML pick uses, policy p4)."""
    best: dict[tuple[str, str], dict] = {}
    for r in rows:
        fam = family_of.get(r["model_version"])
        if not fam:
            continue
        key = (fam, r["match_id"])
        at = str(r.get("created_at") or "")
        cur = str(best[key].get("created_at") or "") if key in best else None
        if cur is None or at < cur or (at == cur and r["model_version"] < best[key]["model_version"]):
            best[key] = r
    return best


def family_series(rows: list[dict], family_of: dict[str, str]) -> dict[str, dict[str, tuple[float, int]]]:
    """One prospective forecast per (family, match): the FIRST one recorded before kickoff
    (every row is pre-kickoff, enforced by the shadow_forecasts trigger), i.e. the same
    forecast the ML pick uses (policy p4; quant review round 5). Outcome-blind."""
    out: dict[str, dict[str, tuple[float, int]]] = {}
    for (fam, mid), r in _first_rows(rows, family_of).items():
        out.setdefault(fam, {})[mid] = (float(r["team1_prob"]), 1 if r["team1_won"] else 0)
    return out


def orient_prob(p: float, row_t1, row_t2, t1, t2):
    """p (for row_t1) re-expressed for team t1; None when the pairings differ.
    Rows without team ids (legacy payloads) are assumed to share the orientation."""
    if not row_t1 or not t1:
        return p
    if row_t1 == t1 and (not row_t2 or not t2 or row_t2 == t2):
        return p
    if row_t1 == t2 and (not row_t2 or not t1 or row_t2 == t1):
        return 1 - p
    return None


def paired_rows(mine: dict[str, dict], ref: dict[str, dict]) -> list[tuple[float, int, float]]:
    """(model p, model y, reference p oriented to the model's team1) per common fixture
    (quant review round 5: the Elo row of one fixture had the teams swapped).
    Ordered by when the pair's result became known (the later settled_at of the two rows,
    then match id), so a late settlement is appended at the end and never changes the
    "first c pairs" a promotion checkpoint was decided on (quant review round 6)."""
    out = []
    for k, r in mine.items():
        rr = ref.get(k)
        if rr is None:
            continue
        q = orient_prob(float(rr["team1_prob"]), rr.get("team1_id"), rr.get("team2_id"), r.get("team1_id"), r.get("team2_id"))
        if q is None:
            continue
        known = max(str(r.get("settled_at") or ""), str(rr.get("settled_at") or ""))
        out.append((known, str(k), (float(r["team1_prob"]), 1 if r["team1_won"] else 0, q)))
    return [x for _, _, x in sorted(out, key=lambda t: (t[0], t[1]))]


def vs_market(series: dict[str, tuple[float, int]], team1_of: dict[str, str], market: dict) -> dict:
    """EVALUATION ONLY (quant review 2026-11-09): log-loss difference of a model vs the
    no-margin Polymarket closing price (`marketClose`, engine/market-close.ts) on the same settled fixtures (negative = model
    better), paired bootstrap IC95. Market prices never reach train or predict."""
    ks, pc, pm, yv = [], [], [], []
    sources: dict[str, int] = {}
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
        src = str(mk.get("source") or "unknown")
        sources[src] = sources.get(src, 0) + 1
    if not ks:
        return {"n": 0}
    # Close = last tradeable tick before the real start; "snapshot_t30" = labelled fallback (engine/market-close.ts).
    return {**paired_bootstrap(np.array(pm), np.array(pc), np.array(yv, dtype=float)), "sources": sources}


def _evaluate_families(payload: dict, rows: list[dict], has_champion: bool):
    """Daily retraining rotates version strings (2 challengers kept per family),
    so no single version ever reaches PROMOTE_MIN_N. The same prospective rule
    is applied to the family record instead; the family's newest active
    challenger is the one promoted. Only when there is no champion yet."""
    registry = payload.get("mlVersions", [])
    # Only versions of the current pipeline revision (quant review round 2): after a PIPELINE_REV
    # bump the record, and its checkpoints 150/300/450, restart at the first forecast of the new
    # revision. A registry row without params (legacy payload) never counts (fail closed).
    family_of = {v["version"]: v["family"] for v in registry if version_current(v)}
    other_rev = {v["version"] for v in registry if not version_current(v)}
    skipped = skip_reason(registry)
    if skipped:
        # An empty summary looked like "nothing settled yet"; say why nothing was evaluated.
        return {"_skipped": skipped}, []
    series = family_series(rows, family_of)
    latest = _first_rows(rows, family_of)
    market = payload.get("marketClose") or {}
    ref_rows = {r["match_id"]: r for r in rows if r["model_version"] == payload.get("referenceVersion", "elo-series-v1/k24")}
    fam_versions: dict[str, set] = {}
    for v in registry:
        fam_versions.setdefault(v["family"], set()).add(v["version"])
    summary, decisions = {}, []
    active = sorted((v for v in payload.get("versions", []) if v.get("status") == "challenger"),
                    key=lambda v: str(v.get("created_at") or ""), reverse=True)
    ranked = []
    for fam, mine in sorted(series.items()):
        pairs = paired_rows({mid: latest[(fam, mid)] for mid in mine}, ref_rows)
        if not pairs:
            summary[fam] = {"n": 0}
            continue
        yv = np.array([y for _, y, _ in pairs], dtype=float)
        pc = np.array([p for p, _, _ in pairs])
        pb = np.array([q for _, _, q in pairs])
        bs = paired_bootstrap(pb, pc, yv)
        team1_of = {mid: str(latest[(fam, mid)].get("team1_id") or "") for mid in mine}
        summary[fam] = {"n": len(pairs), "model": metrics(pc, yv), "reference": metrics(pb, yv), "vsReference": bs,
                        "vsMarket": vs_market(mine, team1_of, market), "rev": PIPELINE_REV,
                        "excludedOtherRev": sum(1 for r in rows if r["model_version"] in other_rev and r["model_version"] in fam_versions.get(fam, ()))}
        gate = family_gate(pairs)
        summary[fam]["gate"] = gate or {"look": None, "alpha": FAMILY_ALPHA, "looks": list(FAMILY_LOOKS), "B": FAMILY_B, "rev": PIPELINE_REV}
        if gate is not None:
            ranked.append((gate["mean"], fam, gate))
    if not has_champion and ranked:
        _, fam, g = min(ranked)
        newest = next((v for v in active if v.get("family") == fam and version_current(v)), None)
        if newest:
            decisions.append({"version": newest["version"], "family": fam, "to": "champion",
                              "reason": f"família {fam}, prospectivo n={g['n']} (checkpoint {g['look']}), Δlogloss {g['mean']} (limite corrigido {g['hiAdj']} < 0)"})
    return summary, decisions


def _ll(p, y):
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))


def _iso(t: float) -> str:
    return dt.datetime.fromtimestamp(float(t), dt.timezone.utc).isoformat().replace("+00:00", "Z")
