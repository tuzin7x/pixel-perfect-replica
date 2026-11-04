"""Offline challenger lab. NEVER writes to production or promotes a model.

Input CSV must contain one row per FINISHED match with strictly as-of
features computed from games that were available >=24h before kickoff.
Columns: match_id,scheduled_at,team1_id,team2_id,team1_win,elo_prob,
elo_diff,form_diff,team1_games,team2_games.
All timestamps ISO 8601 UTC. No odds or postmatch statistics as features.
"""
from __future__ import annotations
import argparse
import csv
import json
import math
from datetime import datetime, timezone
from pathlib import Path

FEATURES = ("elo_diff", "form_diff", "team1_games", "team2_games")
REQUIRED = ("match_id", "scheduled_at", "team1_id", "team2_id", "team1_win", "elo_prob", *FEATURES)


def load_rows(path: Path) -> list[dict]:
    rows = []
    seen = set()
    with path.open(newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        if not reader.fieldnames or any(k not in reader.fieldnames for k in REQUIRED):
            raise ValueError("Missing required CSV columns: " + ", ".join(REQUIRED))
        for raw in reader:
            match_id = raw["match_id"]
            if not match_id or match_id in seen:
                raise ValueError("Missing or duplicate match_id")
            seen.add(match_id)
            stamp = datetime.fromisoformat(raw["scheduled_at"].replace("Z", "+00:00"))
            if stamp.tzinfo is None:
                raise ValueError("scheduled_at must include timezone")
            stamp = stamp.astimezone(timezone.utc)
            outcome = int(raw["team1_win"])
            if outcome not in (0, 1):
                raise ValueError("team1_win must be 0 or 1")
            p = float(raw["elo_prob"])
            if not math.isfinite(p) or not 0 < p < 1:
                raise ValueError("elo_prob must be in (0,1)")
            features = [float(raw[k]) for k in FEATURES]
            if any(not math.isfinite(v) for v in features):
                raise ValueError("Nonfinite feature")
            if raw["team1_id"] == raw["team2_id"]:
                raise ValueError("Fixture cannot play itself")
            rows.append({"id": match_id, "time": stamp, "y": outcome, "elo": p, "x": features})
    rows.sort(key=lambda r: (r["time"], r["id"]))
    return rows


def chronological_splits(rows: list[dict]):
    """60/20/20 with 24-hour purging at each split boundary."""
    n = len(rows)
    if n < 300:
        raise ValueError("Need >=300 finished matches for a useful initial challenger test")
    a, b = int(n * .6), int(n * .8)
    cutoff_val = rows[a]["time"].timestamp()
    cutoff_test = rows[b]["time"].timestamp()
    embargo = 24 * 3600
    train = [r for r in rows[:a] if r["time"].timestamp() <= cutoff_val - embargo]
    val = [r for r in rows[a:b] if r["time"].timestamp() <= cutoff_test - embargo]
    test = rows[b:]
    if min(len(train), len(val), len(test)) < 50:
        raise ValueError("Chronological embargo left insufficient data")
    return train, val, test


def metrics(y, p):
    p = [max(1e-6, min(1 - 1e-6, float(v))) for v in p]
    return {
        "n": len(y),
        "brier": sum((v - t) ** 2 for t, v in zip(y, p)) / len(y),
        "log_loss": -sum(t * math.log(v) + (1 - t) * math.log(1 - v) for t, v in zip(y, p)) / len(y),
        "accuracy": sum((v >= .5) == bool(t) for t, v in zip(y, p)) / len(y),
    }


def run(path: Path, output: Path):
    try:
        from sklearn.linear_model import LogisticRegression
        from sklearn.preprocessing import StandardScaler
        from sklearn.pipeline import make_pipeline
        from lightgbm import LGBMClassifier
        from catboost import CatBoostClassifier
    except ImportError as exc:
        raise RuntimeError("Install python challenger dependencies from requirements.txt") from exc
    rows = load_rows(path)
    train, val, test = chronological_splits(rows)
    x_train = [r["x"] for r in train]
    y_train = [r["y"] for r in train]
    if len(set(y_train)) < 2:
        raise ValueError("Training data needs both outcomes")
    x_val = [r["x"] for r in val]
    y_val = [r["y"] for r in val]
    x_test = [r["x"] for r in test]
    y_test = [r["y"] for r in test]
    models = {
        "logistic": make_pipeline(StandardScaler(), LogisticRegression(max_iter=1000, random_state=7)),
        "lightgbm": LGBMClassifier(n_estimators=180, learning_rate=.035, num_leaves=12, max_depth=4,
                                   min_child_samples=30, verbosity=-1, random_state=7, n_jobs=1),
        "catboost": CatBoostClassifier(iterations=180, depth=4, learning_rate=.035,
                                       loss_function="Logloss", verbose=False, random_seed=7,
                                       thread_count=1),
    }
    # Pick the candidate only on validation. Test is touched once, afterward.
    validation = {}
    for name, model in models.items():
        model.fit(x_train, y_train)
        validation[name] = metrics(y_val, model.predict_proba(x_val)[:, 1])
    winner = min(validation, key=lambda name: (validation[name]["brier"], validation[name]["log_loss"]))
    chosen = models[winner]
    # No refit on validation before holdout: preserve the untouched test audit.
    holdout = metrics(y_test, chosen.predict_proba(x_test)[:, 1])
    elo = metrics(y_test, [r["elo"] for r in test])
    eligible = (
        len(test) >= 80
        and holdout["brier"] <= elo["brier"] - .002
        and holdout["log_loss"] < elo["log_loss"]
        and holdout["accuracy"] >= elo["accuracy"]
    )
    report = {
        "status": "offline_candidate_only",
        "selected_by_validation": winner,
        "features": FEATURES,
        "data_contract": "as_of_at_least_24h_before_match_no_future_or_live_data",
        "counts": {"train": len(train), "validation": len(val), "test": len(test)},
        "validation": validation,
        "holdout": holdout,
        "elo_holdout": elo,
        "eligible_for_manual_review": eligible,
        "deployed": False,
        "warning": "Input feature provenance must be independently audited before production use.",
    }
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=Path("artifacts/challenger-report.json"))
    args = parser.parse_args()
    print(json.dumps(run(args.input, args.output), indent=2))
