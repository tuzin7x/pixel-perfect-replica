"""Heavy feature and structure search (research only; pre-registered 2026-11-11 in the diário).

What it does, in stages, on the owner's self-hosted runner:
  S0 baselines     the current v1 / v2 column sets
  S1 Elo variant   one of 18 rating variants added to the base columns
  S2 groups        greedy forward selection of feature groups
  S3 prune         drop a selected group when removing it does not hurt
  S4 single pairs  greedy forward selection of the columns still unused
  S5 tuning        hyperparameters of the chosen column set
  S6 blend         average of the best linear and the best tree model
  FINAL            the LOCKED last 15% of the history, read once

Guarantees (owner, 2026-11-11):
  * leakage: every score is an expanding-window walk-forward (models see only earlier rows, 24 h
    label embargo); the search never touches the locked 15%; odds are joined only in FINAL;
  * budget: a TOTAL compute budget across all blocks (default 8 h); a block stops itself after
    about 105 minutes so the normal ML jobs can run in between;
  * checkpoints: the state file is rewritten atomically after EVERY finished experiment and a
    restarted block skips whatever is already done;
  * production: nothing here registers, promotes or predicts; the only output is a report.
"""
from __future__ import annotations

import hashlib
import json
import multiprocessing as mp
import os
import subprocess
import time
from concurrent.futures import ProcessPoolExecutor, as_completed

import numpy as np

from . import data as D
from .features import EMBARGO, FEATURE_NAMES, FEATURES_V1, build
from .features_v3 import build_extra, group_columns, swap_matrix
from .models import EPS, Calibrator, metrics, paired_bootstrap
from .pipeline import SCORED_FROM, _iso

SEARCH_ID = "v3-2026-11-11"
LOCK_SHARE = 0.15            # the last 15% of the scored rows: locked until FINAL
DEV_START = 0.5              # share of the dev rows that only trains
DEV_FOLDS = 8
FINAL_FOLDS = 5
MIN_DELTA = 0.0003           # log loss a step must gain to be accepted
TOTAL_BUDGET_S = 8 * 3600.0
BLOCK_S = 105 * 60.0
FINAL_RESERVE_S = 25 * 60.0
MONITOR_EVERY_S = 600.0
B_FINAL = 20_000
MIN_BETS = 100               # below this a simulated return is reported as too small a sample
SEED = 20261111
LOGREG_C = (0.01, 0.03, 0.1, 0.3, 1.0, 3.0, 10.0)
LGBM_BASE = {"learning_rate": 0.05, "num_leaves": 8, "min_data_in_leaf": 100, "feature_fraction": 0.8, "lambda_l2": 1.0, "num_boost_round": 300}

_DATA: dict = {}  # filled before the pool forks: X, y, t, names


# ----------------------------------------------------------------------------- models

def _fit_predict(family: str, params: dict, cols: list[int], names: list[str], Xtr, ytr, Xte) -> np.ndarray:
    """Symmetric fit (each row and its mirror) and orientation-averaged probability."""
    sub = [names[i] for i in cols]
    A, B = Xtr[:, cols], Xte[:, cols]
    Atr = np.vstack([A, swap_matrix(A, sub)])
    ytr2 = np.concatenate([ytr, 1 - ytr])
    Bs = swap_matrix(B, sub)
    if family == "logreg":
        from sklearn.linear_model import LogisticRegression
        from sklearn.pipeline import make_pipeline
        from sklearn.preprocessing import StandardScaler
        m = make_pipeline(StandardScaler(), LogisticRegression(C=float(params.get("C", 0.3)), max_iter=2000)).fit(Atr, ytr2)
        raw = lambda Z: m.predict_proba(Z)[:, 1]
    else:
        import lightgbm as lgb
        p = {"objective": "binary", "verbose": -1, "seed": 7, "deterministic": True, "num_threads": 2, **params}
        rounds = int(p.pop("num_boost_round", 300))
        m = lgb.train(p, lgb.Dataset(Atr, ytr2), num_boost_round=rounds)
        raw = lambda Z: m.predict(Z)
    return 0.5 * (raw(B) + (1 - raw(Bs)))


