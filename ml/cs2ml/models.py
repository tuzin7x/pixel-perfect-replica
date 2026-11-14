"""Model families, metrics, calibration and the paired bootstrap.

Families (all predict P(team listed first wins the series)):
- elo:    the production fixed Elo K=24 probability (reference/champion).
- logreg: standardized logistic regression on FEATURE_NAMES.
- lgbm:   LightGBM, hyperparameters chosen by Optuna on validation log loss.
Training rows are symmetrized (each series also seen with sides swapped) and
predictions are averaged over both orientations, so side order carries no signal.
"""
from __future__ import annotations

import hashlib
import json
import math

import numpy as np

from .features import FEATURE_NAMES, FEATURES_V1

EPS = 1e-6


def logloss(p: np.ndarray, y: np.ndarray) -> float:
    p = np.clip(p, EPS, 1 - EPS)
    return float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))


def brier(p: np.ndarray, y: np.ndarray) -> float:
    return float(np.mean((p - y) ** 2))


def accuracy(p: np.ndarray, y: np.ndarray) -> float:
    return float(np.mean((p >= 0.5) == (y == 1)))


def ece(p: np.ndarray, y: np.ndarray, bins: int = 10) -> float:
    idx = np.minimum((p * bins).astype(int), bins - 1)
    total = 0.0
    for b in range(bins):
        m = idx == b
        if m.any():
            total += m.mean() * abs(p[m].mean() - y[m].mean())
    return float(total)


def reliability(p: np.ndarray, y: np.ndarray, bins: int = 10) -> list[dict]:
    idx = np.minimum((p * bins).astype(int), bins - 1)
    out = []
    for b in range(bins):
        m = idx == b
        if m.sum() >= 5:
            out.append({"bin": b, "n": int(m.sum()), "pred": round(float(p[m].mean()), 4), "obs": round(float(y[m].mean()), 4)})
    return out


def metrics(p: np.ndarray, y: np.ndarray) -> dict:
    conf = np.maximum(p, 1 - p)
    sel = {}
    for t in (0.6, 0.65, 0.7):
        m = conf >= t
        sel[str(t)] = {"n": int(m.sum()), "acc": round(float(np.mean((p[m] >= 0.5) == (y[m] == 1))), 4) if m.any() else None}
    return {"n": int(len(y)), "logloss": round(logloss(p, y), 5), "brier": round(brier(p, y), 5),
            "accuracy": round(accuracy(p, y), 4), "ece": round(ece(p, y), 4), "selective": sel,
            "reliability": reliability(p, y)}