def _ll(p: np.ndarray, y: np.ndarray) -> float:
    p = np.clip(p, EPS, 1 - EPS)
    return float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))


def fold_edges(lo: int, hi: int, start: float, folds: int) -> list[tuple[int, int]]:
    n = hi - lo
    edges = [lo + int(n * (start + (1 - start) * k / folds)) for k in range(folds + 1)]
    edges[-1] = hi
    return [(a, b) for a, b in zip(edges[:-1], edges[1:]) if b > a]


def train_end(t: np.ndarray, lo: int) -> int:
    """Last usable training row for a block starting at `lo`: its result was known 24 h before."""
    return int(np.searchsorted(t[:lo], t[lo] - EMBARGO, side="left"))


def walk_scores(family: str, params: dict, cols: list[int], blocks: list[tuple[int, int]], calibrate: bool = False) -> np.ndarray:
    """Out-of-sample probabilities for every row of `blocks` (expanding window, 24 h embargo)."""
    X, y, t, names = _DATA["X"], _DATA["y"], _DATA["t"], _DATA["names"]
    out = []
    for lo, hi in blocks:
        tr = train_end(t, lo)
        p = _fit_predict(family, params, cols, names, X[:tr], y[:tr], X[lo:hi])
        if calibrate:
            # Out-of-fold Platt scaling fitted on the training window only (the production procedure).
            ps, ys = [], []
            for a, b in fold_edges(0, tr, 0.6, 4):
                if a < 50:
                    continue
                ps.append(_fit_predict(family, params, cols, names, X[:a], y[:a], X[a:b]))
                ys.append(y[a:b])
            if ps:
                p = Calibrator().fit(np.concatenate(ps), np.concatenate(ys))(p)
        out.append(p)
    return np.concatenate(out)


def _run(exp: dict) -> dict:
    t0 = time.time()
    names, y = _DATA["names"], _DATA["y"]
    cols = [names.index(c) for c in exp["columns"]]
    blocks = [tuple(b) for b in exp["blocks"]]
    p = walk_scores(exp["family"], exp["params"], cols, blocks, calibrate=bool(exp.get("calibrate")))
    lo = blocks[0][0]
    yy = y[lo:lo + len(p)]
    res = {"id": exp["id"], "logloss": round(_ll(p, yy), 6), "n": int(len(p)), "seconds": round(time.time() - t0, 1)}
    if exp.get("keep"):
        res["p"] = [round(float(v), 6) for v in p]
    return res


# ----------------------------------------------------------------------------- state

def exp_id(family: str, params: dict, columns: list[str], tag: str = "") -> str:
    blob = json.dumps({"f": family, "p": params, "c": sorted(columns), "t": tag}, sort_keys=True)
    return hashlib.sha256(blob.encode()).hexdigest()[:16]


def load_state(path: str) -> dict:
    if os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    return {"searchId": SEARCH_ID, "status": "running", "elapsed_s": 0.0, "blocks": 0, "results": {}, "log": [], "monitor": [],
            "decisions": {}, "startedAt": time.time()}


def save_state(path: str, state: dict) -> None:
    state["heartbeat"] = time.time()
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(state, fh)
    os.replace(tmp, path)


def machine_snapshot() -> dict:
    """CPU load, memory, GPU and temperature as far as the runner exposes them."""
    snap: dict = {"at": time.time(), "cpus": os.cpu_count()}
    try:
        snap["load1"] = float(open("/proc/loadavg").read().split()[0])
    except Exception:
        snap["load1"] = None
    try:
        mem = {l.split(":")[0]: int(l.split()[1]) for l in open("/proc/meminfo") if ":" in l}
        snap["memTotalMb"], snap["memAvailableMb"] = mem["MemTotal"] // 1024, mem["MemAvailable"] // 1024
    except Exception:
        snap["memAvailableMb"] = None
    try:
        out = subprocess.run(["nvidia-smi", "--query-gpu=utilization.gpu,memory.used,temperature.gpu", "--format=csv,noheader,nounits"],
                             capture_output=True, text=True, timeout=6)
        u, m, c = [v.strip() for v in out.stdout.strip().split("\n")[0].split(",")]
        snap["gpu"] = {"utilPct": float(u), "memUsedMb": float(m), "tempC": float(c)}
    except Exception:
        snap["gpu"] = None  # not exposed inside the runner (the search does not use the GPU)
    temps = []
    try:
        for z in os.listdir("/sys/class/thermal"):
            f = f"/sys/class/thermal/{z}/temp"
            if z.startswith("thermal_zone") and os.path.exists(f):
                temps.append(int(open(f).read().strip()) / 1000)
    except Exception:
        pass
    snap["cpuTempC"] = max(temps) if temps else None  # WSL usually exposes no CPU sensor
    return snap


class Budget:
    def __init__(self, state: dict, total_s: float, block_s: float):
        self.state, self.total, self.block = state, total_s, block_s
        self.t0 = time.time()
        self.base = float(state.get("elapsed_s", 0.0))

    def elapsed(self) -> float:
        return self.base + (time.time() - self.t0)

    def tick(self) -> None:
        self.state["elapsed_s"] = round(self.elapsed(), 1)

    def search_over(self) -> bool:
        return self.elapsed() >= self.total - FINAL_RESERVE_S

    def block_over(self) -> bool:
        return time.time() - self.t0 >= self.block


class Stop(Exception):
    """Raised to leave the stage loop: the block or the total budget ended."""


# ----------------------------------------------------------------------------- search

class Search:
    def __init__(self, state: dict, state_path: str, budget: Budget, workers: int, names: list[str], dev_blocks, lock_blocks):
        self.s, self.path, self.b, self.workers, self.names = state, state_path, budget, workers, names
        self.dev_blocks, self.lock_blocks = dev_blocks, lock_blocks
        self.last_monitor = 0.0

    def monitor(self, force: bool = False) -> None:
        if force or time.time() - self.last_monitor >= MONITOR_EVERY_S:
            snap = machine_snapshot()
            self.s["monitor"] = (self.s["monitor"] + [snap])[-200:]
            self.last_monitor = time.time()
            gpu = snap.get("gpu")
            print(f"[monitor] carga {snap.get('load1')} de {snap.get('cpus')} nucleos; RAM livre {snap.get('memAvailableMb')} MB; "
                  f"GPU {'%.0f%% %.0f C' % (gpu['utilPct'], gpu['tempC']) if gpu else 'indisponivel'}; "
                  f"temp. CPU {snap.get('cpuTempC') if snap.get('cpuTempC') is not None else 'indisponivel'}", flush=True)
            # Low memory: wait instead of starting more work.
            while (snap.get("memAvailableMb") or 9999) < 600:
                time.sleep(20)
                snap = machine_snapshot()

    def run(self, exps: list[dict], stage: str, force: bool = False) -> dict[str, dict]:
        """Run the experiments not done yet; checkpoint after each. Returns id -> result.
        Unless `force` (FINAL), a block or total-budget limit stops the round: what finished is
        kept, what was still queued is cancelled and redone by the next block."""
        todo = [e for e in exps if e["id"] not in self.s["results"]]
        limit = lambda: (not force) and (self.b.search_over() or self.b.block_over())
        if todo and limit():
            raise Stop()
        heavy = any(e["family"] != "logreg" for e in todo)
        workers = max(1, min(len(todo), self.workers // 2 if heavy else self.workers)) if todo else 1
        def done(e: dict, r: dict) -> None:
            self.s["results"][e["id"]] = {**r, "stage": stage, "family": e["family"], "params": e["params"],
                                          "columns": e["columns"], "label": e.get("label", "")}
            self.b.tick()
            save_state(self.path, self.s)
            self.monitor()

        if todo and self.workers <= 1:
            for e in todo:
                done(e, _run(e))
                if limit():
                    break
        elif todo:
            ctx = mp.get_context("fork")
            stopped = False
            with ProcessPoolExecutor(max_workers=workers, mp_context=ctx) as pool:
                futs = {pool.submit(_run, e): e for e in todo}
                for f in as_completed(futs):
                    if f.cancelled():
                        continue
                    done(futs[f], f.result())
                    if not stopped and limit():
                        stopped = True
                        for g in futs:
                            g.cancel()
        if any(e["id"] not in self.s["results"] for e in exps):
            raise Stop()
        return {e["id"]: self.s["results"][e["id"]] for e in exps}

    def exp(self, family: str, params: dict, columns: list[str], label: str, blocks=None, calibrate: bool = False, keep: bool = False,
            tag: str = "") -> dict:
        return {"id": exp_id(family, params, columns, tag), "family": family, "params": params, "columns": list(columns), "label": label,
                "blocks": [list(b) for b in (blocks or self.dev_blocks)], "calibrate": calibrate, "keep": keep}

    def note(self, text: str) -> None:
        self.s["log"].append(text)
        print("[busca] " + text, flush=True)

    def family_search(self, family: str) -> dict:
        d = self.s["decisions"].setdefault(family, {})
        params = dict(LGBM_BASE) if family == "lgbm" else {"C": 0.3}
        groups = group_columns()
        v1, v2 = list(FEATURES_V1), list(FEATURE_NAMES)
        # S0: baselines. The search always starts from the current v1 columns; the v2 extras
        # (maps, roster changes) compete as groups in S2 like every other family of columns.
        if "base" not in d:
            r = self.run([self.exp(family, params, v1, "base v1"), self.exp(family, params, v2, "base v2")], "S0")
            a, b = list(r.values())
            d["baseV1"], d["baseV2"] = a["logloss"], b["logloss"]
            d["base"] = "v1"
            d["columns"], d["score"] = v1, a["logloss"]
            d["steps"] = [{"stage": "S0", "choice": "base v1", "logloss": d["score"]}]
            self.note(f"{family} S0: v1 {a['logloss']:.5f}, v2 {b['logloss']:.5f}")
            save_state(self.path, self.s)
        # S1: one Elo variant on top of the base.
        if "elo" not in d:
            elo_groups = [g for g in groups if g.startswith("elo:")]
            exps = [self.exp(family, params, d["columns"] + groups[g], g) for g in elo_groups]
            r = self.run(exps, "S1")
            best = min(exps, key=lambda e: r[e["id"]]["logloss"])
            gain = d["score"] - r[best["id"]]["logloss"]
            d["eloTable"] = sorted(((e["label"], r[e["id"]]["logloss"]) for e in exps), key=lambda x: x[1])[:6]
            if gain >= MIN_DELTA:
                d["columns"], d["score"], d["elo"] = best["columns"], r[best["id"]]["logloss"], best["label"]
            else:
                d["elo"] = "nenhuma"
            d["steps"].append({"stage": "S1", "choice": d["elo"], "gain": round(gain, 6), "logloss": d["score"]})
            self.note(f"{family} S1: melhor variante {best['label']} ganho {gain:+.5f} -> {d['elo']}")
            save_state(self.path, self.s)
        # S2: greedy forward selection of groups.
        d.setdefault("groups", [])
        while not d.get("groupsDone"):
            rest = [g for g in groups if not g.startswith("elo:") and g not in d["groups"]]
            if not rest:
                d["groupsDone"] = True
                break
            exps = [self.exp(family, params, d["columns"] + groups[g], "+" + g) for g in rest]
            r = self.run(exps, "S2")
            best = min(exps, key=lambda e: r[e["id"]]["logloss"])
            gain = d["score"] - r[best["id"]]["logloss"]
            if gain < MIN_DELTA:
                d["groupsDone"] = True
                self.note(f"{family} S2: nenhum grupo restante ganha {MIN_DELTA}; melhor era {best['label']} ({gain:+.5f})")
            else:
                g = best["label"][1:]
                d["groups"].append(g)
                d["columns"], d["score"] = best["columns"], r[best["id"]]["logloss"]
                d["steps"].append({"stage": "S2", "choice": "+" + g, "gain": round(gain, 6), "logloss": d["score"]})
                self.note(f"{family} S2: +{g} ganho {gain:+.5f} -> {d['score']:.5f}")
            save_state(self.path, self.s)
        # S3: drop a selected group when the set is not worse without it.
        if "pruned" not in d:
            d["pruned"] = []
            for g in list(d["groups"]):
                without = [c for c in d["columns"] if c not in groups[g]]
                e = self.exp(family, params, without, "-" + g)
                r = self.run([e], "S3")[e["id"]]
                if r["logloss"] <= d["score"]:
                    d["columns"], d["score"] = without, r["logloss"]
                    d["groups"].remove(g)
                    d["pruned"].append(g)
                    d["steps"].append({"stage": "S3", "choice": "-" + g, "logloss": d["score"]})
                    self.note(f"{family} S3: -{g} (sem perda) -> {d['score']:.5f}")
            save_state(self.path, self.s)
        # S4: single column pairs still unused (the cheap family goes further).
        d.setdefault("singles", [])
        rounds = 6
        while len(d["singles"]) < rounds and not d.get("singlesDone"):
            used = set(d["columns"])
            units: dict[str, list[str]] = {}
            for g, cols in groups.items():
                if g.startswith("elo:"):
                    continue
                for c in cols:
                    if c in used:
                        continue
                    stem = c[:-2] if c.endswith(("_a", "_b")) else c
                    units.setdefault(stem, []).append(c)
            if not units:
                d["singlesDone"] = True
                break
            exps = [self.exp(family, params, d["columns"] + cols, "+" + stem) for stem, cols in units.items()]
            r = self.run(exps, "S4")
            best = min(exps, key=lambda e: r[e["id"]]["logloss"])
            gain = d["score"] - r[best["id"]]["logloss"]
            if gain < MIN_DELTA:
                d["singlesDone"] = True
                self.note(f"{family} S4: nenhuma coluna isolada ganha {MIN_DELTA}; melhor era {best['label']} ({gain:+.5f})")
            else:
                d["singles"].append(best["label"][1:])
                d["columns"], d["score"] = best["columns"], r[best["id"]]["logloss"]
                d["steps"].append({"stage": "S4", "choice": best["label"], "gain": round(gain, 6), "logloss": d["score"]})
                self.note(f"{family} S4: {best['label']} ganho {gain:+.5f} -> {d['score']:.5f}")
            save_state(self.path, self.s)
        # S5: hyperparameters of the chosen set.
        if "params" not in d:
            if family == "logreg":
                grid = [{"C": c} for c in LOGREG_C]
            else:
                rng = np.random.default_rng(SEED)
                grid = [dict(LGBM_BASE)]
                for _ in range(int(os.environ.get("SEARCH_LGBM_TRIALS", "150"))):
                    grid.append({"learning_rate": round(float(np.exp(rng.uniform(np.log(0.01), np.log(0.15)))), 4),
                                 "num_leaves": int(rng.integers(4, 32)), "min_data_in_leaf": int(rng.integers(20, 300)),
                                 "feature_fraction": round(float(rng.uniform(0.4, 1.0)), 3),
                                 "lambda_l2": round(float(np.exp(rng.uniform(np.log(1e-3), np.log(30)))), 4),
                                 "num_boost_round": int(rng.integers(80, 700))})
            exps = [self.exp(family, p, d["columns"], "params") for p in grid]
            # The reference in FINAL gets the same tuning effort on the current v1 columns (fair comparison).
            refs = [self.exp(family, p, v1, "ref params") for p in grid]
            r = self.run(exps + refs, "S5")
            d["refParams"] = min(refs, key=lambda e: r[e["id"]]["logloss"])["params"]
            best = min(exps, key=lambda e: r[e["id"]]["logloss"])
            gain = d["score"] - r[best["id"]]["logloss"]
            d["params"] = best["params"] if gain > 0 else params
            d["score"] = min(d["score"], r[best["id"]]["logloss"])
            d["steps"].append({"stage": "S5", "choice": json.dumps(d["params"], sort_keys=True), "gain": round(max(gain, 0.0), 6), "logloss": d["score"]})
            self.note(f"{family} S5: ajuste ganho {max(gain, 0.0):+.5f} -> {d['score']:.5f}")
            save_state(self.path, self.s)
        return d


def _final(search: Search, state: dict, ids: np.ndarray, market_path: str | None) -> dict:
    """The locked rows, read once: walk-forward inside them with every choice frozen."""
    X, y, t, names = _DATA["X"], _DATA["y"], _DATA["t"], _DATA["names"]
    blocks = search.lock_blocks
    lo = blocks[0][0]
    yy = y[lo:]
    dec = state["decisions"]
    ref_params = lambda fam, default: (dec.get(fam) or {}).get("refParams") or default
    cands: list[tuple[str, str, dict, list[str]]] = [
        ("logreg_v1", "logreg", ref_params("logreg", {"C": 0.3}), list(FEATURES_V1)),
        ("lgbm_v1", "lgbm", ref_params("lgbm", dict(LGBM_BASE)), list(FEATURES_V1)),
    ]
    for fam in ("logreg", "lgbm"):
        if fam in dec and "columns" in dec[fam]:
            cands.append((fam + "_v3", fam, dec[fam].get("params") or ({"C": 0.3} if fam == "logreg" else dict(LGBM_BASE)), dec[fam]["columns"]))
    exps = [search.exp(f, p, c, name, blocks=blocks, calibrate=True, keep=True, tag="final") for name, f, p, c in cands]
    res = search.run(exps, "final", force=True)
    preds = {name: np.array(res[e["id"]]["p"]) for (name, *_), e in zip(cands, exps)}
    preds["elo"] = X[lo:, names.index("elo_p")]
    if "logreg_v3" in preds and "lgbm_v3" in preds:
        preds["blend_v3"] = 0.5 * (preds["logreg_v3"] + preds["lgbm_v3"])
    news = [n for n in ("logreg_v3", "lgbm_v3", "blend_v3") if n in preds]
    ref = min(("logreg_v1", "lgbm_v1"), key=lambda n: _ll(preds[n], yy))
    alpha = 0.025 / max(1, len(news))
    out = {"n": int(len(yy)), "from": _iso(t[lo]), "to": _iso(t[-1]), "folds": len(blocks), "reference": ref, "alphaAdj": alpha, "models": {}}
    for name, p in preds.items():
        m = {k: v for k, v in metrics(np.clip(p, EPS, 1 - EPS), yy).items() if k in ("n", "logloss", "brier", "accuracy", "ece", "selective")}
        entry = {"metrics": m, "vsElo": paired_bootstrap(preds["elo"], p, yy, B=B_FINAL, seed=SEED)}
        if name in news:
            entry["vsReference"] = paired_bootstrap(preds[ref], p, yy, B=B_FINAL, seed=SEED, alpha_adj=alpha)
            v = entry["vsReference"]
            # Pre-registered decision: better than the best current family, corrected upper bound below zero.
            entry["passes"] = bool(v["mean"] is not None and v["mean"] < 0 and v.get("hiAdj") is not None and v["hiAdj"] < 0)
        out["models"][name] = entry
    if market_path and os.path.exists(market_path):
        from .roi import load_market, roi_report
        market = load_market(market_path)
        rows = [{"id": str(ids[lo + i]), "at": float(t[lo + i]), "y": int(yy[i]), **{n: float(p[i]) for n, p in preds.items()}} for i in range(len(yy))]
        out["market"] = rep = roi_report(rows, market, list(preds))
        # Market baseline: every model against the pre-kickoff price on the SAME priced fixtures.
        idx = [i for i in range(len(yy)) if str(ids[lo + i]) in market]
        if idx:
            mk = np.array([market[str(ids[lo + i])] for i in idx])
            for name, p in preds.items():
                rep["models"][name]["vsMarket"] = paired_bootstrap(mk, p[idx], yy[idx], B=B_FINAL, seed=SEED)
                # A return measured on few bets is noise: flagged, and never a reason to pick a model.
                for rule in ("value3", "pick60"):
                    rep["models"][name][rule]["enoughBets"] = bool(rep["models"][name][rule]["bets"] >= MIN_BETS)
    return out


def data_audit(X: np.ndarray, names: list[str], t: np.ndarray, lock: int) -> dict:
    """Gaps of the dataset the models are trained on (share of fixtures with each kind of information)."""
    col = lambda n: X[:, names.index(n)]
    both = lambda a, b: (col(a) > 0) & (col(b) > 0)
    parts = {"busca": slice(0, lock), "trancada": slice(lock, len(t))}
    out = {}
    for label, sl in parts.items():
        n = len(t[sl])
        out[label] = {
            "jogos": int(n),
            "rankingValveDosDois": round(float(np.mean(col("vrs_known")[sl])), 4),
            "mapasDosDois": round(float(np.mean(both("log_maps_a", "log_maps_b")[sl])), 4),
            "mapasPeloMenos8DosDois": round(float(np.mean(((col("log_maps_a") >= np.log1p(8)) & (col("log_maps_b") >= np.log1p(8)))[sl])), 4),
            "elencoValveDosDois": round(float(np.mean(((col("roster_changes_a") >= 0) & (col("roster_changes_b") >= 0))[sl])), 4),
            "doisTimesCom10JogosOuMais": round(float(np.mean(((col("log_n_a") >= np.log1p(10)) & (col("log_n_b") >= np.log1p(10)))[sl])), 4),
            "confrontoDiretoAnterior": round(float(np.mean((col("h2hn") > 0)[sl])), 4),
        }
    return out


def _importance(state: dict) -> dict:
    """What moved the score, from the search log itself (gain of each accepted step)."""
    out = {}
    for fam, d in state["decisions"].items():
        out[fam] = {"base": d.get("base"), "elo": d.get("elo"), "groups": d.get("groups"), "pruned": d.get("pruned"),
                    "singles": d.get("singles"), "columns": len(d.get("columns", [])), "devLogloss": d.get("score"),
                    "baseV1": d.get("baseV1"), "steps": d.get("steps"), "eloTable": d.get("eloTable")}
    return out


def run_search(payload: dict, state_dir: str, market_path: str | None = None, total_s: float = TOTAL_BUDGET_S, block_s: float = BLOCK_S,
               workers: int | None = None, families: tuple[str, ...] = ("logreg", "lgbm"), scored_from: float | None = None) -> dict:
    os.makedirs(state_dir, exist_ok=True)
    path = os.path.join(state_dir, "state.json")
    state = load_state(path)
    if state.get("status") == "done":
        return state
    state["blocks"] = int(state.get("blocks", 0)) + 1
    budget = Budget(state, total_s, block_s)
    hist = D.finished(payload)
    Xb, yb, ids, times, *_ = build(hist, vrs=D.vrs(payload), maps=D.maps(payload))
    Xe, extra = build_extra(hist, D.maps(payload))
    X = np.hstack([np.array(Xb, dtype=float), np.array(Xe, dtype=float)])
    names = list(FEATURE_NAMES) + extra
    y, t = np.array(yb, dtype=float), np.array(times)
    keep = t >= (SCORED_FROM if scored_from is None else scored_from)
    X, y, t, ids = X[keep], y[keep], t[keep], np.array(ids)[keep]
    n = len(y)
    lock = int(n * (1 - LOCK_SHARE))
    _DATA.update(X=X, y=y, t=t, names=names)
    dev_blocks = fold_edges(0, lock, DEV_START, DEV_FOLDS)
    lock_blocks = fold_edges(lock, n, 0.0, FINAL_FOLDS)
    state.setdefault("data", {"rows": int(n), "dev": int(lock), "locked": int(n - lock), "columns": len(names),
                              "devFrom": _iso(t[0]), "lockedFrom": _iso(t[lock]), "to": _iso(t[-1]), "dataHash": D.data_hash(hist)})
    # Owner, 2026-11-11: never take the whole notebook. Same default as the walk-forward (6 processes);
    # SEARCH_WORKERS overrides it only when the owner asks for more.
    workers = workers or int(os.environ.get("SEARCH_WORKERS") or max(1, min(6, (os.cpu_count() or 2) - 1)))
    state.setdefault("audit", data_audit(X, names, t, lock))
    search = Search(state, path, budget, workers, names, dev_blocks, lock_blocks)
    search.monitor(force=True)
    save_state(path, state)
    try:
        for fam in families:
            search.family_search(fam)
        state["searchFinished"] = True
    except Stop:
        pass
    budget.tick()
    over = budget.search_over()
    if state.get("searchFinished") or over:
        # FINAL runs once, with whatever the search decided so far.
        if "final" not in state:
            state["final"] = _final(search, state, ids, market_path)
        state["importance"] = _importance(state)
        state["status"] = "done"
        state["stoppedBy"] = "busca completa" if state.get("searchFinished") else "limite total de tempo"
    budget.tick()
    search.monitor(force=True)
    save_state(path, state)
    return state


def report(state: dict) -> dict:
    """The state without the bulky per-experiment predictions."""
    slim = {k: v for k, v in state.items() if k != "results"}
    slim["experiments"] = len(state.get("results", {}))
    slim["byStage"] = {}
    for r in state.get("results", {}).values():
        slim["byStage"][r["stage"]] = slim["byStage"].get(r["stage"], 0) + 1
    return slim


def summary(state: dict) -> str:
    d = state.get("data", {})
    lines = [f"busca {state.get('searchId')}: status {state.get('status')}, {len(state.get('results', {}))} experimentos, "
             f"{state.get('elapsed_s', 0) / 3600:.2f} h usadas, {state.get('blocks')} blocos; "
             f"{d.get('dev')} jogos na busca, {d.get('locked')} trancados"]
    for fam, x in (state.get("importance") or {}).items():
        lines.append(f"{fam}: base {x.get('base')}, elo {x.get('elo')}, grupos {x.get('groups')}, colunas isoladas {x.get('singles')}, "
                     f"{x.get('columns')} colunas, logloss na busca {x.get('baseV1')} -> {x.get('devLogloss')}")
    f = state.get("final")
    if f:
        lines.append(f"PARTE TRANCADA (lida uma vez): {f['n']} jogos de {f['from'][:10]} a {f['to'][:10]}; referencia {f['reference']}")
        for name, m in f["models"].items():
            mt = m["metrics"]
            extra = ""
            if "vsReference" in m:
                v = m["vsReference"]
                extra = (f"  vs {f['reference']} {v['mean']:+.6f} [IC95 {v['lo95']:+.6f}; {v['hi95']:+.6f}] limite corrigido "
                         f"{v.get('hiAdj', float('nan')):+.6f}  {'PASSA' if m.get('passes') else 'nao passa'}")
            lines.append(f"{name:<10} acerto {mt['accuracy']:.4f}  brier {mt['brier']:.5f}  logloss {mt['logloss']:.5f}  vs elo {m['vsElo']['mean']:+.6f}{extra}")
        if "market" in f:
            from .roi import roi_summary
            lines.append(roi_summary(f["market"]))
            for name, m in f["market"]["models"].items():
                v = m.get("vsMarket")
                if v:
                    small = [r for r in ("value3", "pick60") if not m[r].get("enoughBets")]
                    lines.append(f"{name:<10} vs mercado {v['mean']:+.6f} [IC95 {v['lo95']:+.6f}; {v['hi95']:+.6f}]"
                                 + (f"  (amostra pequena de apostas: {', '.join(small)})" if small else ""))
    for label, a in (state.get("audit") or {}).items():
        lines.append(f"dados ({label}, {a['jogos']} jogos): ranking Valve {a['rankingValveDosDois']:.0%}, mapas {a['mapasDosDois']:.0%} "
                     f"(>=8 mapas {a['mapasPeloMenos8DosDois']:.0%}), elenco Valve {a['elencoValveDosDois']:.0%}, "
                     f">=10 jogos {a['doisTimesCom10JogosOuMais']:.0%}, confronto direto {a['confrontoDiretoAnterior']:.0%}")
    mon = state.get("monitor") or []
    if mon:
        loads = [m["load1"] for m in mon if m.get("load1") is not None]
        mems = [m["memAvailableMb"] for m in mon if m.get("memAvailableMb") is not None]
        temps = [m["gpu"]["tempC"] for m in mon if m.get("gpu")]
        lines.append(f"maquina: carga media {np.mean(loads):.1f} (max {max(loads):.1f}) de {mon[-1].get('cpus')} nucleos; RAM livre minima "
                     f"{min(mems) if mems else 'n/d'} MB; GPU {'max %.0f C' % max(temps) if temps else 'indisponivel'}; "
                     f"temp. CPU {'indisponivel no WSL' if all(m.get('cpuTempC') is None for m in mon) else max(m['cpuTempC'] for m in mon if m.get('cpuTempC') is not None)}")
    return "\n".join(lines)