def paired_bootstrap(base: np.ndarray, cand: np.ndarray, y: np.ndarray, B: int = 2000, seed: int = 20261105,
                     alpha_adj: float | None = None) -> dict:
    """Per-match log-loss difference cand - base; negative = candidate better."""
    lb = -(y * np.log(np.clip(base, EPS, 1 - EPS)) + (1 - y) * np.log(np.clip(1 - base, EPS, 1 - EPS)))
    lc = -(y * np.log(np.clip(cand, EPS, 1 - EPS)) + (1 - y) * np.log(np.clip(1 - cand, EPS, 1 - EPS)))
    d = lc - lb
    rng = np.random.default_rng(seed)
    n = len(d)
    if n == 0:
        return {"n": 0, "mean": None, "lo95": None, "hi95": None}
    # Vectorised in blocks (B can be 20 000 for the promotion gate; quant review round 2).
    means = np.empty(B)
    step = max(1, min(B, 2_000_000 // max(1, n)))
    for lo in range(0, B, step):
        hi = min(B, lo + step)
        means[lo:hi] = d[rng.integers(0, n, (hi - lo, n))].mean(axis=1)
    out = {"n": n, "mean": round(float(d.mean()), 6), "lo95": round(float(np.quantile(means, 0.025)), 6),
           "hi95": round(float(np.quantile(means, 0.975)), 6)}
    if alpha_adj is not None:
        # One-sided upper bound at the multiplicity-corrected level (families x looks).
        out["hiAdj"] = round(float(np.quantile(means, 1 - alpha_adj)), 6)
    return out


def symmetrize(X: np.ndarray, y: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Swap sides: probability features become 1-p, paired features swap, diffs negate."""
    S = X.copy()
    col = {n: i for i, n in enumerate(FEATURE_NAMES)}
    for n in ("elo_p", "tier_elo_p"):
        S[:, col[n]] = 1 - X[:, col[n]]
    for n in ("elo_diff", "h2h_diff", "map_pool_edge"):
        S[:, col[n]] = -X[:, col[n]]
    for a, b in (("log_n_a", "log_n_b"), ("recent90_a", "recent90_b"), ("form10_a", "form10_b"),
                 ("rest_days_a", "rest_days_b"), ("vrs_log_rank_a", "vrs_log_rank_b"),
                 ("map_wr_a", "map_wr_b"), ("log_maps_a", "log_maps_b"), ("roster_changes_a", "roster_changes_b")):
        S[:, col[a]], S[:, col[b]] = X[:, col[b]], X[:, col[a]]
    return np.vstack([X, S]), np.concatenate([y, 1 - y])


def _swapped(X: np.ndarray) -> np.ndarray:
    return symmetrize(X, np.zeros(len(X)))[0][len(X):]


#: Bump whenever fitting/prediction behaviour changes, so the same params never name two
#: behaviours (quant review round 5). r2 = 24h fit cut in predict + OOF test/validation gate;
#: r3 = map/VRS features of prospective targets embargoed 24h from the recording time.
#: The rev is stored in the version's params; predict skips versions of another rev.
#: r4 = symmetric calibrator (audit A4, 2026-11-13): the Platt intercept made P(A,B)+P(B,A) != 1
#: after an orientation-averaged model (p=0.60 and p=0.40 could both become 0.70).
#: r5 = purged calibrator (re-audit F05, 2026-11-14): each out-of-fold block is fit only on rows
#: started >= 24 h before it, the gap of a real forecast; prospective features use only facts
#: already fetched at the recording time (no change in production, enforced for replays).
#: r6 = complete history (incident 2026-11-14): r5 versions were trained and forecast on a dataset that
#: kept the OLDEST 40 000 finished rows (nothing after ~2026-05-22); the read is now the whole history
#: since 2023-08-07 or an error, and prospective modes refuse a stale history (data.history_problem).
PIPELINE_REV = "r6-2026-11-14"


class Calibrator:
    """Symmetric calibration on the logit (audit A4, r4): z' = a*z with a >= 0 and NO intercept,
    fitted on the calibration points in both orientations ((p, y) and (1-p, 1-y)), so a calibrated
    forecast stays complementary: c(1-p) = 1 - c(p). Chosen against the identity (a = 1) on the
    same out-of-fold points: the slope is kept only if it lowers their log loss. The old 2-parameter
    Platt fit (slope + intercept) is gone: its intercept is a slot bias."""

    def __init__(self, a: float = 1.0, b: float = 0.0):
        self.a, self.b = a, b
        self.choice = "identity"

    def fit(self, p: np.ndarray, y: np.ndarray) -> "Calibrator":
        p = np.clip(np.asarray(p, dtype=float), EPS, 1 - EPS)
        y = np.asarray(y, dtype=float)
        if len(p) < 20:
            self.a, self.b, self.choice = 1.0, 0.0, "identity"
            return self
        z = np.log(p / (1 - p))
        zz, yy = np.concatenate([z, -z]), np.concatenate([y, 1 - y])
        # 1-D convex problem: Newton on the slope only (no intercept), from a = 1.
        a = 1.0
        for _ in range(50):
            q = 1 / (1 + np.exp(-a * zz))
            g, h = np.sum((q - yy) * zz), np.sum(q * (1 - q) * zz * zz) + 1e-9
            step = g / h
            a = max(0.0, a - step)
            if abs(step) < 1e-10:
                break
        def ll(slope: float) -> float:
            q = np.clip(1 / (1 + np.exp(-slope * zz)), EPS, 1 - EPS)
            return float(-np.mean(yy * np.log(q) + (1 - yy) * np.log(1 - q)))
        if ll(a) < ll(1.0):
            self.a, self.b, self.choice = float(a), 0.0, "symmetric_slope"
        else:
            self.a, self.b, self.choice = 1.0, 0.0, "identity"
        return self

    def __call__(self, p: np.ndarray) -> np.ndarray:
        z = np.log(np.clip(p, EPS, 1 - EPS) / np.clip(1 - p, EPS, 1 - EPS))
        return 1 / (1 + np.exp(-(self.a * z + self.b)))


V1_IDX = [FEATURE_NAMES.index(n) for n in FEATURES_V1]


class Model:
    family = "base"
    #: column subset of FEATURE_NAMES this family uses (None = all)
    columns: list[int] | None = None

    def __init__(self, params: dict | None = None):
        p = dict(params or {})
        # Calibration mode is a version property, not a learner hyperparameter
        # (quant review 2026-11-09): "holdout" = Platt on the last 20% of a model fit
        # on the first 80%; "oof" = Platt on out-of-fold, expanding-window predictions.
        self.calib = str(p.pop("calib", "holdout"))
        self.rev = p.pop("rev", None)
        self.params = p

    def fit(self, X: np.ndarray, y: np.ndarray) -> "Model":
        return self

    def raw(self, X: np.ndarray) -> np.ndarray:
        raise NotImplementedError

    def cols(self, X: np.ndarray) -> np.ndarray:
        return X if self.columns is None else X[:, self.columns]

    def predict(self, X: np.ndarray) -> np.ndarray:
        """Orientation-averaged probability (X always has every FEATURE_NAMES column)."""
        return 0.5 * (self.raw(X) + (1 - self.raw(_swapped(X))))

    def config_hash(self) -> str:
        cfg = {"f": self.family, "p": self.params} if self.calib == "holdout" else {"f": self.family, "p": self.params, "c": self.calib, "rev": self.rev or PIPELINE_REV}
        return hashlib.sha256(json.dumps(cfg, sort_keys=True).encode()).hexdigest()[:8]


class EloModel(Model):
    family = "elo"

    def raw(self, X: np.ndarray) -> np.ndarray:
        return X[:, FEATURE_NAMES.index("elo_p")]


class LogRegModel(Model):
    family = "logreg"
    columns = V1_IDX

    def fit(self, X, y):
        from sklearn.linear_model import LogisticRegression
        from sklearn.pipeline import make_pipeline
        from sklearn.preprocessing import StandardScaler
        Xs, ys = symmetrize(X, y)
        self.m = make_pipeline(StandardScaler(), LogisticRegression(C=self.params.get("C", 0.3), max_iter=2000)).fit(self.cols(Xs), ys)
        return self

    def raw(self, X):
        return self.m.predict_proba(self.cols(X))[:, 1]


class LgbmModel(Model):
    family = "lgbm"
    columns = V1_IDX

    def fit(self, X, y):
        import lightgbm as lgb
        Xs, ys = symmetrize(X, y)
        p = {"objective": "binary", "verbose": -1, "seed": 7, "deterministic": True, "num_threads": 2, **self.params}
        rounds = int(p.pop("num_boost_round", 300))
        self.m = lgb.train(p, lgb.Dataset(self.cols(Xs), ys), num_boost_round=rounds)
        return self

    def raw(self, X):
        return self.m.predict(self.cols(X))


class LogRegV2Model(LogRegModel):
    """Logistic regression with map (90d, Liquipedia) and VRS roster-change features."""
    family = "logreg_v2"
    columns = None


class LgbmV2Model(LgbmModel):
    """LightGBM with map (90d, Liquipedia) and VRS roster-change features."""
    family = "lgbm_v2"
    columns = None


FAMILIES = {"elo": EloModel, "logreg": LogRegModel, "lgbm": LgbmModel, "logreg_v2": LogRegV2Model, "lgbm_v2": LgbmV2Model}


def make(family: str, params: dict | None = None) -> Model:
    return FAMILIES[family](params)
